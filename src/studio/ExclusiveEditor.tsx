import { useEffect, useRef, useState } from "react";
import { ListX, Plus, Trash2, X } from "lucide-react";
import { optionsFor, selection, minimumPicks, type Selection } from "../data";
import { exclusiveProblem, type Exclusive } from "../exclusions";
import { ChoiceRows } from "./ChoiceRows";
import { prerequisiteProblem } from "../prerequisiteChecks";
import { thresholdProblem } from "../thresholdChecks";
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
  const rows = optionsFor(p.def, field.id);
  const current = groups[index];

  const other = new Map<string, string>();
  groups.forEach((g, i) => {
    if (i !== index) for (const id of g.rows) other.set(id, g.label);
  });

  const problem = groups.length
    ? exclusiveProblem(p.def, { ...field, exclusive: groups }) ||
      prerequisiteProblem(p.def, { ...field, exclusive: groups }) ||
      thresholdProblem(p.def, { ...field, exclusive: groups })
    : field.exclusive
      ? ""
      : "请先添加一个互斥组";
  const capacity =
    rows.length -
    groups.reduce((n, g) => n + Math.max(0, g.rows.length - 1), 0);
  function switchTo(i: number) {
    choose(i);
  }
  function edit(next: Exclusive) {
    set(groups.map((g, i) => (i === index ? next : g)));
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
            <ChoiceRows
              key={groups.length + "-" + index}
              d={p.def}
              field={field}
              caption="互斥项"
              values={current.rows}
              onChange={(rows) => edit({ ...current, rows })}
              group={current.label}
              other={other}
            />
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
