import { conditionKey } from "../data";
import {
  compileModifier,
  formulaTree,
  operatorPriority,
  usesPool,
  usesSource,
  type FormulaNode,
  type Inputs,
  type Modifier,
} from "../formula";

export type Side = "when" | "amount";
export type Branch = {
  kind: FormulaNode["kind"];
  token: string;
  args: Branch[];
};
export type Blueprint = Record<Side, Branch>;
export const sideOf = (id: string): Side => id.split(".")[0] as Side;
export const child = (id: string, i: number) => id + "." + i;
export function at(graph: Blueprint, id: string) {
  const [key, ...path] = id.split(".");
  return path.reduce((node, i) => node.args[Number(i)], graph[key as Side]);
}
export function divisor(graph: Blueprint, id: string) {
  if (!id.endsWith(".1")) return false;
  return at(graph, id.slice(0, -2)).token === "/";
}
function clean(n: Branch): Branch {
  return { kind: n.kind, token: n.token, args: n.args.map(clean) };
}
export function readBlueprint(rule: Modifier): Blueprint {
  compileModifier(rule);
  return {
    when: clean(formulaTree(rule.when, "条件")),
    amount: clean(formulaTree(rule.amount)),
  };
}
export function sameNode(a: Branch, b: Branch): boolean {
  return (
    a.token === b.token &&
    a.kind === b.kind &&
    a.args.length === b.args.length &&
    a.args.every((t, i) => sameNode(t, b.args[i]))
  );
}
const num = (token: string, args: Branch[] = []): Branch => ({
  kind: "number",
  token,
  args,
});
const cond = (token: string, args: Branch[]): Branch => ({
  kind: "condition",
  token,
  args,
});
export function canWire(graph: Blueprint, id: string, input: Branch) {
  const dest = at(graph, id);
  return (
    !!dest &&
    dest.kind === input.kind &&
    (!divisor(graph, id) ||
      (!input.args.length && /^[1-9]\d*$/.test(input.token)))
  );
}
export const literal = (n: Branch) => !n.args.length && /^\d+$/.test(n.token);
export function put(graph: Blueprint, id: string, replacement: Branch) {
  if (!canWire(graph, id, replacement))
    throw Error("请选择同类型的输入。除数只接受正整数常量。");
  const side = sideOf(id);
  const path = id.split(".").slice(1).map(Number);
  function visit(node: Branch, i: number): Branch {
    if (i === path.length) return replacement;
    return {
      ...node,
      args: node.args.map((arg, j) =>
        j === path[i] ? visit(arg, i + 1) : arg,
      ),
    };
  }
  const root = visit(graph[side], 0);
  // Every serializable node needs at least one character. Bound the draft
  // too, including fan-out from repeatedly inserting the same copied branch.
  const todo = [root];
  let count = 0;
  while (todo.length) {
    if (++count > 160)
      throw Error("当前分支节点过多，无法写入 160 字符的公式。");
    const current = todo.pop()!;
    todo.push(...current.args);
  }
  return { ...graph, [side]: root };
}
// Expressions store values, not links to other occurrences. A wire copies a
// whole input at the destination. Never allow a parent to feed its own child.
export function wire(graph: Blueprint, from: string, to: string) {
  if (from === to || to.startsWith(from + "."))
    throw Error("不能把节点接回自己的输入。");
  return put(graph, to, at(graph, from));
}
export function wrap(n: Branch, op: string): Branch {
  if (n.kind === "condition") {
    if (op === "not") return cond(op, [n]);
    if (op === "and" || op === "or")
      return cond(op, [n, cond(">=", [num("base"), num("1")])]);
  } else {
    if (op === "negate" || op === "floor" || op === "ceil")
      return num(op === "negate" ? "-" : op, [n]);
    if (["+", "-", "*", "/", "min", "max"].includes(op))
      return num(op, [n, num(op === "/" ? "2" : "1")]);
    if (op === "per") return num("floor", [num("/", [n, num("2")])]);
  }
  throw Error("这个运算不接受当前节点的结果。");
}
// Keep the exact operator tree, including right-nested subtractions,
// integer rounding, unary minus, and mixed levels of and/or.
export function expression(n: Branch, compact = false): string {
  const { token: t, args: a } = n;
  if (!a.length) return t;
  const gap = compact ? "" : " ";
  const raw = (arg: Branch) => expression(arg, compact);
  if (["min", "max", "floor", "ceil"].includes(t))
    return t + "(" + a.map(raw).join("," + gap) + ")";
  if (a.length === 1) {
    const body = raw(a[0]);
    return t === "-"
      ? "-" +
          (a[0].args.length === 2 && operatorPriority(a[0].token)
            ? "(" + body + ")"
            : body)
      : t + (t === "not" ? " " : "") + "(" + body + ")";
  }
  const priority = operatorPriority(t);
  const part = (arg: Branch, right: boolean) => {
    const order = arg.args.length === 2 ? operatorPriority(arg.token) : 0;
    const value = raw(arg);
    return order && (order < priority || (right && order === priority))
      ? "(" + value + ")"
      : value;
  };
  const pad = t === "and" || t === "or" ? " " : gap;
  return part(a[0], false) + pad + t + pad + part(a[1], true);
}
export function blueprintText(graph: Blueprint, original: Modifier) {
  const format = (key: Side) => {
    const before = original[key],
      node = graph[key];
    if (sameNode(node, formulaTree(before))) return before;
    const readable = expression(node);
    return readable.length <= 160 ? readable : expression(node, true);
  };
  return { when: format("when"), amount: format("amount") };
}
export function writeBlueprint(graph: Blueprint, rule: Modifier) {
  const next = blueprintText(graph, rule);
  const parsed = readBlueprint({ ...rule, ...next });
  for (const side of ["when", "amount"] as const)
    if (!sameNode(graph[side], parsed[side]))
      throw Error("无法完整保留节点顺序，原公式未更改。");
  return next;
}
// Keep diagnostics attached to the relevant input even after the author
// moves to the other half of the graph. The compiler remains authoritative.
export function problemNode(
  graph: Blueprint,
  problem: string,
  fallback: string,
) {
  if (!problem) return;
  const seek = (node: Branch, id: string): string | undefined => {
    if (
      problem.includes("除数") &&
      node.token === "/" &&
      (!literal(node.args[1]) || !/^[1-9]\d*$/.test(node.args[1].token))
    )
      return child(id, 1);
    if (
      (problem.includes("引用来源") || problem.includes("循环引用")) &&
      node.token === "source"
    )
      return id;
    if (problem.includes("整数，除法")) {
      if (node.token === "floor" || node.token === "ceil") return;
      if (node.token === "/") return id;
    }
    for (const [i, arg] of node.args.entries()) {
      const found = seek(arg, child(id, i));
      if (found) return found;
    }
  };
  if (problem.includes("整数，除法"))
    return seek(graph.amount, "amount") ?? "amount";
  if (/^(条件|公式)第/.test(problem)) {
    const side = problem.startsWith("条件") ? "when" : "amount";
    return (
      seek(graph[side], side) ?? (sideOf(fallback) === side ? fallback : side)
    );
  }
  return seek(graph.when, "when") ?? seek(graph.amount, "amount") ?? fallback;
}
export function metrics(graph: Blueprint) {
  const keys = new Set<keyof Inputs>();
  const collect = (n: Branch) => {
    if (!n.args.length && !literal(n)) keys.add(n.token as keyof Inputs);
    n.args.forEach(collect);
  };
  collect(graph.when);
  collect(graph.amount);
  return [...keys];
}

