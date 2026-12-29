import type { Definition } from "./contracts";
import { supports } from "./contracts";
import { type Picks, type Selection } from "./data";
import {
  rollRules,
  effectiveRoll,
  poolRules,
  unavailableBudget,
} from "./mechanics";
import { numberInputs } from "./numberInputs";
export { numberInputs } from "./numberInputs";
import { calculate } from "./projection";
import { matchesNumber, numericValue, testLabel } from "./conditionValues";
import type { InputState } from "./routes";
import { poolPauses } from "./poolActivation";

export type Threshold = NonNullable<Selection["thresholds"]>[number];
export type ThresholdField = Selection & { thresholds: Threshold[] };
export const thresholdFields = (d: Definition) =>
  d.model.fields.filter(
    (f): f is ThresholdField => f.type === "choice" && !!f.thresholds,
  );
export const thresholdsAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, "0.2.14") || !thresholdFields(d).length;

export function thresholdStatus(
  d: Definition,
  f: Selection,
  state: Picks & Partial<InputState>,
) {
  if (!f.thresholds) return;
  // Work on a shallow input copy. Exclude the entire gated list: an item
  // that grants +1 cannot meet its own minimum, or qualify a sibling.
  const base: InputState = {
    inputs: { ...state.inputs },
    picks: state.picks && { ...state.picks },
    rolls: state.rolls ?? [],
    ledger: state.ledger ?? {},
    allocations: state.allocations,
    advances: state.advances,
  };
  delete base.inputs[f.id];
  if (base.picks) delete base.picks[f.id];
  const rolls = rollRules(d.rules);
  const values: Record<string, number | string> = {};
  const pending = new Map<string, string>();
  for (const r of rolls) {
    const result = effectiveRoll(r, base.rolls);
    if (result) values[r.target] = result.total;
    else {
      const field = d.model.fields.find((v) => v.id === r.target);
      if (field?.required) pending.set(field.id, field.label);
    }
  }
  const pools = poolRules(d.rules);
  const scores = f.thresholds.some(
    (t) =>
      t.test.type === "record" ||
      (t.test.type === "remaining" &&
        pools.some((p) => p.id === t.test.source && p.budgetRecords)),
  )
    ? calculate(d, base).values
    : values;
  const blocked = new Map<string, string>(),
    met = new Map<string, string>();
  const failures = new Map<string, number>();
  const checks: {
    rows: string[];
    ok: boolean;
    label: string;
    hint?: string;
  }[] = [];
  const missing = new Map<string, string | undefined>();
  for (const { test, rows, hint } of f.thresholds) {
    if (pending.size && test.type === "record" && !missing.has(test.source))
      missing.set(
        test.source,
        [...numberInputs(d, f, [test]).fields].find((id) => pending.has(id)),
      );
    const wait = test.type === "record" ? missing.get(test.source) : undefined;
    const value = wait ? undefined : numericValue(d, base, scores, test);
    const ok = matchesNumber(value, test);
    const account =
      value === undefined && test.type === "remaining"
        ? pools.find((p) => p.id === test.source)
        : undefined;
    const unknown =
      account && poolPauses(d.rules, base).has(account.id)
        ? "点数池已暂停"
        : account?.budgetRecords
          ? unavailableBudget(d.rules, account, base.rolls)
          : "等待掷骰";
    const label =
      testLabel(d, test) +
      " · " +
      (wait
        ? "请先掷出「" + pending.get(wait) + "」"
        : value === undefined
          ? unknown
          : (test.type === "record" ? "选前 " : "当前 ") + value);
    checks.push({ ok, label, hint, rows });
    for (const id of rows) {
      if (!ok) {
        failures.set(id, (failures.get(id) ?? 0) + 1);
        if (!blocked.has(id))
          blocked.set(id, (hint ? hint + " · " : "") + label);
      } else if (!met.has(id)) met.set(id, label);
    }
  }
  for (const [id, n] of failures)
    if (n > 1)
      blocked.set(id, blocked.get(id)! + "（另有 " + (n - 1) + " 条未满足）");
  return { blocked, met, checks };
}
