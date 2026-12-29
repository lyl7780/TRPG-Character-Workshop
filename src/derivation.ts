import { supports, type Definition } from "./contracts";
import { numericLabel, numericRows } from "./data";
import { compileModifier, usesSource, type Modifier } from "./formula";
import {
  poolRules,
  budgetRange,
  rollRules,
  eligible,
  limitFor,
  contributionRange,
} from "./mechanics";

export function referencesAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.6") ||
    (!d.rules.modifiers?.some(
      (rule) => rule.sourceRecord || usesSource(rule),
    ) &&
      !d.tables.collections?.some((t) => t.noAllocation))
  );
}

export class ModifierProblem extends Error {
  constructor(
    public readonly id: string,
    message: string,
  ) {
    super(message);
  }
}
type Step = {
  rule: Modifier;
  read?: string;
  evaluate: ReturnType<typeof compileModifier>;
};
type Group = { steps: Step[]; limit: number };

// The graph orders calculations only. Both the visible table and the saved
// snapshot retain declaration order, including when a later row is read.
export function modifierPlan(
  d: Definition,
  rows = numericRows(d),
  earned?: ReadonlyMap<string, number>,
) {
  const result = new Map<string, Group>();
  const records = new Map(rows.map((s) => [s.id, s]));
  const byTarget = new Map<string, Modifier[]>();
  const needed = new Set<string>();
  const fail = (r: Modifier, message: string): never => {
    throw new ModifierProblem(
      r.id,
      "条件加值「" + (r.label || r.id) + "」 · " + message,
    );
  };
  for (const rule of d.rules.modifiers ?? []) {
    if (!records.has(rule.target)) fail(rule, "请选择有效的目标数值项");
    if (rule.sourceRecord && !records.has(rule.sourceRecord))
      fail(rule, "引用数值项不存在或已归档，请重新选择");
    if (rule.sourceRecord === rule.target)
      fail(rule, "不能引用目标自身的最终值，请使用本项基础值或投入");
    if (usesSource(rule)) {
      if (!rule.sourceRecord) fail(rule, "公式使用了 source，请选择引用数值项");
      needed.add(rule.sourceRecord!);
    }
    const items = byTarget.get(rule.target) ?? [];
    items.push(rule);
    byTarget.set(rule.target, items);
  }
  const rolls = rollRules(d.rules),
    pools = poolRules(d.rules);
  function directLimit(id: string) {
    // A conservative absolute bound stays valid for every option, die and
    // purchase, even when their individual maxima cannot occur together.
    // Growth is independent of creation pools. A configured cap can be
    // checked when loading the MOD. An uncapped record is checked using
    // the actual accumulated amount on each projection.
    const growth = d.rules.growth?.targets.find((t) => t.record === id);
    let limit = records.get(id)!.base + (growth?.limit ?? earned?.get(id) ?? 0);
    for (const e of d.rules.effects)
      if (e.target === id) limit += Math.abs(e.add);
    for (const r of rolls) limit += contributionRange(r, id)?.max ?? 0;
    for (const p of pools)
      if (eligible(d, p, id))
        limit += p.limits?.some((l) => l.when)
          ? budgetRange(d.rules, p).max
          : limitFor(p, id, budgetRange(d.rules, p).max);
    return limit;
  }
  const path: string[] = [];
  function visit(id: string): Group {
    const prior = result.get(id);
    if (prior) return prior;
    path.push(id);
    const steps: Step[] = [];
    let limit = needed.has(id) ? directLimit(id) : 0;
    for (const rule of byTarget.get(id) ?? []) {
      const read = usesSource(rule) ? rule.sourceRecord : undefined;
      if (read && path.includes(read)) {
        const chain = [...path.slice(path.indexOf(read)), read]
          .map((k) => numericLabel(d, k))
          .join(" → ");
        fail(rule, "数值循环引用 · " + chain);
      }
      const input = read ? visit(read).limit : 0;
      try {
        const evaluate = compileModifier(rule, input);
        limit += evaluate.limit;
        steps.push({ rule, read, evaluate });
      } catch (e) {
        fail(rule, (e as Error).message);
      }
    }
    path.pop();
    const group = { steps, limit };
    result.set(id, group);
    return group;
  }
  for (const row of rows) visit(row.id);
  return result;
}
