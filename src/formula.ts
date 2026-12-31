import { conditionKey } from "./data";
import type { Definition } from "./contracts";

export type Modifier = NonNullable<Definition["rules"]["modifiers"]>[number];
// Maximum absolute values under the MOD schema, including all option effects.
const bounds = {
  source: 0, // Determined by the selected record and its dependencies.
  roll: 99 * 999,
  base: 10000,
  spent: 10000,
  paid: 10000,
  remaining: 10000,
  bonus: 240 * 10000,
};
export type Inputs = Record<keyof typeof bounds, number>;
type Numeric = {
  kind: "number";
  limit: number;
  integer: boolean;
  read: (v: Inputs) => number;
};
type Condition = { kind: "condition"; read: (v: Inputs) => boolean };
type Expr = Numeric | Condition;

const precedence = new Map([
  ["or", 1],
  ["||", 1],
  ["and", 2],
  ["&&", 2],
  ...["==", "!=", ">", "<", ">=", "<="].map((s): [string, number] => [s, 3]),
  ["+", 4],
  ["-", 4],
  ["*", 5],
  ["/", 5],
]);

export type FormulaNode = {
  kind: Expr["kind"];
  token: string;
  at: number;
  args: FormulaNode[];
  read: Expr["read"];
};
export function operatorPriority(op: string) {
  return precedence.get(op) ?? 0;
}
type Observer = (
  expr: Expr,
  token: string,
  at: number,
  ...args: Expr[]
) => void;
// Studio can inspect a tree built by the same parser that executes the MOD.
// Player evaluation has no observer and retains no syntax nodes.
export function formulaTree(
  text: string,
  field = "公式",
  sourceLimit = 0,
  record?: (at: number, value: number | boolean) => void,
): FormulaNode {
  const nodes = new Map<Expr, FormulaNode>();
  const result = parse(text, field, sourceLimit, (expr, token, at, ...args) => {
    if (record) {
      const tap =
        <T extends number | boolean>(read: (v: Inputs) => T) =>
        (inputs: Inputs) => {
          const value = read(inputs);
          record(at, value);
          return value;
        };
      if (expr.kind === "number") expr.read = tap(expr.read);
      else expr.read = tap(expr.read);
    }
    nodes.set(expr, {
      kind: expr.kind,
      token,
      at,
      args: args.map((a) => nodes.get(a)!),
      read: expr.read,
    });
  });
  return nodes.get(result)!;
}

