import { useState, useEffect, useRef } from "react";
import { Layers3, ListPlus, X } from "lucide-react";
import type { CardItem, CardSection } from "../contracts";
import { itemKey, type SourceIndex } from "../characterSheet";
import { canPlace, sectionKeys } from "./cardDesign";
import "./rollSet.css";

export function CardPicker({
  section,
  idx,
  close,
  add,
  mode = "add",
}: {
  section: CardSection;
  idx: SourceIndex;
  close: () => void;
  add: (items: CardItem[]) => void;
  mode?: "add" | "split" | "single";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, show] = useState("all");
  const [query, filter] = useState("");
  const [picks, set] = useState(new Set<string>());
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const existing = sectionKeys(idx, section.items);
  const single = mode !== "add";
  const choices = [...idx.sources.values()].filter(({ item }) =>
    single
      ? item.kind !== "table" &&
        (mode === "single" || existing.has(itemKey(item)))
      : canPlace(idx, existing, item),
  );
  const selected = choices
    .filter((v) => picks.has(itemKey(v.item)))
    .map((v) => v.item);
  const used = sectionKeys(idx, selected);
  const visible = choices.filter(
    ({ name, group, item, table }) =>
      (tab === "all" || tab === (table ? "row:" + table : item.kind)) &&
      (group + " " + name)
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase().trim()),
  );
  const limit = single ? 1 : 500 - section.items.length;
  const filters = [
    ["all", "全部来源"],
    ["field", "角色字段与骰点"],
    ["pool", "点数池"],
    ...(!single ? [["table", "整张数值表"]] : []),
    ...[...idx.members.keys()].map((id) => [
      "row:" + id,
      idx.sources.get("table:" + id)?.name ?? id,
    ]),
  ];
  const batch = visible.filter(
    (v) => v.item.kind !== "table" && canPlace(idx, used, v.item),
  );
  return (
    <dialog
      ref={dialog}
      className="rollBatch rollSet cardPicker"
      aria-labelledby="cardPickerTitle"
      onClose={close}
    >
      <header className="row">
        <ListPlus />
        <h2 id="cardPickerTitle">{single ? "选择特写内容" : "添加展示内容"}</h2>
        <span className="space" />
        <button aria-label="关闭内容选择" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="cardFilter">
          <label>
            内容来源
            <select value={tab} onChange={(e) => show(e.target.value)}>
              {filters.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            搜索内容
            <input
              type="search"
              value={query}
              placeholder="输入字段名或表名"
              onChange={(e) => filter(e.target.value)}
            />
          </label>
        </div>
        <small>
          {mode === "split"
            ? "所选内容将单独放在本组上方，其余内容保留。若从整表选取一项，原表仍会完整显示。"
            : single
              ? "选择一项内容放大显示。玩家只会看到它的值。"
              : "整表会跟随可用记录变化。要分别改名、排序，可以直接勾选表中的单项。本组已有的内容已跳过。"}
        </small>
        <div className="row">
          <b>可选 {visible.length} 项</b>
          <span className="space" />
          {!single && tab.startsWith("row:") && (
            <button
              disabled={!batch.length || selected.length + batch.length > limit}
              onClick={() =>
                set(new Set([...picks, ...batch.map((v) => itemKey(v.item))]))
              }
            >
              全选搜索结果
            </button>
          )}
          <button disabled={!picks.size} onClick={() => set(new Set())}>
            清空选择
          </button>
        </div>
        <div className="cardSourceGrid">
          {visible.map(({ item, name, group }) => {
            const key = itemKey(item);
            const checked = picks.has(key);
            const blocked =
              !single &&
              !checked &&
              (!canPlace(idx, used, item) || picks.size >= limit);
            return (
              <label
                key={key}
                className={checked ? "chosen" : blocked ? "blocked" : ""}
              >
                <input
                  type={single ? "radio" : "checkbox"}
                  name={single ? "spotlightChoice" : undefined}
                  aria-label={group + " · " + name}
                  checked={checked}
                  disabled={blocked}
                  onChange={() => {
                    if (single) return set(new Set([key]));
                    const next = new Set(picks);
                    if (checked) next.delete(key);
                    else next.add(key);
                    set(next);
                  }}
                />
                <span>
                  <b>{name}</b>
                  <small>
                    {item.kind === "table" && <Layers3 size={14} />}
                    {group}
                    {item.kind === "table" &&
                      " · " + idx.members.get(item.source)!.length + " 项"}
                  </small>
                </span>
              </label>
            );
          })}
        </div>
        {!visible.length && (
          <p>
            {query
              ? "没有匹配的内容。"
              : "这一类已全部添加，或还没有可用数据。"}
          </p>
        )}
      </div>
      <footer>
        <div className="row">
          <small>已选 {selected.length} 项</small>
          <span className="space" />
          <button onClick={close}>取消</button>
          <button
            className="primary"
            disabled={!selected.length || selected.length > limit}
            onClick={() => add(selected)}
          >
            {single ? "设为单项特写" : "添加 " + selected.length + " 项内容"}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
