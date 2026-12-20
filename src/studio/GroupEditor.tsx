import { useEffect, useRef, useState } from "react";
import { ListFilter, X } from "lucide-react";
import {
  groupCatalog,
  groupProblem,
  wouldCycle,
  type GroupRule,
} from "../choiceGroups";
import { minimumPicks, selection, type Table, type Selection } from "../data";
import { requireSpec, uid, type Project, type Change } from "./project";
import { GroupRows } from "./GroupRows";
import { exclusiveProblem } from "../exclusions";
import { prerequisiteProblem } from "../prerequisiteChecks";
import { thresholdProblem } from "../thresholdChecks";
import "./groupEditor.css";

type Props = { p: Project; change: Change; field: Selection; table: Table };

export function GroupButton(props: Props) {
  const [open, show] = useState(false);
  const { field, table, change, p } = props;
  const rule = field.groupBy;
  const catalog = rule && groupCatalog(p.def, field, rule);
  return (
    <>
      <button className="batchAdd" onClick={() => show(true)}>
        <ListFilter size={17} /> {rule ? "编辑联动与名额" : "联动与名额"}
      </button>
      {rule && (
        <button
          onClick={() =>
            change(({ def }) => {
              delete selection(def, field.id)!.groupBy;
            })
          }
        >
          解除联动与名额
        </button>
      )}
      {catalog && rule && (
        <small>
          按「{catalog.column?.label ?? "关联列已失效"}」分组
          {catalog.source
            ? " · 跟随「" + catalog.source.label + "」"
            : " · 展示全部分类"}
          {rule.limits
            ? " · " + rule.limits.length + " 类单独设置名额"
            : (rule.min ? " · 每类至少 " + rule.min + " 项" : "") +
              (rule.max ? " · 每类最多 " + rule.max + " 项" : "")}
          。解除后「
          {table.name}」的关联列与记录会保留。
        </small>
      )}
      {open && <GroupEditor {...props} close={() => show(false)} />}
    </>
  );
}

