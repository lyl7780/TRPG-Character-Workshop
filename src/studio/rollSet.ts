import type { Definition } from "../contracts";
import { numericRows } from "../data";
import { rollTargets } from "../dicePair";
import { diceRange, rollRules } from "../mechanics";

export function rollChoices(d: Definition, table?: string) {
  const rows = numericRows(d, table);
  const rules = rollRules(d.rules);
  const taken = new Set(rules.flatMap(rollTargets));
  const bound = rows.flatMap((row) =>
    rules
      .filter((r) => rollTargets(r).includes(row.id))
      .map((rule) => ({
        row,
        rule,
        page: d.pages.find((p) =>
          p.components.some((c) => c.type === "roll" && c.bind === rule.target),
        ),
        label:
          d.model.fields.find((f) => f.id === rule.target)?.label ??
          rule.target,
      })),
  );
  return {
    available: rows.filter((row) => !taken.has(row.id)),
    bound,
    size: rows.length,
  };
}

export function rollRange(expression: string) {
  try {
    const { min, max } = diceRange(expression);
    return { min, max, error: "" };
  } catch (e) {
    return { min: 0, max: 0, error: (e as Error).message };
  }
}
