import { useMemo, useState, useRef, useEffect } from "react";
import { possibleTotals } from "../dice";
import { Dices, ArrowRight, X, TableProperties } from "lucide-react";
import { type Table, type Selection } from "../data";
import { fieldRoom, type Lookup } from "../contracts";
import { lookupPlan, lookupFields } from "../lookup";
import { rollRules } from "../mechanics";
import {
  type Change,
  type Destination,
  type Project,
  title,
  uid,
} from "./project";
import {
  distribute,
  installLookup,
  withKeys,
  type RangeInputs,
} from "./lookup";
import { rollRange } from "./rollSet";
import {
  results,
  compareFaces,
  comparisonLabel,
  pairSides,
  type PairLookup,
} from "../dicePair";
import "./rollSet.css";
import "./lookup.css";

type Props = {
  p: Project;
  change: Change;
  table: Table;
  field?: Selection;
  pageId?: string;
  go?: (d: Destination) => void;
};
export function LookupButton(props: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <button className="batchAdd" onClick={() => show(true)}>
        <TableProperties size={17} />
        {props.field?.lookup ? "编辑查表" : "掷骰查表"}
      </button>
      {open && <LookupEditor {...props} close={() => show(false)} />}
    </>
  );
}
function LookupEditor({
  p,
  change,
  table,
  field,
  pageId,
  go,
  close,
}: Props & { close: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  const d = p.def;
  const prior = field?.lookup;
  const rows = table.rows.filter((row) => !row.archived);
  const columns = table.columns.filter((c) => c.type === "integer");
  const [mode, setMode] = useState<Lookup["mode"]>(prior?.mode ?? "order");
  const [source, setSource] = useState(prior?.roll ?? "");
  const [mapping, map] = useState<Pick<PairLookup, "first" | "tie" | "second">>(
    () =>
      prior?.mode === "compare"
        ? { first: prior.first, tie: prior.tie, second: prior.second }
        : {
            first: rows[0]?.id ?? "",
            tie: rows[1]?.id ?? "",
            second: rows[2]?.id ?? "",
          },
  );
  const [testPair, setTestPair] = useState(["", ""]);
  const [start, setStart] = useState(
    prior?.mode === "exact"
      ? prior.column
      : prior?.mode === "range"
        ? prior.from
        : (columns[0]?.id ?? ""),
  );
  const [end, setEnd] = useState(
    prior?.mode === "range" ? prior.to : (columns[1]?.id ?? ""),
  );
  const [fresh, setFresh] = useState(!columns.length);
  const [keys] = useState(() => [uid("column"), uid("column")]);
  const [ranges, setRanges] = useState<RangeInputs>();
  const [formula, setFormula] = useState("1d" + Math.max(2, rows.length));
  const [rerolls, allow] = useState(1);
  const [highest, keep] = useState(false);
  const [name, rename] = useState((field?.label || table.name).slice(0, 100));
  const [test, tryTotal] = useState("");
  const destinations = d.flows.nodes.filter(
    (n) => n.type === "page" || n.type === "notice",
  );
  const initial =
    d.pages.find((pg) => pg.id === pageId) ??
    d.pages.find(
      (pg) =>
        field &&
        pg.components.some((c) => c.type === "choice" && c.bind === field.id),
    ) ??
    d.pages[0];
  const [page, setPage] = useState(initial?.id ?? "");
  const [after, setAfter] = useState(
    destinations.find((n) => n.type === "page" && n.page === initial?.id)?.id ??
      destinations[0]?.id ??
      "",
  );
  const dest = d.pages.find((pg) => pg.id === page);
  const rolls = rollRules(d.rules);
  const rule = rolls.find((r) => r.target === source);
  const pairs = rolls.filter((r) => r.pair);
  const sides = rule?.pair && pairSides(rule.expression);
  const faces = testPair.map((n) => (n === "" ? 1 : Number(n)));
  const pairOk =
    !!sides && faces.every((n) => Number.isInteger(n) && n >= 1 && n <= sides);
  const sourceField = d.model.fields.find((f) => f.id === source);
  const expr = source ? (rule?.expression ?? "") : formula.trim();
  const { min, max, error: formulaError } = rollRange(expr);
  const totals = useMemo(
    () =>
      formulaError || !(mode === "exact" || test !== "")
        ? undefined
        : possibleTotals(expr),
    [expr, formulaError, mode, test !== ""],
  );
  const data =
    ranges ??
    distribute(table, min, max, mode === "exact" ? totals : undefined);
  const needs = mode === "range" ? 2 : mode === "exact" ? 1 : 0;
  const create = needs > 0 && (fresh || needs > columns.length);
  const makeName = (caption: string) => {
    let label = caption;
    let i = 2;
    while (table.columns.some((c) => c.label === label))
      label = caption + " " + i++;
    return label;
  };
  const added = create
    ? (mode === "range" ? ["起点", "终点"] : ["点数"]).map((label, i) => ({
        id: keys[i],
        label: makeName(label),
      }))
    : [];
  const sample = withKeys(table, added, data);
  const link: Lookup =
    mode === "compare"
      ? { mode, roll: source, ...mapping }
      : mode === "order"
        ? { roll: source, mode }
        : mode === "range"
          ? {
              roll: source,
              mode,
              from: create ? keys[0] : start,
              to: create ? keys[1] : end,
            }
          : { roll: source, mode, column: create ? keys[0] : start };
  const plan = lookupPlan(sample, link, expr, rule?.pair);
  const value = test === "" ? min : Number(test);
  const possible = test === "" || !!totals?.includes(value);
  const found =
    possible && !plan.error
      ? plan.spans.find((s) => s.min <= value && s.max >= value)
      : undefined;
  const room = Math.min(
    fieldRoom(d, "choice"),
    120 - (dest?.components.length ?? 0),
  );
  const count = Number(!field) + Number(!source);
  const used = lookupFields(d).filter((f) => f.table === table.id);
  let error = formulaError || plan.error;
  if (!rows.length) error = "请先在表里添加可用记录。";
  else if (source && !rule) error = "原骰点来源已失效，请重新选择。";
  else if (!name.trim()) error = "请填写结果名称。";
  else if (table.columns.length + added.length > 24)
    error = "本表列数不足，请先腾出空间或使用已有列。";
  else if (room < count)
    error = "可用字段或页面位置不足，需要 " + count + " 个空位。";
  else if (!dest && d.flows.nodes.length >= 120)
    error = "节点已达上限，请选择已有页面。";
  else if (source && sourceField && !sourceField.required && field?.required)
    error = "结果为必填，请选择必填骰点或先将结果设为选填。";
  function put(id: string, i: number, v: string) {
    const pair: [string, string] = [...data[id]];
    pair[i] = v;
    setRanges({ ...data, [id]: pair });
  }
  function apply() {
    if (error) return;
    let to: Destination;
    change((draft) => {
      to = installLookup(draft, {
        page,
        after,
        name: name.trim(),
        field: field?.id,
        table: sample,
        link,
        formula: expr,
        rerolls,
        highest,
      });
    });
    close();
    if (go) go(to!);
  }
  const col = (caption: string, id: string, select: (v: string) => void) => (
    <label>
      {caption}
      <select value={id} onChange={(e) => select(e.target.value)}>
        <option value="">选择整数列</option>
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <dialog
      className="rollBatch rollSet lookupEditor"
      ref={dlg}
      onClose={close}
      aria-labelledby="lookupTitle"
    >
      <header className="row">
        <Dices />
        <h2 id="lookupTitle">掷骰查表</h2>
        <span className="space" />
        <button aria-label="关闭查表" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="lookupTableName">
          <b>{table.name}</b>
          <small>{rows.length} 条记录</small>
        </div>
        {(field?.maxSelections ?? 1) > 1 && (
          <small>
            应用后「{field?.label}
            」会从多选改为自动取一条记录，原表保留。可撤销此修改。
          </small>
        )}
        {!field && !!used.length && (
          <div className="lookupLinks">
            <small>已有查表</small>
            {used.map((f) => {
              const pg = d.pages.find((g) =>
                g.components.some(
                  (c) => c.type === "choice" && c.bind === f.id,
                ),
              );
              return (
                <button
                  key={f.id}
                  disabled={!pg}
                  onClick={() => {
                    close();
                    go?.({
                      panel: "页面布局",
                      page: pg?.id,
                      anchor: "field:" + f.id,
                    });
                  }}
                >
                  {f.label}
                  <ArrowRight size={15} />
                </button>
              );
            })}
          </div>
        )}
        {!field && (
          <div className="lookupColumns">
            <label>
              结果名称
              <input
                value={name}
                maxLength={100}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <label>
              放置页面
              <select value={page} onChange={(e) => setPage(e.target.value)}>
                {d.pages.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    {pg.title}
                  </option>
                ))}
                <option value="">＋ 新建查表页</option>
              </select>
            </label>
          </div>
        )}
        {!page && destinations.length > 0 && (
          <label>
            插入位置
            <select value={after} onChange={(e) => setAfter(e.target.value)}>
              {destinations.map((n) => (
                <option key={n.id} value={n.id}>
                  在「{title(d, n)}」之后
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="lookupColumns">
          <label>
            骰点来源
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                tryTotal("");
                setTestPair(["", ""]);
              }}
            >
              {mode !== "compare" ? (
                <option value="">＋ 新建骰点</option>
              ) : (
                !rule?.pair && (
                  <option value={source} disabled>
                    选择标签双骰
                  </option>
                )
              )}
              {(mode === "compare" ? pairs : rolls).map((r) => (
                <option key={r.target} value={r.target}>
                  {d.model.fields.find((f) => f.id === r.target)?.label ??
                    r.target}{" "}
                  · {r.expression}
                </option>
              ))}
            </select>
          </label>
          <label>
            匹配方式
            <select
              value={mode}
              onChange={(e) => {
                const next = e.target.value as Lookup["mode"];
                setMode(next);
                if (next === "compare" && !rule?.pair)
                  setSource(pairs[0]?.target ?? "");
                tryTotal("");
                setTestPair(["", ""]);
              }}
            >
              <option value="order">按记录顺序</option>
              <option value="exact">按整数精确匹配</option>
              <option value="range">按整数区间匹配</option>
              {(!!pairs.length || mode === "compare") && (
                <option value="compare">按双骰比较结果</option>
              )}
            </select>
          </label>
        </div>
        {!source && mode !== "compare" ? (
          <div className="lookupDice">
            <label>
              骰点公式
              <input
                maxLength={64}
                value={formula}
                onChange={(e) => {
                  setFormula(e.target.value);
                  tryTotal("");
                }}
              />
            </label>
            <label>
              重掷次数
              <input
                type="number"
                min={0}
                max={20}
                value={rerolls}
                onChange={(e) =>
                  allow(
                    Math.min(
                      20,
                      Math.max(0, Math.floor(Number(e.target.value))),
                    ),
                  )
                }
              />
            </label>
            <label className="studioCheck">
              <input
                type="checkbox"
                disabled={!rerolls}
                checked={!!rerolls && highest}
                onChange={(e) => keep(e.target.checked)}
              />
              保留最高
            </label>
          </div>
        ) : (
          <small>
            读取同页或更早页面的骰点。重掷后跟随采用的结果，无需再掷一次。
          </small>
        )}
        {mode === "compare" ? (
          rule?.pair && (
            <>
              <div className="compareMap">
                {results.map((key) => (
                  <label key={key}>
                    {comparisonLabel(rule.pair!, key)}
                    <select
                      aria-label={comparisonLabel(rule.pair!, key) + "对应记录"}
                      value={
                        rows.some((r) => r.id === mapping[key])
                          ? mapping[key]
                          : ""
                      }
                      onChange={(e) =>
                        map({ ...mapping, [key]: e.target.value })
                      }
                    >
                      <option value="">选择记录</option>
                      {rows.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                          {rows.some(
                            (r) => r.id !== row.id && r.name === row.name,
                          )
                            ? " · " + row.id
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <small>
                比较两枚骰子的原始点数。可以让多种结果使用同一条记录，调整表格顺序不会改变对应关系。
              </small>
              <div className="lookupPreview">
                <b>双骰试查</b>
                <div className="lookupColumns">
                  {[rule.pair.first, rule.pair.second].map((face, i) => (
                    <label key={i}>
                      {face.label}
                      <input
                        type="number"
                        min={1}
                        max={sides}
                        value={testPair[i]}
                        placeholder="1"
                        aria-label={"试查" + face.label}
                        onChange={(e) =>
                          setTestPair(
                            testPair.map((n, j) =>
                              i === j ? e.target.value : n,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <small role="status">
                  {!pairOk
                    ? "请填写 1 至 " + (sides ?? "有效面数") + " 的整数"
                    : error
                      ? "请完成比较设置"
                      : faces.join(" + ") +
                        " = " +
                        (faces[0] + faces[1]) +
                        " · " +
                        comparisonLabel(
                          rule.pair,
                          compareFaces(faces[0], faces[1]),
                        ) +
                        " → " +
                        rows.find(
                          (r) =>
                            r.id === mapping[compareFaces(faces[0], faces[1])],
                        )?.name}
                </small>
              </div>
            </>
          )
        ) : mode === "order" ? (
          <small>
            1 点取第一条可用记录，依次类推。调整顺序或归档会改变对应关系。
          </small>
        ) : (
          <>
            {columns.length >= needs && (
              <label className="studioCheck">
                <input
                  type="checkbox"
                  checked={fresh}
                  onChange={(e) => setFresh(e.target.checked)}
                />
                新建整数列，保留原有数据
              </label>
            )}
            {!create &&
              (mode === "range" ? (
                <div className="lookupColumns">
                  {col("起点列", start, setStart)}
                  {col("终点列", end, setEnd)}
                </div>
              ) : (
                col("匹配列", start, setStart)
              ))}
            {create && (
              <div className="lookupLinks">
                <small>
                  将添加隐藏列「{added.map((c) => c.label).join("」「")}
                  」，可在规则数据里继续编辑。
                </small>
                <button
                  disabled={!!formulaError}
                  onClick={() => setRanges(undefined)}
                >
                  {mode === "range" ? "重新均分" : "按骰点填写"}
                </button>
              </div>
            )}
            {mode === "range" && (
              <small>
                起点、终点均包含在区间内。每个能掷出的点数应只命中一条记录。
              </small>
            )}
          </>
        )}
        {rows.length > 0 && mode !== "compare" && (
          <div className="lookupPreview">
            <div className="row">
              <b>查表预览</b>
              {!formulaError && (
                <small>
                  {min} 至 {max} 点
                </small>
              )}
              <span className="space" />
              <label>
                试查点数
                <input
                  type="number"
                  value={test}
                  min={min}
                  max={max}
                  placeholder={String(min)}
                  onChange={(e) => tryTotal(e.target.value)}
                />
              </label>
            </div>
            <div className="lookupRows">
              {create && (
                <div className="lookupLabels">
                  <span>记录</span>
                  {added.map((c) => (
                    <b key={c.id}>{c.label}</b>
                  ))}
                </div>
              )}
              {create
                ? rows.map((r) => (
                    <div
                      key={r.id}
                      className={found?.row.id === r.id ? "lookupHit" : ""}
                    >
                      <span>{r.name}</span>
                      {added.map((c, i) => (
                        <input
                          type="number"
                          min={-1000000}
                          max={1000000}
                          aria-label={r.name + " · " + c.label}
                          key={c.id}
                          value={data[r.id]?.[i] ?? ""}
                          onChange={(e) => put(r.id, i, e.target.value)}
                        />
                      ))}
                    </div>
                  ))
                : plan.spans.map((s) => (
                    <div
                      key={s.row.id}
                      className={found?.row.id === s.row.id ? "lookupHit" : ""}
                    >
                      <span>{s.row.name}</span>
                      <b>{s.min === s.max ? s.min : s.min + " – " + s.max}</b>
                    </div>
                  ))}
            </div>
            {!error && (
              <small role="status">
                {possible
                  ? value + " 点 → " + (found?.row.name ?? "没有对应记录")
                  : "该公式无法掷出 " + value + " 点"}
              </small>
            )}
          </div>
        )}
      </div>
      <footer>
        <div className="row">
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            <small>结果可用于条件、成卡和 PDF。</small>
          )}
          <span className="space" />
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!error} onClick={apply}>
            {field ? "应用查表" : "创建查表"}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
