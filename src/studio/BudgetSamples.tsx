import { useState } from "react";
import { numericRows, numericLabel } from "../data";
import type { Definition } from "../contracts";
import {
  budgetFromValues,
  contributionRange,
  rollRules,
  type Pool,
  type RollRecord,
} from "../mechanics";

// Both Studio calculators accept an explicit total. Guess only direct dice,
// never mutate the MOD or pretend to execute effects outside the trial.
function initial(d: Definition, id: string, base: number) {
  try {
    return rollRules(d.rules).reduce((n, r) => {
      const range = contributionRange(r, id);
      return n + (range ? Math.round((range.min + range.max) / 2) : 0);
    }, base);
  } catch {
    return base;
  }
}
export function useBudgetSamples(
  d: Definition,
  pool: Pool | undefined,
  payers: Pool[],
  rolls: RollRecord[],
  caption = "模拟最终值",
) {
  const [scores, setScores] = useState<Record<string, number>>({});
  const all = pool ? [pool, ...payers] : [];
  const ids = [
    ...new Set(all.flatMap((p) => p.budgetRecords?.map((l) => l.record) ?? [])),
  ];
  const rows = ids.length ? numericRows(d) : [];
  const values = Object.fromEntries(
    ids.map((id) => [
      id,
      scores[id] ?? initial(d, id, rows.find((r) => r.id === id)?.base ?? 0),
    ]),
  );
  const amount = (p: Pool) => budgetFromValues(d.rules, p, rolls, values);
  const payments = (pool?.jointCosts ?? []).map((c) => {
    const payer = payers.find((p) => p.id === c.pool);
    const total = payer && amount(payer);
    return {
      ...c,
      label: payer?.label ?? "失效点数池",
      ready: total !== undefined,
      remaining: total ?? 0,
    };
  });
  const invalid = all.some((p) => p.budgetRecords && amount(p) === undefined);
  const fields = !!ids.length && (
    <div className="previewScores">
      <small>
        直接填写假设的最终值。初值仅取基础值和直接骰点的区间中点，选项与公式联动请用「试跑」。
      </small>
      {ids.map((id) => (
        <label key={id}>
          {caption} · {numericLabel(d, id)}
          <input
            type="number"
            step={1}
            value={values[id]}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) =>
              setScores({
                ...scores,
                [id]: Math.trunc(Number(e.target.value) || 0),
              })
            }
          />
        </label>
      ))}
      {invalid && (
        <small role="alert">
          请检查模拟骰点和最终值，各池预算须为 0 至 10000 点。
        </small>
      )}
    </div>
  );
  return { fields, invalid, payments, budget: pool ? amount(pool) : undefined };
}
