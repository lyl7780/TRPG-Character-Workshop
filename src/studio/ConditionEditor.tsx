import { useEffect, useRef, useState } from "react";
import {
  Code2,
  ListFilter,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
  Workflow,
} from "lucide-react";
import {
  compileModifier,
  usesPool,
  usesSource,
  type Inputs,
  type Modifier,
} from "../formula";
import {
  simpleRule,
  writeSimple,
  describeSimple,
  operators,
  maxClauses,
  type Clause,
  type Simple,
  type Metric,
  type MetricLabels,
  type Adjustment,
} from "./conditions";
import { BlueprintEditor } from "./BlueprintEditor";
import "./conditions.css";

export type ConditionProps = {
  rule: Modifier;
  target: string;
  choice?: string;
  labels: MetricLabels;
  available: Metric[];
  inputs: Inputs;
  paused?: boolean;
  options: ReadonlySet<string>;
  checkLinks: (rule: Modifier) => void;
  change: (fields: Partial<Modifier>) => void;
};
function Summary({
  model,
  labels,
  choice,
  target,
}: { model: Simple } & Pick<ConditionProps, "labels" | "choice" | "target">) {
  const { conditions, effect } = describeSimple(model, labels);
  return (
    <div className="conditionSummary">
      {choice && (
        <div className="conditionGate">
          <b>前提</b>
          <span>选择「{choice}」</span>
        </div>
      )}
      {(!choice || model.clauses.length > 0) && (
        <div>
          <b>
            {model.clauses.length < 2
              ? "条件"
              : model.join === "and"
                ? "全部"
                : "任一"}
          </b>
          <span>{conditions}</span>
        </div>
      )}
      <div className="conditionEffect">
        <b>效果</b>
        <span>
          {target} · {effect}
        </span>
      </div>
    </div>
  );
}
function Builder({
  model,
  rule,
  labels,
  available,
  inputs,
  paused,
  options,
  change,
  close,
  choice,
  target,
}: ConditionProps & { model: Simple; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [draft, update] = useState(model);
  const { clauses, amount } = draft;
  function edit(index: number, patch: Partial<Clause>) {
    update({
      ...draft,
      clauses: clauses.map((item, i) =>
        index === i ? { ...item, ...patch } : item,
      ),
    });
  }
  function adjust(amount: Adjustment) {
    update({ ...draft, amount });
  }
  const steps = available.filter((key) => key !== "bonus");
  function metrics(current: Metric, list: Metric[] = available) {
    return (
      <>
        {!list.includes(current) && (
          <option value={current} disabled>
            {labels[current]}
            {current === "source" ? "（请选择来源）" : "（当前为 0）"}
          </option>
        )}
        {list.map((key) => (
          <option value={key} key={key}>
            {labels[key]}
          </option>
        ))}
      </>
    );
  }
  let problem = "",
    result = "",
    patch: Pick<Modifier, "when" | "amount"> | undefined;
  try {
    patch = writeSimple(rule, draft);
    if (usesSource({ ...rule, ...patch }) && !available.includes("source"))
      throw Error("请先选择其他数值项作为引用来源");
    const evaluate = compileModifier({ ...rule, ...patch });
    const disabled = paused && usesPool(patch);
    const add = disabled ? undefined : evaluate(inputs, options);
    result = disabled
      ? "点数池已暂停 · 未触发"
      : add === undefined
        ? "未触发"
        : "触发 " + (add >= 0 ? "+" : "") + add;
  } catch (e) {
    problem = (e as Error).message;
  }
  function apply() {
    if (!patch || problem) return;
    if (rule.when !== patch.when || rule.amount !== patch.amount) change(patch);
    close();
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="conditionDialogTitle"
      className="rollBatch conditionBuilder"
      onClose={close}
    >
      <div className="row">
        <SlidersHorizontal />
        <h2 id="conditionDialogTitle">可视配置</h2>
        <span className="space" />
        <button aria-label="关闭可视配置" onClick={close}>
          <X />
        </button>
      </div>
      <div className="conditionBody">
        <small>
          {rule.label} · {target}
        </small>
        <div className="row conditionHeading">
          <b>满足条件</b>
          {clauses.length > 1 && (
            <select
              aria-label="条件关系"
              value={draft.join}
              onChange={(e) =>
                update({ ...draft, join: e.target.value as Simple["join"] })
              }
            >
              <option value="and">全部满足</option>
              <option value="or">任一满足</option>
            </select>
          )}
          <span className="space" />
          <button
            disabled={clauses.length >= maxClauses}
            onClick={() => {
              const metric =
                available.find((m) => !clauses.some((c) => c.metric === m)) ??
                available[0];
              update({
                ...draft,
                clauses: [...clauses, { metric, op: ">=", value: "1" }],
              });
            }}
          >
            <Plus />
            添加条件
          </button>
        </div>
        {!clauses.length && (
          <div className="emptyConditions">
            {choice
              ? "选中适用选项时生效，可再添加数值条件。"
              : "当前始终生效，可添加数值条件。"}
          </div>
        )}
        {clauses.map((c, index) => (
          <div
            className="clauseRow"
            role="group"
            aria-label={"条件 " + (index + 1)}
            key={index}
          >
            <select
              aria-label="比较项目"
              value={c.metric}
              onChange={(e) =>
                edit(index, { metric: e.target.value as Metric })
              }
            >
              {metrics(c.metric)}
            </select>
            <select
              aria-label="比较方式"
              value={c.op}
              onChange={(e) =>
                edit(index, { op: e.target.value as Clause["op"] })
              }
            >
              {Object.entries(operators).map(([symbol, label]) => (
                <option key={symbol} value={symbol}>
                  {label}
                </option>
              ))}
            </select>
            <input
              aria-label="比较值"
              type="number"
              step="1"
              value={c.value}
              onChange={(e) => edit(index, { value: e.target.value })}
            />
            <button
              aria-label={"移除条件 " + (index + 1)}
              onClick={() =>
                update({
                  ...draft,
                  clauses: clauses.filter((_, i) => i !== index),
                })
              }
            >
              <Trash2 />
            </button>
          </div>
        ))}
        {clauses.length >= maxClauses && (
          <small>
            可视配置支持 {maxClauses} 项条件。更复杂的组合可使用手写公式。
          </small>
        )}
        <div className="row conditionHeading">
          <b>触发后</b>
          <select
            aria-label="加值方式"
            value={amount.type}
            onChange={(e) =>
              adjust(
                e.target.value === "fixed"
                  ? { type: "fixed", value: "1" }
                  : {
                      type: "steps",
                      metric: steps.includes("spent") ? "spent" : steps[0],
                      every: "2",
                      rate: "1",
                    },
              )
            }
          >
            <option value="fixed">固定加减</option>
            <option value="steps">按步长计算</option>
          </select>
        </div>
        {amount.type === "fixed" ? (
          <div className="fixedChange">
            <label>
              加减点数
              <input
                type="number"
                step="1"
                value={amount.value}
                onChange={(e) => adjust({ ...amount, value: e.target.value })}
              />
            </label>
            <small>负数会扣减目标数值。</small>
          </div>
        ) : (
          <div className="stepChange">
            <label>
              计算依据
              <select
                value={amount.metric}
                onChange={(e) =>
                  adjust({
                    ...amount,
                    metric: e.target.value as typeof amount.metric,
                  })
                }
              >
                {metrics(amount.metric, steps)}
              </select>
            </label>
            <label>
              {amount.metric === "spent" && labels.spentUnit === "级"
                ? "每档等级"
                : "每档点数"}
              <input
                type="number"
                min="1"
                step="1"
                value={amount.every}
                onChange={(e) => adjust({ ...amount, every: e.target.value })}
              />
            </label>
            <label>
              每档加值
              <input
                type="number"
                min="1"
                step="1"
                value={amount.rate}
                onChange={(e) => adjust({ ...amount, rate: e.target.value })}
              />
            </label>
            <div>
              <label className="studioCheck">
                <input
                  type="checkbox"
                  checked={amount.cap !== undefined}
                  onChange={(e) =>
                    adjust({
                      ...amount,
                      cap: e.target.checked ? "3" : undefined,
                    })
                  }
                />
                限制加值上限
              </label>
              {amount.cap !== undefined && (
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label="加值上限"
                  value={amount.cap}
                  onChange={(e) => adjust({ ...amount, cap: e.target.value })}
                />
              )}
            </div>
            <div className="stepBase">
              <label className="studioCheck">
                <input
                  type="checkbox"
                  checked={amount.baseline !== undefined}
                  onChange={(e) =>
                    adjust({
                      ...amount,
                      baseline: e.target.checked ? "0" : undefined,
                    })
                  }
                />
                先减去基准值
              </label>
              {amount.baseline !== undefined && (
                <>
                  <input
                    aria-label="基准值"
                    min="0"
                    type="number"
                    step="1"
                    value={amount.baseline}
                    onChange={(e) =>
                      adjust({ ...amount, baseline: e.target.value })
                    }
                  />
                  <small>差值除以步长后向下取整，低于基准时会产生负数。</small>
                </>
              )}
            </div>
          </div>
        )}
        {!problem && (
          <div className="conditionReview" aria-live="polite">
            <Summary
              model={draft}
              labels={labels}
              target={target}
              choice={choice}
            />
            <small>
              当前试算 · {result}
              {Array.from(
                new Set([
                  ...clauses.map((c) => c.metric),
                  ...(amount.type === "steps" ? [amount.metric] : []),
                ]),
              ).map((m) => (
                <span key={m}>
                  {" "}
                  · {labels[m]} {inputs[m]}
                </span>
              ))}
            </small>
          </div>
        )}
      </div>
      <div className="row conditionFooter">
        {problem && <span role="alert">{problem}</span>}
        <button onClick={close}>取消</button>
        <button className="primary" disabled={!!problem} onClick={apply}>
          应用配置
        </button>
      </div>
    </dialog>
  );
}
export function ConditionEditor(props: ConditionProps) {
  const { rule, change } = props;
  const model = simpleRule(rule);
  const [blueprint, showBlueprint] = useState(false);
  const [formula, switchTo] = useState(!model);
  const [editing, edit] = useState(false);
  const manual = formula || !model;
  const unbound =
    model &&
    [...model.clauses, model.amount].some(
      (c) => "metric" in c && !props.available.includes(c.metric),
    );
  return (
    <div className="conditionFields">
      <div className="conditionHeader">
        {!manual ? (
          <Summary model={model} {...props} />
        ) : (
          <b>
            <Code2 />
            手写公式
          </b>
        )}
        <div className="row">
          {!manual && (
            <button onClick={() => edit(true)}>
              <SlidersHorizontal />
              配置条件
            </button>
          )}
          <button onClick={() => showBlueprint(true)}>
            <Workflow />
            逻辑蓝图
          </button>
          <button disabled={!model} onClick={() => switchTo(!manual)}>
            {manual ? (
              <>
                <ListFilter />
                返回可视配置
              </>
            ) : (
              <>
                <Code2 />
                手写公式
              </>
            )}
          </button>
        </div>
      </div>
      {unbound && (
        <small className="missingMetric">
          部分数据来源暂不可用，请核对引用值、掷骰、点数池与选项加值。
        </small>
      )}
      {manual && (
        <>
          {!model && (
            <small className="missingMetric">
              当前表达式无法完整转为可视配置，已保留原公式。可以打开逻辑蓝图或继续手写。
            </small>
          )}
          <div className="formPair">
            <label>
              触发条件
              <input
                spellCheck={false}
                maxLength={160}
                value={rule.when}
                onChange={(e) => {
                  switchTo(true);
                  change({ when: e.target.value });
                }}
              />
            </label>
            <label>
              加值公式
              <input
                spellCheck={false}
                maxLength={160}
                value={rule.amount}
                onChange={(e) => {
                  switchTo(true);
                  change({ amount: e.target.value });
                }}
              />
            </label>
          </div>
          <details className="formulaHelp">
            <summary>查看条件与公式写法</summary>
            <p>
              roll 为骰点，未掷为 0。base 为目标基础值，bonus 为选项加值。spent
              为本项在所选池购买的等级，paid 为本项实际花费，remaining
              为该池余额。每级 1 点时，等级与花费相同。
              选择「引用数值项」后，可用 <code>source</code>{" "}
              读取该项最终值。不能引用自身或形成循环。
            </p>
            <p>
              例如 <code>roll &gt;= 10 and spent &gt;= 2</code>{" "}
              要求两项同时成立。支持 &gt;、&lt;、&gt;=、&lt;=、==、!= 和
              and、or、not。
            </p>
            <p>
              支持加减乘除、括号、min、max、floor 和
              ceil。除数填写正整数，除法结果要取整。例如{" "}
              <code>min(3, floor(spent / 2))</code> 每买两级加一，最多加三。
            </p>
          </details>
        </>
      )}
      {blueprint && (
        <BlueprintEditor
          {...props}
          close={() => showBlueprint(false)}
          apply={(patch) => {
            if (patch.when !== rule.when || patch.amount !== rule.amount)
              change(patch);
            switchTo(!simpleRule({ ...rule, ...patch }));
            showBlueprint(false);
          }}
        />
      )}
      {editing && model && (
        <Builder {...props} model={model} close={() => edit(false)} />
      )}
    </div>
  );
}
