import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  FileUp,
  Layers3,
  PackagePlus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { type Preset, presetExtension } from "./catalog";
import type { Mod } from "./contracts";
import { maxLayers } from "./contracts";
import { collision, sameRecipe } from "./packageLocks";
import { openTables } from "./data";
import { loadMod, validate } from "./loader";
import { loadLayer, packBundle, bundleParts } from "./layerArchive";
import {
  type LayerFile,
  type Decision,
  type ChangeSlot,
  planLayers,
  showValue,
  versionLabel,
  accepts,
  scopeList,
} from "./extensionRules";
import { type Entry, templateBytes } from "./storage";
import { filePart } from "./fileName";
import "./bundles.css";

type Input = { mod: Mod; bytes: Uint8Array };
export type Setup = {
  source?: Input;
  extensions: LayerFile[];
  decisions: Decision[];
};
type Props = {
  entries: Entry[];
  presets: Preset[];
  initial: Setup;
  close: () => void;
  commit: (data: Input) => Promise<void>;
  save: (bytes: Uint8Array, name: string, extension: string) => void;
};

async function basis(bytes: Uint8Array): Promise<Input> {
  const mod = await loadMod(bytes);
  if (mod.lock.recipe)
    throw Error("请选择独立基础包。调整已有组合请从该版本详情进入。");
  if (!openTables(mod).length)
    throw Error("该基础包未开放扩展，请选择开放了数据表的版本。");
  return { bytes, mod };
}

export async function setupFor(mod: Mod, raw?: Uint8Array): Promise<Setup> {
  const bytes = raw ?? (await templateBytes(mod.lock.digest));
  if (!mod.lock.recipe)
    return { source: { mod, bytes }, extensions: [], decisions: [] };
  const parts = await bundleParts(bytes);
  return {
    source: await basis(parts.base),
    extensions: parts.layers,
    decisions: parts.resolutions,
  };
}
export async function setupForLayer(
  layer: LayerFile,
  entries: Entry[],
): Promise<Setup> {
  const choices = entries.filter(
    (e) => e.extendable && accepts(layer.manifest.base, e),
  );
  const source =
    choices.length === 1
      ? await basis(await templateBytes(choices[0].digest))
      : undefined;
  return { source, extensions: [layer], decisions: [] };
}

