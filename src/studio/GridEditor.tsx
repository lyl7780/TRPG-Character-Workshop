import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Plus,
  RotateCcw,
  Table2,
  X,
  Trash2,
  GripVertical,
} from "lucide-react";
import {
  maxGridColumns,
  type Definition,
  type CardSection,
  type CardLayout,
  type GridColumn,
} from "../contracts";
import type { Draft } from "../engine";
import {
  availableColumns,
  defaultGrid,
  gridSource,
  gridKey,
  gridProblem,
} from "../cardGrid";
import { visibleSections } from "../characterSheet";
import { CharacterCard } from "../CharacterCard";
import { uid } from "./project";
import { gridTables, gridInPlace, bindGrid } from "./gridDesign";
import "./styleEditor.css";
import "./gridEditor.css";

type Props = {
  definition: Definition;
  sheet: CardLayout;
  section: CardSection;
  live?: Draft;
  insert: boolean;
  finish: (value?: CardSection) => void;
};
export function GridEditor({
  definition,
  sheet,
  section,
  live,
  insert,
  finish,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const tables = gridTables(definition);
  const reuse = !insert && gridInPlace(definition, section);
  const [original] = useState(() =>
    bindGrid(
      reuse ? section : undefined,
      (reuse ? gridSource(definition, section) : undefined) ?? tables[0],
      uid("section"),
    ),
  );
  const [work, set] = useState(original);
  const [narrow, phone] = useState(false);
  const [candidate, pick] = useState("");
  const [dragged, drag] = useState<number>();
  const title = section.title?.trim() || "当前分组";
  const source = gridSource(definition, work)!;
  const grid = work.grid!,
    columns = grid.columns;
  const all = availableColumns(definition, source);
  const used = new Set(columns.map(gridKey));
  const remaining = all.filter((item) => !used.has(gridKey(item.column)));
  const selected =
    remaining.find((c) => gridKey(c.column) === candidate) ?? remaining[0];
  const issue = !work.title?.trim()
    ? "请填写分组标题"
    : gridProblem(definition, work);
  const changed = JSON.stringify(work) !== JSON.stringify(original);
  const dirty = changed || section.layout !== "table" || !reuse;
  const disabled = !!issue || !dirty;
  const preview: CardLayout = {
    ...sheet,
    responsive: undefined,
    canvas: undefined,
    columns: 1,
    sections: [work],
  };
  const trial = live ? visibleSections(definition, preview, live) : undefined;
  const parts = trial?.length ? trial : visibleSections(definition, preview);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function edit(
    mut: (g: NonNullable<CardSection["grid"]>, section: CardSection) => void,
  ) {
    const next = structuredClone(work);
    mut(next.grid!, next);
    set(next);
  }
  function switchTable(id: string) {
    if (id === source.id) return;
    const table = tables.find((t) => t.id === id)!;
    const custom = columns.some((c) => c.kind === "property");
    if (
      custom &&
      !window.confirm(
        "更换数值表会移除来自「" +
          source.name +
          "」的自定义数据列。保留其他列和标题，继续吗？",
      )
    )
      return;
    edit((g, s) => {
      if (s.title === source.name.slice(0, 100))
        s.title = table.name.slice(0, 100);
      s.items[0].source = id;
      g.columns = g.columns.filter((c) => c.kind !== "property");
    });
    pick("");
  }
  function move(i: number, to: number) {
    if (i === to || !columns[i] || !columns[to]) return;
    edit((g) => g.columns.splice(to, 0, g.columns.splice(i, 1)[0]));
  }
  function discard() {
    if (!changed || window.confirm("取消表格编辑？本次修改不会写入工程。"))
      finish();
  }
  function alias(i: number, name: string) {
    edit((g) => {
      if (i === -1) {
        if (name) g.nameLabel = name;
        else delete g.nameLabel;
      } else if (name) g.columns[i].label = name;
      else delete g.columns[i].label;
    });
  }
  function add(column: GridColumn) {
    if (columns.length >= maxGridColumns || used.has(gridKey(column))) return;
    edit((g) => g.columns.push({ ...column }));
    pick("");
  }
  return createPortal(
    <dialog
      ref={modal}
      aria-label="成卡数值表格"
      className="styleEditor cgEditor"
      onCancel={(e) => {
        e.preventDefault();
        discard();
      }}
    >
      <div className="csTop">
        <b>
          <Table2 />
          数值表格
        </b>
        <span className="space" />
        <button onClick={discard} aria-label="取消表格编辑">
          <X />
          <span>取消</span>
        </button>
        <button
          className="primary"
          onClick={() => finish(work)}
          disabled={disabled}
        >
          <Check />
          应用表格
        </button>
      </div>
      <div className="csLayout">
        <div className="csOptions">
          <label>
            数据来源
            <select
              aria-label="表格数据来源"
              value={source.id}
              onChange={(e) => switchTable(e.target.value)}
            >
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.rows.filter((r) => !r.archived).length} 行
                </option>
              ))}
            </select>
          </label>
          <label>
            分组标题
            <input
              aria-label="表格分组标题"
              maxLength={100}
              value={work.title ?? ""}
              onChange={(e) => edit((_, s) => (s.title = e.target.value))}
            />
          </label>
          <small>
            {reuse
              ? "保留原组的坐标、样式和显示条件。"
              : insert
                ? "新增独立的表格分组，自动跟随这张数值表的可用记录。"
                : "将新增独立表格，保留「" + title + "」中的原有内容。"}
          </small>
          <div className="cgHead">
            <b>
              列设置 · {columns.length + 1} / {maxGridColumns + 1}
            </b>
            <button
              onClick={() =>
                edit((g) => {
                  g.columns = defaultGrid().columns;
                  delete g.nameLabel;
                })
              }
            >
              <RotateCcw />
              重置列
            </button>
          </div>
          <small>
            可改列名，清空后跟随来源。名称固定在首列。用箭头或拖动调整其余列，最终值始终保留。
          </small>
          <div className="cgRows">
            <div className="cgRow">
              <span>名称</span>
              <input
                aria-label="名称列标题"
                value={grid.nameLabel ?? ""}
                placeholder="名称"
                maxLength={48}
                onChange={(e) => alias(-1, e.target.value)}
              />
              <small>首列</small>
            </div>
            {columns.map((column, i) => {
              const key = gridKey(column),
                base =
                  all.find((item) => gridKey(item.column) === key)?.title ??
                  "失效来源";
              return (
                <div
                  className="cgRow"
                  key={key}
                  onDragOver={(e) => {
                    if (dragged !== undefined) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragged !== undefined) move(dragged, i);
                    drag(undefined);
                  }}
                >
                  <span
                    draggable
                    title={base}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", key);
                      drag(i);
                    }}
                    onDragEnd={() => drag(undefined)}
                  >
                    <GripVertical />
                    {base}
                  </span>
                  <input
                    aria-label={base + "列标题"}
                    value={column.label ?? ""}
                    placeholder={base}
                    maxLength={48}
                    onChange={(e) => alias(i, e.target.value)}
                  />
                  <div>
                    <button
                      onClick={() => move(i, i - 1)}
                      disabled={!i}
                      aria-label={"上移列" + base}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      onClick={() => move(i, i + 1)}
                      disabled={i === columns.length - 1}
                      aria-label={"下移列" + base}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      aria-label={"移除列" + base}
                      title={column.kind === "total" ? "保留最终值" : "移除列"}
                      disabled={column.kind === "total"}
                      onClick={() => edit((g) => g.columns.splice(i, 1))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="cgAdd">
            <select
              aria-label="可添加的列"
              value={selected ? gridKey(selected.column) : ""}
              onChange={(e) => pick(e.target.value)}
              disabled={!selected || columns.length >= maxGridColumns}
            >
              {!remaining.length && <option value="">已添加全部列</option>}
              {[...new Set(remaining.map((v) => v.group))].map((group) => (
                <optgroup key={group} label={group}>
                  {remaining
                    .filter((v) => v.group === group)
                    .map((v) => (
                      <option key={gridKey(v.column)} value={gridKey(v.column)}>
                        {v.title}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <button
              onClick={() => selected && add(selected.column)}
              disabled={!selected || columns.length >= maxGridColumns}
            >
              <Plus />
              添加列
            </button>
          </div>
          {columns.length >= maxGridColumns && (
            <small>列已满。移除可选列后可以换一列。</small>
          )}
          <label>
            每页行数
            <select
              aria-label="每页行数"
              value={grid.pageSize}
              onChange={(e) =>
                edit((g) => (g.pageSize = Number(e.target.value)))
              }
            >
              {Array.from({ length: 46 }, (_, i) => (
                <option key={i} value={i + 5}>
                  {i + 5} 行
                </option>
              ))}
            </select>
          </label>
          <label className="cgSigned">
            <input
              type="checkbox"
              checked={work.items[0].kind === "table" && !!work.items[0].signed}
              onChange={(e) =>
                edit((_, s) => {
                  const entry = s.items[0];
                  if (entry.kind === "table") {
                    if (e.target.checked) entry.signed = true;
                    else delete entry.signed;
                  }
                })
              }
            />
            最终值为正数时显示加号
          </label>
          <small>
            修正汇总选项、骰点和条件加值。投入是实际增加的数值，花费按该点数池的计价和联合扣费计算。暂留或未启用的池显示为横线。
          </small>
          {issue && <p role="alert">{issue}</p>}
        </div>
        <div className="csPreview">
          <div className="csViewTabs">
            <button aria-pressed={!narrow} onClick={() => phone(false)}>
              适应宽度
            </button>
            <button aria-pressed={narrow} onClick={() => phone(true)}>
              手机试读
            </button>
          </div>
          <div className="csViewport">
            <div className="cgPreview" data-narrow={narrow}>
              <CharacterCard
                key={columns.map(gridKey).join("/") + "|" + source.id}
                sheet={preview}
                sections={parts}
                sources={
                  trial?.length && live
                    ? { def: definition, draft: live }
                    : undefined
                }
              />
            </div>
          </div>
          <div className="csSummary" role="status">
            {issue ??
              (live
                ? trial?.length
                  ? "试跑结果"
                  : "本次试跑隐藏，显示示例值"
                : "示例值") +
                " · " +
                (parts[0]?.values.length ?? 0) +
                " 行 · 窄屏自动按行展开"}
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
