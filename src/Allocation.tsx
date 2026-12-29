import { numericLabel } from "./data";
import { type Action } from "./engine";
import type { Workspace } from "./storage";
import {
  account,
  paymentSources,
  eligible,
  sourceName,
  type Pool,
} from "./mechanics";
import { PointsInput } from "./PointsInput";
import { inspectBudget, limitText, visibleDraft } from "./sourceReport";
import { useSourceDialog } from "./ValueSources";
import { activeChoices } from "./choiceGroups";
import {
  boundsText,
  conditionText,
  poolBounds,
  rankIssue,
  rankUnit,
  allocationAdvice,
} from "./limits";
import {
  buyingLimit,
  incoming,
  shareFor,
  hasLimits,
  hasLiveRules,
} from "./settlement";
import {
  PriceSummary,
  PurchaseHistory,
  RankPrice,
  JointPrice,
  JointSummary,
  SpendHint,
} from "./PriceDetails";

export function Allocation({
  ws,
  pool,
  minimum,
  locked,
  failed,
  send,
}: {
  ws: Workspace;
  pool: Pool;
  minimum?: Record<string, number>;
  locked: boolean;
  failed: boolean;
  send: (a: Action) => void;
}) {
  const { mod: m } = ws;
  const d = visibleDraft(m, ws.draft);
  const report = inspectBudget(m, d, pool);
  const {
    inputs,
    records,
    budget = 0,
    remaining: left = 0,
    paid,
    held,
    issue,
    missing,
  } = report;
  const { open, dialog } = useSourceDialog({ def: m, draft: ws.draft });
  const waiting = report.budget === undefined;
  const limited = hasLimits(pool);
  const bounds = poolBounds(m, pool, pool.limits ? activeChoices(m, d) : d);
  const capFor = (id: string) => Math.min(budget, bounds(id).max ?? budget);
  const sources = paymentSources(m.rules, d, pool);
  const blocked = waiting || sources.some((s) => !s.ready);
  const buyers = incoming(m.rules, pool.id);
  const ledger = account(m.rules, d, pool.id);
  const items = d.snapshot.skills.filter((x) => eligible(m, pool, x.id));
  const advice =
    hasLiveRules(pool) && !blocked
      ? allocationAdvice(
          pool,
          items,
          bounds,
          ledger,
          left,
          sources,
          !!buyers.length,
        )
      : "";
  const linked = new Map<string, typeof items>();
  for (const row of d.snapshot.skills) {
    for (const source of row.sources) {
      if (!source.read) continue;
      const id = source.read.record;
      const targets = linked.get(id) ?? [];
      if (!targets.includes(row)) targets.push(row);
      linked.set(id, targets);
    }
  }
  return (
    <div role="group" className="allocation" aria-label={pool.label}>
      {dialog}
      <div className="roll row">
        <b>剩余{pool.label}</b>
        <small>{pool.spendAll ? "需用完" : "可保留"}</small>
        <button
          type="button"
          className="budgetInfo"
          aria-label={"查看" + pool.label + "的预算来源"}
          aria-haspopup="dialog"
          onClick={() => open?.({ kind: "pool", id: pool.id })}
        >
          预算明细
        </button>
        <span className="space" />
        <strong aria-live="polite">
          {waiting
            ? missing.length
              ? "待掷骰"
              : "预算异常"
            : left + " / " + budget}
        </strong>
      </div>
      {pool.activeWhen && (
        <small className="budgetTrace">
          启用条件 · {conditionText(m, pool.activeWhen)}
        </small>
      )}
      {(!!inputs.length || !!records.length) && (
        <small className="budgetTrace">
          {waiting
            ? issue + (missing.length ? "，再分配点数。" : "。")
            : "预算 " +
              budget +
              " ＝ 固定 " +
              pool.budget +
              inputs
                .map(
                  (v) =>
                    " ＋「" + v.label + "」" + v.total + " × " + v.multiplier,
                )
                .join("") +
              records
                .map(
                  (v) =>
                    " ＋「" +
                    v.label +
                    "」最终值 " +
                    v.total +
                    " × " +
                    v.multiplier,
                )
                .join("")}
          {!waiting &&
            inputs.map(
              ({ comparison: c, total, target }) =>
                c &&
                c.value !== total && (
                  <span className="traceHint" key={target}>
                    {c.label}最终值为 {c.value}，预算仍按采用的骰点 {total}{" "}
                    计算。
                  </span>
                ),
            )}
        </small>
      )}
      {left < 0 && (
        <div className="budgetWarning" role="status">
          预算 {budget} 点，已花 {paid} 点{held > 0 && "，暂留 " + held + " 点"}
          ，还需退回 {-left} 点。已保留原投入，请自行选择从哪些项目退回。
        </div>
      )}
      {waiting && paid + held > 0 && (
        <div className="budgetWarning" role="status">
          已保留原投入 {paid + held} 点。预算恢复前只能退回点数。
        </div>
      )}
      {advice && (
        <small className="refundNotice" role="status">
          {advice}
        </small>
      )}
      <JointSummary sources={sources} />
      {!!buyers.length && (
        <div className="jointSummary">
          {buyers.map(({ buyer, link }) => (
            <div key={buyer.id}>
              <span>
                「{buyer.label}」
                {d.snapshot.suspended?.includes(buyer.id)
                  ? "已暂停 · 暂留"
                  : "联合扣费"}
              </span>
              <b>{shareFor(account(m.rules, d, buyer.id), buyer, link)} 点</b>
            </div>
          ))}
          {!items.length && (
            <small>本池仅用于联合扣费。退款请调整对应点数池的投入。</small>
          )}
        </div>
      )}
      {pool.pricing && !!items.length && (
        <>
          <PriceSummary pool={pool} />
          <small className="purchaseNote">
            填写本池购买的等级，每项独立计价。
          </small>
          {!buyers.length && !hasLiveRules(pool) && (
            <SpendHint
              pool={pool}
              left={left}
              caps={items.map((x) => capFor(x.id))}
              ranks={items.map((x) => ledger[x.id] ?? 0)}
            />
          )}
        </>
      )}
      {items.map((x) => {
        const value = ledger[x.id] ?? 0;
        const range = bounds(x.id);
        const cap = capFor(x.id);
        const conflict = range.min > (range.max ?? 10000);
        const maximum =
          blocked || conflict
            ? 0
            : buyingLimit(pool, left, value, cap, sources);
        const problem = limited ? rankIssue(pool, value, range) : "";
        const name = numericLabel(m, x.id);
        const apply = (amount: number) =>
          send({
            action: "allocation.set",
            payload: { pool: pool.id, target: x.id, amount },
          });
        const hint = limited
          ? [
              boundsText(m, pool, range),
              !blocked && !conflict && value <= maximum
                ? "还可" +
                  (pool.pricing ? "买 " : "投 ") +
                  (maximum - value) +
                  rankUnit(pool)
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : limitText(pool, x.id, value, blocked ? undefined : maximum);
        const related = linked.get(x.id);
        const results = related && (
          <small className="relatedTotals">
            {related.map((row) => (
              <span key={row.id}>
                {numericLabel(m, row.id)} <b>{row.total}</b>
              </span>
            ))}
          </small>
        );
        return (
          <div className="skill" key={x.id}>
            <div className="row">
              <div className="allocationTitle">
                <strong>{name}</strong>
                {hint && <small className="limitHint">{hint}</small>}
              </div>
              <PointsInput
                name={name}
                value={value}
                min={minimum?.[x.id]}
                supplemental={!!minimum}
                locked={locked}
                failed={failed || ((blocked || conflict) && !value)}
                priced={!!pool.pricing}
                max={maximum}
                apply={apply}
              />
            </div>
            {!!problem && (
              <div className="rankNotice">
                <small>{problem}</small>
                {!conflict && value < range.min && range.min <= maximum && (
                  <button
                    type="button"
                    disabled={locked || failed}
                    aria-label={name + "补到下限"}
                    onClick={() => apply(range.min)}
                  >
                    补到下限
                  </button>
                )}
                {!conflict &&
                  range.max !== undefined &&
                  value > range.max &&
                  range.max >= (minimum?.[x.id] ?? 0) && (
                    <button
                      type="button"
                      disabled={locked || failed}
                      aria-label={name + "退至上限"}
                      onClick={() => apply(range.max!)}
                    >
                      退至上限
                    </button>
                  )}
              </div>
            )}
            <RankPrice pool={pool} rank={value} cap={cap} left={left} />
            <JointPrice pool={pool} rank={value} cap={cap} sources={sources} />
            <p>{x.description}</p>
            <small>
              基础 {x.base} ＋{" "}
              {pool.pricing
                ? "本池等级"
                : d.snapshot.pools
                  ? "本池投入"
                  : "投入"}{" "}
              {value}
              {x.spent !== value && (
                <span> ＋ 其他池投入 {x.spent - value}</span>
              )}
              {x.growth !== undefined && <span> ＋ 成长 {x.growth}</span>}
              {x.sources.map((e, j) => (
                <span key={j}>
                  {" "}
                  ＋ {sourceName(m, e.source, e.field, e.target)} {e.add}
                  {e.read && (
                    <>
                      （{numericLabel(m, e.read.record)} {e.read.value}）
                    </>
                  )}
                </span>
              ))}{" "}
              ＝ {x.total}
            </small>
            {related && related.length > 3 ? (
              <details className="manyTotals">
                <summary>关联数值 · {related.length} 项</summary>
                {results}
              </details>
            ) : (
              results
            )}
          </div>
        );
      })}
      <PurchaseHistory m={m} d={d} pool={pool} />
    </div>
  );
}
