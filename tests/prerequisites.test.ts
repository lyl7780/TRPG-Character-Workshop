import { expect, it } from "vitest";
import { type Definition, type Mod } from "../src/contracts";
import { optionsFor, selection, sourceTable } from "../src/data";
import { validate } from "../src/loader";
import {
  type Action,
  project,
  verifyDraft,
  downstreamChoiceIssue,
} from "../src/engine";
import { activeChoices, choiceStatus, wouldCycle } from "../src/choiceGroups";
import { type Prerequisite, unmetPrerequisites } from "../src/prerequisites";
import { prerequisiteProblem } from "../src/prerequisiteChecks";
import { matchesTest } from "../src/characterTests";
import { branchIssues } from "../src/routes";
import { exclusiveStatus } from "../src/exclusions";
import {
  checkProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { cardUses } from "../src/studio/cardDesign";
import { rowUses, optionUses, bindTable } from "../src/studio/records";
import {
  newTrial,
  act,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import { projectFields, preset } from "../src/pdfPlan";
import { starterProject, starters } from "../src/studio/start";
import { releaseChanges } from "../src/studio/releaseChanges";

const sample = (name = "前置条件") =>
  starterProject(starters.find((s) => s.name === name)!);
const advanced = (d: Definition) => selection(d, "advanced")!;
const basics = (d: Definition) => selection(d, "basics")!;
const choose = (value: string, target = "advanced"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const basic = (value: string) => choose(value, "basics");
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const clearPaused: Action = {
  action: "choice.clear",
  payload: { target: "advanced", pausedOnly: true },
};
const named: Action = {
  action: "input.set",
  payload: { target: "name", value: "小满" },
};
const play = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce(
    (trial, action) =>
      act(m, trial, action, () => {
        throw Error("no dice");
      }),
    t,
  );
const path = (m: Mod) =>
  play(m, newTrial(m), named, basic("trace"), basic("rope"), next);
const gate = (
  rows: string[],
  match: Prerequisite["match"],
  options: string[],
  source = "basics",
  table = "training",
): Prerequisite => ({ rows, source, table, match, options });

it("round-trips versioned gates, keeps 0.2.12 templates compatible and reports changed prerequisites in version comparison", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.13");
  expect(sample("互斥选择").def.manifest.specVersion).toBe("0.2.12");
  const copy = unpackProject(packProject(p));
  expect(advanced(copy.def).prerequisites).toEqual(advanced(d).prerequisites);
  const { mod, bytes } = await compile(copy);
  expect(advanced((await fromMod(bytes)).def).prerequisites).toEqual(
    advanced(mod).prerequisites,
  );
  const old = structuredClone(mod);
  delete advanced(old).prerequisites;
  expect(releaseChanges(old, mod)).toEqual([
    expect.objectContaining({ group: "字段", detail: "前置条件已调整" }),
  ]);
  d.manifest.specVersion = "0.2.12";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  delete advanced(d).prerequisites;
  expect(() => validate(d)).not.toThrow();
});

it("rejects stale, duplicate and contradictory gates, including a source slot shared by both demands", () => {
  const d = sample().def,
    f = advanced(d);
  const good = gate(["circle"], "all", ["trace", "rope"]);
  for (const [rules, message] of [
    [[{ ...good, source: "missing" }], /来源/],
    [[{ ...good, table: "other" }], /来源/],
    [[{ ...good, rows: ["missing"] }], /受限选项/],
    [[{ ...good, options: ["missing"] }], /前置选项/],
    [[{ ...good, options: ["trace", "trace"] }], /重复/],
    [[good, { ...good, options: ["rope", "trace"] }], /重复/],
    [[{ ...good, hint: "  " }], /提示/],
    [[good, gate(["circle"], "none", ["trace"])], /冲突/],
    [[gate(["circle"], "none", ["wind", "trace"])], /冲突/],
    [[gate(["circle"], "all", ["wind", "trace", "rope"])], /冲突/],
    [[gate(["circle"], "any", ["circle"], "advanced", "techniques")], /循环/],
  ] as [Prerequisite[], RegExp][]) {
    f.prerequisites = rules;
    expect(checkProject(d)).toMatch(message);
    expect(() => validate(d)).toThrow(message);
  }
  f.prerequisites = [good];
  basics(d).exclusive = [{ label: "训练方向", rows: ["rope", "trace"] }];
  expect(prerequisiteProblem(d, f)).toMatch(/冲突/);
  delete basics(d).exclusive;
  sourceTable(d, "basics")!.rows[0].archived = true;
  expect(prerequisiteProblem(d, f)).toMatch(/前置选项/);
});

it("protects the original field and both sides of the table reference, releasing only the rebound target's own rules", () => {
  const d = sample().def;
  const t = sourceTable(d, "basics")!,
    u = sourceTable(d, "advanced")!;
  expect(rowUses(d, t, t.rows[0])).toContain("前置条件 · 进阶技艺 / 第 1 条");
  expect(rowUses(d, u, u.rows[0])).toContain("前置条件 · 进阶技艺 / 第 1 条");
  expect(optionUses(d, "advanced")).toContain("前置条件");
  for (const kind of ["field", "choice"] as const)
    expect(cardUses(d, { kind, id: "basics" })).toContain(
      "前置条件 · 进阶技艺",
    );
  bindTable(d, "basics", u.id);
  expect(basics(d).table).toBe(t.id);
  bindTable(d, "advanced", t.id);
  expect(advanced(d).prerequisites).toBeUndefined();
  expect(cardUses(d, { kind: "choice", id: "basics" })).toEqual([]);
});

it("matches any, all and none against all subsets and multiple rows without changing the state", () => {
  const d = sample().def,
    f = advanced(d);
  const list = ["trace", "rope", "wind"];
  const sets = Array.from({ length: 8 }, (_, mask) =>
    list.filter((_, i) => mask & (1 << i)),
  );
  for (const ids of sets) {
    for (const options of sets.slice(1)) {
      for (const match of ["any", "all", "none"] as const) {
        f.prerequisites = [gate(["circle", "climb"], match, options)];
        const found = ids.filter((s) => options.includes(s)).length;
        const ok =
          match === "any"
            ? found > 0
            : match === "all"
              ? found === options.length
              : found === 0;
        const state = {
          inputs: {},
          picks: { basics: ids, advanced: ["circle", "climb", "night"] },
        };
        const blocked = unmetPrerequisites(f, state);
        expect([...blocked.keys()]).toEqual(ok ? [] : ["circle", "climb"]);
        expect(activeChoices(d, state).picks.advanced).toEqual(
          ok ? ["circle", "climb", "night"] : ["night"],
        );
        expect(state.picks.advanced).toHaveLength(3);
      }
    }
  }
});

it("suspends effects, tests and PDF values, restores in order, and rejects a forged completed card with unpaid prerequisites", async () => {
  const { mod } = await compile(sample());
  const t = path(mod);
  expect(() => play(mod, t, choose("thunder"))).toThrow(/听风/);
  const a = play(mod, t, choose("circle"), choose("silence"));
  const b = play(mod, a, back, basic("rope"), basic("wind"), next);
  expect(b.draft.picks?.advanced).toEqual(["circle", "silence"]);
  expect(b.draft.snapshot.values).toMatchObject({ move: 1, sense: 1 });
  expect(b.draft.snapshot.values.advanced).toBeUndefined();
  const test = {
    type: "option",
    source: "advanced",
    row: "circle",
    table: "techniques",
    expected: true,
  } as const;
  expect(matchesTest(mod, b.draft, test)).toBe(false);
  verifyDraft(mod, b.draft);
  expect(() => play(mod, b, next)).toThrow(/已暂停/);
  expect(() => play(mod, b, choose("night"))).toThrow(/暂停项/);
  const fixed = play(
    mod,
    b,
    back,
    basic("wind"),
    basic("rope"),
    next,
    next,
    next,
  );
  expect(fixed.draft.snapshot.values).toMatchObject({
    advanced: "合围、藏息",
    move: 3,
    sense: 3,
  });
  expect(matchesTest(mod, fixed.draft, test)).toBe(true);
  verifyDraft(mod, fixed.draft);
  expect(replay(mod, remember(mod, fixed)).differences).toEqual([]);
  const changed = play(
    mod,
    b,
    clearPaused,
    choose("night"),
    choose("thunder"),
    next,
    next,
  );
  verifyDraft(mod, changed.draft);
  expect(changed.draft.snapshot.values).toMatchObject({
    advanced: "夜行、听雷",
    move: 1,
    sense: 4,
  });
  const fake = structuredClone(changed.draft);
  fake.picks!.advanced = ["circle", "night"];
  fake.snapshot = project(mod, fake);
  expect(() => verifyDraft(mod, fake)).toThrow("SAVE_INPUT_INVALID");
  mod.pdf.bindings = [
    { type: "text", field: "Learned", source: "advanced" },
    { type: "checkbox", field: "Circle", source: "advanced", equals: "circle" },
    { type: "integer", field: "Score", source: "move" },
  ];
  const values = (t: Trial) =>
    projectFields(mod, t.draft, preset(mod)).map((r) => r.value);
  expect(values(b)).toEqual(["", false, "1"]);
  expect(values(fixed)).toEqual(["合围、藏息", true, "3"]);
});
it("supports single entry gates and cannot accidentally replace a paused item", async () => {
  const p = sample(),
    f = advanced(p.def);
  delete f.maxSelections;
  delete f.minSelections;
  const { mod } = await compile(p);
  const b = play(
    mod,
    path(mod),
    choose("circle"),
    back,
    basic("rope"),
    basic("wind"),
    next,
  );
  expect(b.draft.inputs.advanced).toBe("circle");
  expect(b.draft.snapshot.values.advanced).toBeUndefined();
  expect(() => play(mod, b, choose("circle"))).toThrow(/结绳/);
  expect(() => play(mod, b, choose("night"))).toThrow(/移除暂停项/);
  const end = play(mod, b, clearPaused, choose("night"), next, next);
  verifyDraft(mod, end.draft);
  expect(end.draft.inputs.advanced).toBe("night");
});
it("resolves multiple levels independent of field order, applies all conditions and catches cycles across linked categories", async () => {
  const p = sample(),
    d = p.def;
  d.model.fields.unshift({
    id: "master",
    label: "精进",
    type: "choice",
    table: "training",
    required: true,
    prerequisites: [
      gate(["trace"], "any", ["circle"], "advanced", "techniques"),
      gate(["trace"], "all", ["trace"]),
    ],
  });
  d.pages[1].components.push({ type: "choice", bind: "master" });
  expect(wouldCycle(d, "basics", "master")).toBe(true);
  const { mod } = await compile(p);
  const a = play(
    mod,
    path(mod),
    choose("circle"),
    choose("silence"),
    choose("trace", "master"),
  );
  expect(a.draft.snapshot.values.master).toBe("寻迹");
  const b = play(mod, a, back, basic("rope"), basic("wind"));
  expect(b.draft.snapshot.values.master).toBeUndefined();
  expect(b.draft.inputs.master).toBe("trace");
  const end = play(mod, b, basic("wind"), basic("rope"), next, next, next);
  verifyDraft(mod, end.draft);
  basics(d).prerequisites = [
    gate(["wind"], "any", ["trace"], "master", "training"),
  ];
  expect(checkProject(d)).toMatch(/循环/);
  const linked = sample("联动选择").def;
  linked.manifest.specVersion = "0.2.13";
  selection(linked, "needs")!.prerequisites = [
    gate(["climb"], "any", ["rope"], "gear", "supplies"),
  ];
  expect(checkProject(linked)).toMatch(/循环/);
});
it("checks that the source exists on each forward path, allowing same-page sources", () => {
  const d = sample().def;
  const [first, second] = d.pages;
  second.components.push(first.components.pop()!);
  expect(branchIssues(d)).toEqual([]);
  first.components.push(second.components.shift()!);
  expect(
    branchIssues(d)
      .map((i) => i.message)
      .join(" "),
  ).toMatch(/前置来源.*基础技艺/);
  expect(() => validate(d)).toThrow(/前置来源/);
});
it("does not reject early pages when a second prerequisite source still lies ahead", async () => {
  const p = sample(),
    d = p.def;
  const second = { ...structuredClone(basics(d)), id: "prior", label: "专长" };
  d.model.fields.push(second);
  d.pages[1].components.unshift({ type: "choice", bind: "prior" });
  advanced(d).prerequisites!.push(
    gate(
      optionsFor(d, "advanced").map((r) => r.id),
      "any",
      ["wind"],
      "prior",
    ),
  );
  const { mod } = await compile(p);
  const t = play(
    mod,
    path(mod),
    choose("trace", "prior"),
    choose("rope", "prior"),
  );
  expect(downstreamChoiceIssue(mod, t.draft, "prior")).toMatch(
    /当前最多可选 0 项/,
  );
  expect(() => play(mod, t, next)).toThrow(/当前最多可选 0 项/);
  const ok = play(
    mod,
    t,
    choose("trace", "prior"),
    choose("wind", "prior"),
    choose("night"),
    choose("circle"),
    next,
    next,
  );
  verifyDraft(mod, ok.draft);
});
it("checks a blocked downstream list against actual exclusive slots while a source can still be changed", async () => {
  const p = sample(),
    d = p.def,
    f = advanced(d);
  f.prerequisites = [
    gate(["track", "silence", "thunder", "climb"], "any", ["wind"]),
  ];
  f.exclusive = [{ label: "行动方式", rows: ["circle", "night"] }];
  const { mod } = await compile(p);
  const initial = play(
    mod,
    newTrial(mod),
    named,
    basic("trace"),
    basic("rope"),
  );
  expect(downstreamChoiceIssue(mod, initial.draft, "basics")).toMatch(
    /前置条件.*互斥组/,
  );
  expect(() => play(mod, initial, next)).toThrow(/前置条件.*互斥组/);
  const changed = play(
    mod,
    initial,
    basic("rope"),
    basic("wind"),
    next,
    choose("night"),
    choose("thunder"),
    next,
    next,
  );
  verifyDraft(mod, changed.draft);
});
it("uses only eligible rows for category minima and reserves a slot across categories", async () => {
  const p = sample("互斥选择"),
    d = p.def;
  d.manifest.specVersion = "0.2.13";
  const f = selection(d, "gear")!;
  const source = sample().def;
  d.tables.collections!.push(sourceTable(source, "basics")!);
  d.model.fields.push(basics(source));
  d.pages[0].components.push({ type: "choice", bind: "basics" });
  f.prerequisites = [gate(["lamp"], "any", ["wind"])];
  const { mod } = await compile(p);
  const start = play(mod, newTrial(mod), named, basic("trace"), basic("rope"));
  // Without the headlamp, two free pieces plus one of each slot are needed;
  // torch and staff share a slot and the light category still needs one.
  expect(choiceStatus(mod, start.draft, f)?.blocked.get("lamp")).toMatch(
    /听风/,
  );
  expect(downstreamChoiceIssue(mod, start.draft, "basics")).toMatch(/互斥组/);
  const ready = play(
    mod,
    start,
    basic("trace"),
    basic("wind"),
    choose("staff", "gear"),
    choose("ladder", "gear"),
    choose("lamp", "gear"),
  );
  expect(exclusiveStatus(mod, ready.draft, f)?.reason("torch")).toContain(
    "长杖",
  );
  verifyDraft(mod, play(mod, ready, next, next).draft);
  f.prerequisites = [gate(["torch", "lamp"], "any", ["wind"])];
  expect(choiceStatus(d, start.draft, f)?.conflict).toMatch(/照明.*前置条件/);
});
it("never permits occupying a paused row's category quota twice, even with spare total capacity", async () => {
  const p = sample("互斥选择"),
    d = p.def;
  d.manifest.specVersion = "0.2.13";
  const f = selection(d, "gear")!;
  const source = sample().def;
  d.tables.collections!.push(sourceTable(source, "basics")!);
  d.model.fields.push(basics(source));
  d.pages[0].components.push({ type: "choice", bind: "basics" });
  delete f.exclusive;
  f.groupBy!.limits = [{ category: "climb", min: 1, max: 1 }];
  f.prerequisites = [gate(["staff"], "any", ["wind"])];
  const { mod } = await compile(p);
  const t = play(
    mod,
    newTrial(mod),
    named,
    basic("trace"),
    basic("wind"),
    choose("staff", "gear"),
    basic("wind"),
    basic("rope"),
  );
  verifyDraft(mod, t.draft);
  expect(() => play(mod, t, choose("ladder", "gear"))).toThrow(
    /请先移除暂停项/,
  );
  const end = play(
    mod,
    t,
    choose("staff", "gear"),
    choose("ladder", "gear"),
    choose("lamp", "gear"),
    choose("torch", "gear"),
    next,
    next,
  );
  verifyDraft(mod, end.draft);
});
const withDie = () => {
  const p = sample("掷骰查表"),
    d = p.def;
  d.manifest.specVersion = "0.2.13";
  const add = sample().def;
  d.tables.collections!.push(sourceTable(add, "basics")!);
  const f = basics(add);
  f.minSelections = 1;
  f.maxSelections = 1;
  f.prerequisites = ["boat", "bridge", "path"].map((row, i) =>
    gate([["trace", "rope", "wind"][i]], "any", [row], "encounter", "places"),
  );
  d.model.fields.push(f);
  d.pages[1].components.unshift({ type: "choice", bind: "basics" });
  return p;
};
it("rerolling a table updates eligibility, preserves the paused choice and honors the new result on replay", async () => {
  const p = withDie(),
    { mod } = await compile(p);
  const t = play(
    mod,
    { ...newTrial(mod), mode: "fixed", pending: "1 6" },
    named,
    { action: "roll.page", payload: {} },
    next,
    basic("trace"),
  );
  expect(t.draft.snapshot.values.basics).toBe("寻迹");
  const changed = play(
    mod,
    t,
    back,
    { action: "reroll", payload: { target: "roadDie" } },
    next,
  );
  expect(changed.draft.snapshot.values.encounter).toBe("石径");
  expect(changed.draft.snapshot.values.basics).toBeUndefined();
  expect(changed.draft.inputs.basics).toBe("trace");
  verifyDraft(mod, changed.draft);
  const end = play(
    mod,
    changed,
    { action: "choice.clear", payload: { target: "basics", pausedOnly: true } },
    basic("wind"),
    next,
  );
  verifyDraft(mod, end.draft);
  expect(replay(mod, remember(mod, end)).differences).toEqual([]);
});
it("prevents impossible automatic results before publication, skipping unreachable rows for sparse dice", () => {
  const d = withDie().def;
  const f = basics(d);
  f.prerequisites![1].options = ["boat"];
  expect(checkProject(d)).toMatch(/旧桥.*无法选满/);
  expect(() => validate(d)).toThrow(/旧桥.*无法选满/);
  d.rules.roll.expression = "1d2*2+2";
  f.prerequisites![1].options = ["bridge"];
  f.prerequisites![0].options = ["bridge"];
  expect(checkProject(d)).toBe("");
  expect(() => validate(d)).not.toThrow();
});
it("checks small multiselect combinations jointly when no individual requirement is contradictory", () => {
  const d = sample().def,
    f = advanced(d);
  f.minSelections = f.maxSelections = 5;
  f.prerequisites = optionsFor(d, f.id).map((r, i) =>
    gate([r.id], "any", [["trace", "rope", "wind"][i % 3]]),
  );
  expect(checkProject(d)).toMatch(/前置条件和名额无法同时满足/);
  f.minSelections = 4;
  expect(checkProject(d)).toBe("");
});
it("rejects a single manual source that can never unlock enough records to finish", () => {
  const d = sample().def;
  basics(d).maxSelections = basics(d).minSelections = 1;
  const f = advanced(d);
  f.minSelections = f.maxSelections = 3;
  f.prerequisites = optionsFor(d, "advanced").map((row, i) =>
    gate([row.id], "any", [["trace", "rope", "wind"][i % 3]]),
  );
  expect(checkProject(d)).toMatch(/前置条件和名额无法同时满足/);
  f.minSelections = 2;
  expect(checkProject(d)).toBe("");
});
