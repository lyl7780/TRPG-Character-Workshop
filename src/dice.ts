export type Roller = (sides: number) => number;
export const maxDieSides = 1000;
export type Die = { face: number; kept: boolean; extra: boolean };
export type Group = { text: string; dice: Die[]; subtotal: number };
export type DiceRecord = { expression: string; total: number; groups: Group[] };

export function randomFace(sides: number) {
  const n = new Uint32Array(1);
  do {
    crypto.getRandomValues(n);
  } while (n[0] >= Math.floor(2 ** 32 / sides) * sides);
  return 1 + (n[0] % sides);
}
function draw(roll: Roller, sides: number) {
  const face = roll(sides);
  if (!Number.isInteger(face) || face < 1 || face > sides)
    throw Error("ROLL_RANGE");
  return face;
}

type Term =
  | number
  | { type: "negate"; value: Term }
  | { type: "binary"; left: Term; op: string; right: Term; at: number }
  | {
      type: "group";
      text: string;
      count: number;
      sides: number;
      keep: number;
      mode?: string;
      explode: boolean;
      at: number;
    };

function diceError(what: string, at: number): never {
  throw Error(what + "（第 " + (at + 1) + " 位）");
}

// Both actual draws and budget validation use the same parser.
function parseDice(expression: string) {
  const input = expression.trim().toLowerCase();
  let pos = 0,
    requested = 0;
  const fail = (what: string, at = pos) => diceError(what, at);
  function skip() {
    while (/\s/.test(input[pos] ?? "")) pos++;
  }
  function take(symbol: string) {
    skip();
    if (input[pos] !== symbol) return false;
    pos++;
    return true;
  }
  function atom(): Term {
    if (take("-")) {
      return { type: "negate", value: atom() };
    }
    if (take("+")) return atom();
    if (take("(")) {
      const inner = sum();
      if (!take(")")) fail("缺少右括号");
      return inner;
    }
    const at = pos;
    const match = /^(\d*)d(\d+)(?:(kh|kl)(\d+)|(!))?/.exec(input.slice(pos));
    if (!match) {
      const value = /^\d+/.exec(input.slice(pos))?.[0];
      if (!value) return fail("请输入骰式或整数");
      pos += value.length;
      if (!Number.isSafeInteger(Number(value))) fail("整数超出范围", at);
      return Number(value);
    }
    const [text, n, s, mode, k, explode] = match;
    const count = Number(n || 1),
      sides = Number(s),
      keep = Number(k ?? count);
    pos += text.length;
    requested += count;
    if (count < 1 || requested > 100)
      fail("每次最多投 100 枚，数量至少为 1", at);
    if (sides < 2 || sides > maxDieSides)
      fail("骰面应为 2 到 " + maxDieSides, at);
    if (keep < 1 || keep > count) fail("保留数量不在骰组范围内", at);
    return {
      type: "group",
      text,
      count,
      sides,
      keep,
      mode,
      explode: !!explode,
      at,
    };
  }
  function product(): Term {
    let f: Term = atom();
    while (take("*") || take("/")) {
      const i = pos - 1;
      f = { type: "binary", left: f, op: input[i], right: atom(), at: i };
    }
    return f;
  }
  function sum(): Term {
    let f: Term = product();
    while (take("+") || take("-")) {
      const i = pos - 1;
      f = { type: "binary", left: f, op: input[i], right: product(), at: i };
    }
    return f;
  }
  if (input.length > 128) fail("骰式最多 128 个字符");
  const root = sum();
  if (pos !== input.length) fail("无法识别的符号");
  if (!requested) fail("请至少加入一组骰子");
  return { input, root };
}

// Parse the whole expression before consuming the first random value.
export function evaluateDice(
  expression: string,
  roll: Roller = randomFace,
): DiceRecord {
  const { input, root } = parseDice(expression);
  const groups: Group[] = [];
  let draws = 0;
  function run(term: Term): number {
    if (typeof term === "number") return term;
    if (term.type === "negate") return -run(term.value);
    if (term.type === "binary") {
      const { left, op, right, at } = term;
      const a = run(left),
        b = run(right);
      if (op === "/" && b === 0) diceError("不能除以零", at);
      const v =
        op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
      if (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)
        diceError("结果超出范围", at);
      return v;
    }
    const { text, count, sides, keep, mode, explode, at } = term;
    const dice: Die[] = [];
    for (let i = 0; i < count; i++) {
      let chain = 0;
      while (true) {
        if (++draws > 200 || chain > 32)
          diceError("爆骰超出上限，未记录本次结果", at);
        const face = draw(roll, sides);
        dice.push({ face, kept: !mode, extra: chain > 0 });
        if (!explode || face !== sides) break;
        chain++;
      }
    }
    if (mode) {
      const ranked = [...dice].sort((a, b) =>
        mode === "kh" ? b.face - a.face : a.face - b.face,
      );
      for (const d of ranked.slice(0, keep)) d.kept = true;
    }
    const subtotal = dice.reduce((acc, d) => acc + (d.kept ? d.face : 0), 0);
    groups.push({ text, dice, subtotal });
    return subtotal;
  }
  return { expression: input, total: run(root), groups };
}

// Exact support for non-negative creation dice. Bit i means a total of i is
// attainable. Keeping the highest/lowest k dice can yield every sum from k
// to k*sides (assign the discarded dice all ones or all maximums).
export function budgetRollTotals(expression: string) {
  return possibleTotals(expression, 10000);
}
export function possibleTotals(expression: string, limit = 99 * 999) {
  const { root } = parseDice(expression);
  const values = (mask: bigint) => {
    const bits = mask.toString(2);
    const items: number[] = [];
    for (let i = 0; i < bits.length; i++)
      if (bits[bits.length - 1 - i] === "1") items.push(i);
    return items;
  };
  // A too-large intermediate can only return to range when multiplied by 0.
  function outcomes(term: Term): bigint | undefined {
    if (typeof term === "number")
      return term <= limit ? 1n << BigInt(term) : undefined;
    if (term.type === "group" && !term.explode) {
      const max = term.keep * term.sides;
      return max <= limit
        ? (1n << BigInt(max + 1)) - (1n << BigInt(term.keep))
        : undefined;
    }
    if (term.type !== "binary" || (term.op !== "+" && term.op !== "*"))
      throw Error("只支持加法、乘法和普通骰组");
    const left = outcomes(term.left),
      right = outcomes(term.right);
    if (term.op === "*" && (left === 1n || right === 1n)) return 1n;
    if (!left || !right) return;
    const a = left.toString(2).length - 1,
      b = right.toString(2).length - 1;
    let mask = 0n;
    if (term.op === "+") {
      if (a + b > limit) return;
      const [small, large] = a < b ? [left, right] : [right, left];
      for (const i of values(small)) mask |= large << BigInt(i);
    } else {
      if (a * b > limit) return;
      const second = values(right);
      for (const i of values(left))
        for (const j of second) mask |= 1n << BigInt(i * j);
    }
    return mask;
  }
  const result = outcomes(root);
  if (!result)
    throw Error(
      limit === 10000 ? "骰点预算超出 10000 点" : "骰点超出可查询范围",
    );
  return values(result);
}
