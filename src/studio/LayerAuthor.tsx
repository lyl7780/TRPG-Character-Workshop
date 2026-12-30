import { useState, useRef, useEffect, useMemo } from "react";
import {
  ArrowRight,
  Check,
  Download,
  FileUp,
  Layers3,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { maxLayers, type Mod, type Dependency, type Layer } from "../contracts";
import type { Table } from "../data";
import { installedTemplates, templateBytes, type Entry } from "../storage";
import { loadMod, validate } from "../loader";
import { loadLayer, packLayer } from "../layerArchive";
import {
  type LayerFile,
  showValue,
  scopeList,
  planLayers,
  accepts,
} from "../extensionRules";
import { type Project, type Change, nextVersion, uid } from "./project";
import {
  compareTables,
  allowExtension,
  pinVersion,
  type EditablePart,
  type ExtensionChange,
} from "./extensionDesign";
import { VersionConflict } from "./publication";
import "./layerAuthor.css";

export function TablePermissions({
  table,
  change,
}: {
  table: Table;
  change: Change;
}) {
  const scope = table.extensions;
  const [expanded, expand] = useState(false);
  function option(
    part: EditablePart | "column",
    label: string,
    column?: string,
  ) {
    const checked =
      part === "column" ? scope?.columns?.includes(column!) : scope?.[part];
    return (
      <label className="studioCheck" key={column ? "col:" + column : part}>
        <input
          type="checkbox"
          checked={!!checked}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            change(({ def }) =>
              allowExtension(def, table.id, part, on, column),
            );
          }}
        />
        {label}
      </label>
    );
  }
  return (
    <details
      className="tablePermissions"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>
        扩展权限 <small>{scopeList(table)}</small>
      </summary>
      {expanded && (
        <>
          <small>
            允许其他作者用扩展包修改本表。勾选后随基础包发布，在「工程信息」中可制作数据扩展。
          </small>
          <div>
            {option("append", "允许新增完整记录")}
            {option("name", "允许修改名称")}
            {option("description", "允许修改说明")}
            {table.kind === "numbers" && option("base", "允许修改基础值")}
            {table.columns.map((c) =>
              option("column", "允许修改列 · " + c.label, c.id),
            )}
          </div>
          <small>
            新增完整记录可填写全部已有列。其余权限只针对原有记录。扩展不能删除记录或更改表结构。
          </small>
        </>
      )}
    </details>
  );
}

type Export = (file: LayerFile) => Promise<boolean>;
type Props = { project: Project; publish: Export };
export function LayerAuthor(props: Props) {
  const [open, show] = useState(false);
  if (!props.project.def.tables.collections?.length) return null;
  return (
    <div className="formCard layerLauncher">
      <div>
        <b>数据扩展与房规</b>
        <small>从原版和本工程的差异中选取改动。开放范围由原版决定。</small>
      </div>
      <button onClick={() => show(true)}>
        <Layers3 />
        制作数据扩展
      </button>
      {open && <Composer {...props} close={() => show(false)} />}
    </div>
  );
}

function Range({
  value,
  update,
  label,
}: {
  value: Dependency;
  label: string;
  update: (v: Dependency) => void;
}) {
  return (
    <div className="layerRange">
      <label>
        最低版本
        <input
          aria-label={label + "最低版本"}
          value={value.min}
          maxLength={40}
          placeholder="1.0.0"
          onChange={(e) => update({ ...value, min: e.target.value })}
        />
      </label>
      <label>
        最高版本
        <input
          aria-label={label + "最高版本"}
          value={value.max ?? ""}
          maxLength={40}
          placeholder="不限"
          onChange={(e) => {
            const next = { ...value };
            if (e.target.value) next.max = e.target.value;
            else delete next.max;
            update(next);
          }}
        />
      </label>
    </div>
  );
}

