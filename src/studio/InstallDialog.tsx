import { useEffect, useRef, useState } from "react";
import { CheckCircle2, HardDriveDownload, X } from "lucide-react";
import type { Mod } from "../contracts";
import { installed, start, type Workspace } from "../storage";
import type { Entry } from "./store";
import {
  acceptInstall,
  reviewInstall,
  type Compiled,
  type InstallReview,
} from "./installation";
import { releaseChanges, type ReleaseChange } from "./releaseChanges";
import "./rollSet.css";
import "./installDialog.css";

function Comparison({ previous, mod }: { previous: string; mod: Mod }) {
  const [changes, setChanges] = useState<ReleaseChange[]>();
  const [error, fail] = useState(false);
  const [search, filter] = useState("");
  const [limit, show] = useState(40);
  useEffect(() => {
    let active = true;
    installed(previous)
      .then((before) => {
        if (active) setChanges(releaseChanges(before, mod));
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [mod, previous]);
  if (error)
    return <small>无法读取所选版本，暂时无法对比。请检查本机规则库。</small>;
  if (!changes) return <small role="status">正在核对规则内容…</small>;
  if (!changes.length)
    return (
      <small>
        未发现规则、展示或 PDF 内容变化。版本号与打包方式不计入对比。
      </small>
    );
  const term = search.toLowerCase().trim();
  const rows = changes.filter((row) =>
    [row.group, row.type, row.label, row.detail].some((value) =>
      value.toLowerCase().includes(term),
    ),
  );
  return (
    <>
      <div className="releaseTotals">
        {(["新增", "调整", "移除"] as const).map((type) => (
          <span key={type} data-change={type}>
            {type} {changes.filter((c) => c.type === type).length}
          </span>
        ))}
      </div>
      {changes.length > 6 && (
        <input
          type="search"
          aria-label="筛选版本变化"
          value={search}
          placeholder="搜索变化的字段、页面或数据…"
          onChange={(e) => {
            filter(e.target.value);
            show(40);
          }}
        />
      )}
      {!rows.length && <small>没有匹配的变化。</small>}
      <ul className="releaseRows">
        {rows.slice(0, limit).map((row, i) => (
          <li key={i}>
            <span data-change={row.type}>{row.type}</span>
            <div>
              <b>
                {row.group} · {row.label}
              </b>
              {row.detail.length > 140 ? (
                <details>
                  <summary>查看修改前后内容</summary>
                  <small>{row.detail}</small>
                </details>
              ) : (
                row.detail && <small>{row.detail}</small>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button onClick={() => show(limit + 40)}>
          显示更多（还剩 {rows.length - limit} 项）
        </button>
      )}
    </>
  );
}
function errorText(e: unknown) {
  if (e instanceof Error) {
    if (e.name === "QuotaExceededError")
      return "浏览器存储空间不足。请备份重要文件、腾出空间后重试。";
    if (e.message === "MOD_LOCK")
      return "本机规则包已移除或无法读取，请重新安装。";
    return e.message;
  }
  return "无法写入浏览器存储，请检查剩余空间后重试。";
}

export function InstallDialog({
  initial,
  compiled,
  entry,
  enter,
  returnLabel,
  close,
  changeVersion,
}: {
  initial: InstallReview;
  compiled: Compiled;
  entry: Entry;
  enter: (workspace: Workspace) => void;
  returnLabel: string;
  close: () => void;
  changeVersion: (version: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [review, update] = useState(initial);
  const [selected, select] = useState(initial.baseline?.digest);
  const [done, finish] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const { mod } = compiled;
  const { manifest: m, tables } = mod;
  const { conflict, versions, damaged } = review;
  const ready = done || (review.present && !damaged);
  const prior = versions.find((v) => v.digest === selected);
  const usage = versions.reduce((n, v) => n + v.usage, 0);
  const count =
    tables.collections?.reduce(
      (n, t) => n + t.rows.filter((r) => !r.archived).length,
      0,
    ) ?? tables.choices.length + tables.skills.length;
  async function act(play: boolean) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      if (play) {
        const workspace = await start(mod.lock.digest);
        if (ref.current) enter(workspace);
      } else {
        await acceptInstall(entry, compiled);
        finish(true);
        body.current?.scrollTo(0, 0);
      }
    } catch (e) {
      // A different window may have installed, removed or replaced a version.
      // Refresh the actions, keeping any storage error visible for a retry.
      try {
        const latest = await reviewInstall(entry, mod.lock);
        update(latest);
        select(latest.baseline?.digest);
        finish(false);
        if (!latest.conflict) fail(errorText(e));
      } catch {
        fail(errorText(e));
      }
    } finally {
      lock(false);
    }
  }
  return (
    <dialog
      className="rollBatch rollSet installDialog"
      ref={ref}
      aria-labelledby="installTitle"
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <header className="row">
        {ready && !conflict ? <CheckCircle2 /> : <HardDriveDownload />}
        <h2 id="installTitle">
          {ready && !conflict ? "已安装到本机" : "安装到本机"}
        </h2>
        <span className="space" />
        <button disabled={busy} aria-label="关闭安装窗口" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody" ref={body}>
        <div className="installSummary">
          <div className="installName">
            <b>{m.name}</b>
            <span>v{m.version}</span>
          </div>
          <small>
            {m.id} · {m.license}
          </small>
          <div className="installStats">
            <span>{mod.pages.length} 个页面</span>
            <span>{count} 条可用记录</span>
            <span>
              {mod.pdf.mode === "none"
                ? "未启用 PDF"
                : mod.pdf.bindings.length + " 项 PDF 映射"}
            </span>
          </div>
        </div>
        <div className="installInfo">
          {ready && !conflict ? (
            <p role="status">
              {done
                ? "已保存到当前浏览器的规则库。"
                : "当前浏览器已安装相同内容。"}
              开始车卡会新建一份草稿。
            </p>
          ) : (
            <p>
              仅安装到当前浏览器、当前站点的规则库。工程和试跑记录不会写入角色仓库。
            </p>
          )}
          {usage > 0 && (
            <small>
              已有 {usage} 个角色或草稿使用此规则包，仍将沿用各自的版本。
            </small>
          )}
          {damaged && !done && (
            <small>
              本机已有此版本，但规则包无法读取。重新安装可用相同内容修复。
            </small>
          )}
          {review.exported && !ready && !conflict && (
            <small>本机已有相同内容的 MOD 导出记录。</small>
          )}
          {review.warnings.map((w) => (
            <small key={w}>{w}</small>
          ))}
        </div>
        {prior &&
          (!ready ||
            prior.digest !== mod.lock.digest ||
            versions.length > 1) && (
            <div className="installCompare">
              <div className="compareHeader">
                <b>版本对比</b>
                {versions.length > 1 ? (
                  <select
                    aria-label="对比本机版本"
                    value={selected}
                    onChange={(e) => select(e.target.value)}
                  >
                    {versions.map((v) => (
                      <option key={v.digest} value={v.digest}>
                        v{v.version} · {v.usage} 个角色
                      </option>
                    ))}
                  </select>
                ) : (
                  <span>本机 v{prior.version}</span>
                )}
                <span>→ v{m.version}</span>
              </div>
              {prior.digest === mod.lock.digest ? (
                <small>规则包内容完全相同。</small>
              ) : (
                <Comparison
                  key={prior.digest}
                  previous={prior.digest}
                  mod={mod}
                />
              )}
            </div>
          )}
      </div>
      <footer>
        {(error || conflict) && (
          <div role="alert">{conflict?.message ?? error}</div>
        )}
        <div className="row installButtons">
          <button disabled={busy} onClick={close}>
            {ready && !conflict ? returnLabel : "取消"}
          </button>
          <span className="space" />
          {conflict ? (
            <button
              disabled={busy}
              className="primary"
              onClick={() => changeVersion(conflict.suggested)}
            >
              改用 v{conflict.suggested}
            </button>
          ) : ready ? (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  location.hash = "/rules";
                }}
              >
                打开规则库
              </button>
              <button
                disabled={busy}
                className="primary"
                onClick={() => void act(true)}
              >
                {busy ? "正在打开…" : "开始车卡"}
              </button>
            </>
          ) : (
            <button
              disabled={busy}
              className="primary"
              onClick={() => void act(false)}
            >
              {busy ? "正在安装…" : damaged ? "重新安装" : "确认安装"}
            </button>
          )}
        </div>
      </footer>
    </dialog>
  );
}
