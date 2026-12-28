import type { Definition, CharacterTest, NumericTest } from "./contracts";
import { numericLabel, numericRows, optionsFor, selection } from "./data";
import { balance, fundedBudget, poolRules } from "./mechanics";
import type { InputState } from "./routes";
import { poolPauses } from "./poolActivation";

export const operators = {
  gte: "≥",
  gt: ">",
  eq: "=",
  ne: "≠",
  lte: "≤",
  lt: "<",
};
export function testProblem(d: Definition, t: CharacterTest) {
  switch (t.type) {
    case "option":
      if (selection(d, t.source)?.table !== t.table)
        return "选项来源表已更换，请重新选择";
      if (!optionsFor(d, t.source).some((row) => row.id === t.row))
        return "选项已失效或已归档";
      break;
    case "record":
      if (!numericRows(d).some((r) => r.id === t.source))
        return "数值项已失效或已归档";
      break;
    case "remaining":
      if (!poolRules(d.rules).some((p) => p.id === t.source))
        return "点数池已失效";
      break;
    default:
      if (
        !d.model.fields.some(
          (f) =>
            f.id === t.source && (t.type === "filled" || f.type === "roll"),
        )
      )
        return t.type === "roll" ? "骰点来源已失效" : "字段已失效";
  }
  return "";
}
export function testLabel(d: Definition, t: CharacterTest) {
  const field =
    d.model.fields.find((f) => f.id === t.source)?.label ?? t.source;
  if (t.type === "filled") return field + (t.expected ? "已填写" : "未填写");
  if (t.type === "option")
    return (
      field +
      (t.expected ? "包含" : "不包含") +
      "「" +
      (optionsFor(d, t.source).find((r) => r.id === t.row)?.name ?? t.row) +
      "」"
    );
  const label =
    t.type === "record"
      ? numericLabel(d, t.source)
      : t.type === "roll"
        ? field
        : (poolRules(d.rules).find((p) => p.id === t.source)?.label ??
            t.source) + "余额";
  return label + " " + operators[t.op] + " " + t.value;
}
export function numericValue(
  d: Definition,
  draft: InputState,
  values: Record<string, string | number>,
  t: NumericTest,
) {
  if (t.type === "remaining") {
    if (poolPauses(d.rules, draft).has(t.source)) return;
    const pool = poolRules(d.rules).find((p) => p.id === t.source);
    if (!pool || fundedBudget(d.rules, pool, draft.rolls, values) === undefined)
      return;
    return balance(d.rules, { ...draft, snapshot: { values } }, pool);
  }
  const value = Object.hasOwn(values, t.source) ? values[t.source] : undefined;
  return typeof value === "number" ? value : undefined;
}
export function matchesNumber(value: unknown, t: NumericTest) {
  // An unrolled die or unresolved budget is unknown, including for "≠ 0".
  if (typeof value !== "number") return false;
  switch (t.op) {
    case "gte":
      return value >= t.value;
    case "gt":
      return value > t.value;
    case "eq":
      return value === t.value;
    case "ne":
      return value !== t.value;
    case "lt":
      return value < t.value;
    case "lte":
      return value <= t.value;
  }
}
