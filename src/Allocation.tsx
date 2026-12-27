import { numericLabel } from "./data";
import { type Action } from "./engine";
import type { Workspace } from "./storage";
import {
  account,
  paymentSources,
  eligible,
  limitFor,
  sourceName,
  type Pool,
} from "./mechanics";
import { PointsInput } from "./PointsInput";
import { inspectBudget, limitText, visibleDraft } from "./sourceReport";
import { useSourceDialog } from "./ValueSources";
import { buyingLimit, incoming, shareFor } from "./settlement";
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
  locked,
  failed,
  send,
}: {
  ws: Workspace;
  pool: Pool;
  locked: boolean;
  failed: boolean;
  send: (a: Action) => void;
}) {
  const { mod: m } = ws;
  const d = visibleDraft(m, ws.draft);
  const { inputs, budget = 0, remaining: left = 0 } = inspectBudget(m, d, pool);
  const { open, dialog } = useSourceDialog({ def: m, draft: ws.draft });
  const waitingFor = inputs.filter((v) => v.total === undefined);
  const waiting = !!waitingFor.length;
  const sources = paymentSources(m.rules, d, pool);
  const blocked = waiting || sources.some((s) => !s.ready);
  const buyers = incoming(m.rules, pool.id);
  const ledger = account(m.rules, d, pool.id);
  const items = d.snapshot.skills.filter((x) => eligible(m, pool, x.id));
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
          {waiting ? "待掷骰" : left + " / " + budget}
        </strong>
      </div>
      {!!inputs.length && (
        <small className="budgetTrace">
          {waiting
            ? "请先投掷「" +
              waitingFor.map((v) => v.label).join("」「") +
              "」，再分配点数。"
            : "预算 " +
              budget +
              " ＝ 固定 " +
              pool.budget +
              inputs
                .map(
                  (v) =>
                    " ＋「" + v.label + "」" + v.total + " × " + v.multiplier,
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
      <JointSummary sources={sources} />
      {!!buyers.length && (
        <div className="jointSummary">
          {buyers.map(({ buyer, link }) => (
            <div key={buyer.id}>
              <span>「{buyer.label}」联合扣费</span>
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
          {!buyers.length && (
            <SpendHint
              pool={pool}
              left={left}
              caps={items.map((x) => limitFor(pool, x.id, budget))}
              ranks={items.map((x) => ledger[x.id] ?? 0)}
            />
          )}
        </>
      )}
      {items.map((x) => {
        const value = ledger[x.id] ?? 0;
        const cap = limitFor(pool, x.id, budget);
        const maximum = buyingLimit(pool, left, value, cap, sources);
        const hint = limitText(
          pool,
          x.id,
          value,
          blocked ? undefined : maximum,
        );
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
              <strong>{numericLabel(m, x.id)}</strong>
              {hint && <small className="limitHint">{hint}</small>}
              <span className="space" />
              <PointsInput
                name={numericLabel(m, x.id)}
                value={value}
                locked={locked || blocked}
                failed={failed || blocked}
                priced={!!pool.pricing}
                max={maximum}
                apply={(amount) =>
                  send({
                    action: "allocation.set",
                    payload: { pool: pool.id, target: x.id, amount },
                  })
                }
              />
            </div>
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
