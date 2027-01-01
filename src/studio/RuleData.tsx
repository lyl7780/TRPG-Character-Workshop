import { useRef, useState, useEffect, useMemo, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Check,
  Columns3,
  Database,
  Hash,
  List,
  PencilLine,
  ListPlus,
  Plus,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import {
  numericRows,
  chapterName,
  type Row,
  type Table,
  type Column,
} from "../data";
import {
  type Change,
  type Project,
  type Destination,
  uid,
  requireSpec,
} from "./project";
import { poolRules } from "../mechanics";
import { TablePermissions } from "./LayerAuthor";
import { RollBatch } from "./RollBatch";
import { LookupButton } from "./LookupEditor";
import { DeckButton } from "./DeckEditor";
import { referencesGridColumn } from "../cardGrid";
import { generatorColumnUsers } from "../generation";
import { deckFields } from "../deck";
import { lookupFields, readsColumn } from "../lookup";
import { groupedFields } from "../choiceGroups";
import {
  addRecord,
  canAdd,
  columnUses,
  newTable,
  readRows,
  rowUses,
  tableUses,
} from "./records";
import "./records.css";
import { rowKey, tableKey } from "./projectIndex";
import { BatchEdit } from "./BatchEdit";
import { rowMatches } from "./batchPlan";
import { writeCell } from "./tableCells";

type Props = { p: Project; change: Change };
type Navigation = {
  references: (key: string) => void;
  initial?: Destination;
  pageId: string;
  go: (to: Destination) => void;
};
type TableProps = Props & { table: Table };
type RecordProps = TableProps & {
  row: Row;
  references: Navigation["references"];
};
const types = {
  text: "文本",
  integer: "整数",
  boolean: "开关",
  reference: "关联记录",
};
const number = (value: string, min = 0, max = 10000) =>
  Math.min(max, Math.max(min, Math.round(Number(value) || 0)));
function ReadingSettings({ p, change, table }: TableProps) {
  const hidden = !!table.reader?.hidden;
  const section = table.reader?.section ?? "";
  const categories = [
    ...new Set(
      p.def.tables.collections
        ?.filter((t) => t.id !== table.id && !t.reader?.hidden)
        .map(chapterName),
    ),
  ];
  function update(section: string, hidden: boolean) {
    change((next) => {
      const t = get(next, table);
      if (!hidden && !section.trim()) delete t.reader;
      else {
        requireSpec(next.def, "0.2.28");
        t.reader = {
          ...(section.trim() ? { section } : {}),
          ...(hidden ? { hidden: true as const } : {}),
        };
      }
    });
  }
  return (
    <details className="readingSettings">
      <summary>
        资料目录 <small>{hidden ? "不列入规则资料" : chapterName(table)}</small>
      </summary>
      <div>
        <label className="studioCheck">
          <input
            type="checkbox"
            checked={!hidden}
            onChange={(e) => update(section, !e.target.checked)}
          />
          显示在规则资料中
        </label>
        <label>
          资料分组
          <input
            disabled={hidden}
            list="readSections"
            value={section}
            maxLength={40}
            placeholder={table.kind === "numbers" ? "数值表" : "资料表"}
            onChange={(e) => update(e.target.value, hidden)}
          />
          <datalist id="readSections">
            {categories.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
      </div>
      <small>
        同名分组会合并。留空时按表类型归类，试跑时可点「预览资料」核对。关闭后，本表及指向它的关联列不进入资料目录。车卡页面、计算和
        PDF 仍可使用这些数据。MOD 内保留原始数据。
      </small>
    </details>
  );
}
const get = (p: Project, t: Table) =>
  p.def.tables.collections!.find((x) => x.id === t.id)!;
function Dialog({
  title,
  children,
  close,
  className = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={"rollBatch dataDialog " + className}
      onClose={close}
    >
      <div className="row">
        <h2>{title}</h2>
        <span className="space" />
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function NewTable({
  p,
  change,
  done,
  close,
}: Props & { done: (id: string) => void; close: () => void }) {
  const [name, rename] = useState("");
  const [kind, choose] = useState<Table["kind"]>("records");
  const duplicate = p.def.tables.collections!.some(
    (t) => t.name.trim() === name.trim(),
  );
  return (
    <Dialog title="新建数据表" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || duplicate) return;
          const id = uid("table");
          change(({ def }) => {
            newTable(def, name, kind, id);
          });
          done(id);
        }}
      >
        <label>
          数据表名称
          <input
            autoFocus
            maxLength={100}
            placeholder="例如，旅途见闻"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {duplicate && <small role="alert">已有同名数据表。</small>}
        <div className="tableKinds">
          {(["records", "numbers"] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={kind === k}
              onClick={() => choose(k)}
            >
              {k === "records" ? <List /> : <Hash />}
              <b>{k === "records" ? "资料表" : "数值表"}</b>
              {kind === k && <Check />}
              <small>
                {k === "records"
                  ? "保存名称、说明和自定义列，可用作单选或多选的来源。"
                  : "每条记录带有基础值，支持分配点数、掷骰和计算。"}
              </small>
            </button>
          ))}
        </div>
        <div className="row">
          <span className="space" />
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!name.trim() || duplicate}>
            <Plus />
            创建数据表
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function PasteRows({
  table,
  p,
  change,
  done,
  close,
}: TableProps & { done: (id: string) => void; close: () => void }) {
  const [source, set] = useState("");
  const { rows, error } = useMemo(() => {
    try {
      return { rows: readRows(p.def, table, source), error: "" };
    } catch (e) {
      return { rows: [], error: (e as Error).message };
    }
  }, [table, p, source]);
  const headers = [
    "名称",
    ...(table.kind === "numbers" ? ["基础值"] : []),
    "说明",
    ...table.columns.map((c) => c.label),
  ];
  return (
    <Dialog title={"批量添加 · " + table.name} close={close}>
      <p>
        每行一条记录。可从电子表格复制多列，用制表符分隔，省略表头。只有名称必填。
      </p>
      <small>{headers.join("　/　")}</small>
      <label>
        粘贴记录
        <textarea
          rows={7}
          placeholder="每行一个名称，也可粘贴多列"
          value={source}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {error ? (
        <small role="alert">{error}</small>
      ) : (
        <small>将追加 {rows.length} 条记录，可一次撤销。</small>
      )}
      <div className="row">
        <span className="space" />
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={!rows.length}
          onClick={() => {
            change((next) => get(next, table).rows.push(...rows));
            done(rows[0].id);
          }}
        >
          确认添加
        </button>
      </div>
    </Dialog>
  );
}

function Columns({ table, p, change }: TableProps) {
  const [label, rename] = useState("");
  const [type, set] = useState<Column["type"]>("text");
  const [target, select] = useState("");
  const tables = p.def.tables.collections!;
  const related = tables.find((t) => t.id === target) ?? tables[0];
  const duplicate = table.columns.some((c) => c.label.trim() === label.trim());
  function edit(id: string, apply: (c: Column) => void) {
    change((next) => apply(get(next, table).columns.find((c) => c.id === id)!));
  }
  return (
    <div className="columnEditor">
      <p>
        名称和说明会出现在规则资料里。勾选展示的列可供玩家检索、对照和跳转，也可映射到
        PDF。隐藏列仍会随 MOD 发布，请勿填写私密内容。
      </p>
      {table.columns.map((c) => {
        const uses = columnUses(p.def, table, c);
        const grids = referencesGridColumn(p.def, table.id, c.id);
        const randomUsers = generatorColumnUsers(p.def, table.id, c.id);
        const grouped = groupedFields(p.def).filter(
          (f) => f.table === table.id && f.groupBy.column === c.id,
        );
        const lookups = lookupFields(p.def).filter(
          (f) => f.table === table.id && readsColumn(f.lookup, c.id),
        );
        const decks = deckFields(p.def).filter(
          (f) =>
            f.table === table.id &&
            (f.deck.includeColumn === c.id || f.deck.weightColumn === c.id),
        );
        return (
          <div className="columnRow" key={c.id} data-anchor={"column:" + c.id}>
            <label>
              列名
              <input
                value={c.label}
                maxLength={100}
                onChange={(e) =>
                  edit(c.id, (x) => {
                    x.label = e.target.value;
                  })
                }
              />
            </label>
            <small>
              {types[c.type]}
              {c.table
                ? " · " + tables.find((t) => t.id === c.table)?.name
                : ""}
            </small>
            <label className="studioCheck">
              <input
                type="checkbox"
                checked={c.shown !== false}
                disabled={!!uses.length || !!grids.length}
                onChange={(e) =>
                  edit(c.id, (x) => {
                    x.shown = e.target.checked;
                  })
                }
              />
              展示
            </label>
            <button
              aria-label={"删除列" + c.label}
              disabled={
                !!uses.length ||
                !!grids.length ||
                !!lookups.length ||
                !!grouped.length ||
                !!randomUsers.length ||
                !!decks.length
              }
              onClick={() => {
                if (
                  !window.confirm(
                    "删除「" + c.label + "」及本列所有内容？可撤销。",
                  )
                )
                  return;
                change((next) => {
                  const t = get(next, table);
                  t.columns = t.columns.filter((x) => x.id !== c.id);
                  if (t.extensions?.columns) {
                    t.extensions.columns = t.extensions.columns.filter(
                      (id) => id !== c.id,
                    );
                    if (!t.extensions.columns.length)
                      delete t.extensions.columns;
                    if (!Object.keys(t.extensions).length) delete t.extensions;
                  }
                  for (const r of t.rows) if (r.values) delete r.values[c.id];
                });
              }}
            >
              <Trash2 />
            </button>
            {!!uses.length && (
              <small>
                先解除 PDF 绑定 · {uses.map((b) => b.field).join("、")}
              </small>
            )}
            {!!grids.length && (
              <small>隐藏或删除前先从成卡表格移除 · {grids.join("、")}</small>
            )}
            {!!lookups.length && (
              <small>
                删除前先解除掷骰查表 · {lookups.map((f) => f.label).join("、")}
              </small>
            )}
            {!!randomUsers.length && (
              <small>删除前先解除随机填写 · {randomUsers.join("、")}</small>
            )}
            {!!decks.length && (
              <small>
                删除前先解除抽牌{c.type === "boolean" ? "筛选" : "权重"} ·{" "}
                {decks.map((f) => f.label).join("、")}
              </small>
            )}
            {!!grouped.length && (
              <small>
                删除前先解除联动与名额 ·{" "}
                {grouped.map((f) => f.label).join("、")}
              </small>
            )}
          </div>
        );
      })}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim() || duplicate || table.columns.length >= 24) return;
          change((next) =>
            get(next, table).columns.push({
              id: uid("column"),
              label: label.trim(),
              type,
              ...(type === "reference" ? { table: related.id } : {}),
            }),
          );
          rename("");
        }}
        className="columnAdd"
      >
        <label>
          新列名称
          <input
            maxLength={100}
            value={label}
            placeholder="填写列名称"
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <label>
          列类型
          <select
            value={type}
            onChange={(e) => set(e.target.value as Column["type"])}
          >
            {Object.entries(types).map(([k, name]) => (
              <option value={k} key={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {type === "reference" && (
          <label>
            关联表
            <select value={related.id} onChange={(e) => select(e.target.value)}>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="primary"
          disabled={!label.trim() || duplicate || table.columns.length >= 24}
        >
          <Plus />
          添加列
        </button>
      </form>
      {duplicate && <small role="alert">请更换重复的列名。</small>}
    </div>
  );
}

function RecordEditor({ table, row, p, change, references }: RecordProps) {
  const uses = rowUses(p.def, table, row);
  const position = table.rows.indexOf(row);
  function edit(fn: (row: Row) => void) {
    change((next) => fn(get(next, table).rows[position]));
  }
  function move(delta: number) {
    change((next) => {
      const rows = get(next, table).rows;
      rows.splice(position + delta, 0, ...rows.splice(position, 1));
    });
  }
  function cell(c: Column) {
    const value = row.values?.[c.id];
    function set(next: string | number | boolean) {
      edit((r) => writeCell(r, c, next));
    }
    if (c.type === "reference") {
      const t = p.def.tables.collections!.find((t) => t.id === c.table);
      return (
        <select
          value={String(value ?? "")}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">不关联</option>
          {t?.rows
            .filter((r) => !r.archived || r.id === value)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
        </select>
      );
    }
    if (c.type === "boolean")
      return (
        <select
          value={String(value ?? "")}
          onChange={(e) =>
            set(e.target.value === "" ? "" : e.target.value === "true")
          }
        >
          <option value="">未设置</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      );
    if (c.type === "integer")
      return (
        <input
          type="number"
          min={-1000000}
          max={1000000}
          value={String(value ?? "")}
          onChange={(e) =>
            set(
              e.target.value === ""
                ? ""
                : number(e.target.value, -1000000, 1000000),
            )
          }
        />
      );
    return (
      <input
        maxLength={2000}
        value={String(value ?? "")}
        onChange={(e) => set(e.target.value)}
      />
    );
  }
  return (
    <div className="recordEditor">
      <div className="row">
        <b>记录详情</b>
        <small>#{position + 1}</small>
        <span className="space" />
        <button
          className="referenceAction"
          aria-label="查看记录引用"
          title="查看记录引用"
          onClick={() => references(rowKey(table.id, row.id))}
        >
          <Waypoints />
          <span>查看引用</span>
        </button>
        <button
          aria-label="上移记录"
          disabled={!position}
          onClick={() => move(-1)}
        >
          <ArrowUp />
        </button>
        <button
          aria-label="下移记录"
          disabled={position === table.rows.length - 1}
          onClick={() => move(1)}
        >
          <ArrowDown />
        </button>
      </div>
      <div className={table.kind === "numbers" ? "formPair" : undefined}>
        <label>
          记录名称
          <input
            value={row.name}
            maxLength={500}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) =>
              edit((r) => {
                r.name = e.target.value;
              })
            }
          />
        </label>
        {table.kind === "numbers" && (
          <label>
            基础值
            <input
              type="number"
              min={0}
              max={10000}
              value={row.base}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) =>
                edit((r) => {
                  r.base = number(e.target.value);
                })
              }
            />
          </label>
        )}
      </div>
      <label>
        记录说明
        <textarea
          rows={3}
          maxLength={2000}
          value={row.description}
          onChange={(e) =>
            edit((r) => {
              r.description = e.target.value;
            })
          }
        />
      </label>
      <div className="recordCells">
        {table.columns.map((c) => (
          <label key={c.id}>
            {c.label}
            {cell(c)}
          </label>
        ))}
      </div>
      {uses.length > 0 && (
        <small>
          先解除 {uses.length} 处引用后可归档或删除 · {uses.join("、")}
        </small>
      )}
      <div className="row recordButtons">
        <small>{row.id}</small>
        <span className="space" />
        <button
          disabled={
            row.archived
              ? table.kind === "numbers" && numericRows(p.def).length >= 500
              : !!uses.length
          }
          onClick={() =>
            edit((r) => {
              if (r.archived) delete r.archived;
              else r.archived = true;
            })
          }
        >
          {row.archived ? <ArchiveRestore /> : <Archive />}
          {row.archived ? "恢复记录" : "归档记录"}
        </button>
        <button
          aria-label="删除记录"
          title="删除记录"
          disabled={!!uses.length}
          onClick={() => {
            if (
              window.confirm(
                "删除记录「" + row.name + "」？如需暂时停用可选择归档。",
              )
            )
              change((next) => get(next, table).rows.splice(position, 1));
          }}
        >
          <Trash2 />
        </button>
      </div>
    </div>
  );
}

function TableEditor({
  p,
  table,
  change,
  references,
  initial,
  go,
  pageId,
}: TableProps & Navigation) {
  const [id, choose] = useState(initial?.row ?? "");
  const [tab, switchTab] = useState<"records" | "columns" | "archived">(
    initial?.column
      ? "columns"
      : table.rows.some((r) => r.id === initial?.row && r.archived)
        ? "archived"
        : "records",
  );
  const [query, search] = useState("");
  const [editing, pin] = useState("");
  const [paste, open] = useState(false);
  const [revise, showBatch] = useState(false);
  const uses = tableUses(p.def, table);
  const archived = table.rows.filter((r) => r.archived).length;
  const rows = table.rows.filter(
    (r) =>
      !!r.archived === (tab === "archived") &&
      (r.id === editing || rowMatches(p.def, table, r, query)),
  );
  const row =
    rows.find((r) => r.id === editing) ??
    rows.find((r) => r.id === id) ??
    rows[0];
  function done(id: string) {
    choose(id);
    pin("");
    search("");
    switchTab("records");
    open(false);
    showBatch(false);
  }
  const allowed = canAdd(p.def, table);
  const ids = new Set(table.rows.map((r) => r.id));
  const boundPools = poolRules(p.def.rules).filter(
    (pool) =>
      pool.table === table.id || pool.targets?.some((t) => ids.has(t.skill)),
  );
  const blockers =
    uses.length || table.rows.some((r) => rowUses(p.def, table, r).length);
  return (
    <div
      className="dataBody"
      data-current-table={table.id}
      data-current-row={tab === "columns" ? undefined : row?.id}
    >
      <div className="tableTitle">
        <label>
          数据表名称
          <input
            value={table.name}
            maxLength={100}
            onChange={(e) =>
              change((next) => {
                get(next, table).name = e.target.value;
              })
            }
          />
        </label>
        <small>{table.kind === "numbers" ? "数值表" : "资料表"}</small>
        <span className="space" />
        <LookupButton
          p={p}
          change={change}
          table={table}
          pageId={pageId}
          go={go}
        />
        <DeckButton
          p={p}
          change={change}
          table={table}
          pageId={pageId}
          go={go}
        />
        {table.kind === "numbers" && (
          <RollBatch
            p={p}
            change={change}
            table={table}
            pageId={pageId}
            go={go}
          />
        )}
        <button
          disabled={!!blockers}
          title={blockers ? "存在关联，请先解除引用" : "删除表"}
          aria-label="删除数据表"
          onClick={() => {
            if (
              window.confirm(
                "删除数据表「" +
                  table.name +
                  "」及其中的 " +
                  table.rows.length +
                  " 条记录？可撤销。",
              )
            )
              change(({ def }) => {
                def.tables.collections = def.tables.collections!.filter(
                  (t) => t.id !== table.id,
                );
              });
          }}
        >
          <Trash2 />
        </button>
      </div>
      {table.kind === "numbers" && (
        <div className="tableAllocation">
          <label className="studioCheck">
            <input
              type="checkbox"
              checked={!table.noAllocation}
              disabled={!!boundPools.length && !table.noAllocation}
              onChange={(e) => {
                const checked = e.target.checked;
                change((next) => {
                  const t = get(next, table);
                  if (checked) delete t.noAllocation;
                  else {
                    requireSpec(next.def, "0.2.6");
                    t.noAllocation = true;
                  }
                });
              }}
            />
            允许点数分配
          </label>
          <small>
            {table.noAllocation
              ? "玩家不能给本表加点，仍可用作计算、掷骰和 PDF 来源。"
              : boundPools.length
                ? "关闭前先解除点数池绑定 · " +
                  boundPools.map((x) => x.label).join("、")
                : "包含全部数值项的点数池会自动纳入本表。"}
          </small>
        </div>
      )}
      <ReadingSettings
        key={"read-" + table.id}
        table={table}
        change={change}
        p={p}
      />
      <TablePermissions key={table.id} table={table} change={change} />
      <small className="dataUsage">
        <button
          className="referenceAction"
          aria-label="查看整表引用"
          onClick={() => references(tableKey(table.id))}
        >
          <Waypoints />
          整表引用
        </button>
        {uses.length
          ? "用于 " + uses.join("、")
          : table.kind === "numbers"
            ? "数值项可用于掷骰、加值和选择。"
            : "在页面布局中添加“选项列表”，选择本表作为来源。"}
      </small>
      <div className="row tableTools">
        <div className="panelTabs">
          <button
            aria-pressed={tab === "records"}
            onClick={() => {
              switchTab("records");
              search("");
            }}
          >
            <List />
            记录 {table.rows.length - archived}
          </button>
          <button
            aria-pressed={tab === "columns"}
            onClick={() => switchTab("columns")}
          >
            <Columns3 />
            自定义列 {table.columns.length}
          </button>
          <button
            aria-pressed={tab === "archived"}
            onClick={() => {
              switchTab("archived");
              search("");
            }}
          >
            <Archive />
            归档 {archived}
          </button>
        </div>
        <span className="space" />
        <button
          disabled={table.rows.length === archived}
          onClick={() => showBatch(true)}
        >
          <PencilLine />
          批量修改
        </button>
        <button disabled={!allowed} onClick={() => open(true)}>
          <ListPlus />
          批量添加
        </button>
        <button
          className="primary"
          disabled={!allowed}
          onClick={() => {
            let key = "";
            change((next) => {
              key = addRecord(get(next, table), "").id;
            });
            done(key);
          }}
        >
          <Plus />
          添加记录
        </button>
      </div>
      {revise && (
        <Dialog
          title={"批量修改 · " + table.name}
          close={() => showBatch(false)}
          className="batchEdit"
        >
          <BatchEdit
            p={p}
            table={table}
            change={change}
            done={done}
            filter={tab === "records" ? query : ""}
            close={() => showBatch(false)}
          />
        </Dialog>
      )}
      {paste && (
        <PasteRows
          p={p}
          change={change}
          table={table}
          done={done}
          close={() => open(false)}
        />
      )}
      {tab === "columns" ? (
        <Columns p={p} change={change} table={table} />
      ) : (
        <div className="dataGrid">
          <div className="recordSidebar">
            <input
              type="search"
              value={query}
              placeholder="搜索记录"
              aria-label="搜索记录"
              onChange={(e) => {
                pin("");
                search(e.target.value);
              }}
            />
            <div className="recordList">
              {rows.map((r) => (
                <button
                  key={r.id}
                  aria-pressed={row?.id === r.id}
                  title={r.name}
                  onClick={() => {
                    pin("");
                    choose(r.id);
                  }}
                >
                  <span>{r.name || "未命名记录"}</span>
                  {table.kind === "numbers" && <small>{r.base}</small>}
                </button>
              ))}
              {!rows.length && (
                <small>{query ? "没有匹配的记录" : "暂无记录"}</small>
              )}
            </div>
          </div>
          {row ? (
            <RecordEditor
              key={row.id}
              references={references}
              p={p}
              table={table}
              row={row}
              change={(apply) => {
                pin(row.id);
                choose(row.id);
                change(apply);
              }}
            />
          ) : (
            <div className="recordEmpty">
              {tab === "archived"
                ? "归档后，玩家将无法再选择这些记录。"
                : query
                  ? "请更换关键词。"
                  : "添加一条记录，或从电子表格批量粘贴。"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Data({
  p,
  change,
  initial,
  go,
  pageId,
  references,
}: Props & Navigation) {
  const [id, choose] = useState(initial?.table ?? "");
  const [adding, open] = useState(false);
  const tables = p.def.tables.collections!;
  const table = tables.find((t) => t.id === id) ?? tables[0];
  return (
    <div className="dataDesk">
      <div className="row">
        <h2>规则数据</h2>
        <span className="space" />
        <button
          className={tables.length ? "" : "primary"}
          disabled={tables.length >= 120}
          onClick={() => open(true)}
        >
          <Plus />
          新建数据表
        </button>
      </div>
      {adding && (
        <NewTable
          p={p}
          change={change}
          close={() => open(false)}
          done={(id) => {
            choose(id);
            open(false);
          }}
        />
      )}
      {table ? (
        <div className="dataLayout">
          <div className="tableRail">
            <small>数据表 · {tables.length}</small>
            {tables.map((t) => (
              <button
                key={t.id}
                aria-pressed={t.id === table.id}
                title={t.name}
                onClick={() => choose(t.id)}
              >
                {t.kind === "numbers" ? <Hash /> : <List />}
                <span>{t.name || "未命名表"}</span>
                <small>{t.rows.filter((r) => !r.archived).length}</small>
              </button>
            ))}
          </div>
          <TableEditor
            p={p}
            references={references}
            table={table}
            key={table.id}
            change={change}
            pageId={pageId}
            go={go}
            initial={initial?.table === table.id ? initial : undefined}
          />
        </div>
      ) : (
        <div className="dataEmpty">
          <Database />
          <h3>建立第一张数据表</h3>
          <p>按你的规则划分资料，在一处维护记录，供不同页面重复使用。</p>
          <small>
            资料表可以放选项和说明。需要分配点数或计算加值时，选择数值表。
          </small>
        </div>
      )}
    </div>
  );
}
