import { useState } from "react";
import type { Row, Table } from "../data";

type Props = {
  rows: Row[];
  target: Table;
  column: string;
  updates: Map<string, string>;
  set: (edits: Map<string, string>) => void;
};
const pageSize = 12;
export function GroupRows({ rows, target, column, updates, set }: Props) {
  const [term, search] = useState("");
  const [page, show] = useState(0);
  const [onlyMissing, toggle] = useState(false);
  const [checked, mark] = useState(new Set<string>());
  const categories = target.rows.filter((r) => !r.archived);
  const names = new Map(categories.map((r) => [r.id, r.name]));
  const value = (r: Row) => String(r.values?.[column] ?? "");
  const filtered = rows.filter(
    (r) =>
      (!onlyMissing || !names.has(value(r))) &&
      (r.name + " " + (names.get(value(r)) ?? ""))
        .toLocaleLowerCase()
        .includes(term.trim().toLocaleLowerCase()),
  );
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1),
    current = Math.min(page, last);
  const visible = filtered.slice(
    current * pageSize,
    current * pageSize + pageSize,
  );
  function assign(ids: Set<string>, category: string) {
    const edits = new Map(updates);
    for (const id of ids) edits.set(id, category);
    set(edits);
    mark(new Set([...checked].filter((key) => !ids.has(key))));
  }
  const options = categories.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  ));
  return (
    <div className="groupRows">
      <div className="row">
        <b>记录归类</b>
        <span className="space" />
        <label className="studioCheck">
          <input
            type="checkbox"
            checked={onlyMissing}
            onChange={(e) => {
              toggle(e.target.checked);
              show(0);
            }}
          />
          只看待归类
        </label>
      </div>
      {rows.length > 6 && (
        <input
          type="search"
          value={term}
          placeholder="筛选记录或分类"
          aria-label="筛选归类记录"
          onChange={(e) => {
            search(e.target.value);
            show(0);
          }}
        />
      )}
      <div className="groupAssignment bulk">
        <label className="studioCheck">
          <input
            type="checkbox"
            disabled={!filtered.length}
            checked={
              !!filtered.length && filtered.every((r) => checked.has(r.id))
            }
            onChange={(e) => {
              const next = new Set(checked);
              for (const r of filtered)
                if (e.target.checked) next.add(r.id);
                else next.delete(r.id);
              mark(next);
            }}
          />
          全选当前 {filtered.length} 项
        </label>
        <select
          aria-label="批量归类"
          disabled={!checked.size}
          value=""
          onChange={(e) => assign(checked, e.target.value)}
        >
          <option value="" disabled>
            {checked.size
              ? "所选 " + checked.size + " 项移到…"
              : "勾选后批量归类"}
          </option>
          {options}
        </select>
      </div>
      {!!checked.size && (
        <button className="clearMarks" onClick={() => mark(new Set())}>
          取消所选 {checked.size} 项
        </button>
      )}
      {visible.map((row) => (
        <div className="groupAssignment" key={row.id}>
          <label className="studioCheck">
            <input
              type="checkbox"
              aria-label={"勾选记录" + row.name}
              checked={checked.has(row.id)}
              onChange={(e) => {
                const next = new Set(checked);
                if (e.target.checked) next.add(row.id);
                else next.delete(row.id);
                mark(next);
              }}
            />
            {row.name}
          </label>
          <select
            aria-label={"归类" + row.name}
            value={value(row)}
            onChange={(e) => assign(new Set([row.id]), e.target.value)}
          >
            <option value="">待归类</option>
            {options}
          </select>
        </div>
      ))}
      {!filtered.length && (
        <small>
          {onlyMissing && !term ? "所有记录已归类。" : "没有匹配的记录。"}
        </small>
      )}
      {last > 0 && (
        <div className="row">
          <button disabled={!current} onClick={() => show(current - 1)}>
            上一页
          </button>
          <small>
            {current + 1} / {last + 1}
          </small>
          <button disabled={current === last} onClick={() => show(current + 1)}>
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
