import type { ActiveRoute, CharacterTest, Definition } from "./contracts";
import { supports } from "./contracts";
import type { Draft } from "./engine";
import {
  isSelected,
  numericLabel,
  numericRows,
  optionsFor,
  selection,
} from "./data";
import { balance, budgetSource, effectiveRoll, poolRules } from "./mechanics";

export type Requirement = NonNullable<
  Definition["rules"]["validation"]["checks"]
>[number];
export const operators = {
  gte: "≥",
  gt: ">",
  eq: "=",
  ne: "≠",
  lte: "≤",
  lt: "<",
};
export const cardFeaturesAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, minimumCardSpec(d)) ||
  (!d.model.sheet &&
    !d.rules.validation.checks &&
    !d.model.fields.some((f) => f.type === "choice" && f.lookup) &&
    !d.flows.nodes.some((n) => n.type === "branch"));
export const minimumCardSpec = (d: Definition) =>
  d.model.sheet?.sections.some((s) => s.layout === "spotlight") ||
  d.model.fields.some((f) => f.type === "choice" && f.lookup)
    ? "0.2.9"
    : "0.2.8";
export function testOnRoute(t: CharacterTest, route?: ActiveRoute) {
  return (
    !route ||
    t.type === "record" ||
    (t.type === "remaining" ? route.pools : route.fields).includes(t.source)
  );
}
type TestData = Pick<
  Draft,
  "inputs" | "picks" | "rolls" | "ledger" | "allocations"
> & {
  snapshot: { values: Record<string, string | number>; route?: ActiveRoute };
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
export function testValue(d: Definition, draft: TestData, t: CharacterTest) {
  if (!testOnRoute(t, draft.snapshot.route)) return;
  if (t.type === "option") {
    if (selection(d, t.source)?.table !== t.table) return;
    return isSelected(draft, t.source, t.row);
  }
  if (t.type === "remaining") {
    const pool = poolRules(d.rules).find((p) => p.id === t.source);
    if (!pool) return;
    const source = budgetSource(d.rules, pool);
    if (pool.budgetRoll && (!source || !effectiveRoll(source, draft.rolls)))
      return;
    return balance(d.rules, draft, pool);
  }
  const values = draft.snapshot.values;
  const value = Object.hasOwn(values, t.source) ? values[t.source] : undefined;
  if (t.type === "filled") return !!String(value ?? "").trim();
  return typeof value === "number" ? value : undefined;
}
export function matchesTest(d: Definition, draft: TestData, t?: CharacterTest) {
  if (!t) return true;
  const value = testValue(d, draft, t);
  if (t.type === "option" || t.type === "filled") return value === t.expected;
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
export function failedChecks(d: Definition, draft: Draft) {
  return (d.rules.validation.checks ?? []).filter(
    (r) =>
      testOnRoute(r.test, draft.snapshot.route) &&
      matchesTest(d, draft, r.when) &&
      !matchesTest(d, draft, r.test),
  );
}
export function requirementIssues(d: Definition) {
  const seen = new Set<string>();
  return (d.rules.validation.checks ?? []).flatMap((check, index) => {
    const cause =
      (seen.has(check.id) ? "存在重复的条件标识" : "") ||
      (!check.message.trim() ? "请填写未通过时的提示" : "") ||
      (check.when && testProblem(d, check.when)) ||
      testProblem(d, check.test);
    seen.add(check.id);
    return cause
      ? [
          {
            id: check.id,
            index,
            message: "第 " + (index + 1) + " 条成卡校验 · " + cause,
          },
        ]
      : [];
  });
}
