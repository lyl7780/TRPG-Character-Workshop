import type { ActiveRoute, CharacterTest, Definition } from "./contracts";
import { supports } from "./contracts";
import { hasGrid } from "./cardGrid";
import { hasCardStyles } from "./cardStyles";
import { visibleChoices } from "./choiceGroups";
import { poolEnabled } from "./poolActivation";
import type { Draft } from "./engine";
import { isSelected, selection } from "./data";
import { matchesNumber, numericValue, testProblem } from "./conditionValues";
export { operators, testLabel, testProblem } from "./conditionValues";

export type Requirement = NonNullable<
  Definition["rules"]["validation"]["checks"]
>[number];

export const cardFeaturesAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, minimumCardSpec(d)) ||
  (!d.model.sheet &&
    !d.rules.validation.checks &&
    !d.model.fields.some((f) => f.type === "choice" && f.lookup) &&
    !d.flows.nodes.some((n) => n.type === "branch"));
export const minimumCardSpec = (d: Definition) =>
  hasGrid(d.model.sheet)
    ? "0.2.33"
    : d.model.sheet?.responsive
      ? "0.2.32"
      : hasCardStyles(d.model.sheet)
        ? "0.2.31"
        : d.model.sheet?.canvas
          ? "0.2.30"
          : d.model.sheet?.sections.some((s) => s.layout === "spotlight") ||
              d.model.fields.some((f) => f.type === "choice" && f.lookup)
            ? "0.2.9"
            : "0.2.8";
export function testOnRoute(
  t: CharacterTest,
  route?: ActiveRoute,
  suspended?: readonly string[],
) {
  if (t.type === "remaining")
    return poolEnabled({ route, suspended }, t.source);
  return !route || t.type === "record" || route.fields.includes(t.source);
}
type TestData = Pick<
  Draft,
  "inputs" | "picks" | "rolls" | "ledger" | "allocations"
> & {
  snapshot: {
    values: Record<string, string | number>;
    route?: ActiveRoute;
    suspended?: string[];
  };
};

export function testValue(d: Definition, draft: TestData, t: CharacterTest) {
  if (!testOnRoute(t, draft.snapshot.route, draft.snapshot.suspended)) return;
  if (t.type === "option") {
    if (selection(d, t.source)?.table !== t.table) return;
    return isSelected(visibleChoices(d, draft), t.source, t.row);
  }
  const values = draft.snapshot.values;
  if (t.type === "filled") {
    const value = Object.hasOwn(values, t.source)
      ? values[t.source]
      : undefined;
    return !!String(value ?? "").trim();
  }
  return numericValue(
    d,
    t.type === "remaining" ? visibleChoices(d, draft) : draft,
    values,
    t,
  );
}
export function matchesTest(d: Definition, draft: TestData, t?: CharacterTest) {
  if (!t) return true;
  const value = testValue(d, draft, t);
  if (t.type === "option" || t.type === "filled") return value === t.expected;
  return matchesNumber(value, t);
}
export function failedChecks(d: Definition, draft: Draft) {
  return (d.rules.validation.checks ?? []).filter(
    (r) =>
      testOnRoute(r.test, draft.snapshot.route, draft.snapshot.suspended) &&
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
