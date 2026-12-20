import { useEffect, useRef, useState } from "react";
import { ListX, Plus, Trash2, X } from "lucide-react";
import { optionsFor, selection, minimumPicks, type Selection } from "../data";
import { exclusiveProblem, type Exclusive } from "../exclusions";
import { groupCatalog } from "../choiceGroups";
import { requireSpec, type Change, type Project } from "./project";
import "./rollSet.css";
import "./exclusiveEditor.css";

type Props = { p: Project; field: Selection; change: Change };
export function ExclusiveButton(props: Props) {
  const [open, show] = useState(false);
  const groups = props.field.exclusive;
  return (
    <>
      <button className="batchAdd" onClick={() => show(true)}>
        <ListX />
        {groups ? "编辑互斥组" : "互斥组"}
      </button>
      {groups && (
        <small className="exclusiveSummary">
          {groups.length} 个互斥组 · 每组最多选 1 项 ·{" "}
          {groups
            .slice(0, 3)
            .map((g) => g.label)
            .join("、")}
          {groups.length > 3 ? "等" : ""}
        </small>
      )}
      {open && <ExclusiveEditor {...props} close={() => show(false)} />}
    </>
  );
}
function fresh(groups: Exclusive[]): Exclusive {
  let n = groups.length + 1;
  while (groups.some((g) => g.label.trim() === "互斥组 " + n)) n++;
  return { label: "互斥组 " + n, rows: [] };
}
function ExclusiveEditor({
  p,
  field,
  change,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [groups, set] = useState<Exclusive[]>(
    () => field.exclusive ?? [fresh([])],
  );
  const [index, choose] = useState(0);
  const [query, search] = useState("");
  const [only, limit] = useState(false);
  const rows = optionsFor(p.def, field.id);
  const names = new Set<string>();
  const repeated = new Set<string>();
  const titles = new Map<string, string>();
  const categories = new Map<string, string>();
  for (const r of rows) {
    if (names.has(r.name)) repeated.add(r.name);
    names.add(r.name);
  }
  for (const r of rows) {
    const title = r.name || "未命名记录";
    titles.set(
      r.id,
      !r.name || repeated.has(r.name) ? title + " · " + r.id : title,
    );
  }
  if (field.groupBy)
    for (const g of groupCatalog(p.def, field, field.groupBy).groups)
      for (const r of g.rows) categories.set(r.id, g.name);
  const current = groups[index];
  const picked = new Set(current?.rows);
  const other = new Map<string, string>();
  groups.forEach((g, i) => {
    if (i !== index) for (const id of g.rows) other.set(id, g.label);
  });
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (!only || picked.has(r.id)) &&
      [
        titles.get(r.id),
        r.description,
        r.id,
        categories.get(r.id),
        picked.has(r.id) ? current?.label : other.get(r.id),
      ].some((key) => key?.toLowerCase().includes(term)),
  );
  const selectable = visible.filter(
    (r) => !other.has(r.id) || picked.has(r.id),
  );
  const all =
    selectable.length > 0 && selectable.every((r) => picked.has(r.id));
  const known = new Set(rows.map((r) => r.id));
  const missing = current?.rows.filter((id) => !known.has(id)) ?? [];
  const problem = groups.length
    ? exclusiveProblem(p.def, { ...field, exclusive: groups })
    : field.exclusive
      ? ""
      : "请先添加一个互斥组";
  const capacity =
    rows.length -
    groups.reduce((n, g) => n + Math.max(0, g.rows.length - 1), 0);
  function switchTo(i: number) {
    choose(i);
    search("");
    limit(false);
  }
  function edit(next: Exclusive) {
    set(groups.map((g, i) => (i === index ? next : g)));
  }
  function toggle(ids: string[], add: boolean) {
    const next = new Set(current.rows);
    for (const id of ids)
      if (add) next.add(id);
      else next.delete(id);
    edit({ ...current, rows: [...next] });
  }
  function apply() {
    if (problem) return;
    change(({ def }) => {
      const next = selection(def, field.id)!;
      if (!groups.length) delete next.exclusive;
      else {
        const order = new Map(rows.map((r, i) => [r.id, i]));
        next.exclusive = groups.map((g) => ({
          label: g.label.trim(),
          rows: [...g.rows].sort((a, b) => order.get(a)! - order.get(b)!),
        }));
        requireSpec(def, "0.2.12");
      }
    });
    close();
  }
  return (
    <dialog
      ref={dialog}
      className="rollBatch rollSet exclusiveEditor"
      aria-labelledby="exclusiveTitle"
      onClose={close}
    >
      <header className="row">
        <ListX />
        <h2 id="exclusiveTitle">多选互斥组</h2>
        <span className="space" />
        <button aria-label="关闭互斥组" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="exclusiveIntro">
          <b>{field.label}</b>
          <small>
            每组最多选 1
            项。每条记录在本字段只能加入一个互斥组，其他字段不受影响。
          </small>
        </div>
        <div className="exclusiveSelect">
          <select
            aria-label="选择互斥组"
            value={index}
            disabled={!current}
            onChange={(e) => switchTo(Number(e.target.value))}
          >
            {groups.map((g, i) => (
              <option value={i} key={i}>
                {g.label || "未命名组"} · {g.rows.length} 项
              </option>
            ))}
            {!current && <option value={0}>无互斥组</option>}
          </select>
          <button
            disabled={groups.length >= 250}
            onClick={() => {
              set([...groups, fresh(groups)]);
              switchTo(groups.length);
            }}
          >
            <Plus />
            新增互斥组
          </button>
        </div>
        {current ? (
          <>
            <div className="exclusiveSelect">
              <label>
                互斥组名称
                <input
                  maxLength={100}
                  value={current.label}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => edit({ ...current, label: e.target.value })}
                />
              </label>
              <button
                onClick={() => {
                  set(groups.filter((_, i) => i !== index));
                  switchTo(Math.max(0, index - 1));
                }}
              >
                <Trash2 />
                移除此组
              </button>
            </div>
            <div className="exclusiveSelect">
              <input
                type="search"
                aria-label="筛选互斥项"
                placeholder="搜索记录或组名"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button aria-pressed={only} onClick={() => limit(!only)}>
                {only ? "显示全部" : "只看本组"}
              </button>
            </div>
            <div className="exclusiveTools">
              <label className="studioCheck">
                <input
                  type="checkbox"
                  disabled={!selectable.length}
                  checked={all}
                  onChange={(e) =>
                    toggle(
                      selectable.map((r) => r.id),
                      e.target.checked,
                    )
                  }
                />
                全选当前 {selectable.length} 项
              </label>
              <small>本组已选 {picked.size} 项</small>
            </div>
            {!!missing.length && (
              <button onClick={() => toggle(missing, false)}>
                移除 {missing.length} 个失效引用
              </button>
            )}
            <div className="exclusiveChoices" key={index}>
              {visible.map((r) => {
                const owner = other.get(r.id),
                  disabled = other.has(r.id) && !picked.has(r.id);
                return (
                  <label
                    key={r.id}
                    className="exclusiveChoice"
                    data-locked={disabled}
                  >
                    <input
                      type="checkbox"
                      aria-label={"互斥项" + titles.get(r.id)}
                      disabled={disabled}
                      checked={picked.has(r.id)}
                      onChange={(e) => toggle([r.id], e.target.checked)}
                    />
                    <span>
                      {titles.get(r.id)}
                      {categories.has(r.id) && (
                        <span className="exclusiveCategory">
                          {categories.get(r.id)}
                        </span>
                      )}
                      {disabled ? (
                        <small>已加入「{owner || "未命名组"}」</small>
                      ) : (
                        r.description && (
                          <small title={r.description}>{r.description}</small>
                        )
                      )}
                    </span>
                  </label>
                );
              })}
              {!visible.length && <small>没有匹配的记录。</small>}
            </div>
          </>
        ) : (
          <small>
            应用后会解除本字段的全部互斥限制，数据表和已有名额设置仍然保留。
          </small>
        )}
      </div>
      <footer>
        {problem && <div role="alert">{problem}</div>}
        <div className="row batchActions">
          <small>
            共 {groups.length} 组 ·{" "}
            {field.required ? "至少选 " + minimumPicks(field) + " 项" : "选填"}{" "}
            ·{" "}
            {field.groupBy
              ? "还需满足分类名额"
              : "最多可选 " +
                Math.min(field.maxSelections ?? 1, Math.max(0, capacity)) +
                " 项"}
          </small>
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!problem} onClick={apply}>
            应用互斥设置
          </button>
        </div>
      </footer>
    </dialog>
  );
}