function GroupEditor({
  p,
  change,
  field,
  table,
  close,
}: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const def = p.def,
    tables = def.tables.collections!;
  const prior = field.groupBy,
    total = field.maxSelections ?? 1;
  const columns = table.columns.filter((c) => c.type === "reference");
  const targets = tables.filter((t) => t.rows.some((r) => !r.archived));
  const [newColumn] = useState(() => uid("column"));
  const possible = def.model.fields.filter(
    (f): f is Selection =>
      f.type === "choice" && !!f.table && !wouldCycle(def, field.id, f.id),
  );
  const suggested =
    targets.find(
      (t) => t.id !== table.id && possible.some((f) => f.table === t.id),
    ) ??
    targets.find((t) => t.id !== table.id) ??
    targets[0];
  const first = columns.find((c) => c.id === prior?.column) ?? columns[0];
  const [key, setKey] = useState(
    first
      ? "col:" + first.id
      : suggested && table.columns.length < 24
        ? "table:" + suggested.id
        : "",
  );
  const column = columns.find((c) => "col:" + c.id === key);
  const target = tables.find((t) =>
    column ? t.id === column.table : "table:" + t.id === key,
  );
  const sources = possible.filter((f) => f.table === target?.id);
  const [title, name] = useState("");
  const defaultTitle = target?.name ?? "所属分类";
  const [source, link] = useState<string | undefined>(
    prior ? (prior.source ?? "") : undefined,
  );
  const origin = source ?? sources[0]?.id ?? "";
  const [min, least] = useState(String(prior?.min ?? 0));
  const [max, most] = useState(String(prior?.max ?? total));
  const [updates, set] = useState(new Map<string, string>());
  const [limits, updateLimits] = useState(
    () =>
      prior?.limits?.map((v) => ({
        category: v.category,
        min: String(v.min),
        max: String(v.max),
      })) ?? [],
  );
  const rule: GroupRule = {
    column: column?.id ?? newColumn,
    ...(origin ? { source: origin } : {}),
    ...(Number(min) > 0 ? { min: Number(min) } : {}),
    ...(Number(max) !== total ? { max: Number(max) } : {}),
    ...(limits.length
      ? {
          limits: limits.map((v) => ({
            category: v.category,
            min: v.min === "" ? -1 : Number(v.min),
            max: Number(v.max),
          })),
        }
      : {}),
  };
  const next = structuredClone(table);
  const label = title.trim() || defaultTitle;
  if (!column && target)
    next.columns.push({
      id: newColumn,
      label,
      type: "reference",
      table: target.id,
    });
  for (const row of next.rows) {
    if (!updates.has(row.id)) continue;
    const value = updates.get(row.id);
    if (value) (row.values ??= {})[rule.column] = value;
    else if (row.values) delete row.values[rule.column];
  }
  const preview = {
    ...def,
    tables: {
      ...def.tables,
      collections: tables.map((t) => (t.id === table.id ? next : t)),
    },
  };
  const { groups, rows, unassigned } = groupCatalog(preview, field, rule);
  const error = !target
    ? "请在规则数据中准备一张有记录的分类表或已有的关联列。"
    : !column &&
        (table.columns.length >= 24 ||
          table.columns.some((c) => c.label.trim() === label))
      ? "请填写不重复的关联列名，并确认本表有空余列。"
      : !rows.length
        ? "请先为当前选项表添加记录。"
        : !min ||
            !max ||
            !Number.isInteger(Number(min)) ||
            !Number.isInteger(Number(max)) ||
            Number(min) < 0 ||
            Number(max) < 1 ||
            Number(max) > total
          ? "每类最少为 0 或正整数，每类最多为 1 至 " + total + " 的整数。"
          : groupProblem(preview, { ...field, groupBy: rule }) ||
            exclusiveProblem(preview, { ...field, groupBy: rule }) ||
            prerequisiteProblem(preview, { ...field, groupBy: rule }) ||
            thresholdProblem(preview, { ...field, groupBy: rule });
  const onApply = () => {
    if (error) return;
    change(({ def: d }) => {
      const items = d.tables.collections!;
      items[items.findIndex((t) => t.id === table.id)] = next;
      selection(d, field.id)!.groupBy = rule;
      requireSpec(d, "0.2.11");
    });
    close();
  };
  const reused =
    def.model.fields.filter((f) => f.type === "choice" && f.table === table.id)
      .length > 1;
  return (
    <dialog
      ref={ref}
      className="rollBatch rollSet groupEditor"
      onClose={close}
      aria-labelledby="groupTitle"
    >
      <header className="row">
        <ListFilter />
        <h2 id="groupTitle">联动与名额</h2>
        <span className="space" />
        <button aria-label="关闭联动设置" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="groupHeading">
          <b>{field.label}</b>
          <small>
            {table.name} · {rows.length} 条记录 · 总共选{" "}
            {minimumPicks(field) === total
              ? total
              : minimumPicks(field) + " 至 " + total}{" "}
            项
          </small>
        </div>
        <div className="formPair">
          <label>
            分类依据
            <select
              value={key}
              onChange={(e) => {
                if (
                  (updates.size || limits.length) &&
                  !window.confirm(
                    "切换分类依据会清空本窗口的归类修改和单独名额。已保存的数据表不会被删除。继续吗？",
                  )
                )
                  return;
                setKey(e.target.value);
                updateLimits([]);
                link(undefined);
                name("");
                set(new Map());
              }}
            >
              {!key && <option value="">请选择关联列</option>}
              {!!columns.length && (
                <optgroup label="使用已有的关联列">
                  {columns.map((c) => (
                    <option key={c.id} value={"col:" + c.id}>
                      {c.label} · {tables.find((t) => t.id === c.table)?.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {table.columns.length < 24 && (
                <optgroup label="在当前表新建关联列">
                  {targets.map((t) => (
                    <option key={t.id} value={"table:" + t.id}>
                      新建关联列 · {t.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            联动来源
            <select value={origin} onChange={(e) => link(e.target.value)}>
              <option value="">展示全部分类</option>
              {origin && !sources.some((f) => f.id === origin) && (
                <option value={origin}>来源失效，请重新选择</option>
              )}
              {sources.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!column && target && (
          <label>
            新关联列名
            <input
              placeholder={defaultTitle}
              value={title}
              maxLength={100}
              onChange={(e) => name(e.target.value)}
            />
          </label>
        )}
        <small className="groupHelp">
          {origin
            ? "玩家先选来源，再从对应分类里选择。请把来源放在同页或更早的页面。"
            : sources.length
              ? "列出有记录的所有分类，也可选择上一步的选项列表来筛选。"
              : "如需联动，请先添加一个选项列表，使用分类表「" +
                (target?.name ?? "未选择") +
                "」作为来源数据表。"}
        </small>
        {total > 1 && (
          <div className="formPair">
            <label>
              每类最少
              <input
                type="number"
                disabled={!field.required}
                min={0}
                max={total}
                value={min}
                onChange={(e) => least(e.target.value)}
              />
            </label>
            <label>
              每类最多
              <input
                type="number"
                min={1}
                max={total}
                value={max}
                onChange={(e) => most(e.target.value)}
              />
            </label>
          </div>
        )}
        {!field.required && total > 1 && (
          <small>选填列表不设每类下限。需要下限时，请先设为必填。</small>
        )}
        {target && total > 1 && (
          <div className="quotaExceptions">
            <label>
              单独设置分类名额
              <select
                value=""
                onChange={(e) =>
                  updateLimits([
                    ...limits,
                    { category: e.target.value, min, max },
                  ])
                }
              >
                <option value="" disabled>
                  选择分类，覆盖上方的统一名额
                </option>
                {groups.map((g) => (
                  <option
                    key={g.id}
                    value={g.id}
                    disabled={limits.some((v) => v.category === g.id)}
                  >
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            {limits.map((item, i) => {
              const group = groups.find((g) => g.id === item.category);
              const name = group?.name ?? "已失效的分类";
              return (
                <div className="categoryLimit" key={item.category}>
                  <b>{name}</b>
                  {(["min", "max"] as const).map((k) => (
                    <label key={k}>
                      {k === "min" ? "最少" : "最多"}
                      <input
                        aria-label={name + (k === "min" ? "最少" : "最多")}
                        type="number"
                        min={k === "min" ? 0 : 1}
                        max={total}
                        value={item[k]}
                        disabled={k === "min" && !field.required}
                        onChange={(e) =>
                          updateLimits(
                            limits.map((v, j) =>
                              i === j ? { ...v, [k]: e.target.value } : v,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <button
                    aria-label={"移除" + name + "单独名额"}
                    title="恢复该分类的统一名额"
                    onClick={() =>
                      updateLimits(limits.filter((_, j) => i !== j))
                    }
                  >
                    <X size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {target && (
          <div className="categoryOverview">
            <b>可选记录 · {groups.length} 类</b>
            <div>
              {groups.map((g) => (
                <span
                  key={g.id}
                  className={g.rows.length < g.min ? "underQuota" : ""}
                >
                  {g.name} · {g.rows.length} 项
                </span>
              ))}
              {!!unassigned.length && (
                <span className="underQuota">
                  待归类 · {unassigned.length} 项
                </span>
              )}
            </div>
          </div>
        )}
        {target && (
          <GroupRows
            key={key}
            rows={rows}
            target={target}
            column={rule.column}
            updates={updates}
            set={set}
          />
        )}
        {reused && (
          <small className="groupHelp">
            多个选项列表共用「{table.name}
            」。归类修改会同步到表中，名额仅用于当前列表。
          </small>
        )}
      </div>
      <footer>
        <div className="groupFooter">
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            <small>将同步保存关联列和名额，可一次撤销。</small>
          )}
          <div className="row">
            <button onClick={close}>取消</button>
            <button className="primary" disabled={!!error} onClick={onApply}>
              应用设置
            </button>
          </div>
        </div>
      </footer>
    </dialog>
  );
}
