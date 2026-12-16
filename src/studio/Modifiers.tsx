import { numericRows, numericLabel, optionEntries, optionKey } from "../data";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { type Change, type Project, uid, requireSpec } from "./project";
import { poolRules, eligible, limitFor, rollRules } from "../mechanics";
import { type Modifier, compileModifier } from "../formula";

type Props = { p: Project; change: Change };
function RuleEditor({ p, change, index }: { index: number } & Props) {
  const { rules } = p.def;
  const numbers = numericRows(p.def),
    options = optionEntries(p.def);
  const rule = rules.modifiers![index];
  const skill = numbers.find((s) => s.id === rule.target);
  const [roll, setRoll] = useState(12);
  const [spent, setSpent] = useState(2);
  const [testId, setTestId] = useState("");
  const selected = rule.selected
    ? optionKey(rule.selected.field, rule.selected.row)
    : "";
  const test = selected || testId;
  const pools = poolRules(rules);
  const pool = pools.find((p) => p.id === rule.pool) ?? pools[0];
  const rolls = rollRules(rules);
  const source = rolls.find((v) => v.target === rule.rollTarget) ?? rules.roll;
  const maximum =
    pool && eligible(p.def, pool, rule.target)
      ? limitFor(pool, rule.target)
      : 0;
  const points = Math.min(spent, maximum);
  const bonus = rules.effects
    .filter(
      (e) => optionKey(e.field!, e.source) === test && e.target === rule.target,
    )
    .reduce((n, e) => n + e.add, 0);
  function patch(fields: Partial<Modifier>) {
    change((next) => {
      const item = next.def.rules.modifiers![index];
      Object.assign(item, fields);
      if (!item.selected) delete item.selected;
      if (!item.pool) delete item.pool;
      if (!item.rollTarget) delete item.rollTarget;
      if (item.pool || item.rollTarget) requireSpec(next.def, "0.2.3");
    });
  }
  function result() {
    if (!skill) return <span role="alert">请选择数值项</span>;
    try {
      const add = compileModifier(rule)(
        {
          roll: rolls.length ? roll : 0,
          base: skill.base,
          spent: points,
          remaining: (pool?.budget ?? 0) - points,
          bonus,
        },
        new Set([test]),
      );
      return (
        <output>
          {add === undefined ? "未触发" : "触发 " + (add >= 0 ? "+" : "") + add}{" "}
          · {skill.name} {skill.base + points + bonus + (add ?? 0)}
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
      {(rolls.length > 1 || pools.length > 1) && (
        <div className="formPair">
          {rolls.length > 1 && (
            <label>
              公式中的 roll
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
              公式中的 spent 和 remaining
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
      <div className="formPair">
        <label>
          触发条件
          <input
            spellCheck={false}
            maxLength={160}
            value={rule.when}
            onChange={(e) => patch({ when: e.target.value })}
          />
        </label>
        <label>
          加值公式
          <input
            spellCheck={false}
            maxLength={160}
            value={rule.amount}
            onChange={(e) => patch({ amount: e.target.value })}
          />
        </label>
      </div>
      <div className="formulaTest">
        <div className="row">
          <b>单条试算</b>
          <span className="space" />
          {result()}
        </div>
        <div className="testVars">
          <label>
            试算选项
            <select
              disabled={!!selected}
              value={test}
              onChange={(e) => setTestId(e.target.value)}
            >
              <option value="">不选</option>
              {options.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            模拟骰点
            <input
              type="number"
              disabled={!rolls.length}
              value={rolls.length ? roll : 0}
              min={0}
              max={98901}
              onChange={(e) =>
                setRoll(
                  Math.max(0, Math.min(98901, Math.round(+e.target.value))),
                )
              }
            />
          </label>
          <label>
            模拟投入
            <input
              type="number"
              disabled={!maximum}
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
        </div>
        <small>
          基础 {skill?.base}　选项加值 {bonus}　剩余{" "}
          {(pool?.budget ?? 0) - points}
          　仅试算当前选项、所选池和本条公式。
        </small>
      </div>
    </div>
  );
}
export function Modifiers({ p, change }: Props) {
  const items = p.def.rules.modifiers ?? [];
  return (
    <>
      <div className="row">
        <h3>条件加值</h3>
        <span className="space" />
        <button
          disabled={items.length >= 120 || !numericRows(p.def).length}
          onClick={() =>
            change((next) => {
              requireSpec(next.def, "0.2.0");
              (next.def.rules.modifiers ??= []).push({
                id: uid("modifier"),
                target: numericRows(next.def)[0].id,
                label: "条件加值 " + (items.length + 1),
                when: "spent >= 2",
                amount: "floor(spent / 2)",
              });
            })
          }
        >
          <Plus />
          添加条件加值
        </button>
      </div>
      <p>
        满足条件时自动计入数值项。改变选项或点数后重新计算，各条加值相互独立。
      </p>
      {!!items.length && (
        <div className="formulaHelp">
          <small>
            roll 骰点（未掷为 0）　base 数值项基础　spent
            本数值项在所选池的投入　bonus 选项加值　remaining 所选池剩余
          </small>
          <details>
            <summary>查看条件与公式写法</summary>
            <p>
              例如 <code>roll &gt;= 10 and spent &gt;= 2</code>
              ，同时满足两项时生效。支持 &gt;、&lt;、&gt;=、&lt;=、==、!= 和
              and、or、not。
            </p>
            <p>
              支持加减乘除、括号、min、max、floor 和
              ceil。除数填写正整数，除法结果要取整。例如{" "}
              <code>min(3, floor(spent / 2))</code> 每投入两点加一，最多加三。
            </p>
          </details>
        </div>
      )}
      {items.map((item, index) => (
        <RuleEditor key={item.id} p={p} change={change} index={index} />
      ))}
    </>
  );
}
