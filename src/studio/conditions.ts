import { compileModifier, type Modifier, type Inputs } from "../formula";

export type Metric = keyof Inputs;
type StepMetric = Exclude<Metric, "bonus">;
export const operators = {
  ">=": "至少 ≥",
  ">": "高于 >",
  "<=": "至多 ≤",
  "<": "低于 <",
  "==": "等于 =",
  "!=": "不等于 ≠",
} as const;
export type Clause = {
  metric: Metric;
  op: keyof typeof operators;
  value: string;
};
export type Adjustment =
  | { type: "fixed"; value: string }
  | {
      type: "steps";
      metric: StepMetric;
      every: string;
      rate: string;
      baseline?: string;
      cap?: string;
    };
export type Simple = {
  join: "and" | "or";
  clauses: Clause[];
  amount: Adjustment;
};
export const maxClauses = 6;
const always = "1 == 1";

// The runtime parser is authoritative. Only recognize complete, reversible
// shapes. Unrecognized operators or grouping stay in the text editor.
function readAmount(text: string): Adjustment | undefined {
  if (/^-?\d+$/.test(text)) return { type: "fixed", value: text };
  const bound = /^min\((\d+),(.+)\)$/.exec(text);
  const match =
    /^floor\((?:(roll|base|remaining|spent|paid|source)|\((roll|base|remaining|spent|paid|source)-(\d+)\))\/([1-9]\d*)\)(?:\*([1-9]\d*))?$/.exec(
      bound?.[2] ?? text,
    );
  if (!match) return;
  return {
    type: "steps",
    metric: (match[1] ?? match[2]) as StepMetric,
    baseline: match[3],
    every: match[4],
    rate: match[5] ?? "1",
    cap: bound?.[1],
  };
}
export function simpleRule(rule: Modifier): Simple | undefined {
  try {
    compileModifier(rule);
  } catch {
    return;
  }
  const amount = readAmount(rule.amount.replace(/\s/g, ""));
  if (!amount) return;
  const clauses: Clause[] = [];
  let join: Simple["join"] | undefined;
  if (rule.when.replace(/\s/g, "") !== "1==1") {
    const parts = rule.when.trim().split(/\s*(\band\b|\bor\b|&&|\|\|)\s*/);
    if (parts.length > 2 * maxClauses - 1) return;
    for (const [i, text] of parts.entries()) {
      if (i % 2) {
        const current = text === "and" || text === "&&" ? "and" : "or";
        if (join && current !== join) return;
        join = current;
        continue;
      }
      const match =
        /^(roll|base|bonus|remaining|spent|paid|source)(>=|<=|==|!=|>|<)(-?\d+)$/.exec(
          text.replace(/\s/g, ""),
        );
      if (!match) return;
      clauses.push({
        metric: match[1] as Metric,
        op: match[2] as Clause["op"],
        value: match[3],
      });
    }
  }
  return { join: join ?? "and", clauses, amount };
}
function integer(raw: string, name: string, minimum = -1e12) {
  if (!/^-?\d+$/.test(raw) || Number(raw) < minimum || Number(raw) > 1e12) {
    throw Error(
      name +
        "请填写" +
        (minimum === 1 ? "正整数" : minimum === 0 ? "非负整数" : "整数") +
        "，绝对值不超过一万亿",
    );
  }
  return String(Number(raw));
}
export function simpleFormula({ clauses, join, amount: a }: Simple) {
  if (clauses.length > maxClauses)
    throw Error("最多同时配置 " + maxClauses + " 项条件");
  const when =
    clauses
      .map(
        (c, i) =>
          c.metric +
          " " +
          c.op +
          " " +
          integer(c.value, "第 " + (i + 1) + " 项的比较值"),
      )
      .join(" " + join + " ") || always;
  if (a.type === "fixed") return { when, amount: integer(a.value, "固定加值") };
  const rate = integer(a.rate, "每次增加的点数", 1);
  const source =
    a.baseline === undefined
      ? a.metric
      : "(" + a.metric + " - " + integer(a.baseline, "基准值", 0) + ")";
  let amount =
    "floor(" + source + " / " + integer(a.every, "每档点数", 1) + ")";
  if (rate !== "1") amount += " * " + rate;
  if (a.cap !== undefined)
    amount = "min(" + integer(a.cap, "加值上限", 0) + ", " + amount + ")";
  return { when, amount };
}
// Keep the author's original spacing and operators for every unchanged part.
// Opening, cancelling or applying without an edit cannot change a MOD digest.
export function writeSimple(rule: Modifier, draft: Simple) {
  const original = simpleRule(rule);
  if (!original) throw Error("无法无损转换，请在手写公式中继续编辑。");
  const old = simpleFormula(original);
  const next = simpleFormula(draft);
  if (next.when === old.when) next.when = rule.when;
  if (next.amount === old.amount) next.amount = rule.amount;
  if (next.when.length > 160)
    throw Error("条件超过 160 个字符，请减少条件项或缩短数值。");
  compileModifier({ ...rule, ...next });
  return next;
}
export type MetricLabels = Record<Metric, string> & { spentUnit?: "级" | "点" };
export function describeSimple(simple: Simple, labels: MetricLabels) {
  const { clauses, amount: a } = simple;
  const conditions = clauses
    .map(
      (c) =>
        labels[c.metric] +
        " " +
        operators[c.op].split(" ")[0] +
        " " +
        Number(c.value),
    )
    .join(simple.join === "and" ? "，且" : "，或");
  const effect =
    a.type === "fixed"
      ? (Number(a.value) < 0
          ? "减去 " + Math.abs(Number(a.value))
          : "增加 " + Number(a.value)) + " 点"
      : (a.baseline === undefined
          ? labels[a.metric] +
            "每满 " +
            Number(a.every) +
            (a.metric === "spent" && labels.spentUnit === "级"
              ? " 级增加 "
              : " 点增加 ") +
            Number(a.rate) +
            " 点"
          : labels[a.metric] +
            " 减 " +
            Number(a.baseline) +
            "，除以 " +
            Number(a.every) +
            " 后向下取整" +
            (Number(a.rate) === 1 ? "" : "，再乘 " + Number(a.rate))) +
        (a.cap !== undefined ? "，最多增加 " + Number(a.cap) + " 点" : "");
  return { conditions: conditions || "不设数值条件", effect };
}
