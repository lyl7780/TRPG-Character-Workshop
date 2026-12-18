import { numericLabel } from "./data";
import { type Action } from "./engine";
import type { Workspace } from "./storage";
import {
  account,
  balance,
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
  const ledger = account(m.rules, d, pool.id);
  const items = d.snapshot.skills.filter((x) => eligible(m, pool, x.id));
  return (
    <div role="group" className="allocation" aria-label={pool.label}>
      <div className="roll row">
        <b>剩余{pool.label}</b>
        <small>{pool.spendAll ? "需用完" : "可保留"}</small>
        <span className="space" />
        <strong aria-live="polite">
          {left} / {pool.budget}
        </strong>
      </div>
      {pool.pricing && (
        <>
          <PriceSummary pool={pool} />
          <small className="purchaseNote">
            填写本池购买的等级，每项独立计价。
          </small>
          <SpendHint
            pool={pool}
            left={left}
            caps={items.map((x) => limitFor(pool, x.id))}
            ranks={items.map((x) => ledger[x.id] ?? 0)}
          />
        </>
      )}
      {items.map((x) => {
        const value = ledger[x.id] ?? 0;
        const cap = limitFor(pool, x.id);
        return (
          <div className="skill" key={x.id}>
            <div className="row">
              <strong>{numericLabel(m, x.id)}</strong>
              {cap < pool.budget && (
                <small>
                  本池上限 {cap}
                  {pool.pricing && " 级"}
                </small>
              )}
              <span className="space" />
              <PointsInput
                name={numericLabel(m, x.id)}
                value={value}
                locked={locked}
                failed={failed}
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
                </span>
              ))}{" "}
              ＝ {x.total}
            </small>
          </div>
        );
      })}
      <PurchaseHistory m={m} d={d} pool={pool} />
    </div>
  );
}
