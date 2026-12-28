import type { Definition } from "./contracts";
import { numericLabel } from "./data";
import type { Draft } from "./engine";
import { fundedBudget, poolRules, type Pool, type PoolRule } from "./mechanics";
import {
  chargeAt,
  chargeGroups,
  type PaymentSource,
  hasSharedLedger,
} from "./settlement";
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
  if (
    !pool.pricing ||
    !pool.spendAll ||
    left <= 0 ||
    ranks.some((rank, i) => rank > caps[i]) ||
    !ranks.some(Boolean)
  )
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

export function JointSummary({ sources }: { sources: PaymentSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="jointSummary">
      {sources.map((v) => (
        <div key={v.pool}>
          <span>
            {v.unit
              ? "每项" +
                (v.basis === "rank"
                  ? "每升 " + v.unit.size + " 级"
                  : "在本池每花 " + v.unit.size + " 点")
              : v.basis === "rank"
                ? "每升 1 级"
                : "本池每花 1 点"}
            ，同时扣「{v.label}」{v.cost} 点
            {v.unit &&
              (v.unit.rounding === "floor" ? "，满一组才扣" : "，不足也算一组")}
          </span>
          <b>
            {v.ready
              ? "剩余 " + v.remaining + " 点"
              : (v.unavailable ?? "待掷骰")}
          </b>
        </div>
      ))}
    </div>
  );
}
export function JointPrice({
  pool,
  rank,
  cap,
  sources,
}: {
  pool: PoolRule;
  rank: number;
  cap: number;
  sources: PaymentSource[];
}) {
  if (!sources.length) return null;
  return (
    <div className="additionalPrice">
      {sources.map((c) => {
        const cost = (n: number) => chargeAt(pool, c, n);
        const basis = c.basis === "rank" ? rank : costTo(pool, rank);
        const next = cost(rank + 1) - cost(rank);
        const refund = rank > 0 ? cost(rank) - cost(rank - 1) : 0;
        return (
          <small key={c.pool}>
            <b>
              {c.label} · 已扣 {cost(rank)} 点
            </b>
            {c.unit && (
              <span>
                {c.basis === "rank"
                  ? "已购 " + basis + " 级"
                  : "主池已花 " + basis + " 点"}
                {" · 计 " + chargeGroups(c, basis) + " 组"}
              </span>
            )}
            {!c.ready ? (
              <span>
                {c.unavailable === "预算异常"
                  ? "请调整预算来源数值或倍率"
                  : "还需完成预算掷骰"}
              </span>
            ) : (
              rank < cap && (
                <span className={next > c.remaining ? "priceShort" : ""}>
                  {next ? "下一级 " + next + " 点" : "下一级不另扣"}
                  {next > c.remaining
                    ? "（差 " + (next - c.remaining) + " 点）"
                    : ""}
                </span>
              )
            )}
            {rank > 0 && (
              <span>
                {refund ? "退一级返还 " + refund + " 点" : "退一级不返还"}
              </span>
            )}
          </small>
        );
      })}
    </div>
  );
}

export function PurchaseHistory({
  m,
  d,
  pool,
  target,
}: {
  m: Definition;
  d: Draft;
  pool: Pool;
  target?: string;
}) {
  if (!pool.pricing && !hasSharedLedger(m.rules)) return null;
  const pools = poolRules(m.rules);
  const entries = d.purchases?.filter(
    (e) =>
      (e.pool === pool.id || e.charges?.some((c) => c.pool === pool.id)) &&
      (!target || target === e.target),
  );
  if (!entries?.length) return null;
  return (
    <details className="priceLog">
      <summary>
        {pool.label} · 购点明细（{entries.length} 笔）
      </summary>
      <ol reversed>
        {entries.reverse().map((e) => {
          const owner = pools.find((p) => p.id === e.pool)!;
          const own = pool.id === e.pool;
          const delta = own
            ? e.delta
            : e.charges!.find((c) => c.pool === pool.id)!.delta;
          return (
            <li key={JSON.stringify([e.actionId, e.target])}>
              <div>
                <span>
                  {e.release && "暂停退回 · "}
                  {!own && owner.label + "联动 · "}
                  {!target && numericLabel(m, e.target) + " · "}
                  {e.from} → {e.to} {owner.pricing ? "级" : "点"}
                </span>
                <b className={delta < 0 ? "refunded" : ""}>
                  {delta
                    ? (delta < 0 ? "返还 " : "花费 ") + Math.abs(delta) + " 点"
                    : "余额不变"}
                </b>
              </div>
              {own && pool.pricing && (
                <PriceBreakdown pool={pool} from={e.from} to={e.to} />
              )}
              {own &&
                e.charges?.map((c) => (
                  <small key={c.pool}>
                    「{pools.find((v) => v.id === c.pool)?.label}」
                    {c.delta
                      ? (c.delta < 0 ? "同步返还 " : "同步扣除 ") +
                        Math.abs(c.delta) +
                        " 点"
                      : "余额不变"}
                  </small>
                ))}
              {own && e.budgetAtPurchase !== undefined && (
                <small>当时预算 · {e.budgetAtPurchase} 点</small>
              )}
              {hasSharedLedger(m.rules) &&
                !e.release &&
                pool.budgetRoll &&
                !pool.budgetRecords && (
                  <small>
                    当时预算 ·{" "}
                    {fundedBudget(
                      m.rules,
                      pool,
                      d.rolls.filter((r) => r.revision! < e.revision),
                    )}{" "}
                    点
                  </small>
                )}
              {e.sourceAttempt !== undefined && (
                <small>
                  预算依据 · 第 {e.sourceAttempt} 次掷骰后采用的结果
                </small>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
