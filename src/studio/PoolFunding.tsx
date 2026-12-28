import { useState } from "react";
import { useBudgetSamples } from "./BudgetSamples";
import { Link2, Plus, Trash2 } from "lucide-react";
import type { Definition } from "../contracts";
import {
  numericLabel,
  numericRows,
  optionEntries,
  selection,
  type Picks,
} from "../data";
import { gateFields, poolPauses } from "../poolActivation";
import { conditionText } from "../limits";
import { budgetRollTotals } from "../dice";
import {
  budgetRange,
  eligible,
  poolRules,
  rollRules,
  type Pool,
  type PoolRule,
} from "../mechanics";
import {
  budgetLinks,
  chargeGroups,
  incoming,
  type JointCost,
  type PaymentSource,
} from "../settlement";
import "./poolFunding.css";
import { addChargePool, nextLabel, placesForPool } from "./components";
import type { Change } from "./project";

type EditProps = {
  d: Definition;
  pool: Pool;
  update: (edit: (pool: PoolRule) => void) => void;
};
const unit = (v: string) =>
  Math.min(10000, Math.max(1, Math.round(Number(v) || 1)));
const name = (d: Definition, key: string) =>
  d.model.fields.find((v) => v.id === key)?.label ?? key;
function saveRolls(v: PoolRule, list: ReturnType<typeof budgetLinks>) {
  if (list.length) v.budgetRoll = list[0];
  else delete v.budgetRoll;
  if (list.length > 1) v.extraBudgetRolls = list.slice(1);
  else delete v.extraBudgetRolls;
}
function FinalFunding({ d, pool, update }: EditProps) {
  const rows = numericRows(d);
  const records = pool.budgetRecords ?? [];
  const rolls = rollRules(d.rules);
  const links = budgetLinks(pool);
  const options = rows.filter((r) => !eligible(d, pool, r.id));
  const free = options.find((row) => !records.some((s) => s.record === row.id));
  if (!d.tables.collections || (!rows.length && !records.length)) return null;
  function edit(i: number, record: string, multiplier: number) {
    update((p) => {
      const next = p.budgetRecords ?? [];
      if (record) next[i] = { record, multiplier };
      else next.splice(i, 1);
      if (next.length) p.budgetRecords = next;
      else delete p.budgetRecords;
    });
  }
  return (
    <div className="poolFunding finalFunding">
      {(records.length ? records : [{ record: "", multiplier: 1 }]).map(
        ({ record, multiplier }, i) => (
          <div className="fundingRow" key={i}>
            <label>
              预算最终值来源{i > 0 ? " " + (i + 1) : ""}
              <select
                value={record}
                onChange={(e) => edit(i, e.target.value, multiplier)}
              >
                {records.length <= 1 && <option value="">不使用最终值</option>}
                {record && !rows.some((r) => r.id === record) && (
                  <option value={record}>数值项已失效，请重新选择</option>
                )}
                {rows.map((r) => {
                  const receives = eligible(d, pool, r.id);
                  return (
                    <option
                      value={r.id}
                      key={r.id}
                      disabled={
                        receives ||
                        records.some((v, j) => i !== j && v.record === r.id)
                      }
                    >
                      {numericLabel(d, r.id)}
                      {receives ? "（本池可投）" : ""}
                    </option>
                  );
                })}
              </select>
            </label>
            {record && (
              <label>
                最终值倍率{i > 0 ? " " + (i + 1) : ""}
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={multiplier}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => edit(i, record, unit(e.target.value))}
                />
              </label>
            )}
            {records.length > 1 && (
              <button
                className="icon"
                aria-label={"移除最终值来源 " + (i + 1)}
                onClick={() => edit(i, "", 1)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ),
      )}
      {records.length > 0 && free && records.length < 120 && (
        <button
          className="addFunding"
          onClick={() => edit(records.length, free.id, 1)}
        >
          <Plus size={15} />
          添加最终值来源
        </button>
      )}
      {links.map(({ target, multiplier }, i) => {
        const id = rolls.find((r) => r.target === target)?.skill;
        if (
          !id ||
          !options.some((r) => r.id === id) ||
          records.length >= 120 ||
          records.some((r) => r.record === id)
        )
          return null;
        return (
          <button
            key={i}
            className="addFunding"
            onClick={() =>
              update((v) => {
                saveRolls(
                  v,
                  budgetLinks(v).filter((l) => l.target !== target),
                );
                (v.budgetRecords ??= []).push({ record: id, multiplier });
              })
            }
          >
            改用「{numericLabel(d, id)}」最终值 × {multiplier}
          </button>
        );
      })}
      {records.length > 0 ? (
        <small className="finalFormula">
          预算 ＝ 固定 {pool.budget}
          {links.map((l, i) => (
            <span key={i}>
              {" "}
              ＋「{name(d, l.target)}」骰点 × {l.multiplier}
            </span>
          ))}
          {records.map((v, i) => (
            <span key={i}>
              {" "}
              ＋「{numericLabel(d, v.record)}」最终值 × {v.multiplier}
            </span>
          ))}
          。改选、重掷或前面的投入变化时会重算。总预算须为 0 至 10000 点。
        </small>
      ) : (
        <small>
          最终值包含基础值、骰点、其他池投入和加值。标有「本池可投」的项目须先从分配范围移除，避免循环。
        </small>
      )}
      {records.some((v) =>
        links.some(
          (l) => rolls.find((r) => r.target === l.target)?.skill === v.record,
        ),
      ) && (
        <small role="alert">
          同一骰点同时进入了原始骰点预算和最终值。若只需增强后的数值，请移除对应骰点来源。
        </small>
      )}
    </div>
  );
}
export function BudgetSettings({ d, pool, update }: EditProps) {
  const rolls = rollRules(d.rules);
  const links = budgetLinks(pool);
  const range = budgetRange(d.rules, pool);
  const free = rolls.find((r) => !links.some((l) => l.target === r.target));
  if (!rolls.length && !links.length)
    return <FinalFunding d={d} pool={pool} update={update} />;
  function edit(i: number, target: string, multiplier: number) {
    update((v) => {
      const list = budgetLinks(v);
      if (target) list[i] = { target, multiplier };
      else list.splice(i, 1);
      saveRolls(v, list);
    });
  }
  return (
    <div className="poolFunding">
      {(links.length ? links : [{ target: "", multiplier: 1 }]).map(
        ({ target, multiplier }, i) => (
          <div className="fundingRow" key={i}>
            <label>
              预算骰点来源{i > 0 ? " " + (i + 1) : ""}
              <select
                value={target}
                onChange={(e) => edit(i, e.target.value, multiplier)}
              >
                {links.length <= 1 && (
                  <option value="">
                    {pool.budgetRecords ? "不使用骰点" : "只用固定点数"}
                  </option>
                )}
                {target && !rolls.some((r) => r.target === target) && (
                  <option value={target}>来源已失效，请重新选择</option>
                )}
                {rolls.map((rule) => (
                  <option
                    key={rule.id}
                    value={rule.target}
                    disabled={links.some(
                      (v, k) => k !== i && v.target === rule.target,
                    )}
                  >
                    {name(d, rule.target)} · {rule.expression}
                    {rule.skill && " → " + numericLabel(d, rule.skill)}
                  </option>
                ))}
              </select>
            </label>
            {target && (
              <label>
                骰点倍率{i > 0 ? " " + (i + 1) : ""}
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={multiplier}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => edit(i, target, unit(e.target.value))}
                />
              </label>
            )}
            {links.length > 1 && (
              <button
                className="icon"
                aria-label={"移除预算来源 " + (i + 1)}
                onClick={() => edit(i, "", 1)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ),
      )}
      {!!links.length && free && (
        <button
          className="addFunding"
          onClick={() => edit(links.length, free.target, 1)}
        >
          <Plus size={15} />
          添加预算来源
        </button>
      )}
      {!!links.length && !pool.budgetRecords && !range.error && (
        <small className="budgetTrace">
          预算 {range.min} – {range.max} 点 ＝ 固定 {pool.budget}
          {links.map((v, i) => (
            <span key={i}>
              {" "}
              ＋
              {links.length === 1
                ? "采用的骰点"
                : "「" + name(d, v.target) + "」"}{" "}
              × {v.multiplier}
            </span>
          ))}
          。重掷后按采用的骰点重新计算。基础值、选项和条件加值都不计入预算。
        </small>
      )}
      <FinalFunding d={d} pool={pool} update={update} />
      {links.length > 0 &&
        !pool.budgetRecords &&
        links.some((v) =>
          rolls.some((r) => r.target === v.target && r.skill),
        ) && (
          <small className="fundingInputsNote">
            要用增强后的数值计算派生项，请在「条件加值」选择「引用数值项」，公式使用{" "}
            <code>source</code>
            。要将点数池改为按增强后的数值发点，请改用最终值来源，避免重复计入原骰点。
          </small>
        )}
    </div>
  );
}
function UnitSettings({
  link,
  index,
  write,
}: {
  link: JointCost;
  index: number;
  write: (v: JointCost) => void;
}) {
  const [pending, setPending] = useState<string>();
  const { unit, ...single } = link;
  const suffix = " " + (index + 1);
  const ranks = link.basis === "rank";
  return (
    <div className="chargeUnit">
      <label className="studioCheck">
        <input
          type="checkbox"
          checked={!!unit}
          aria-label={"按组换算" + suffix}
          onChange={(e) => {
            setPending(undefined);
            write(
              e.target.checked
                ? { ...single, unit: { size: 2, rounding: "floor" } }
                : single,
            );
          }}
        />
        按组换算
      </label>
      {unit && (
        <>
          <div className="unitFields">
            <label>
              {ranks ? "每组等级" : "每组花费"}
              <input
                type="number"
                inputMode="numeric"
                min={2}
                max={10000}
                aria-label={(ranks ? "每组等级" : "每组花费") + suffix}
                aria-invalid={pending !== undefined}
                value={pending ?? unit.size}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => setPending(undefined)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape")
                    e.currentTarget.blur();
                }}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  const size = Number(value);
                  if (!/^\d+$/.test(value) || size < 2 || size > 10000) {
                    setPending(value);
                    return;
                  }
                  setPending(undefined);
                  write({ ...link, unit: { ...unit, size } });
                }}
              />
            </label>
            <label>
              余数处理
              <select
                aria-label={"余数处理" + suffix}
                value={unit.rounding}
                onChange={(e) =>
                  write({
                    ...link,
                    unit: {
                      ...unit,
                      rounding: e.target.value === "ceil" ? "ceil" : "floor",
                    },
                  })
                }
              >
                <option value="floor">满一组才扣</option>
                <option value="ceil">不足也算一组</option>
              </select>
            </label>
          </div>
          {pending !== undefined && (
            <small role="alert">
              请填 2 至 10000 的整数，当前保留 {unit.size}。
            </small>
          )}
          <small className="unitExample">
            每项单独累计。{ranks ? "买入" : "本池花费"}{" "}
            {[unit.size - 1, unit.size, unit.size + 1]
              .filter((n) => n <= 10000)
              .map(
                (n) =>
                  n +
                  (ranks ? " 级" : " 点") +
                  "扣 " +
                  chargeGroups(link, n) * link.cost +
                  " 点",
              )
              .join("，")}
            。
          </small>
        </>
      )}
    </div>
  );
}
export function JointSettings({
  d,
  pool,
  update,
  change,
}: EditProps & { change: Change }) {
  const [adding, open] = useState(false);
  const [label, rename] = useState("");
  const [budget, setBudget] = useState("10");
  const pools = poolRules(d.rules).filter((p) => p.id !== pool.id);
  const links = pool.jointCosts ?? [];
  const buyers = incoming(d.rules, pool.id);
  const pages = placesForPool(d, pool.id);
  const limit = !pages.length
    ? "请先在页面布局中放置本池。"
    : pools.length >= 119 || pages.some((pg) => pg.components.length >= 120)
      ? "点数池或页面组件已满。"
      : "";
  const error =
    limit ||
    (!label.trim()
      ? "请填写扣费池名称。"
      : !/^[0-9]+$/.test(budget) || Number(budget) > 10000
        ? "请填写 0 到 10000 的整数。"
        : "");
  const free = pools.find((p) => !links.some((v) => v.pool === p.id));
  function edit(i: number, item?: JointCost) {
    update((v) => {
      const list = [...(v.jointCosts ?? [])];
      if (item) list[i] = item;
      else list.splice(i, 1);
      if (list.length) v.jointCosts = list;
      else delete v.jointCosts;
    });
  }
  return (
    <div className="poolFunding jointEditor">
      <div className="row">
        <b>
          <Link2 size={16} /> 联合扣费
        </b>
        <span className="space" />
        {!adding && (
          <button
            className="addFunding"
            disabled={!!limit}
            title={limit || "在同页创建只用于扣费的点数池"}
            onClick={() => {
              rename(nextLabel(d, "扣费池"));
              setBudget("10");
              open(true);
            }}
          >
            <Plus size={15} />
            新建扣费池
          </button>
        )}
        {free && (
          <button
            className="addFunding"
            onClick={() =>
              edit(links.length, { pool: free.id, cost: 1, basis: "rank" })
            }
          >
            <Plus size={15} />
            添加扣费池
          </button>
        )}
      </div>
      {adding && (
        <div className="newChargePool">
          <div className="fundingRow">
            <label>
              扣费池名称
              <input
                value={label}
                maxLength={100}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <label>
              初始点数
              <input
                type="number"
                min={0}
                max={10000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
          </div>
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            <small>
              将在本池后面添加一个只用于扣费的点数池，可在下方修改。
              {pages.length > 1 &&
                "本池所在的 " + pages.length + " 个页面都会同步添加。"}
            </small>
          )}
          <div className="row">
            <span className="space" />
            <button onClick={() => open(false)}>取消</button>
            <button
              className="primary"
              disabled={!!error}
              onClick={() => {
                change(({ def }) =>
                  addChargePool(def, pool.id, label, Number(budget)),
                );
                open(false);
              }}
            >
              创建并关联
            </button>
          </div>
        </div>
      )}
      {links.map((link, i) => (
        <div className="feeSettings" key={link.pool}>
          <div className="fundingRow feeRow">
            <label>
              同时扣除
              <select
                value={link.pool}
                aria-label={"联合扣费池 " + (i + 1)}
                onChange={(e) => edit(i, { ...link, pool: e.target.value })}
              >
                {!pools.some((p) => p.id === link.pool) && (
                  <option value={link.pool}>来源已失效，请重新选择</option>
                )}
                {pools.map((p) => (
                  <option
                    key={p.id}
                    value={p.id}
                    disabled={links.some((v, k) => k !== i && v.pool === p.id)}
                  >
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              计费依据
              <select
                value={link.basis}
                aria-label={"计费依据 " + (i + 1)}
                onChange={(e) =>
                  edit(i, {
                    ...link,
                    basis: e.target.value as JointCost["basis"],
                  })
                }
              >
                <option value="rank">
                  {link.unit ? "已购等级" : "每升 1 级"}
                </option>
                <option value="paid">
                  {link.unit ? "本池花费" : "每花 1 点"}
                </option>
              </select>
            </label>
            <label>
              {link.unit ? "每组扣点" : "扣除点数"}
              <input
                type="number"
                aria-label={(link.unit ? "每组扣点 " : "扣除点数 ") + (i + 1)}
                min={1}
                max={10000}
                value={link.cost}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) =>
                  edit(i, { ...link, cost: unit(e.target.value) })
                }
              />
            </label>
            <button
              className="icon"
              aria-label={"移除扣费池 " + (i + 1)}
              onClick={() => edit(i)}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <UnitSettings link={link} index={i} write={(v) => edit(i, v)} />
        </div>
      ))}
      {!!links.length && (
        <small>
          购买时各池一起扣费，退回时按原价分别返还。其他池只扣点数，不增加等级，也不会再触发扣费。
        </small>
      )}
      {!!buyers.length && (
        <small>
          「{buyers.map((v) => v.buyer.label).join("」「")}
          」也会使用本池。清空下方可分配项，即可让本池只用于联合扣费。
        </small>
      )}
    </div>
  );
}