function Adjustment({
  slot,
  title,
  base,
}: {
  slot: ChangeSlot;
  title: (id: string) => string;
  base: Mod;
}) {
  const value = slot.candidates[0].value;
  const cells =
    typeof value === "object" && value
      ? Object.entries(value.values ?? {})
      : [];
  return (
    <div className="bundleDelta">
      <div>
        <b>
          {value && typeof value === "object" ? value.name : slot.record} ·{" "}
          {slot.label}
        </b>
        <small>{slot.table}</small>
      </div>
      <div>
        <span>
          {slot.before !== null && (
            <>
              <s>{showValue(slot.before)}</s>
              <ArrowRight size={15} />
            </>
          )}
          {showValue(value)}
        </span>
        {!!cells.length && (
          <small>
            {cells
              .map(
                ([key, v]) =>
                  (base.tables.collections
                    ?.find((t) => t.name === slot.table)
                    ?.columns.find((c) => c.id === key)?.label ?? key) +
                  " · " +
                  showValue(v),
              )
              .join(" / ")}
          </small>
        )}
        <small>
          {slot.candidates.map((c) => title(c.use)).join("、")}
          {slot.candidates.length > 1 && " · 同值只采用一次"}
        </small>
      </div>
    </div>
  );
}
export function BundleDialog({
  initial,
  entries,
  presets,
  close,
  commit,
  save,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null),
    baseFile = useRef<HTMLInputElement>(null),
    layerFiles = useRef<HTMLInputElement>(null);
  const [source, choose] = useState(initial.source);
  const [layers, setLayers] = useState(initial.extensions);
  const [disabled, disable] = useState<Set<string>>(new Set());
  const [picks, resolve] = useState<Decision[]>(initial.decisions);
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const base = source?.mod;
  const candidates = entries.filter((e) => e.extendable);
  const options = presets.filter((p) => p.kind === "extension");
  const active = useMemo(
    () => layers.filter((f) => !disabled.has(f.lock.digest)),
    [layers, disabled],
  );
  const plan = useMemo(
    () => (base && active.length ? planLayers(base, active, picks) : undefined),
    [base, active, picks],
  );
  const check = useMemo(() => {
    if (!base) return "请先选择已开放扩展的基础包。";
    if (!plan) return "添加并勾选扩展后，可查看每项改动。";
    if (plan.error) return plan.error;
    if (!plan.merged) return "无法合并这些扩展";
    for (const lock of [base.lock, ...active.map((l) => l.lock)]) {
      const seen = collision(lock, entries);
      if (seen)
        return (
          seen.id + " v" + seen.version + " 已有不同内容，请选择一致的版本。"
        );
    }
    try {
      validate(plan.merged);
    } catch (e) {
      return "合并校验未通过 · " + message(e);
    }
    return "";
  }, [base, plan, active, entries]);
  const exists =
    !!plan?.recipe && entries.some((m) => sameRecipe(plan.recipe, m.recipe));
  const slots = plan?.slots ?? [];
  const conflicts = slots.filter((row) => row.conflict);
  const ordinary = slots.filter((row) => !row.conflict);
  const ranked = plan?.order ?? [];
  const title = (id: string) =>
    active.find((f) => f.lock.id === id)?.manifest.name ?? id;
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function message(e: unknown) {
    return e instanceof Error ? e.message : String(e);
  }
  async function task(run: () => Promise<void>) {
    if (busy) return;
    fail("");
    wait(true);
    try {
      await run();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  function update(next: LayerFile[], off = new Set(disabled)) {
    setLayers(next);
    disable(off);
    resolve([]);
    fail("");
  }
  function setBase(input: Input) {
    if (input.mod.lock.digest !== source?.mod.lock.digest) resolve([]);
    choose(input);
  }
  function add(files: (File | Preset)[]) {
    void task(async () => {
      if (files.length + layers.length > maxLayers * 2)
        throw Error(
          "可暂存 " +
            maxLayers * 2 +
            " 份候选文件，最多同时启用 " +
            maxLayers +
            " 个。",
        );
      const next = [...layers],
        dup: string[] = [];
      for (const file of files) {
        if (file instanceof File && file.size > 1_000_000)
          throw Error(file.name + " 超过 1 MB，请只添加扩展包。");
        const layer =
          file instanceof File
            ? await loadLayer(new Uint8Array(await file.arrayBuffer()))
            : await presetExtension(file);
        if (next.some((f) => f.lock.digest === layer.lock.digest))
          dup.push(layer.manifest.name);
        else next.push(layer);
      }
      if (next.length > layers.length) update(next);
      if (dup.length) fail("已在列表中 · " + dup.join("、"));
    });
  }
  function finish(download: boolean) {
    if (check || !source) return;
    void task(async () => {
      const bytes = await packBundle(source.mod, source.bytes, active, picks);
      const mod = await loadMod(bytes);
      if (download) {
        if (
          mod.manifest.license !== "Apache-2.0" &&
          !window.confirm(
            "组合包包含完整基础包和扩展。分享前请逐项核对许可，继续下载吗？",
          )
        )
          return;
        save(
          bytes,
          filePart(source.mod.manifest.name) +
            "-组合-" +
            mod.lock.id.slice(6, 14) +
            "-v" +
            mod.lock.version,
          ".trpgmod",
        );
      } else await commit({ mod, bytes });
    });
  }
  const issue = error || check;
  const summary =
    base && !active.length
      ? "尚未选择扩展"
      : !base
        ? "选择基础包"
        : conflicts.length
          ? "有 " + conflicts.length + " 项需要选择"
          : "按来源合并";
  return (
    <dialog
      className="bundleDialog"
      aria-labelledby="bundleTitle"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header className="bundleHead">
        <Layers3 size={22} />
        <h2 id="bundleTitle">组合扩展</h2>
        <span className="space" />
        <button
          type="button"
          className="icon"
          aria-label="关闭组合"
          disabled={busy}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="bundleContent">
        <div className="bundleInventory">
          <div className="bundleLabel">
            <h3>基础包</h3>
            <input
              type="file"
              ref={baseFile}
              hidden
              accept=".trpgmod"
              aria-label="选择基础规则包"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file)
                  void task(async () => {
                    if (file.size > 12_000_000) throw Error("基础包超过 12 MB");
                    setBase(
                      await basis(new Uint8Array(await file.arrayBuffer())),
                    );
                  });
              }}
            />
            <button
              type="button"
              onClick={() => baseFile.current?.click()}
              disabled={busy}
            >
              <FileUp />
              从文件选择
            </button>
          </div>
          {candidates.length > 0 ? (
            <select
              aria-label="已开放扩展的基础包"
              value={base?.lock.digest ?? ""}
              disabled={busy}
              onChange={(e) => {
                const digest = e.target.value;
                if (digest)
                  void task(async () =>
                    setBase(await basis(await templateBytes(digest))),
                  );
              }}
            >
              <option disabled value="">
                选择本机规则库中的基础包
              </option>
              {base &&
                !candidates.some((c) => c.digest === base.lock.digest) && (
                  <option value={base.lock.digest}>
                    {base.manifest.name} · v{base.lock.version} · 随包
                  </option>
                )}
              {candidates.map((m) => (
                <option value={m.digest} key={m.digest}>
                  {m.name} · v{m.version}
                </option>
              ))}
            </select>
          ) : base ? (
            <b>
              {base.manifest.name} · v{base.lock.version}
            </b>
          ) : (
            <p>选择基础 MOD 文件，或先在规则库安装已开放扩展的版本。</p>
          )}
          {base && (
            <small>
              {base.lock.id} · {base.manifest.license}
            </small>
          )}
          {!!base && (
            <details className="bundleScope">
              <summary>开放范围 · {openTables(base).length} 张表</summary>
              {openTables(base).map((t) => (
                <small key={t.id}>
                  {t.name} · {scopeList(t)}
                </small>
              ))}
            </details>
          )}
          <div className="bundleLabel">
            <h3>
              扩展与房规{" "}
              <small>
                {active.length} / {maxLayers}
              </small>
            </h3>
            <button
              type="button"
              disabled={busy}
              onClick={() => layerFiles.current?.click()}
            >
              <Plus />
              添加扩展
            </button>
            <input
              type="file"
              ref={layerFiles}
              hidden
              multiple
              accept=".trpgmod"
              aria-label="选择扩展文件"
              disabled={busy}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) add(files);
              }}
            />
          </div>
          {options.length > 0 && (
            <select
              className="layerPresets"
              aria-label="从预设添加扩展"
              disabled={busy}
              value=""
              onChange={(e) => {
                const item = options.find(
                  (x) => x.digest === e.currentTarget.value,
                );
                if (item) add([item]);
              }}
            >
              <option value="" disabled>
                从预设添加扩展
              </option>
              {options.map((item) => (
                <option
                  value={item.digest}
                  key={item.digest}
                  disabled={layers.some((l) => l.lock.digest === item.digest)}
                >
                  {item.name} · v{item.version}
                </option>
              ))}
            </select>
          )}
          {!layers.length && (
            <div className="bundleEmpty">
              <PackagePlus size={28} />
              <b>添加 .trpgmod 扩展包</b>
              <small>可一次选多个文件。依赖项排在使用它的扩展之前。</small>
            </div>
          )}
          {(ranked.length
            ? [...ranked, ...layers.filter((f) => disabled.has(f.lock.digest))]
            : layers
          ).map((file) => {
            const { manifest: m, lock } = file;
            const rank = ranked.findIndex((f) => f.lock.digest === lock.digest);
            const enabled = !disabled.has(lock.digest);
            return (
              <div
                key={lock.digest}
                className="layerItem"
                data-enabled={enabled}
              >
                <div>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={"启用扩展 · " + m.name + " v" + m.version}
                      checked={enabled}
                      disabled={busy}
                      onChange={(e) => {
                        const off = new Set(disabled);
                        if (e.target.checked) off.delete(lock.digest);
                        else off.add(lock.digest);
                        update(layers, off);
                      }}
                    />
                    <b>{m.name}</b>
                  </label>
                  <small>v{m.version}</small>
                  <button
                    className="icon"
                    disabled={busy}
                    aria-label={"移除扩展 · " + m.name + " v" + m.version}
                    onClick={() => {
                      const off = new Set(disabled);
                      off.delete(lock.digest);
                      update(
                        layers.filter((l) => l !== file),
                        off,
                      );
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
                <small>
                  {rank >= 0 ? "顺序 " + (rank + 1) + " · " : ""}
                  {m.houseRule ? "房规" : "扩展"} · {file.changes.length} 项
                  {!enabled && " · 已停用"}
                </small>
                {!!m.requires.length && (
                  <small>
                    需要{" "}
                    {m.requires
                      .map((v) => title(v.id) + " " + versionLabel(v))
                      .join("、")}
                  </small>
                )}
                <details>
                  <summary>说明与许可</summary>
                  <p>{m.description}</p>
                  <small>
                    {m.id} · {m.author ?? "未注明作者"} · {m.license}
                  </small>
                  <small>
                    适用 {m.base.id} · {versionLabel(m.base)}
                  </small>
                  <small>SHA-256 · {lock.digest}</small>
                </details>
              </div>
            );
          })}
        </div>
        <div className="bundleReview">
          <div className="bundleLabel">
            <h3>核对改动</h3>
            <small>
              {slots.length ? slots.length + " 项 · " + summary : summary}
            </small>
          </div>
          {!slots.length && (
            <p>
              这里只预览规则变化。安装组合会在规则库增加独立版本，原规则和已有角色保持不变。
            </p>
          )}
          {conflicts.map((slot) => (
            <fieldset key={slot.key} className="bundleConflict">
              <legend>
                <AlertTriangle size={16} />
                {slot.table} · {slot.record} · {slot.label}
              </legend>
              <small>请选择一项。调整基础包或启用的扩展后需重新核对。</small>
              {[
                { use: base!.lock.id, value: slot.before },
                ...slot.candidates,
              ].map((c) => {
                const label = c.use === base!.lock.id ? "基础包" : title(c.use);
                return (
                  <label key={c.use} data-checked={slot.selected === c.use}>
                    <input
                      type="radio"
                      name={slot.key}
                      value={c.use}
                      checked={slot.selected === c.use}
                      disabled={busy}
                      onChange={() => {
                        fail("");
                        resolve([
                          ...picks.filter((v) => v.key !== slot.key),
                          { key: slot.key, use: c.use },
                        ]);
                      }}
                    />
                    <span>{label}</span>
                    <b>{showValue(c.value)}</b>
                  </label>
                );
              })}
            </fieldset>
          ))}
          {!!ordinary.length && (
            <div className="bundleChanges">
              <b>
                <Check size={16} />
                可直接合并 · {ordinary.length}
              </b>
              {ordinary.map((row) => (
                <Adjustment
                  key={row.key}
                  slot={row}
                  title={title}
                  base={base!}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="bundleFoot">
        <small
          role="status"
          className={issue && (active.length || error) ? "bundleWarning" : ""}
        >
          {busy
            ? "正在核对…"
            : issue ||
              (exists
                ? "此组合已安装。可以下载，或调整后另存。"
                : "将单独保存一份组合。已有角色继续使用原规则。")}
        </small>
        {error && <button onClick={() => fail("")}>保留当前选择</button>}
        <button
          disabled={busy || !!error || !!check}
          onClick={() => finish(true)}
        >
          <Download />
          下载组合包
        </button>
        <button
          className="primary"
          disabled={busy || !!error || !!check || exists}
          onClick={() => finish(false)}
        >
          <Check />
          安装组合
        </button>
      </div>
    </dialog>
  );
}
