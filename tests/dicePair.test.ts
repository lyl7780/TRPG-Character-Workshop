import { expect, it } from "vitest";
import type { Definition, Mod } from "../src/contracts";
import { selection, sourceTable } from "../src/data";
import { validate } from "../src/loader";
import { effectiveRoll, pageRolls, sourceName } from "../src/mechanics";
import {
  pairSides,
  pairProblem,
  rollTargets,
  describePair,
  type PairLookup,
} from "../src/dicePair";
import { type Action, verifyDraft } from "../src/engine";
import { lookupProblem } from "../src/lookup";
import { choiceStatus } from "../src/choiceGroups";
import { thresholdStatus, numberInputs } from "../src/thresholds";
import { thresholdRange } from "../src/thresholdChecks";
import { matchesTest } from "../src/characterTests";
import {
  checkProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { rowUses, newTable, addRecord } from "../src/studio/records";
import {
  newFace,
  setupIssue,
  configurePair,
  clearPair,
  type PairSetup,
} from "../src/studio/pairSetup";
import { rollChoices } from "../src/studio/rollSet";
import {
  newTrial,
  act,
  remember,
  replay,
  fixedFaces,
  type Trial,
} from "../src/studio/trial";
import { projectFields, preset } from "../src/pdfPlan";
import { starterProject, starters } from "../src/studio/start";
import { releaseChanges } from "../src/studio/releaseChanges";

const sample = (name = "标签双骰") =>
  starterProject(starters.find((s) => s.name === name)!);
const sign = (d: Definition) => selection(d, "sign")!;
const mapping = (d: Definition) => sign(d).lookup as PairLookup;
const next: Action = { action: "exit", payload: { port: "confirm" } };
const named: Action = {
  action: "input.set",
  payload: { target: "name", value: "星禾" },
};
const roll: Action = { action: "roll", payload: { target: "pairTotal" } };
const again: Action = { action: "reroll", payload: { target: "pairTotal" } };
const play = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce(
    (trial, action) =>
      act(m, trial, action, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const begin = (m: Mod, pending = "7 7 11 3") =>
  play(m, { ...newTrial(m), mode: "fixed", pending }, named);

it("round trips both labeled slots and their stable comparison links without upgrading ordinary rolls", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.15");
  expect(sample("数值门槛").def.manifest.specVersion).toBe("0.2.14");
  const copy = unpackProject(packProject(p));
  const { mod, bytes } = await compile(copy);
  const restored = await fromMod(bytes);
  expect(restored.def.rules.roll.pair).toEqual(d.rules.roll.pair);
  expect(mapping(mod)).toEqual(mapping(d));
  const changed = structuredClone(mod);
  changed.rules.roll.pair!.first.label = "日";
  expect(releaseChanges(mod, changed)).toEqual([
    expect.objectContaining({ detail: "标签双骰已调整" }),
  ]);
  d.manifest.specVersion = "0.2.14";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  delete d.rules.roll.pair;
  expect(() => packProject(p)).toThrow();
  delete sign(d).lookup;
  expect(() => validate(d)).not.toThrow();
});
it("validates ordinary same-sided pairs, distinct trimmed labels and separate active destinations", () => {
  const d = sample().def,
    r = d.rules.roll;
  for (const text of [
    "1d6",
    "2d1",
    "2d0",
    "2d1001",
    "2d12+3",
    "2d6kh1",
    "2d06",
    "2d6!",
    "d6+d6",
    "-2d6",
    "2d6 2d6",
  ]) {
    expect(pairSides(text)).toBeUndefined();
    r.expression = text;
    expect(() => validate(d)).toThrow();
  }
  for (const size of [2, 9, 10, 12, 99, 100, 999, 1000]) {
    r.expression = "2d" + size;
    expect(pairSides(r.expression)).toBe(size);
    expect(() => validate(d)).not.toThrow();
  }
  const pair = r.pair!;
  pair.first.label = "  ";
  expect(pairProblem(d, r)).toMatch(/标签/);
  pair.first.label = "暮色  ";
  expect(() => validate(d)).toThrow(/不同/);
  pair.first.label = "晨".repeat(33);
  expect(pairProblem(d, r)).toContain("32");
  pair.first.label = "晨";
  pair.first.record = "dusk";
  expect(() => validate(d)).toThrow(/不同/);
  pair.first.record = "rise";
  expect(() => validate(d)).toThrow(/已失效/);
  pair.first.record = "dawn";
  r.skill = "dusk";
  expect(() => validate(d)).toThrow(/不同/);
  delete r.skill;
  d.tables.collections![1].rows[0].archived = true;
  expect(pairProblem(d, r)).toContain("归档");
});
it("checks all 144 ordered outcomes including all ties and reversed faces against the actual draft", async () => {
  const { mod } = await compile(sample());
  const counts = { rise: 0, balance: 0, fall: 0 };
  for (let a = 1; a <= 12; a++)
    for (let b = 1; b <= 12; b++) {
      const t = play(mod, begin(mod, a + " " + b), roll, next, next);
      const key = a === b ? "balance" : a > b ? "rise" : "fall";
      counts[key]++;
      expect(t.draft.rolls).toHaveLength(1);
      expect(t.draft.inputs.sign).toBe(key);
      expect(t.draft.snapshot.values).toMatchObject({
        dawn: a,
        dusk: b,
        pairTotal: a + b,
        focus: a === b ? 3 : 2,
        sign: { rise: "破晓", balance: "交辉", fall: "入夜" }[key],
      });
      verifyDraft(mod, t.draft);
    }
  expect(counts).toEqual({ rise: 66, balance: 12, fall: 66 });
});
it("keeps an entire winning roll, keeps earlier equal totals, and passes only the adopted record to PDF and replay", async () => {
  const { mod } = await compile(sample());
  const a = play(mod, begin(mod), roll, again);
  expect(a.draft.snapshot.values).toMatchObject({
    pairTotal: 14,
    dawn: 7,
    dusk: 7,
    sign: "交辉",
    focus: 3,
  });
  const chosen = effectiveRoll(mod.rules.roll, a.draft.rolls)!;
  expect(chosen).toBe(a.draft.rolls[0]);
  expect(describePair(mod.rules.roll.pair!, chosen)).toBe(
    "晨光 7 · 暮色 7 · 点数相同",
  );
  expect(fixedFaces(a.steps)).toEqual([7, 7, 11, 3]);
  expect(() => play(mod, a, again)).toThrow("ROLL_LOCKED");
  const b = play(mod, begin(mod, "7 7 4 12"), roll, again);
  expect(b.draft.snapshot.values).toMatchObject({
    pairTotal: 16,
    dawn: 4,
    dusk: 12,
    sign: "入夜",
    focus: 2,
  });
  const snap = remember(mod, b);
  expect(replay(mod, snap).differences).toEqual([]);
  const changed = structuredClone(mod);
  changed.rules.roll.pair!.first.record = "focus";
  expect(replay(changed, snap).issue).toContain("顺序");
  mod.pdf.bindings = [
    { type: "integer", field: "A", source: "dawn" },
    { type: "integer", field: "B", source: "dusk" },
    { type: "integer", field: "C", source: "pairTotal" },
    { type: "text", field: "D", source: "sign" },
    { type: "checkbox", field: "E", source: "sign", equals: "balance" },
  ];
  const fields = (t: Trial) =>
    projectFields(mod, t.draft, preset(mod)).map((r) => r.value);
  expect(fields(a)).toEqual(["7", "7", "14", "交辉", true]);
  expect(fields(b)).toEqual(["4", "12", "16", "入夜", false]);
});
it("replaces both faces when keeping the latest lower total even when neither face writes a row", async () => {
  const p = sample(),
    r = p.def.rules.roll;
  delete r.keep;
  delete r.pair!.first.record;
  delete r.pair!.second.record;
  const { mod } = await compile(p);
  const t = play(mod, begin(mod, "12 11 1 2"), roll, again);
  expect(t.draft.snapshot.values).toMatchObject({
    pairTotal: 3,
    dawn: 0,
    dusk: 0,
    sign: "入夜",
    focus: 2,
  });
  expect(
    matchesTest(mod, t.draft, {
      type: "option",
      source: "sign",
      table: "signs",
      row: "fall",
      expected: true,
    }),
  ).toBe(true);
  verifyDraft(mod, t.draft);
});
it("prevents partial, invalid and manual comparison draws and detects stale snapshots, lookups and swapped faces", async () => {
  const { mod } = await compile(sample());
  for (const pending of ["7", "7 13"]) {
    const t = begin(mod, pending);
    expect(() => play(mod, t, roll)).toThrow();
    expect(t.pending).toBe(pending);
    expect(t.draft.rolls).toEqual([]);
    expect(t.draft.inputs.sign).toBeUndefined();
  }
  const t = play(mod, begin(mod, "2 12"), roll);
  expect(() =>
    play(mod, t, {
      action: "choice.set",
      payload: { target: "sign", value: "rise" },
    }),
  ).toThrow();
  for (const kind of ["swapped", "bad face", "wrong choice", "wrong numeric"]) {
    const fake = structuredClone(t.draft);
    if (kind === "swapped") fake.rolls[0].faces.reverse();
    if (kind === "bad face") fake.rolls[0].faces.pop();
    if (kind === "wrong choice") fake.inputs.sign = "balance";
    if (kind === "wrong numeric") fake.snapshot.values.dawn = 88;
    expect(() => verifyDraft(mod, fake)).toThrow(
      kind === "bad face"
        ? "SAVE_ROLL_INVALID"
        : kind === "wrong numeric"
          ? "SAVE_SNAPSHOT_INVALID"
          : "SAVE_LOOKUP_INVALID",
    );
  }
});

it("compares by stable record ID after sorting, allows shared outcomes, rejects archived or missing lookups", async () => {
  const p = sample(),
    d = p.def,
    f = sign(d),
    link = mapping(d),
    table = sourceTable(d, "sign")!;
  const rise = table.rows[0];
  expect(rowUses(d, table, rise)).toContain("双骰比较 · 天象");
  table.rows.reverse();
  link.tie = link.second;
  const { mod } = await compile(p);
  expect(play(mod, begin(mod), roll).draft.inputs.sign).toBe("fall");
  expect(play(mod, begin(mod, "12 3"), roll).draft.inputs.sign).toBe("rise");
  rise.archived = true;
  expect(lookupProblem(d, f)).toContain("有效记录");
  delete rise.archived;
  link.first = "dusk";
  expect(lookupProblem(d, f)).toContain("有效记录");
  link.first = "rise";
  delete d.rules.roll.pair;
  expect(checkProject(d)).toContain("标签双骰");
});
it("deduplicates table rolls across all three targets and distinguishes original faces from bonuses", async () => {
  const p = sample(),
    d = p.def;
  const numbers = d.tables.collections![1],
    other = newTable(d, "副表", "numbers");
  other.noAllocation = true;
  other.rows.push(numbers.rows.splice(1, 1)[0]);
  numbers.rows[0].base = 100;
  d.rules.roll.skill = "focus";
  const plan = pageRolls(d, d.pages[0], []);
  expect(plan.tables.map((t) => t.size)).toEqual([1, 1]);
  expect(rollChoices(d).available).toEqual([]);
  expect(rollChoices(d, "values").bound).toHaveLength(2);
  expect(sourceName(d, "twin", undefined, "dawn")).toBe("双骰总和 · 晨光");
  expect(rowUses(d, numbers, numbers.rows[0])).toContain(
    "掷骰 · 双骰总和 / 晨光",
  );
  const { mod } = await compile(p);
  const t = play(mod, begin(mod, "4 6 6 6"), {
    action: "roll.page",
    payload: { table: other.id },
  });
  expect(t.draft.snapshot.values).toMatchObject({
    dawn: 104,
    dusk: 6,
    pairTotal: 10,
    focus: 12,
    sign: "入夜",
  });
  expect(t.draft.rolls.length).toBe(1);
  expect(t.pending.trim()).toBe("6 6");
  expect(
    pageRolls(mod, mod.pages[0], t.draft.rolls).tables.every(
      (v) => v.pending.length === 0,
    ),
  ).toBe(true);
  expect(() =>
    play(mod, t, { action: "roll.page", payload: { table: "values" } }),
  ).toThrow("ROLL_LOCKED");
});
it("uses the adopted total in formulas, and exposes each face to referenced values", async () => {
  const p = sample();
  p.def.rules.modifiers = [
    {
      id: "lens",
      label: "透镜",
      target: "focus",
      sourceRecord: "dawn",
      when: "source >= 7",
      amount: "source + roll",
    },
  ];
  const { mod } = await compile(p);
  const t = play(mod, begin(mod, "7 7 4 12"), roll);
  expect(t.draft.snapshot.values.focus).toBe(24);
  expect(play(mod, t, again).draft.snapshot.values.focus).toBe(2);
});
it("supports simultaneous interval lookup and face comparison from a single draw", async () => {
  const p = sample(),
    d = p.def,
    table = newTable(d, "星级");
  table.columns = [
    { id: "low", label: "下限", type: "integer", shown: false },
    { id: "high", label: "上限", type: "integer", shown: false },
  ];
  addRecord(table, "暗").values = { low: 2, high: 12 };
  addRecord(table, "亮").values = { low: 13, high: 24 };
  d.model.fields.push({
    id: "glow",
    type: "choice",
    label: "星光",
    table: table.id,
    required: true,
    lookup: { mode: "range", from: "low", to: "high", roll: "pairTotal" },
  });
  d.pages[0].components.push({ type: "choice", bind: "glow" });
  const { mod } = await compile(p);
  const t = play(mod, begin(mod, "8 3 7 7"), roll);
  expect(t.draft.snapshot.values).toMatchObject({ glow: "暗", sign: "破晓" });
  const final = play(mod, t, again, next, next);
  expect(final.draft.snapshot.values).toMatchObject({
    glow: "亮",
    sign: "交辉",
  });
  expect(fixedFaces(final.steps)).toEqual([8, 3, 7, 7]);
  verifyDraft(mod, final.draft);
});
function learn() {
  const p = sample(),
    d = p.def,
    table = newTable(d, "行旅");
  const gated = addRecord(table, "观星术"),
    free = addRecord(table, "读图");
  d.model.fields.push({
    id: "study",
    type: "choice",
    table: table.id,
    label: "进修",
    required: true,
  });
  d.pages[0].components.push({ type: "choice", bind: "study" });
  const field = selection(d, "study")!;
  field.prerequisites = [
    {
      source: "sign",
      table: "signs",
      rows: [gated.id],
      match: "any",
      options: ["balance"],
    },
  ];
  field.thresholds = [
    {
      rows: [gated.id],
      test: { type: "record", source: "dawn", op: "gte", value: 6 },
    },
  ];
  d.rules.effects.push({
    field: "study",
    source: gated.id,
    target: "focus",
    add: 5,
  });
  return { p, d, field, gated, free };
}
it("combines per-die thresholds and comparison prerequisites and pauses choices after a changed outcome", async () => {
  const { p, d, field, gated } = learn();
  const test = field.thresholds![0].test;
  expect(thresholdRange(d, field, test)).toEqual({ low: 1, high: 12 });
  expect(numberInputs(d, field).fields.has("pairTotal")).toBe(true);
  const { mod } = await compile(p);
  const t = begin(mod, "7 7 4 12");
  expect(thresholdStatus(mod, field, t.draft)?.blocked.get(gated.id)).toContain(
    "请先掷出「双骰总和」",
  );
  const learnIt: Action = {
    action: "choice.set",
    payload: { target: "study", value: gated.id },
  };
  const before = play(mod, t, roll, learnIt);
  expect(before.draft.snapshot.values.focus).toBe(8);
  const after = play(mod, before, again);
  expect(after.draft.snapshot.values.focus).toBe(2);
  expect(after.draft.inputs.study).toBe(gated.id);
  expect(choiceStatus(mod, after.draft, field)?.paused).toEqual([gated.id]);
  expect(() => play(mod, after, next)).toThrow(/暂停/);
  test.value = 13;
  expect(checkProject(d)).toMatch(/晨光 ≥ 13，参考范围 1 至 12/);
});
it("checks all comparison outcomes against required selection quotas", () => {
  const { d, field, free } = learn();
  delete field.thresholds;
  field.prerequisites![0].rows.push(free.id);
  expect(checkProject(d)).toMatch(/比较结果.*破晓.*无法选满/);
  mapping(d).first = mapping(d).second = "balance";
  expect(checkProject(d)).toBe("");
});
const setup: PairSetup = {
  pair: {
    first: { label: "  日  ", record: newFace },
    second: { label: "月", record: newFace },
  },
  sides: 6,
  comparison: { name: "星相", page: "begin" },
};
it("installs a pair and comparison after its roll in one edit and retains data on unbind", async () => {
  const p = sample("数值门槛"),
    d = p.def;
  const existing = d.tables.collections!.length;
  const output = configurePair(d, "check", setup)!;
  expect(d.pages[0].components[2]).toEqual({ type: "choice", bind: output.id });
  expect(output.required).toBe(true);
  expect(d.tables.collections!).toHaveLength(existing + 2);
  expect(d.tables.collections![existing].noAllocation).toBe(true);
  expect(rollTargets(d.rules.roll)).toEqual(
    d.tables.collections![existing].rows.map((r) => r.id),
  );
  expect(d.rules.roll.pair!.first.label).toBe("日");
  expect(d.rules.roll.expression).toBe("2d6");
  expect(d.manifest.specVersion).toBe("0.2.15");
  expect(sourceTable(d, output.id)!.rows.map((r) => r.name)).toEqual([
    "日较高",
    "点数相同",
    "月较高",
  ]);
  expect(() => clearPair(d, "check")).toThrow("解除");
  const { mod } = await compile(p);
  const trial = play(mod, begin(mod, "3 4"), {
    action: "roll",
    payload: { target: "check" },
  });
  expect(trial.draft.snapshot.values[output.id]).toBe("月较高");
  delete output.lookup;
  clearPair(d, "check");
  expect(d.rules.roll.pair).toBeUndefined();
  expect(d.tables.collections!).toHaveLength(existing + 2);
  expect(d.rules.roll.expression).toBe("2d6");
  expect(checkProject(d)).toBe("");
});
it("rejects invalid or full destinations without partially creating records or tables", () => {
  const d = sample("数值门槛").def;
  const old = structuredClone(d);
  for (const config of [
    { ...setup, sides: 0 },
    { ...setup, sides: 6.5 },
    { ...setup, comparison: { name: "", page: "begin" } },
    { ...setup, comparison: { name: "结果", page: "learn" } },
  ]) {
    expect(() => configurePair(d, "check", config)).toThrow();
    expect(d).toEqual(old);
  }
  d.pages[0].components.length = 120;
  expect(setupIssue(d, "check", setup)).toContain("页面位置");
  d.pages[0].components.length = 3;
  while (d.tables.collections!.length < 119) newTable(d, "表");
  expect(setupIssue(d, "check", setup)).toContain("120 张");
  const partial = {
    ...setup,
    pair: { first: { label: "红", record: "force" }, second: { label: "蓝" } },
  };
  expect(setupIssue(d, "check", partial)).toBe("");
  configurePair(d, "check", partial);
  expect(rollTargets(d.rules.roll)).toEqual(["force"]);
});
