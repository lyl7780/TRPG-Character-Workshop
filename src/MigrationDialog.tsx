import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { liveQuery } from "dexie";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  FileDiff,
  GitBranch,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  backup,
  createMigration,
  installed,
  installedVersions,
  type Entry,
  type Workspace,
} from "./storage";
import { characterName } from "./data";
import { filePart } from "./fileName";
import { saveFile } from "./Workshop";
import {
  isUpgrade,
  previewMigration,
  type MigrationPreview,
} from "./migration";
import { releaseChanges, type ReleaseChange } from "./ruleChanges";
import "./migration.css";

type Props = {
  ws: Workspace;
  disabled: boolean;
  done: (ws: Workspace) => void;
};
type Review = {
  digest: string;
  plan: MigrationPreview;
  changes: ReleaseChange[];
};

// Keep the offered versions current when a second tab installs a new MOD.
// Freeze the menu once opened and recheck the chosen bytes on confirmation.
export function useInstalledVersions(id: string) {
  const [entries, set] = useState<Entry[]>([]);
  useEffect(() => {
    const watch = liveQuery(() => installedVersions(id)).subscribe({
      next: set,
      error: () => set([]),
    });
    return () => watch.unsubscribe();
  }, [id]);
  return entries;
}
export function MigrationButton({
  ws,
  disabled,
  done,
  versions,
}: Props & { versions: Entry[] }) {
  const [menu, open] = useState<Entry[]>();
  const entries = versions.filter((e) => isUpgrade(ws.mod.lock, e));
  return (
    <>
      {entries.length > 0 && (
        <button
          type="button"
          className="migrationButton"
          disabled={disabled}
          onClick={() => open(entries)}
          aria-label="预览新版规则"
        >
          <FileDiff size={16} />
          预览新版规则 <span>v{entries[0].version}</span>
        </button>
      )}
      {menu &&
        createPortal(
          <Preview
            ws={ws}
            done={done}
            disabled={disabled}
            entries={menu}
            close={() => open(undefined)}
          />,
          document.body,
        )}
    </>
  );
}
const title = (s: MigrationPreview["status"]) =>
  s === "ready"
    ? "可创建正式副本"
    : s === "repair"
      ? "需要补全或重新核对"
      : "无法完整带入";
const format = (v: string | number | undefined) =>
  v === undefined ? "—" : v === "" ? "未填写" : v;