export function FundingPreview({
  d,
  pool,
  children,
}: {
  d: Definition;
  pool: Pool;
  children: (
    sample: Pool,
    sources: PaymentSource[],
    choices: Picks,
  ) => React.ReactNode;
}) {
  const [positions, set] = useState<Record<string, number>>({});
  const [choices, choose] = useState<Record<string, string[]>>({});
  const pools = poolRules(d.rules);
  const linked = (pool.jointCosts ?? []).map((c) =>
    pools.find((p) => p.id === c.pool),
  );
  const all = [pool, ...linked.filter((p): p is Pool => !!p)];
  const unavailable =
    linked.some((p) => !p) || all.some((p) => budgetRange(d.rules, p).error);
  const selected = new Set(
    all.flatMap((p) => budgetLinks(p).map((v) => v.target)),
  );
  const sources = rollRules(d.rules)
    .filter((r) => !unavailable && selected.has(r.target))
    .map((r) => {
      const values = budgetRollTotals(r.expression);
      const index = Math.min(positions[r.id] ?? 0, values.length - 1);
      return {
        id: r.id,
        label: name(d, r.target),
        index,
        max: values.length - 1,
        total: values[index],
        faces: [],
      };
    });
  const { budget, payments, fields, invalid } = useBudgetSamples(
    d,
    pool,
    all.slice(1),
    sources,
  );
  if (unavailable) return <small>请先修复联合扣费池的预算设置。</small>;
  const conditionFields = new Set(
    pool.limits?.flatMap((l) => (l.when ? [l.when.source] : [])),
  );
  for (const id of gateFields(d.rules, pool)) conditionFields.add(id);
  const options = optionEntries(d).filter((o) => conditionFields.has(o.field));
  const state = { inputs: {}, picks: choices };
  const paused = poolPauses(d.rules, state).get(pool.id);
  const simulated = { ...pool, budget: budget ?? 0 };
  return (
    <>
      {sources.map((v) => (
        <label key={v.id}>
          模拟预算骰点 · {v.label} · {v.total}
          <input
            type="range"
            min={0}
            max={v.max}
            disabled={!v.max}
            value={v.index}
            aria-valuetext={v.total + " 点"}
            onChange={(e) =>
              set({ ...positions, [v.id]: Number(e.target.value) })
            }
          />
        </label>
      ))}
      {fields}
      {[...conditionFields].map((field) => {
        const f = selection(d, field);
        if (!f) return null;
        const multiple = (f.maxSelections ?? 1) > 1;
        return (
          <label key={field}>
            模拟前置 · {f.label}
            <select
              multiple={multiple}
              value={
                multiple ? (choices[field] ?? []) : (choices[field]?.[0] ?? "")
              }
              onChange={(e) =>
                choose({
                  ...choices,
                  [field]: Array.from(e.target.selectedOptions)
                    .map((t) => t.value)
                    .filter(Boolean),
                })
              }
            >
              {!multiple && <option value="">未选择</option>}
              {options
                .filter((o) => o.field === field)
                .map((o) => (
                  <option key={o.row} value={o.row}>
                    {o.name}
                  </option>
                ))}
            </select>
          </label>
        );
      })}
      {paused?.activeWhen ? (
        <small className="refundNotice" role="status">
          试分配已暂停。
          {paused.id !== pool.id
            ? "联合扣费需要「" + paused.label + "」。"
            : ""}
          {conditionText(d, paused.activeWhen)}时启用。
        </small>
      ) : (
        !invalid && children(simulated, payments, state)
      )}
    </>
  );
}