function Difference({
  item,
  checked,
  toggle,
  base,
}: {
  item: ExtensionChange;
  checked: boolean;
  toggle: () => void;
  base: Mod;
}) {
  const { title, issue, before, after, change } = item;
  return (
    <label className="layerDifference" data-blocked={!!issue}>
      <input
        type="checkbox"
        aria-label={title}
        checked={checked}
        disabled={!!issue}
        onChange={toggle}
      />
      <span>
        <b>{title}</b>
        <span>
          {change.op !== "append" && (
            <>
              <s>{showValue(before)}</s>
              <ArrowRight size={14} />
            </>
          )}
          {showValue(after)}
        </span>
        {change.op === "append" && (
          <small>
            编号 · {change.record.id}
            {Object.entries(change.record.values ?? {}).map(
              ([key, val]) =>
                " / " +
                (base.tables.collections
                  ?.find((t) => t.id === change.table)
                  ?.columns.find((c) => c.id === key)?.label ?? key) +
                " · " +
                showValue(val),
            )}
          </small>
        )}
        {issue && <small className="layerWarn">{issue}</small>}
      </span>
    </label>
  );
}

type Compare = { base: Mod } & ReturnType<typeof compareTables>;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
function Composer({ project, publish, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    original = useRef<HTMLInputElement>(null),
    previous = useRef<HTMLInputElement>(null),
    dependency = useRef<HTMLInputElement>(null);
  const [sources, setSources] = useState<Entry[]>([]);
  const [comparison, setComparison] = useState<Compare>();
  const [selection, select] = useState<Set<string>>(new Set());
  const [page, turn] = useState(0);
  const [query, search] = useState(""),
    [error, fail] = useState(""),
    [note, notify] = useState("");
  const [busy, wait] = useState(false),
    [suggestion, suggest] = useState("");
  const [info, edit] = useState<Layer["manifest"]>(() => ({
    kind: "extension",
    specVersion: "0.2.26",
    id: uid("extension"),
    version: "1.0.0",
    name: "",
    description: "",
    license: "未指定",
    base: pinVersion(project.def.manifest),
    requires: [],
  }));
  const [files, attach] = useState<LayerFile[]>([]);
  const base = comparison?.base;
  const all = comparison?.changes ?? [];
  const permitted = useMemo(() => all.filter((c) => !c.issue), [all]);
  const shown = useMemo(() => {
    const key = query.trim().toLowerCase();
    return key
      ? all.filter((c) =>
          [c.title, c.key, showValue(c.after), showValue(c.before), c.issue]
            .join(" ")
            .toLowerCase()
            .includes(key),
        )
      : all;
  }, [all, query]);
  const perPage = 50;
  const pages = Math.ceil(shown.length / perPage);
  const selected = useMemo(
    () => permitted.filter((c) => selection.has(c.key)),
    [permitted, selection],
  );
  const count = selected.length;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    let active = true;
    void installedTemplates()
      .then((list) => {
        if (active)
          setSources(
            list.filter(
              (m) => m.id === project.def.manifest.id && m.extendable,
            ),
          );
      })
      .catch(() => {
        if (active) notify("本机规则库暂不可用，可以直接选择原版文件。");
      });
    return () => {
      active = false;
      modal.close();
    };
  }, [project]);
  function clear() {
    fail("");
    notify("");
    suggest("");
  }
  function update(data: Partial<typeof info>) {
    clear();
    edit((prev) => ({ ...prev, ...data }));
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    clear();
    wait(true);
    try {
      await task();
    } catch (e) {
      fail(message(e));
      if (e instanceof VersionConflict) suggest(e.suggested);
    } finally {
      wait(false);
    }
  }
  async function compare(bytes: Uint8Array) {
    const mod = await loadMod(bytes);
    const diff = compareTables(mod, project.def);
    setComparison({ base: mod, ...diff });
    select(new Set(diff.changes.filter((c) => !c.issue).map((c) => c.key)));
    search("");
    turn(0);
    update({ base: pinVersion(mod.lock) });
  }
  async function read(file: File) {
    if (file.size > 1_000_000) throw Error("扩展文件不能超过 1 MB");
    return loadLayer(new Uint8Array(await file.arrayBuffer()));
  }
  function usePrevious(file: File) {
    void run(async () => {
      const { manifest: m } = await read(file);
      if (m.base.id !== project.def.manifest.id)
        throw Error("上次扩展对应其他规则，请选择相同基础包的扩展。");
      edit({ ...m, version: nextVersion(m.version) });
      attach(files.filter((f) => m.requires.some((d) => accepts(d, f.lock))));
      notify("已沿用扩展信息并递增版本。改动仍以本次勾选为准。");
    });
  }
  function addRequirements(inputs: File[]) {
    void run(async () => {
      if (inputs.length >= maxLayers)
        throw Error("一次最多选 " + (maxLayers - 1) + " 个依赖");
      const required = [...info.requires];
      const loaded = new Map(files.map((f) => [f.lock.id, f]));
      for (const file of inputs) {
        const layer = await read(file);
        const { id } = layer.lock;
        if (
          id === info.id ||
          layer.manifest.base.id !== project.def.manifest.id
        )
          throw Error("不能依赖自身或其他规则的扩展。");
        const index = required.findIndex((d) => d.id === id);
        if (index < 0) required.push(pinVersion(layer.lock));
        else if (!accepts(required[index], layer.lock))
          required[index] = pinVersion(layer.lock);
        loaded.set(id, layer);
      }
      if (required.length >= maxLayers)
        throw Error("最多可声明 " + (maxLayers - 1) + " 个依赖");
      attach([...loaded.values()]);
      update({ requires: required });
    });
  }
  function exportLayer() {
    if (!base || !count) return;
    void run(async () => {
      const manifest = { ...info };
      if (!manifest.author?.trim()) delete manifest.author;
      if (!manifest.houseRule) delete manifest.houseRule;
      const layer = await loadLayer(
        packLayer({ manifest, changes: selected.map((c) => c.change) }),
      );
      // Re-run the same checks as the player, including transitive dependencies.
      // Never persist a conflict resolution in the extension itself.
      const validateWith = [...files, layer];
      let plan = planLayers(base, validateWith);
      const conflicts = plan.slots.filter((s) => s.conflict);
      if (conflicts.length)
        plan = planLayers(
          base,
          validateWith,
          conflicts.map((s) => ({ key: s.key, use: base.lock.id })),
        );
      if (!plan.merged) throw Error(plan.error ?? "扩展预检失败");
      validate(plan.merged);
      const unchecked = await publish(layer);
      notify(
        "已导出 " +
          manifest.name +
          " v" +
          manifest.version +
          " · " +
          count +
          " 项" +
          (conflicts.length
            ? " · 安装时需选择 " + conflicts.length + " 项冲突"
            : "") +
          (unchecked ? " · 本机规则库未能完整核对" : ""),
      );
    });
  }
  function toggle(keys: string[], on: boolean) {
    const next = new Set(selection);
    for (const k of keys)
      if (on) next.add(k);
      else next.delete(k);
    select(next);
    clear();
  }
  const missing = info.requires.filter(
    (d) => !files.some((f) => f.lock.id === d.id),
  );
  const block = !base
    ? "请先选一份已开放扩展的原版规则包。"
    : count > 500
      ? "每个扩展最多 500 项，请减少勾选。"
      : !count
        ? "请勾选至少一项可导出的改动。"
        : missing.length
          ? "请添加依赖文件以核对版本 · " + missing[0].id
          : !info.name.trim() ||
              !info.description.trim() ||
              !info.license.trim()
            ? "请填写扩展名称、说明和许可。"
            : "";
  return (
    <dialog
      ref={dialog}
      className="layerComposer"
      aria-labelledby="layerTitle"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="layerHead">
        <Layers3 />
        <h2 id="layerTitle">制作数据扩展</h2>
        <span className="space" />
        <button aria-label="关闭扩展制作" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      <fieldset className="layerBody" disabled={busy}>
        <div className="layerCompare">
          <div className="layerLine">
            <b>原版规则包</b>
            <button onClick={() => original.current?.click()}>
              <FileUp />
              选择原版
            </button>
            <input
              ref={original}
              aria-label="选择扩展原版"
              type="file"
              accept=".trpgmod"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.target.value = "";
                if (file)
                  void run(async () => {
                    if (file.size > 12_000_000)
                      throw Error("原版文件超过 12 MB");
                    await compare(new Uint8Array(await file.arrayBuffer()));
                  });
              }}
            />
          </div>
          {!!sources.length && (
            <select
              aria-label="已安装的原版"
              value={base?.lock.digest ?? ""}
              onChange={(e) => {
                const digest = e.target.value;
                if (digest)
                  void run(async () => compare(await templateBytes(digest)));
              }}
            >
              <option value="" disabled>
                从本机规则库选择
              </option>
              {base && !sources.some((s) => s.digest === base.lock.digest) && (
                <option value={base.lock.digest}>
                  {base.manifest.name} · v{base.lock.version} · 来自文件
                </option>
              )}
              {sources.map((s) => (
                <option value={s.digest} key={s.digest}>
                  {s.name} · v{s.version}
                </option>
              ))}
            </select>
          )}
          {base ? (
            <small>
              对照 {base.manifest.name} · v{base.lock.version} ·{" "}
              {base.lock.digest.slice(0, 12)}
            </small>
          ) : (
            <small>
              请选用 {project.def.manifest.id} 的原版。可先在「规则数据 →
              扩展权限」开放所需项目，导出基础包，再修改数据。
            </small>
          )}
          <div className="layerLine">
            <b>
              勾选改动 · {count} / {permitted.length}
            </b>
            {!!permitted.length && (
              <div>
                <button
                  onClick={() =>
                    toggle(
                      shown.filter((c) => !c.issue).map((c) => c.key),
                      true,
                    )
                  }
                >
                  {query.trim() ? "全选匹配项" : "全选可用"}
                </button>
                <button
                  onClick={() =>
                    toggle(
                      shown.map((c) => c.key),
                      false,
                    )
                  }
                >
                  {query.trim() ? "取消匹配项" : "清空勾选"}
                </button>
              </div>
            )}
          </div>
          {all.length > 5 && (
            <input
              type="search"
              aria-label="搜索改动"
              placeholder="表名、记录或值"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                turn(0);
              }}
            />
          )}
          {comparison && !all.length && (
            <p>没有数据差异。关闭后可在「规则数据」修改原记录或添加新记录。</p>
          )}
          {all.length > 0 && !shown.length && <p>没有符合搜索条件的改动。</p>}
          {pages > 1 && (
            <div className="layerLine layerPager">
              <button disabled={page === 0} onClick={() => turn(page - 1)}>
                上一页
              </button>
              <small>
                {page + 1} / {pages} 页 · 共 {shown.length} 项
              </small>
              <button
                disabled={page + 1 >= pages}
                onClick={() => turn(page + 1)}
              >
                下一页
              </button>
            </div>
          )}
          {shown.slice(page * perPage, (page + 1) * perPage).map((item) => (
            <Difference
              key={item.key}
              base={base!}
              item={item}
              checked={selection.has(item.key)}
              toggle={() => toggle([item.key], !selection.has(item.key))}
            />
          ))}
          {!!comparison?.excluded.length && (
            <details>
              <summary>其他未纳入的改动 · {comparison.excluded.length}</summary>
              {comparison.excluded.slice(0, 50).map((line, i) => (
                <small key={i}>{line}</small>
              ))}
              {comparison.excluded.length > 50 && (
                <small>仅列出前 50 项，全部未纳入。</small>
              )}
            </details>
          )}
          <small>
            只导出勾选的数据和扩展信息。不会带上原版、依赖文件、流程、页面、备注或
            PDF。
          </small>
        </div>
        <div className="layerMeta">
          <div className="layerLine">
            <b>扩展信息</b>
            <button onClick={() => previous.current?.click()}>
              <FileUp />
              沿用上次信息
            </button>
            <input
              ref={previous}
              aria-label="读取上次扩展"
              type="file"
              accept=".trpgmod"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.target.value = "";
                if (file) usePrevious(file);
              }}
            />
          </div>
          <div className="layerRange">
            <label>
              扩展名称
              <input
                maxLength={100}
                value={info.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label>
              扩展版本
              <input
                maxLength={40}
                value={info.version}
                onChange={(e) => update({ version: e.target.value })}
              />
            </label>
          </div>
          <label>
            扩展标识
            <input
              maxLength={80}
              value={info.id}
              onChange={(e) => update({ id: e.target.value })}
            />
          </label>
          <label>
            扩展说明
            <textarea
              rows={2}
              maxLength={500}
              value={info.description}
              onChange={(e) => update({ description: e.target.value })}
            />
          </label>
          <div className="layerRange">
            <label>
              扩展作者
              <input
                maxLength={100}
                value={info.author ?? ""}
                placeholder="可选"
                onChange={(e) => update({ author: e.target.value })}
              />
            </label>
            <label>
              扩展许可
              <input
                maxLength={100}
                value={info.license}
                onChange={(e) => update({ license: e.target.value })}
              />
            </label>
          </div>
          <label className="studioCheck">
            <input
              type="checkbox"
              checked={!!info.houseRule}
              onChange={(e) =>
                update({ houseRule: e.target.checked ? true : undefined })
              }
            />
            标为房规
          </label>
          <small>
            房规尽量排在最后。与其他扩展改动同一项时，由玩家决定保留哪个值。
          </small>
          <details className="layerDependencies">
            <summary>适用版本与依赖 · {info.requires.length} 项</summary>
            <b>基础包 · {info.base.id}</b>
            <Range
              label="基础包"
              value={info.base}
              update={(base) => update({ base })}
            />
            <small>
              默认只接受所选版本。上限包含在内，留空表示不限。请自行试跑其他声明支持的版本。
            </small>
            {info.requires.map((dep, i) => {
              const attached = files.find((f) => f.lock.id === dep.id);
              const label = attached?.manifest.name ?? dep.id;
              return (
                <div key={dep.id} className="layerRequired">
                  <div className="layerLine">
                    <b>{label}</b>
                    <button
                      aria-label={"移除依赖 · " + label}
                      onClick={() => {
                        update({
                          requires: info.requires.filter((d) => d !== dep),
                        });
                        attach(files.filter((f) => f.lock.id !== dep.id));
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <small>
                    {attached
                      ? "已加载 v" + attached.lock.version
                      : "待加载文件"}{" "}
                    · {dep.id}
                  </small>
                  <Range
                    label={label}
                    value={dep}
                    update={(value) =>
                      update({
                        requires: info.requires.map((d, n) =>
                          i === n ? value : d,
                        ),
                      })
                    }
                  />
                </div>
              );
            })}
            <input
              type="file"
              ref={dependency}
              multiple
              accept=".trpgmod"
              aria-label="选择扩展依赖"
              hidden
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? []);
                e.target.value = "";
                if (files.length) addRequirements(files);
              }}
            />
            <button onClick={() => dependency.current?.click()}>
              <Plus />
              添加依赖文件
            </button>
            <small>
              选取所需扩展及其前置扩展进行核对。同标识会替换已加载的文件。
            </small>
          </details>
        </div>
      </fieldset>
      <div className="layerFoot">
        <small
          role="status"
          className={error ? "layerWarn" : note ? "layerSuccess" : ""}
        >
          {busy
            ? "正在核对…"
            : error ||
              note ||
              block ||
              "共 " + count + " 项，将单独下载为 .trpgmod 文件。"}
        </small>
        {suggestion && (
          <button onClick={() => update({ version: suggestion })}>
            改为 v{suggestion}
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !!block}
          onClick={exportLayer}
        >
          {note.startsWith("已导出") ? <Check /> : <Download />}导出扩展
        </button>
      </div>
    </dialog>
  );
}
