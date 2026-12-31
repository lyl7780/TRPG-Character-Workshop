import { numericRows, numericLabel, optionEntries, optionKey } from "../data";
import { poolPauses } from "../poolActivation";
import { useState } from "react";
import { contribution, dieKeys, pairSides } from "../dicePair";
import { affordable, costTo, spendable, usesPaid } from "../pricing";
import { Calculator, Plus, Trash2 } from "lucide-react";
import {
  type Change,
  type Project,
  type Destination,
  uid,
  requireSpec,
} from "./project";
import { useReveal } from "./Checks";
import {
  poolRules,
  budgetRange,
  eligible,
  limitFor,
  rollRules,
  diceRange,
} from "../mechanics";
import {
  type Inputs,
  type Modifier,
  compileModifier,
  usesPool,
  usesSource,
} from "../formula";
import { DerivedBatch } from "./DerivedBatch";
import { poolBounds, boundsText, conditionText } from "../limits";
import { useBudgetSamples } from "./BudgetSamples";
import { budgetLinks, buyingLimit, incoming, hasLimits } from "../settlement";
import { modifierPlan, ModifierProblem } from "../derivation";
import { ConditionEditor } from "./ConditionEditor";
import type { Metric, MetricLabels } from "./conditions";

type Props = {
  p: Project;
  change: Change;
  numbers: ReturnType<typeof numericRows>;
  options: ReturnType<typeof optionEntries>;
};
function rollMaximum(expression: string) {
  try {
    return diceRange(expression).max;
  } catch {
    return 0;
  }
}
function RuleEditor({
  p,
  change,
  index,
  numbers,
  options,
}: { index: number } & Props) {
  const { rules } = p.def;
  const rule = rules.modifiers![index];
  const skill = numbers.find((s) => s.id === rule.target);
  const [roll, setRoll] = useState(12);
  const [testFaces, setFaces] = useState([6, 6]);
  const [funding, fund] = useState<Record<string, number>>({});
  const [jointSpent, setJointSpent] = useState(0);
  const [spent, setSpent] = useState(2);
  const [other, setOther] = useState(0);
  const [testId, setTestId] = useState<string>();
  const [probe, setProbe] = useState<{ id: string; value: string }>();
  const referenced = numbers.find((s) => s.id === rule.sourceRecord);
  const readsSource = usesSource(rule);
  const referenceText =
    probe && probe.id === rule.sourceRecord
      ? probe.value
      : String(referenced?.base ?? 0);
  const linkedValue = referenceText === "" ? NaN : Number(referenceText);
  const selected = rule.selected
    ? optionKey(rule.selected.field, rule.selected.row)
    : "";
  const test =
    testId !== undefined &&
    (testId === "" || options.some((o) => o.key === testId))
      ? testId
      : selected;
  const pools = poolRules(rules);
  const configured = pools.find((p) => p.id === rule.pool) ?? pools[0];
  const rolls = rollRules(rules);
  const source = rolls.find((v) => v.target === rule.rollTarget) ?? rules.roll;
  const rollMax = rolls.length ? rollMaximum(source.expression) : 0;
  const sides = (source.pair && pairSides(source.expression)) || 0;
  const faces = testFaces.map((n) => Math.min(n, sides));
  const previewRoll = source.pair
    ? faces.includes(0)
      ? 0
      : faces[0] + faces[1]
    : Math.min(roll, rollMax);
  const link = configured?.budgetRoll;
  const payers = pools.filter((v) =>
    configured?.jointCosts?.some((c) => c.pool === v.id),
  );
  const targets = new Set(
    (configured ? [configured, ...payers] : []).flatMap((p) =>
      budgetLinks(p).map((v) => v.target),
    ),
  );
  const simulated = rolls
    .filter((r) => targets.has(r.target))
    .map((r) => {
      const max = rollMaximum(r.expression);
      const label =
        p.def.model.fields.find((f) => f.id === r.target)?.label ?? r.target;
      const same = r.target === source.target;
      const total = Math.min(max, same ? previewRoll : (funding[r.id] ?? 12));
      return { id: r.id, faces: [], label, max, same, total };
    });
  const drawn = simulated.filter((v) => v.total || !v.max);
  const sameRoll = simulated.some((v) => v.same);
  const samples = useBudgetSamples(
    p.def,
    configured,
    payers,
    drawn,
    "模拟预算最终值",
  );
  const dynamic = link || configured?.budgetRecords;
  const pool = dynamic
    ? { ...configured, budget: Math.min(10000, samples.budget ?? 0) }
    : configured;
  const selectedRow = options.find((o) => o.key === test);
  const choices = {
    inputs: selectedRow ? { [selectedRow.field]: selectedRow.row } : {},
  };
  const paused = poolPauses(rules, choices);
  const blocker = pool && paused.get(pool.id);
  const buyers = pool ? incoming(rules, pool.id) : [];
  const receives = buyers.length > 0;
  const canCharge =
    !blocker && buyers.some(({ buyer }) => !paused.has(buyer.id));
  const joint = canCharge ? Math.min(pool.budget, jointSpent) : 0;
  const charges = samples.payments;
  const bounds = pool && poolBounds(p.def, pool, choices);
  const cap = (id: string) =>
    Math.min(pool.budget, bounds(id).max ?? pool.budget);
  const maximum =
    pool && eligible(p.def, pool, rule.target)
      ? buyingLimit(pool, pool.budget - joint, 0, cap(rule.target), charges)
      : 0;
  const points = blocker ? 0 : Math.min(spent, maximum);
  const paid = pool ? costTo(pool, points) + joint : 0;
  const rest = blocker ? 0 : (pool?.budget ?? 0) - paid;
  const caps = pool
    ? numbers
        .filter(
          (row) => row.id !== rule.target && eligible(p.def, pool, row.id),
        )
        .map((row) => cap(row.id))
    : [];
  const availableOther = pool ? spendable(pool, caps, rest) : 0;
  const requested = Math.min(availableOther, other);
  const elsewhere =
    pool?.pricing && requested < availableOther
      ? spendable(pool, caps, requested)
      : requested;
  const bonus = rules.effects
    .filter(
      (e) => optionKey(e.field!, e.source) === test && e.target === rule.target,
    )
    .reduce((n, e) => n + e.add, 0);
  const inputs: Inputs = {
    source: linkedValue,
    roll: previewRoll,
    base: skill?.base ?? 0,
    spent: points,
    paid,
    remaining: rest - elsewhere,
    bonus,
  };
  const rollLabel = p.def.model.fields.find(
    (f) => f.id === source.target,
  )?.label;
  const labels: MetricLabels = {
    source: referenced
      ? "引用值 · " + numericLabel(p.def, referenced.id)
      : "引用值",
    spentUnit: pool?.pricing ? "级" : "点",
    roll: rolls.length && rollLabel ? "骰点 · " + rollLabel : "骰点",
    spent: pool
      ? (pool.pricing ? "本项等级 · " : "本项投入 · ") + pool.label
      : "本项投入",
    remaining: pool ? "余额 · " + pool.label : "点数池余额",
    paid: pool ? "本项花费 · " + pool.label : "本项花费",
    base: "基础值",
    bonus: "选项加值",
  };
  const available: Metric[] = [];
  if (referenced && referenced.id !== rule.target) available.push("source");
  if (rolls.length) available.push("roll");
  const canSpend =
    maximum ||
    (pool &&
      (dynamic || hasLimits(pool)) &&
      eligible(p.def, pool, rule.target));
  if (canSpend) available.push("spent");
  if (
    receives ||
    (canSpend && (pool?.pricing || pool?.jointCosts || usesPaid(rule)))
  )
    available.push("paid");
  if (pool?.budget || dynamic) available.push("remaining");
  available.push("base");
  if (rules.effects.some((e) => e.target === rule.target))
    available.push("bonus");
  const testKeys = new Set([test]);
  const rolled = contribution(
    source,
    { id: source.id, faces: previewRoll ? faces : [0, 0], total: previewRoll },
    rule.target,
  );
  function patch(fields: Partial<Modifier>) {
    change((next) => {
      const item = next.def.rules.modifiers![index];
      Object.assign(item, fields);
      if (!item.selected) delete item.selected;
      if (!item.pool) delete item.pool;
      if (!item.rollTarget) delete item.rollTarget;
      if (!item.sourceRecord) delete item.sourceRecord;
      if (item.pool || item.rollTarget) requireSpec(next.def, "0.2.3");
      if (usesPaid(item)) requireSpec(next.def, "0.2.5");
      if (item.sourceRecord || usesSource(item)) requireSpec(next.def, "0.2.6");
    });
  }
  function result() {
    if (!skill) return <span role="alert">请选择数值项</span>;
    if (samples.invalid) return <span role="alert">请检查模拟预算来源</span>;
    if (readsSource && (!referenced || referenced.id === rule.target))
      return <span role="alert">请选择其他数值项作为引用来源</span>;
    try {
      const evaluate = compileModifier(rule);
      if (blocker && usesPool(rule))
        return <output>点数池已暂停 · 未触发</output>;
      const add = evaluate(inputs, testKeys);
      return (
        <output>
          {add === undefined ? "未触发" : "触发 " + (add >= 0 ? "+" : "") + add}{" "}
          · {skill.name}{" "}
          {skill.base + points + bonus + (rolled ?? 0) + (add ?? 0)}
        </output>
      );
    } catch (e) {
      return <span role="alert">{(e as Error).message}</span>;
    }
  }
  return (
    <div className="formCard formulaCard" data-anchor={"formula:" + rule.id}>
      <div className="row">
        <b>条件加值 {index + 1}</b>
        <span className="space" />
        <button
          aria-label="删除条件加值"
          onClick={() =>
            change((next) => {
              const rules = next.def.rules;
              rules.modifiers!.splice(index, 1);
              if (!rules.modifiers!.length) delete rules.modifiers;
            })
          }
        >
          <Trash2 />
        </button>
      </div>
      <div className="testVars">
        <label>
          加值名称
          <input
            maxLength={80}
            value={rule.label}
            onChange={(e) => patch({ label: e.target.value })}
          />
        </label>
        <label>
          适用选项
          <select
            value={selected}
            onChange={(e) => {
              const choice = options.find((o) => o.key === e.target.value);
              setTestId(undefined);
              patch({
                selected: choice
                  ? { field: choice.field, row: choice.row }
                  : undefined,
              });
            }}
          >
            <option value="">不限选项</option>
            {options.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          目标数值项
          <select
            value={rule.target}
            onChange={(e) => patch({ target: e.target.value })}
          >
            {numbers.map((s) => (
              <option key={s.id} value={s.id}>
                {numericLabel(p.def, s.id)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(rolls.length > 1 ||
        pools.length > 1 ||
        numbers.length > 1 ||
        rule.sourceRecord ||
        readsSource) && (
        <div className="testVars modifierInputs">
          {(numbers.length > 1 || rule.sourceRecord || readsSource) && (
            <label>
              引用数值项
              <select
                value={rule.sourceRecord ?? ""}
                onChange={(e) => {
                  setProbe(undefined);
                  patch({ sourceRecord: e.target.value || undefined });
                }}
              >
                <option value="">不引用</option>
                {rule.sourceRecord && !referenced && (
                  <option value={rule.sourceRecord} disabled>
                    来源已失效
                  </option>
                )}
                {numbers.map((row) => (
                  <option
                    value={row.id}
                    key={row.id}
                    disabled={row.id === rule.target}
                  >
                    {numericLabel(p.def, row.id)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {rolls.length > 1 && (
            <label>
              骰点来源
              <select
                value={source.target}
                onChange={(e) =>
                  patch({
                    rollTarget:
                      e.target.value === rules.roll.target
                        ? undefined
                        : e.target.value,
                  })
                }
              >
                {rolls.map((r) => (
                  <option key={r.id} value={r.target}>
                    {p.def.model.fields.find((f) => f.id === r.target)?.label} ·{" "}
                    {r.expression}
                  </option>
                ))}
              </select>
            </label>
          )}
          {pools.length > 1 && (
            <label>
              点数池来源
              <select
                value={pool.id}
                onChange={(e) =>
                  patch({
                    pool:
                      e.target.value === rules.pool.id
                        ? undefined
                        : e.target.value,
                  })
                }
              >
                {pools.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <ConditionEditor
        rule={rule}
        labels={labels}
        available={available}
        inputs={inputs}
        paused={!!blocker}
        options={testKeys}
        checkLinks={(candidate) => {
          const def = p.def;
          const modified = rules.modifiers!.map((entry) =>
            entry.id === rule.id ? candidate : entry,
          );
          try {
            modifierPlan(
              { ...def, rules: { ...rules, modifiers: modified } },
              numbers,
            );
          } catch (error) {
            // Keep a pre-existing, unrelated problem in another unfinished
            // rule from preventing a local edit.
            if (error instanceof ModifierProblem && error.id !== rule.id) {
              try {
                modifierPlan(def, numbers);
              } catch {
                return;
              }
            }
            throw error;
          }
        }}
        choice={options.find((o) => o.key === selected)?.label}
        target={numericLabel(p.def, rule.target)}
        change={patch}
      />
      {referenced && !readsSource && (
        <small className="unusedReference">
          已选择「{numericLabel(p.def, referenced.id)}
          」。在比较项目或计算依据中选择「引用值」即可使用它的最终值。
        </small>
      )}
      <div className="formulaTest">
        <div className="row">
          <b>单条试算</b>
          <span className="space" />
          {result()}
        </div>
        {referenced && (
          <label className="sourceProbe">
            <span>
              模拟引用值 <small>{numericLabel(p.def, referenced.id)}</small>
            </span>
            <input
              type="number"
              step={1}
              aria-label="模拟引用值"
              value={referenceText}
              onChange={(e) =>
                setProbe({ id: referenced.id, value: e.currentTarget.value })
              }
            />
            <small>默认填入基础值。试跑时使用来源项的最终值。</small>
          </label>
        )}
        <div className="testVars">
          <label>
            试算选项
            <select value={test} onChange={(e) => setTestId(e.target.value)}>
              <option value="">不选</option>
              {options.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {source.pair ? (
            dieKeys.map((key, i) => (
              <label key={key}>
                模拟{source.pair![key].label}
                <input
                  type="number"
                  min={0}
                  max={sides}
                  value={faces[i]}
                  disabled={!sides}
                  onChange={(e) =>
                    setFaces(
                      faces.map((n, j) =>
                        i === j
                          ? Math.max(
                              0,
                              Math.min(sides, Math.round(+e.target.value)),
                            )
                          : n,
                      ),
                    )
                  }
                />
              </label>
            ))
          ) : (
            <label>
              模拟骰点
              <input
                type="number"
                disabled={!rollMax}
                value={inputs.roll}
                min={0}
                max={rollMax}
                onChange={(e) =>
                  setRoll(
                    Math.max(0, Math.min(rollMax, Math.round(+e.target.value))),
                  )
                }
              />
            </label>
          )}
          {simulated
            .filter((v) => !v.same)
            .map((v) => (
              <label key={v.id}>
                模拟预算骰点{simulated.length > 1 ? " · " + v.label : ""}
                <input
                  type="number"
                  min="0"
                  max={v.max}
                  value={v.total}
                  onChange={(e) =>
                    fund({
                      ...funding,
                      [v.id]: Math.max(
                        0,
                        Math.min(v.max, Math.round(+e.target.value)),
                      ),
                    })
                  }
                />
              </label>
            ))}
          {samples.fields}
          {receives && (
            <label>
              本项联合扣费
              <input
                disabled={!canCharge}
                type="number"
                min="0"
                max={pool.budget}
                value={joint}
                onChange={(e) =>
                  setJointSpent(
                    Math.max(
                      0,
                      Math.min(pool.budget, Math.round(+e.target.value)),
                    ),
                  )
                }
              />
            </label>
          )}
          <label>
            {pool?.pricing ? "模拟等级" : "模拟投入"}
            <input
              type="number"
              disabled={!maximum || !!blocker}
              value={points}
              min={0}
              max={maximum}
              onChange={(e) =>
                setSpent(
                  Math.max(0, Math.min(maximum, Math.round(+e.target.value))),
                )
              }
            />
          </label>
          {pool && (
            <label>
              {pool.pricing ? "同池其他花费" : "同池其他投入"}
              <input
                type="number"
                min={0}
                max={availableOther}
                disabled={!availableOther}
                value={requested}
                onChange={(e) =>
                  setOther(
                    Math.max(
                      0,
                      Math.min(availableOther, Math.round(+e.target.value)),
                    ),
                  )
                }
              />
            </label>
          )}
        </div>
        {blocker?.activeWhen && (
          <small className="refundNotice">
            「{pool.label}」已暂停。{conditionText(p.def, blocker.activeWhen)}
            时启用。涉及多个选择时请在试跑中核对。
          </small>
        )}
        <small>
          基础 {skill?.base} · 选项加值 {bonus}
          {source.pair && <> · 双骰总和 {previewRoll}（任一项为 0 表示未掷）</>}
          {rolled !== undefined && rolls.length > 0 && (
            <> · 绑定骰点 {rolled}</>
          )}
          {pool?.pricing && (
            <>
              {" "}
              · 本项 {points} 级花费 {paid} 点
            </>
          )}
          {pool?.budgetRecords && (
            <> · 预算 {samples.budget ?? "待核对"}（含模拟最终值）</>
          )}
          {pool && hasLimits(pool) && eligible(p.def, pool, rule.target) && (
            <> · {boundsText(p.def, pool, bounds(rule.target))}</>
          )}
          {link && !pool?.budgetRecords && (
            <>
              {" "}
              · 预算 {pool.budget}（
              {sameRoll ? "沿用模拟骰点" : "独立模拟预算骰点"}，
              {simulated.length > 1 ? "逐项合计，" : ""}0 表示未掷）
            </>
          )}
          {pool && !blocker && <> · 剩余 {inputs.remaining}</>}
          。仅试算当前选项、所选的骰点和点数池及本条加值。
          {(receives || charges.length > 0) &&
            "各池实际分配和联合扣费请在试跑中核对。"}
        </small>
        {requested !== elsewhere && (
          <small className="priceShort">
            其他项无法正好花费 {requested} 点，本次按可分配的 {elsewhere}{" "}
            点试算。
          </small>
        )}
      </div>
    </div>
  );
}
export function Modifiers(props: Props) {
  const { p, change, numbers } = props;
  const items = p.def.rules.modifiers ?? [];
  const [added, reveal] = useState<Destination>();
  const [batch, open] = useState(false);
  useReveal(added);
  return (
    <>
      {batch && (
        <DerivedBatch
          p={p}
          change={change}
          close={() => open(false)}
          created={(id) =>
            reveal({ panel: "计算与条件", anchor: "formula:" + id })
          }
        />
      )}
      <div className="row modifierTitle">
        <h3>条件加值</h3>
        <span className="space" />
        <button
          disabled={!numbers.length || items.length >= 120}
          onClick={() => open(true)}
        >
          <Calculator />
          批量换算
        </button>
        <button
          disabled={items.length >= 120 || !numbers.length}
          onClick={() => {
            const id = uid("modifier");
            change((next) => {
              requireSpec(next.def, "0.2.0");
              const target = numbers[0].id;
              const pool = poolRules(next.def.rules)[0];
              const max = pool ? budgetRange(next.def.rules, pool).max : 0;
              const hasPoints =
                pool &&
                eligible(next.def, pool, target) &&
                affordable(pool, max, limitFor(pool, target, max)) >= 2;
              (next.def.rules.modifiers ??= []).push({
                id,
                target,
                label: "条件加值 " + (items.length + 1),
                when: hasPoints ? "spent >= 2" : "1 == 1",
                amount: hasPoints ? "floor(spent / 2)" : "0",
              });
            });
            reveal({ panel: "计算与条件", anchor: "formula:" + id });
          }}
        >
          <Plus />
          添加条件加值
        </button>
      </div>
      <p>
        {!numbers.length
          ? "先在「规则数据」新建数值表并添加可用记录，再设置条件加值。"
          : items.length >= 120
            ? "已达到每个规则包 120 条条件加值的上限。"
            : "点「配置条件」设置触发方式与加减点数。可引用其他数值项的最终值，也可批量生成一张换算表。"}
      </p>
      {items.map((item, index) => (
        <RuleEditor key={item.id} {...props} index={index} />
      ))}
    </>
  );
}
