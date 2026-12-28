import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChartNoAxesColumnIncreasing,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { maxTiers } from "../contracts";
import type { Pool } from "../mechanics";
import { hasLimits } from "../settlement";
import {
  affordable,
  costTo,
  firstUnspendable,
  pricingProblem,
  spendable,
  type Tier,
} from "../pricing";
import { PriceSummary, PriceBreakdown, priceRange } from "../PriceDetails";
import "./conditions.css";
import "./poolPricing.css";

type Props = {
  pool: Pool;
  budgets: number[];
  caps: number[];
  apply: (pricing?: Tier[]) => void;
};
const unit = [{ from: 1, cost: 1 }];

function PricingEditor({
  pool,
  budgets,
  caps,
  apply,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [draft, set] = useState(pool.pricing ?? unit);
  const lastStart = useRef<HTMLInputElement>(null);
  const count = useRef(draft.length);
  useLayoutEffect(() => {
    // Move focus once, during this append. A delayed animation frame could
    // otherwise take focus back from the next field while the author types.
    if (draft.length > count.current) lastStart.current?.focus();
    count.current = draft.length;
  }, [draft.length]);
  const [value, choose] = useState(String(Math.min(4, pool.budget)));
  const rank = Number(value);
  const sampleValid =
    value !== "" && Number.isInteger(rank) && rank >= 0 && rank <= 10000;
  const test = { ...pool, pricing: draft };
  const problem = pricingProblem(test);
  const max = problem ? 0 : affordable(test, pool.budget, Math.max(0, ...caps));
  const capacity =
    problem || !pool.spendAll
      ? pool.budget
      : spendable(test, caps, pool.budget);
  const cost = problem || !sampleValid ? 0 : costTo(test, rank);
  const gap =
    !problem && pool.spendAll && pool.budgetRoll
      ? firstUnspendable(test, caps, budgets)
      : undefined;
  const last = draft.at(-1)!;
  function edit(i: number, field: keyof Tier, v: string) {
    set(draft.map((t, j) => (i === j ? { ...t, [field]: Number(v) } : t)));
  }
  function add() {
    set([
      ...draft,
      {
        from: Math.min(10000, last.from + 2),
        cost: Math.min(10000, last.cost + 1),
      },
    ]);
  }
  return (
    <dialog
      ref={dialog}
      aria-label="设置购点价格"
      className="rollBatch conditionBuilder priceEditor"
      onClose={close}
    >
      <div className="row">
        <ChartNoAxesColumnIncreasing />
        <h2>设置购点价格</h2>
        <span className="space" />
        <button aria-label="关闭购点价格" onClick={close}>
          <X />
        </button>
      </div>
      <div className="conditionBody">
        <b>
          {pool.label} ·{" "}
          {pool.budgetRecords ? (
            "预算随最终值变化，以下仅按规约上限 10000 点试算"
          ) : (
            <>
              {pool.budgetRoll ? "预算 " + (budgets[0] ?? 0) + " – " : "共 "}
              {pool.budget} 点{pool.budgetRoll && "，以下按最高预算试算"}
            </>
          )}
        </b>
        <small>
          每项从第 1
          级独立计价。基础值、骰点和其他池的投入不影响单价。退点时从最高已购等级开始，按原价返还。
        </small>
        {hasLimits(pool) && (
          <small>
            这里按默认上限试算单项价格。应用价格后，可在「试分配」核对下限和前置选项。
          </small>
        )}
        <div className="row conditionHeading">
          <b>价格档位</b>
          <span className="space" />
          <button onClick={() => set(unit)}>
            <RotateCcw />
            恢复每级 1 点
          </button>
          <button
            disabled={
              !!problem || draft.length >= maxTiers || last.from >= 10000
            }
            onClick={add}
          >
            <Plus />
            添加档位
          </button>
        </div>
        <div className="tierList">
          <div className="tierRow tierLabels" aria-hidden="true">
            <span>起始等级</span>
            <span>每级花费</span>
            <span>适用范围</span>
          </div>
          {draft.map((tier, i) => (
            <div
              className="tierRow"
              key={i}
              role="group"
              aria-label={"第 " + (i + 1) + " 档"}
            >
              {(["from", "cost"] as const).map((k) => (
                <input
                  type="number"
                  key={k}
                  ref={
                    k === "from" && i === draft.length - 1
                      ? lastStart
                      : undefined
                  }
                  aria-label={k === "from" ? "起始等级" : "每级花费"}
                  min={1}
                  max={10000}
                  step={1}
                  inputMode="numeric"
                  value={tier[k] || ""}
                  disabled={k === "from" && i === 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => edit(i, k, e.target.value)}
                />
              ))}
              <span>{problem ? "—" : priceRange(draft, i)}</span>
              {i > 0 && (
                <button
                  className="icon"
                  aria-label={"删除第 " + (i + 1) + " 档"}
                  onClick={() => set(draft.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
        </div>
        {!problem && (
          <div className="conditionReview">
            <div className="row">
              <label>
                试买等级
                <input
                  type="number"
                  inputMode="numeric"
                  value={value}
                  min={0}
                  max={10000}
                  step={1}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => choose(e.target.value)}
                />
              </label>
              <span className="space" />
              {sampleValid && <b>共花费 {cost} 点</b>}
            </div>
            {sampleValid ? (
              <>
                <PriceBreakdown pool={test} from={0} to={rank} />
                <small>
                  单项最多可买 {max} 级
                  {rank > max ? " · 当前试算超过预算或单项上限" : ""}
                  {rank > 0
                    ? " · 退一级返还 " + (cost - costTo(test, rank - 1)) + " 点"
                    : ""}
                </small>
              </>
            ) : (
              <small>试买等级须为 0 到 10000 的整数</small>
            )}
          </div>
        )}
        {gap !== undefined ? (
          <small className="priceShort">
            预算为 {gap} 点时无法用完。请调整价格、上限或取消必须用完。
          </small>
        ) : (
          capacity < pool.budget && (
            <small className="priceShort">
              按当前档位和上限最多能分配 {capacity}{" "}
              点。请调整预算、档位、上限或取消必须用完。
            </small>
          )
        )}
      </div>
      <div className="row conditionFooter">
        {problem && <span role="alert">{problem}</span>}
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={!!problem}
          onClick={() => {
            apply(
              draft.length === 1 && draft[0].cost === 1 ? undefined : draft,
            );
            close();
          }}
        >
          应用价格
        </button>
      </div>
    </dialog>
  );
}

export function PoolPricing(props: Props) {
  const [open, show] = useState(false);
  return (
    <>
      <div className="row pricingSetting">
        {props.pool.pricing ? (
          <PriceSummary pool={props.pool} />
        ) : (
          <small>每级 1 点</small>
        )}
        <span className="space" />
        <button onClick={() => show(true)}>
          <ChartNoAxesColumnIncreasing />
          设置购点价格
        </button>
      </div>
      {open && <PricingEditor {...props} close={() => show(false)} />}
    </>
  );
}
