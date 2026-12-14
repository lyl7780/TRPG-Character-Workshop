export type Roller = (sides: number) => number;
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

// Parse the whole expression before consuming the first random value.
export function evaluateDice(
  expression: string,
  roll: Roller = randomFace,
): DiceRecord {
  const groups: Group[] = [];
  const input = expression.trim().toLowerCase();
  let pos = 0,
    requested = 0,
    draws = 0;
  const fail = (what: string, at = pos): never => {
    throw Error(what + "（第 " + (at + 1) + " 位）");
  };
  function skip() {
    while (/\s/.test(input[pos] ?? "")) pos++;
  }
  function take(symbol: string) {
    skip();
    if (input[pos] !== symbol) return false;
    pos++;
    return true;
  }
  type Eval = () => number;
  function atom(): Eval {
    if (take("-")) {
      const f = atom();
      return () => -f();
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
      return () => Number(value);
    }
    const [text, n, s, mode, k, explode] = match;
    const count = Number(n || 1),
      sides = Number(s),
      keep = Number(k ?? count);
    pos += text.length;
    requested += count;
    if (count < 1 || requested > 100)
      fail("每次最多投 100 枚，数量至少为 1", at);
    if (sides < 2 || sides > 1000) fail("骰面应为 2 到 1000", at);
    if (keep < 1 || keep > count) fail("保留数量不在骰组范围内", at);
    return () => {
      const dice: Die[] = [];
      for (let i = 0; i < count; i++) {
        let chain = 0;
        while (true) {
          if (++draws > 200 || chain > 32)
            fail("爆骰超出上限，未记录本次结果", at);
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
    };
  }
  function binary(left: Eval, op: string, right: Eval, at: number): Eval {
    return () => {
      const a = left(),
        b = right();
      if (op === "/" && b === 0) fail("不能除以零", at);
      const v =
        op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
      if (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)
        fail("结果超出范围", at);
      return v;
    };
  }
  function product() {
    let f = atom();
    while (take("*") || take("/")) {
      const i = pos - 1;
      f = binary(f, input[i], atom(), i);
    }
    return f;
  }
  function sum() {
    let f = product();
    while (take("+") || take("-")) {
      const i = pos - 1;
      f = binary(f, input[i], product(), i);
    }
    return f;
  }
  if (input.length > 128) fail("骰式最多 128 个字符");
  const run = sum();
  if (pos !== input.length) fail("无法识别的符号");
  if (!requested) fail("请至少加入一组骰子");
  return { expression: input, total: run(), groups };
}
