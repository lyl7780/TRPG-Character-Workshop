import { useState } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import type { Definition } from "../contracts";
import { numericLabel } from "../data";
import { budgetRollTotals } from "../dice";
import {
  budgetRange,
  fundedBudget,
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
export function BudgetSettings({ d, pool, update }: EditProps) {
  const rolls = rollRules(d.rules);
  const links = budgetLinks(pool);
  const range = budgetRange(d.rules, pool);
  const free = rolls.find((r) => !links.some((l) => l.target === r.target));
  if (!rolls.length && !links.length) return null;
  function edit(i: number, target: string, multiplier: number) {
    update((v) => {
      const list = budgetLinks(v);
      if (target) list[i] = { target, multiplier };
      else list.splice(i, 1);
      if (list.length) v.budgetRoll = list[0];
      else delete v.budgetRoll;
      if (list.length > 1) v.extraBudgetRolls = list.slice(1);
      else delete v.extraBudgetRolls;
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
                {links.length <= 1 && <option value="">只用固定点数</option>}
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
      {!!links.length && !range.error && (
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
      {links.length > 0 &&
        links.some((v) =>
          rolls.some((r) => r.target === v.target && r.skill),
        ) && (
          <small className="fundingInputsNote">
            要用增强后的数值计算派生项，请在「条件加值」选择「引用数值项」，公式使用{" "}
            <code>source</code>。当前点数池还不能用该最终值作预算。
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
  children: (sample: Pool, sources: PaymentSource[]) => React.ReactNode;
}) {
  const [positions, set] = useState<Record<string, number>>({});
  const pools = poolRules(d.rules);
  const linked = (pool.jointCosts ?? []).map((c) =>
    pools.find((p) => p.id === c.pool),
  );
  const all = [pool, ...linked.filter((p): p is Pool => !!p)];
  if (linked.some((p) => !p) || all.some((p) => budgetRange(d.rules, p).error))
    return <small>请先修复联合扣费池的预算设置。</small>;
  const selected = new Set(
    all.flatMap((p) => budgetLinks(p).map((v) => v.target)),
  );
  const sources = rollRules(d.rules)
    .filter((r) => selected.has(r.target))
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
  const total = (p: Pool) => fundedBudget(d.rules, p, sources) ?? 0;
  const simulated = { ...pool, budget: total(pool) };
  const payments = (pool.jointCosts ?? []).map((c, i) => ({
    ...c,
    label: linked[i]!.label,
    ready: true,
    remaining: total(linked[i]!),
  }));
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
      {children(simulated, payments)}
    </>
  );
}
