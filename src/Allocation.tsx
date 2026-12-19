import { numericLabel } from "./data";
import { type Action } from "./engine";
import type { Workspace } from "./storage";
import {
  account,
  balance,
  budgetFor,
  eligible,
  limitFor,
  sourceName,
  type Pool,
} from "./mechanics";
import { PointsInput } from "./PointsInput";
import { affordable, costTo } from "./pricing";
import {
  PriceSummary,
  PurchaseHistory,
  RankPrice,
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
  const { mod: m, draft: d } = ws;
  const left = balance(m.rules, d, pool);
  const budget = budgetFor(m.rules, pool, d.rolls);
  const linkedRoll = pool.budgetRoll;
  const rollLabel =
    linkedRoll && m.model.fields.find((f) => f.id === linkedRoll.target)?.label;
  const rolled = linkedRoll && d.snapshot.values[linkedRoll.target];
  const waiting = !!linkedRoll && rolled === undefined;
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
      <div className="roll row">
        <b>剩余{pool.label}</b>
        <small>{pool.spendAll ? "需用完" : "可保留"}</small>
        <span className="space" />
        <strong aria-live="polite">
          {waiting ? "待掷骰" : left + " / " + budget}
        </strong>
      </div>
      {linkedRoll && (
        <small className="budgetTrace">
          {waiting
            ? "请先投掷「" + rollLabel + "」，再分配点数。"
            : "预算 " +
              budget +
              " ＝ 固定 " +
              pool.budget +
              " ＋「" +
              rollLabel +
              "」" +
              rolled +
              " × " +
              linkedRoll.multiplier}
        </small>
      )}
      {pool.pricing && (
        <>
          <PriceSummary pool={pool} />
          <small className="purchaseNote">
            填写本池购买的等级，每项独立计价。
          </small>
          <SpendHint
            pool={pool}
            left={left}
            caps={items.map((x) => limitFor(pool, x.id, budget))}
            ranks={items.map((x) => ledger[x.id] ?? 0)}
          />
        </>
      )}
      {items.map((x) => {
        const value = ledger[x.id] ?? 0;
        const cap = limitFor(pool, x.id, budget);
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
              {cap < budget && (
                <small>
                  本池上限 {cap}
                  {pool.pricing && " 级"}
                </small>
              )}
              <span className="space" />
              <PointsInput
                name={numericLabel(m, x.id)}
                value={value}
                locked={locked || waiting}
                failed={failed || waiting}
                priced={!!pool.pricing}
                max={affordable(pool, costTo(pool, value) + left, cap)}
                apply={(amount) =>
                  send({
                    action: "allocation.set",
                    payload: { pool: pool.id, target: x.id, amount },
                  })
                }
              />
            </div>
            <RankPrice pool={pool} rank={value} cap={cap} left={left} />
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
                  ＋ {sourceName(m, e.source, e.field)} {e.add}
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
