import type { Mod } from "./contracts";
import { numericLabel } from "./data";
import type { Draft } from "./engine";
import type { Pool, PoolRule } from "./mechanics";
import { bill, costTo, spendable, type Tier } from "./pricing";
import "./pricing.css";

export function priceRange(tiers: Tier[], index: number) {
  const start = tiers[index].from;
  const end = tiers[index + 1]?.from;
  return !end
    ? "第 " + start + " 级起"
    : end === start + 1
      ? "第 " + start + " 级"
      : "第 " + start + "–" + (end - 1) + " 级";
}
export function PriceSummary({ pool }: { pool: PoolRule }) {
  const tiers = pool.pricing;
  if (!tiers) return null;
  const lines = (
    <div className="priceRanges">
      {tiers.map((t, i) => (
        <span key={i}>
          {priceRange(tiers, i)} · 每级 <b>{t.cost}</b> 点
        </span>
      ))}
    </div>
  );
  return tiers.length <= 3 ? (
    lines
  ) : (
    <details className="priceLog">
      <summary>查看全部 {tiers.length} 档价格</summary>
      {lines}
    </details>
  );
}

export function RankPrice({
  pool,
  rank,
  cap,
  left,
}: {
  pool: PoolRule;
  rank: number;
  cap: number;
  left: number;
}) {
  if (!pool.pricing) return null;
  const total = costTo(pool, rank);
  const next = costTo(pool, rank + 1) - total;
  return (
    <small className="rankPrice">
      <b>
        已买 {rank} 级 · 花费 {total} 点
      </b>
      {rank < cap ? (
        <span className={next > left ? "priceShort" : ""}>
          下一级 {next} 点{next > left ? "（差 " + (next - left) + " 点）" : ""}
        </span>
      ) : (
        <span>已达上限</span>
      )}
      {rank > 0 && <span>退一级返还 {total - costTo(pool, rank - 1)} 点</span>}
    </small>
  );
}

// The player may still edit a temporary dead end. Warn early and let them
// choose what to refund rather than silently changing a different target.
export function SpendHint({
  pool,
  caps,
  ranks,
  left,
}: {
  pool: Pool;
  caps: number[];
  ranks: number[];
  left: number;
}) {
  if (!pool.pricing || !pool.spendAll || !left || !ranks.some(Boolean))
    return null;
  const best = spendable(pool, caps, left, ranks);
  if (best === left) return null;
  return (
    <small className="priceShort" role="status">
      按当前分配还会剩 {left - best} 点用不完，请先退回部分等级再分配。
    </small>
  );
}

export function PriceBreakdown({
  pool,
  from,
  to,
}: {
  pool: PoolRule;
  from: number;
  to: number;
}) {
  const parts = bill(pool, from, to);
  if (!parts.length) return null;
  return (
    <small className="priceBreakdown">
      {parts
        .map(
          (p) =>
            (p.start === p.end
              ? "第 " + p.start + " 级"
              : "第 " + p.start + "–" + p.end + " 级") +
            "（" +
            (p.end - p.start + 1) +
            " × " +
            p.cost +
            " 点）",
        )
        .join(" ＋ ")}
    </small>
  );
}

export function PurchaseHistory({
  m,
  d,
  pool,
  target,
}: {
  m: Mod;
  d: Draft;
  pool: Pool;
  target?: string;
}) {
  if (!pool.pricing) return null;
  const entries = d.purchases?.filter(
    (e) => e.pool === pool.id && (!target || target === e.target),
  );
  if (!entries?.length) return null;
  return (
    <details className="priceLog">
      <summary>
        {pool.label} · 购点明细（{entries.length} 笔）
      </summary>
      <ol reversed>
        {entries.reverse().map((e) => (
          <li key={e.actionId}>
            <div>
              <span>
                {!target && numericLabel(m, e.target) + " · "}
                {e.from} → {e.to} 级
              </span>
              <b className={e.delta < 0 ? "refunded" : ""}>
                {e.delta < 0 ? "返还" : "花费"} {Math.abs(e.delta)} 点
              </b>
            </div>
            <PriceBreakdown pool={pool} from={e.from} to={e.to} />
            {e.sourceAttempt !== undefined && (
              <small>预算依据 · 第 {e.sourceAttempt} 次掷骰后采用的结果</small>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
