import { supports, type Definition, type Lookup } from "./contracts";
import type { RollRecord, RollRule } from "./mechanics";
import { numericRows } from "./data";
import { maxDieSides } from "./dice";

export type DicePair = NonNullable<RollRule["pair"]>;
export type PairLookup = Extract<Lookup, { mode: "compare" }>;
export const dieKeys = ["first", "second"] as const;
export const results = ["first", "tie", "second"] as const;
export type PairResult = (typeof results)[number];
export const pairSides = (expression: string) => {
  const n = Number(/^2d([1-9]\d*)$/i.exec(expression.trim())?.[1]);
  return n >= 2 && n <= maxDieSides ? n : undefined;
};
export function pairsAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.15") ||
    (![d.rules.roll, ...(d.rules.extraRolls ?? [])].some((r) => r.pair) &&
      !d.model.fields.some(
        (f) => f.type === "choice" && f.lookup?.mode === "compare",
      ))
  );
}

export function pairProblem(d: Definition, rule: RollRule) {
  const p = rule.pair;
  if (!p) return "";
  if (!pairSides(rule.expression))
    return (
      "标签双骰需要两枚同面数的普通骰，例如 2d12。每枚为 2 至 " +
      maxDieSides +
      " 面"
    );
  const labels = dieKeys.map((k) => p[k].label.trim());
  if (labels.some((v) => !v || v.length > 32))
    return "每枚骰的标签须为 1 至 32 字";
  if (labels[0] === labels[1]) return "两枚骰请使用不同的标签";
  const used = new Set(rule.skill ? [rule.skill] : []);
  for (const key of dieKeys) {
    const { label, record } = p[key];
    if (!record) continue;
    if (used.has(record)) return "两枚骰的点数和总和须分别写入不同的数值项";
    if (!numericRows(d).some((r) => r.id === record))
      return "「" + label + "」的数值项已失效或已归档";
    used.add(record);
  }
  return "";
}

// The tag is identified by its slot in the locked rule, never by face
// value or sorted position. A reroll selects one complete record.
export function compareFaces(first: number, second: number): PairResult {
  return first === second ? "tie" : first > second ? "first" : "second";
}
export function comparisonLabel(pair: DicePair, key: PairResult) {
  return key === "tie" ? "点数相同" : pair[key].label + "较高";
}
export function describePair(pair: DicePair, record: RollRecord) {
  const [a, b] = record.faces;
  return (
    pair.first.label +
    " " +
    a +
    " · " +
    pair.second.label +
    " " +
    b +
    " · " +
    comparisonLabel(pair, compareFaces(a, b))
  );
}
export function rollTargets(rule: RollRule) {
  return [rule.skill, rule.pair?.first.record, rule.pair?.second.record].filter(
    (v): v is string => !!v,
  );
}
export function faceFor(rule: RollRule, target: string) {
  if (!rule.pair) return;
  return dieKeys.find((k) => rule.pair![k].record === target);
}
export function contribution(
  rule: RollRule,
  record: RollRecord,
  target: string,
) {
  if (rule.skill === target) return record.total;
  const side = faceFor(rule, target);
  if (side) return record.faces[side === "first" ? 0 : 1];
}
