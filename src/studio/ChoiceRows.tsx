import { useState } from "react";
import { optionsFor, type Selection } from "../data";
import type { Definition } from "../contracts";
import { groupCatalog } from "../choiceGroups";
import "./exclusiveEditor.css";

export function ChoiceRows({
  d,
  field,
  values,
  onChange,
  caption,
  group,
  other = new Map<string, string>(),
}: {
  d: Definition;
  field: Selection;
  values: string[];
  onChange: (ids: string[]) => void;
  caption: string;
  group?: string;
  other?: Map<string, string>;
}) {
  const [query, search] = useState("");
  const [only, limit] = useState(false);
  const rows = optionsFor(d, field.id);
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
    for (const g of groupCatalog(d, field, field.groupBy).groups)
      for (const r of g.rows) categories.set(r.id, g.name);
  const picked = new Set(values);
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (!only || picked.has(r.id)) &&
      [
        titles.get(r.id),
        r.description,
        r.id,
        categories.get(r.id),
        picked.has(r.id) ? group : other.get(r.id),
      ].some((key) => key?.toLowerCase().includes(term)),
  );
  const selectable = visible.filter(
    (r) => !other.has(r.id) || picked.has(r.id),
  );
  const all =
    selectable.length > 0 && selectable.every((r) => picked.has(r.id));
  const known = new Set(rows.map((r) => r.id));
  const missing = values.filter((id) => !known.has(id));
  function toggle(ids: string[], add: boolean) {
    const next = new Set(values);
    for (const id of ids)
      if (add) next.add(id);
      else next.delete(id);
    onChange([...next]);
  }
  return (
    <>
      <div className="exclusiveSelect">
        <input
          type="search"
          aria-label={"筛选" + caption}
          placeholder={
            group === undefined ? "搜索名称、说明或分类" : "搜索记录或组名"
          }
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button aria-pressed={only} onClick={() => limit(!only)}>
          {only ? "显示全部" : group === undefined ? "只看已选" : "只看本组"}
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
        <small>
          {group !== undefined ? "本组" : ""}已选 {picked.size} 项
        </small>
      </div>
      {!!missing.length && (
        <button onClick={() => toggle(missing, false)}>
          移除 {missing.length} 个失效引用
        </button>
      )}
      <div className="exclusiveChoices">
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
                aria-label={caption + titles.get(r.id)}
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
  );
}