function QuoteComparison({ quotes }: { quotes: MigrationPreview["quotes"] }) {
  const [shown, show] = useState(15);
  const [query, search] = useState("");
  const term = query.trim().toLowerCase();
  const matches = term
    ? quotes.filter((q) =>
        [q.label, String(q.position), ...q.amounts.map((x) => x.label)].some(
          (s) => s.toLowerCase().includes(term),
        ),
      )
    : quotes;
  return (
    <details className="migrationQuotes">
      <summary>逐笔对照 · {quotes.length} 笔调整</summary>
      <small>
        按原记录编号显示有变化的费用和当时的预算。正数为扣款，负数为退款。
      </small>
      {quotes.length > 8 && (
        <input
          type="search"
          aria-label="筛选逐笔对照"
          placeholder="按项目、点数池或记录编号筛选"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            show(15);
          }}
        />
      )}
      {!matches.length ? (
        <small>没有匹配的记录。</small>
      ) : (
        <div className="migrationTable">
          <div className="migrationColumns">
            <span>项目</span>
            <span>原规则</span>
            <span>新规则</span>
          </div>
          {matches.slice(0, shown).map((q) => (
            <div key={q.position}>
              <h4>
                第 {q.position} 笔 · {q.label}（{q.from} → {q.to}）
                {q.release && " · 整池退回"}
              </h4>
              {q.amounts.map((item) => (
                <div key={item.pool + ":" + item.kind} className="migrationRow">
                  <span>
                    {item.label} ·{" "}
                    {item.kind === "budget"
                      ? "当时预算"
                      : q.from > q.to
                        ? "退款"
                        : "扣款"}
                  </span>
                  <span>{format(item.before)}</span>
                  <b>{format(item.after)}</b>
                </div>
              ))}
            </div>
          ))}
          {matches.length > shown && (
            <button type="button" onClick={() => show(shown + 15)}>
              再显示 {Math.min(15, matches.length - shown)} 笔
            </button>
          )}
        </div>
      )}
    </details>
  );
}
function Differences({ review }: { review: Review }) {
  const { plan, changes } = review;
  const [query, search] = useState("");
  const [count, show] = useState(30);
  const [rules, expand] = useState(24);
  const term = query.trim().toLowerCase();
  const matched = plan.changes.filter((r) =>
    [r.group, r.label, r.before, r.after].some((s) =>
      String(s ?? "")
        .toLowerCase()
        .includes(term),
    ),
  );
  const rows = matched.slice(0, count);
  return (
    <>
      <div className="migrationStatus" role="status" data-status={plan.status}>
        {plan.status === "ready" ? (
          <CheckCircle2 size={20} />
        ) : (
          <TriangleAlert size={20} />
        )}
        <div>
          <b>{title(plan.status)}</b>
          {plan.issues.length > 0 && (
            <ul>
              {plan.issues.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}
          <small>
            {plan.status === "ready"
              ? "新角色从 V1 开始，原角色和所有历史版本都保留。"
              : plan.status === "repair"
                ? "新副本会从第一步开始核对，保留已带入的填写和记录，完成后再保存为 V1。"
                : "未写入任何改动。可选择其他版本，或先在原角色调整后再试。"}
          </small>
          {plan.quotes.length > 0 && (
            <small>
              按新版规则重新计算了 {plan.quotes.length}{" "}
              笔收支记录，保留原来的投入数量和顺序。
            </small>
          )}
        </div>
      </div>
      {plan.status !== "blocked" && (
        <div className="migrationKept">
          <CheckCircle2 size={15} />
          保留原有记录
          <span>掷骰 {plan.draft.rolls.length} 次</span>
          <span>抽牌 {plan.draft.draws?.length ?? 0} 次</span>
          <span>购点与退款 {plan.draft.purchases?.length ?? 0} 笔</span>
        </div>
      )}
      {plan.quotes.length > 0 && <QuoteComparison quotes={plan.quotes} />}
      {(!!plan.changes.length || plan.status !== "blocked") && (
        <section className="migrationChanges">
          <div className="migrationLine">
            <h3>
              {plan.status === "blocked" ? "试算差异" : "角色变化"} ·{" "}
              {plan.changes.length} 项
            </h3>
            {plan.changes.length > 8 && (
              <input
                type="search"
                aria-label="筛选角色变化"
                placeholder="搜索变化项目或数值"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  show(30);
                }}
              />
            )}
          </div>
          {rows.length ? (
            <div className="migrationTable">
              <div className="migrationColumns">
                <span>项目</span>
                <span>原规则</span>
                <span>新规则</span>
              </div>
              {(["填写与选择", "数值", "点数池"] as const).map((group) => {
                const items = rows.filter((x) => x.group === group);
                return items.length ? (
                  <div key={group}>
                    <h4>{group}</h4>
                    {items.map((item, i) => (
                      <div className="migrationRow" key={i}>
                        <span>{item.label}</span>
                        <span>{format(item.before)}</span>
                        <b>{format(item.after)}</b>
                      </div>
                    ))}
                  </div>
                ) : null;
              })}
              {matched.length > count && (
                <button onClick={() => show(count + 30)}>
                  再显示 {Math.min(30, matched.length - count)} 项
                </button>
              )}
            </div>
          ) : (
            <small>
              {term
                ? "没有匹配的项目。"
                : "角色取值与点数池相同，可展开查看规则本身的变化。"}
            </small>
          )}
        </section>
      )}
      <details className="migrationRules">
        <summary>规则包变化 · {changes.length} 项</summary>
        {changes.length === 0 && <small>仅版本号或文件封装有变化。</small>}
        {changes.slice(0, rules).map((c, i) => (
          <div key={i}>
            <b>
              {c.type} · {c.group} · {c.label}
            </b>
            {c.detail && <small>{c.detail}</small>}
          </div>
        ))}
        {changes.length > rules && (
          <button onClick={() => expand(rules + 24)}>查看更多规则变化</button>
        )}
      </details>
    </>
  );
}