// Parse both operands, including short-circuited branches. A divisor must be
// a positive literal so every approved rule is defined for every legal input.
function parse(
  text: string,
  field: string,
  sourceLimit: number,
  observe?: Observer,
): Expr {
  let pos = 0;
  function fail(reason: string, at = pos): never {
    throw Error(field + "第 " + (at + 1) + " 位 · " + reason);
  }
  if (text.length > 160) fail("最多 160 个字符");
  function peek() {
    while (/\s/.test(text[pos] ?? "")) pos++;
    return (
      /^(?:[a-zA-Z_]\w*|\d+|>=|<=|==|!=|&&|\|\||.)/.exec(
        text.slice(pos),
      )?.[0] ?? ""
    );
  }
  function expect(s: string) {
    if (peek() !== s) fail("需要 " + s);
    pos += s.length;
  }
  function numeric(e: Expr, at: number) {
    return e.kind === "number" ? e : fail("这里需要数值", at);
  }
  function bool(e: Expr, at: number) {
    return e.kind === "condition"
      ? e
      : fail("需要比较条件，例如 spent >= 2", at);
  }
  function number(
    limit: number,
    integer: boolean,
    read: Numeric["read"],
    at: number,
  ): Numeric {
    if (limit > 1e12) fail("数值可能超出范围，请缩小系数", at);
    return { kind: "number", limit, integer, read };
  }
  function atom(): Expr {
    const token = peek(),
      at = pos;
    pos += token.length;
    if (!token) fail("请补全表达式");
    if (token === "(") {
      const e = parseExpr(1);
      expect(")");
      return e;
    }
    if (token === "!" || token === "not") {
      const e = bool(parseExpr(3), at);
      const result: Condition = { kind: "condition", read: (v) => !e.read(v) };
      observe?.(result, token, at, e);
      return result;
    }
    if (token === "-") {
      const e = numeric(atom(), at);
      const result: Numeric = { ...e, read: (v) => -e.read(v) };
      observe?.(result, token, at, e);
      return result;
    }
    if (/^\d+$/.test(token)) {
      const value = Number(token);
      const result = number(value, true, () => value, at);
      observe?.(result, token, at);
      return result;
    }
    if (Object.hasOwn(bounds, token)) {
      const key = token as keyof Inputs;
      const result = number(
        key === "source" ? sourceLimit : bounds[key],
        true,
        (v) => v[key],
        at,
      );
      observe?.(result, token, at);
      return result;
    }
    if (["floor", "ceil", "min", "max"].includes(token)) {
      expect("(");
      const a = numeric(parseExpr(1), at);
      if (token === "floor" || token === "ceil") {
        expect(")");
        const result = number(
          Math.ceil(a.limit),
          true,
          (v) => Math[token](a.read(v)),
          at,
        );
        observe?.(result, token, at, a);
        return result;
      }
      expect(",");
      const b = numeric(parseExpr(1), at);
      expect(")");
      const fn = token === "min" ? Math.min : Math.max;
      const result = number(
        Math.max(a.limit, b.limit),
        a.integer && b.integer,
        (v) => fn(a.read(v), b.read(v)),
        at,
      );
      observe?.(result, token, at, a, b);
      return result;
    }
    return fail("无法识别「" + token + "」", at);
  }
  function combine(left: Expr, op: string, right: Expr, at: number): Expr {
    const priority = precedence.get(op)!;
    if (priority <= 2) {
      const a = bool(left, at),
        b = bool(right, at);
      return {
        kind: "condition",
        read: (v) =>
          priority === 1 ? a.read(v) || b.read(v) : a.read(v) && b.read(v),
      };
    }
    const a = numeric(left, at),
      b = numeric(right, at);
    if (priority === 3)
      return {
        kind: "condition",
        read: (v) => {
          const x = a.read(v),
            y = b.read(v);
          switch (op) {
            case "==":
              return x === y;
            case "!=":
              return x !== y;
            case ">":
              return x > y;
            case "<":
              return x < y;
            case ">=":
              return x >= y;
            default:
              return x <= y;
          }
        },
      };
    const integer = a.integer && b.integer;
    if (op === "*")
      return number(
        a.limit * b.limit,
        integer,
        (v) => a.read(v) * b.read(v),
        at,
      );
    if (op === "/")
      return number(a.limit / b.limit, false, (v) => a.read(v) / b.read(v), at);
    return number(
      a.limit + b.limit,
      integer,
      (v) => a.read(v) + (op === "+" ? 1 : -1) * b.read(v),
      at,
    );
  }
  function parseExpr(min: number): Expr {
    let left = atom();
    while (true) {
      const op = peek(),
        priority = precedence.get(op);
      if (!priority || priority < min) return left;
      const at = pos;
      pos += op.length;
      if (op === "/" && !/^[1-9]\d*$/.test(peek()))
        fail("除数须填写正整数常量");
      const right = parseExpr(priority + 1);
      const next = combine(left, op, right, at);
      observe?.(next, op, at, left, right);
      left = next;
    }
  }
  const expression = parseExpr(1);
  if (peek()) fail("多余的内容，请检查运算符");
  return expression;
}

export const usesPool = (rule: Pick<Modifier, "when" | "amount">) =>
  /\b(?:paid|spent|remaining)\b/.test(rule.when + " " + rule.amount);
export const usesSource = (rule: Modifier) =>
  /\bsource\b/.test(rule.when + " " + rule.amount);

// Studio can parse an unfinished expression without a linked table. A full
// MOD supplies a proven bound, and an isolated simulation uses its input.
export function compileModifier(rule: Modifier, sourceLimit?: number) {
  const test = parse(rule.when, "条件", sourceLimit ?? 0);
  if (test.kind !== "condition")
    throw Error("触发条件需要比较，例如 spent >= 2");
  const amount = parse(rule.amount, "公式", sourceLimit ?? 0);
  if (amount.kind !== "number" || !amount.integer)
    throw Error("加值应为整数，除法请用 floor 或 ceil 取整");
  const key = conditionKey(rule);
  const linked = usesSource(rule);
  const run = (
    v: Inputs,
    selected?: ReadonlySet<string>,
  ): number | undefined => {
    if (linked) {
      if (!Number.isSafeInteger(v.source))
        throw Error("引用数值必须是安全整数");
      if (sourceLimit === undefined)
        return compileModifier(rule, Math.abs(v.source))(v, selected);
      if (Math.abs(v.source) > sourceLimit) throw Error("引用数值超出计算范围");
    }
    return (!key || selected?.has(key)) && test.read(v)
      ? amount.read(v)
      : undefined;
  };
  return Object.assign(run, { limit: amount.limit });
}