export type Visit = { id: string; value: number | boolean };
export function traceRule(
  rule: Modifier,
  inputs: Inputs,
  selected: ReadonlySet<string>,
  paused = false,
) {
  const key = conditionKey(rule);
  const reason =
    paused && usesPool(rule)
      ? "点数池已暂停"
      : key && !selected.has(key)
        ? "指定选项未生效"
        : "";
  const source = usesSource(rule) ? Math.abs(inputs.source) : 0;
  const evaluate = compileModifier(rule, source);
  const visits: Visit[] = [];
  if (reason) return { visits, reason, delta: undefined };
  const delta = evaluate(inputs, selected);
  // Only the readers visited by the engine contribute steps. No separate
  // evaluator or reimplementation of short-circuiting lives in Studio.
  const run = (side: Side) => {
    const paths = new Map<number, string>();
    const root = formulaTree(
      rule[side],
      side === "when" ? "条件" : "公式",
      source,
      (offset, value) => visits.push({ id: paths.get(offset)!, value }),
    );
    const index = (n: FormulaNode, id: string) => {
      paths.set(n.at, id);
      n.args.forEach((arg, i) => index(arg, child(id, i)));
    };
    index(root, side);
    return root.read(inputs);
  };
  run("when");
  if (delta !== undefined) run("amount");
  return { visits, reason: delta === undefined ? "条件未成立" : "", delta };
}
export function nextPause(
  steps: Visit[],
  shown: number,
  point: string | undefined,
) {
  const i = steps.findIndex((s, i) => i >= shown && s.id === point);
  return i < 0 ? steps.length : i + 1;
}
export const nodeWidth = 154,
  nodeHeight = 58;
export type Spot = { id: string; n: Branch; x: number; y: number };
export function layout(graph: Blueprint, side: Side) {
  const nodes: Spot[] = [];
  let leaves = 0,
    depth = 0;
  function walk(n: Branch, id: string, level: number): number {
    depth = Math.max(depth, level);
    const rows = n.args.map((a, i) => walk(a, child(id, i), level + 1));
    const y = rows.length ? (rows[0] + rows.at(-1)!) / 2 : leaves++;
    nodes.push({ n, id, x: level, y });
    return y;
  }
  walk(graph[side], side, 0);
  const dx = nodeWidth + 33,
    dy = nodeHeight + 19;
  for (const p of nodes) {
    p.x = 20 + (depth - p.x) * dx;
    p.y = 14 + p.y * dy;
  }
  return {
    nodes,
    width: 40 + depth * dx + nodeWidth,
    height: 28 + (leaves - 1) * dy + nodeHeight,
  };
}