function Preview({
  ws,
  disabled,
  entries,
  done,
  close,
}: Props & { entries: Entry[]; close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState(entries[0]);
  const [data, receive] = useState<Review>();
  const [error, fail] = useState("");
  const [saving, busy] = useState(false);
  const writing = useRef(false);
  const blocked = disabled || saving;
  const review = data?.digest === selected.digest ? data : undefined;
  const origin = ws.mod.lock,
    role = characterName(ws.draft.snapshot);
  const filename =
    (filePart(role) || "角色") +
    "-V" +
    ws.version +
    "-v" +
    filePart(origin.version);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let active = true;
    installed(selected.digest)
      .then((target) => {
        if (!active) return;
        receive({
          digest: selected.digest,
          plan: previewMigration(ws.mod, ws.draft, target, ws.reserved),
          changes: releaseChanges(ws.mod, target),
        });
      })
      .catch(() => {
        if (active)
          fail(
            "此版本已移除或无法读取。请重新打开预览，或在规则库核对本机文件。",
          );
      });
    return () => {
      active = false;
    };
  }, [ws, selected]);
  async function perform(fn: () => Promise<void>) {
    if (writing.current || disabled) return;
    writing.current = true;
    busy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "无法保存，请检查浏览器剩余空间和本机规则包。原角色保持不变。",
      );
    } finally {
      writing.current = false;
      busy(false);
    }
  }
  function confirm() {
    const status = review?.plan.status;
    if (!status || status === "blocked") return;
    void perform(async () => done(await createMigration(ws, selected, status)));
  }
  function downloadBackup() {
    const license = ws.mod.manifest.license;
    if (
      license !== "Apache-2.0" &&
      !window.confirm(
        "此包声明的许可为「" +
          license +
          "」。请确认有权将原规则包保存到完整备份中。",
      )
    )
      return;
    void perform(async () =>
      saveFile(await backup(ws.draft.draftId, true, ws), filename + "-迁移前"),
    );
  }
  function report() {
    if (!review) return;
    const { status, issues, changes, quotes } = review.plan;
    const text = JSON.stringify(
      {
        format: "tcw.migration-report/1",
        source: origin,
        target: {
          id: selected.id,
          version: selected.version,
          digest: selected.digest,
        },
        characterVersion: ws.version,
        status,
        issues,
        changes,
        requoted: quotes.length,
        quotes,
        ruleChanges: review.changes,
      },
      null,
      2,
    );
    saveFile(
      new TextEncoder().encode(text),
      filename + "-迁移对照-v" + filePart(selected.version),
      ".json",
      "application/json",
    );
  }
  return (
    <dialog
      className="migrationDialog"
      ref={modal}
      aria-labelledby="migrationTitle"
      onCancel={(e) => {
        e.preventDefault();
        if (!writing.current) close();
      }}
    >
      <div className="migrationHead">
        <div>
          <h2 id="migrationTitle">
            <GitBranch size={21} />
            预览新版规则
          </h2>
          <small>
            {role} · 正式版 V{ws.version}
          </small>
        </div>
        <button
          type="button"
          className="icon"
          disabled={saving}
          onClick={close}
          aria-label="关闭预览"
        >
          <X />
        </button>
      </div>
      <div className="migrationBody">
        <div className="migrationChoice">
          <div>
            <small>原规则</small>
            <b>
              {ws.mod.manifest.name} · v{origin.version}
            </b>
          </div>
          <ArrowRight size={18} />
          <label>
            已安装的新版
            <select
              value={selected.digest}
              disabled={blocked}
              onChange={(e) => {
                fail("");
                receive(undefined);
                select(entries.find((x) => x.digest === e.target.value)!);
              }}
            >
              {entries.map((entry) => (
                <option key={entry.digest} value={entry.digest}>
                  v{entry.version} · {entry.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {review ? (
          <Differences key={review.digest} review={review} />
        ) : (
          !error && <small role="status">正在核对角色和规则…</small>
        )}
        <details className="migrationRules">
          <summary>规则标识与文件摘要</summary>
          <small>{origin.id}</small>
          <small>原包　{origin.digest}</small>
          <small>新版　{selected.digest}</small>
        </details>
        <div className="migrationFiles">
          <button type="button" disabled={blocked} onClick={downloadBackup}>
            <Download size={15} />
            备份原角色
          </button>
          <button type="button" disabled={blocked || !review} onClick={report}>
            <ClipboardList size={15} />
            下载对照报告
          </button>
          <small>
            备份含原规则和历史，报告含变动值和收支差异。文件均未加密。
          </small>
        </div>
      </div>
      {error && (
        <div role="alert" className="migrationAlert">
          {error}
        </div>
      )}
      <div className="migrationFoot">
        <small>仅创建独立副本，原角色继续使用 v{origin.version}。</small>
        <div>
          <button disabled={saving} onClick={close}>
            取消
          </button>
          <button
            className="primary"
            disabled={blocked || !review || review.plan.status === "blocked"}
            onClick={confirm}
          >
            {review?.plan.status === "repair"
              ? "创建待补全副本"
              : "创建新版副本"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
