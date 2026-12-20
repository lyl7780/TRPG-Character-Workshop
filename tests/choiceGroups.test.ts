import { expect, it } from "vitest";
import type { Mod } from "../src/contracts";
import { selection, selectedIds } from "../src/data";
import {
  verifyDraft,
  project,
  problems,
  downstreamChoiceIssue,
  type Action,
} from "../src/engine";
import { validate } from "../src/loader";
import {
  activeChoices,
  choiceStatus,
  groupCatalog,
  groupProblem,
  groupedFields,
} from "../src/choiceGroups";
import { matchesTest } from "../src/characterTests";
import { visibleSections } from "../src/characterSheet";
import { projectFields, preset } from "../src/pdfPlan";
import { starterProject, starters } from "../src/studio/start";
import {
  compile,
  checkProject,
  packProject,
  unpackProject,
  fromMod,
} from "../src/studio/project";
import {
  newTrial,
  act,
  type Trial,
  replay,
  remember,
} from "../src/studio/trial";
import { bindTable, newTable } from "../src/studio/records";
import { removeDefinition, changeFieldType } from "../src/studio/components";
import { branchIssues } from "../src/routes";

const sample = (name = "联动选择") =>
  starterProject(starters.find((s) => s.name === name)!);
const pick = (value: string, target = "gear"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const needs = (value: string) => pick(value, "needs");
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "晴川" },
};
const clean: Action = {
  action: "choice.clear",
  payload: { target: "gear", pausedOnly: true },
};
const go = (m: Mod, t: Trial, ...steps: Action[]) =>
  steps.reduce(
    (a, step) =>
      act(m, a, step, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const start = (m: Mod) =>
  go(m, newTrial(m), name, needs("climb"), needs("light"), next);
const loaded = (m: Mod) =>
  go(m, start(m), pick("rope"), pick("piton"), pick("lamp"));
const swap = (m: Mod, t = loaded(m)) =>
  go(m, t, back, needs("climb"), needs("aid"), next);

it("gates grouping behind the new spec and round trips identifiers, totals and quota fields in both formats", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.11");
  const copy = unpackProject(packProject(p));
  expect(copy.def.model).toEqual(d.model);
  const { bytes, mod } = await compile(copy);
  expect(groupedFields((await fromMod(bytes)).def)).toEqual(groupedFields(mod));
  d.manifest.specVersion = "0.2.10";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  delete selection(d, "gear")!.groupBy;
  expect(() => validate(d)).not.toThrow();
  expect(sample("联合购点").def.manifest.specVersion).toBe("0.2.10");
});
it("restricts candidates and per-category buys before dispatch and names missing categories on the next step", async () => {
  const { mod } = await compile(sample());
  const t = start(mod);
  expect(
    choiceStatus(mod, t.draft, selection(mod, "gear")!)?.groups.map(
      (g) => g.name,
    ),
  ).toEqual(["攀登", "照明"]);
  expect(() => go(mod, t, pick("wrap"))).toThrow(/对应分类/);
  const pair = go(mod, t, pick("rope"), pick("piton"));
  expect(() => go(mod, pair, pick("pulley"))).toThrow(/攀登.*2/);
  expect(() => go(mod, pair, next)).toThrow(/照明.*还需选择 1/);
  expect(pair.draft.picks?.gear).toEqual(["rope", "piton"]);
  const final = go(mod, pair, pick("lamp"), next, next);
  expect(final.draft.snapshot.values).toMatchObject({
    gear: "绳索、岩钉、风灯",
    ascent: 3,
    dark: 2,
    healing: 1,
  });
  expect(problems(mod, final.draft)).toEqual([]);
  verifyDraft(mod, final.draft);
});
it("reserves space for the other minimums and permits changing a selected row after the list fills", async () => {
  const p = sample(),
    f = selection(p.def, "gear")!;
  delete f.groupBy!.max;
  const { mod } = await compile(p);
  const two = go(mod, start(mod), pick("piton"), pick("rope"));
  expect(() => go(mod, two, pick("pulley"))).toThrow("保留 1 个名额");
  const edited = go(mod, two, pick("lamp"), pick("piton"), pick("pulley"));
  expect(edited.draft.picks?.gear).toEqual(["rope", "lamp", "pulley"]);
  verifyDraft(mod, edited.draft);
});
it("suspends ineligible rows without mutation, hides their effects, descriptions, references and checks, and restores them in order", async () => {
  const { mod } = await compile(sample());
  const trial = loaded(mod);
  const paused = swap(mod, trial),
    draft = paused.draft;
  expect(draft.picks?.gear).toEqual(["rope", "piton", "lamp"]);
  expect(draft.snapshot.values).toMatchObject({
    ascent: 1,
    dark: 2,
    gear: "风灯",
  });
  const selected = activeChoices(mod, draft);
  expect(selectedIds(selected, "gear")).toEqual(["lamp"]);
  expect(
    matchesTest(mod, draft, {
      type: "option",
      source: "gear",
      row: "rope",
      table: "supplies",
      expected: true,
    }),
  ).toBe(false);
  const card = visibleSections(mod, mod.model.sheet!, draft);
  expect(JSON.stringify(card.map((s) => s.values))).not.toMatch(/绳索|岩钉/);
  mod.pdf.bindings = [
    { field: "Items", type: "text", source: "gear" },
    { field: "Use", type: "text", source: "gear", column: "category" },
    { field: "Rope", type: "checkbox", source: "gear", equals: "rope" },
    { field: "Lamp", type: "checkbox", source: "gear", equals: "lamp" },
  ];
  expect(projectFields(mod, draft, preset(mod)).map((b) => b.value)).toEqual([
    "风灯",
    "照明",
    false,
    true,
  ]);
  expect(() => go(mod, paused, next)).toThrow("已暂停");
  expect(() => go(mod, paused, pick("wrap"))).toThrow("移除暂停项");
  verifyDraft(mod, draft);
  const restored = go(mod, paused, back, needs("aid"), needs("climb"), next);
  expect(restored.draft.snapshot.values.gear).toBe(
    trial.draft.snapshot.values.gear,
  );
  expect(restored.draft.snapshot.values.ascent).toBe(3);
  expect(trial.draft.picks?.gear).toEqual(["rope", "piton", "lamp"]);
});
it("lets the player remove one paused row or just the paused group, and replays this operation", async () => {
  const { mod } = await compile(sample());
  const t = swap(mod);
  const single = go(mod, t, pick("rope"));
  expect(single.draft.picks?.gear).toEqual(["piton", "lamp"]);
  const kept = go(mod, t, clean);
  expect(kept.draft.picks?.gear).toEqual(["lamp"]);
  expect(() => go(mod, kept, clean)).toThrow("没有可移除");
  const done = go(mod, kept, pick("wrap"), pick("splint"), next, next);
  expect(done.draft.snapshot.values).toMatchObject({
    ascent: 1,
    healing: 2,
    dark: 2,
    gear: "风灯、绷带、夹板",
  });
  const result = replay(mod, remember(mod, done));
  expect(result.issue).toBe("");
  expect(result.trial.draft.snapshot).toEqual(done.draft.snapshot);
  verifyDraft(mod, done.draft);
});
it("rejects forged over-limit drafts and paused items smuggled into a completed character even when the snapshot agrees", async () => {
  const { mod } = await compile(sample());
  const invalid = loaded(mod).draft;
  invalid.picks!.gear = ["rope", "piton", "pulley"];
  invalid.snapshot = project(mod, invalid);
  expect(() => verifyDraft(mod, invalid)).toThrow("SAVE_INPUT_INVALID");
  const final = go(mod, loaded(mod), next, next).draft;
  final.picks!.needs = ["light", "aid"];
  final.snapshot = project(mod, final);
  expect(() => verifyDraft(mod, final)).toThrow("SAVE_INPUT_INVALID");
});
it("checks capacity for each possible source and the combined minimum without equating names and IDs", () => {
  const d = sample().def,
    f = selection(d, "gear")!,
    parent = selection(d, "needs")!;
  const rule = f.groupBy!;
  rule.min = 2;
  expect(groupProblem(d, f)).toContain("超过总名额");
  rule.min = 1;
  rule.max = 1;
  expect(groupProblem(d, f)).toMatch(/最多可选 2.*至少需要 3/);
  rule.max = 2;
  parent.minSelections = 1;
  expect(groupProblem(d, f)).toMatch(/最多可选 2.*至少需要 3/);
  parent.minSelections = 2;
  const table = d.tables.collections![1];
  const row = table.rows.find((r) => r.id === "lamp")!;
  delete row.values;
  expect(checkProject(d)).toContain("风灯");
  expect(() => validate(d)).toThrow(/groupBy/);
  row.archived = true;
  const cats = d.tables.collections![0];
  cats.rows[1].name = cats.rows[0].name;
  expect(groupCatalog(d, f, rule).groups).toHaveLength(3);
  expect(groupProblem(d, f)).toBe("");
  delete rule.source;
  rule.max = 1;
  expect(groupProblem(d, f)).toBe("");
  parent.required = false;
  rule.source = "needs";
  expect(groupProblem(d, f)).toContain("设为必填");
});
it("supports a quota without any source, including archived records, and leaves optional groups skippable", async () => {
  const p = sample(),
    f = selection(p.def, "gear")!;
  f.groupBy = { column: "category", min: 1, max: 1 };
  p.def.tables.collections![1].rows[1].archived = true;
  const { mod } = await compile(p);
  const trial = start(mod);
  expect(() => go(mod, trial, pick("piton"))).toThrow();
  expect(
    go(mod, trial, pick("rope"), pick("oil"), pick("splint"), next, next).draft
      .snapshot.values.gear,
  ).toBe("绳索、灯油、夹板");
  delete f.groupBy.min;
  delete f.minSelections;
  f.required = false;
  const optional = (await compile(p)).mod;
  const empty = go(optional, start(optional), next, next);
  verifyDraft(optional, empty.draft);
});
it("detects wrong tables, cycles, unsupported lookup combinations and invalid source placement; protects active references", () => {
  const d = sample().def,
    f = selection(d, "gear")!;
  const rule = f.groupBy!;
  rule.source = "gear";
  expect(groupProblem(d, f)).toContain("联动来源");
  rule.source = "needs";
  const parent = selection(d, "needs")!;
  parent.groupBy = { column: "self", source: "gear" };
  expect(groupProblem(d, f)).toContain("循环");
  delete parent.groupBy;
  f.lookup = { mode: "order", roll: "some" };
  expect(groupProblem(d, f)).toContain("掷骰查表");
  delete f.lookup;
  bindTable(d, "needs", "supplies");
  changeFieldType(d, "needs", "text");
  expect(selection(d, "needs")?.table).toBe("categories");
  const source = d.pages[0].components.pop()!;
  removeDefinition(d, source);
  expect(selection(d, "needs")).toBeDefined();
  d.pages[2].components.push(source);
  expect(
    branchIssues(d)
      .map((v) => v.message)
      .join(),
  ).toContain("联动来源");
  expect(() => validate(d)).toThrow();
  d.pages[1].components.push(d.pages[2].components.pop()!);
  expect(branchIssues(d)).toEqual([]);
  bindTable(d, "gear", "categories");
  expect(f.groupBy).toBeUndefined();
});
it("handles nested dependencies in reverse field order and keeps single-select values dormant until replaced or resumed", async () => {
  const p = sample(),
    d = p.def;
  const table = newTable(d, "附带物品", "records", "extras");
  table.columns = [
    { type: "reference", id: "parent", label: "所属装备", table: "supplies" },
  ];
  table.rows = d.tables.collections![1].rows.map((r) => ({
    id: r.id,
    name: r.name + "配件",
    description: "",
    values: { parent: r.id },
  }));
  d.model.fields.unshift({
    id: "part",
    type: "choice",
    label: "配件",
    table: "extras",
    required: true,
    groupBy: { source: "gear", column: "parent" },
  });
  d.pages[1].components.push({ type: "choice", bind: "part" });
  const { mod } = await compile(p);
  const first = go(mod, loaded(mod), pick("rope", "part"));
  const pause = swap(mod, first);
  expect(pause.draft.inputs.part).toBe("rope");
  expect(pause.draft.snapshot.values.part).toBeUndefined();
  expect(() => go(mod, pause, pick("piton", "part"))).toThrow("对应分类");
  const resume = go(mod, pause, back, needs("aid"), needs("climb"), next);
  expect(resume.draft.snapshot.values.part).toBe("绳索配件");
  const changed = go(mod, pause, pick("lamp", "part"));
  expect(changed.draft.snapshot.values.part).toBe("风灯配件");
});
it("reconciles selections after rerolling a table lookup that acts as the source", async () => {
  const p = sample(),
    d = p.def;
  const parent = selection(d, "needs")!,
    child = selection(d, "gear")!;
  delete parent.minSelections;
  delete parent.maxSelections;
  parent.lookup = { roll: "die", mode: "order" };
  d.model.fields.push({
    type: "roll",
    id: "die",
    label: "旅途骰点",
    required: true,
  });
  delete d.rules.inactiveRoll;
  d.rules.roll = { id: "roll", target: "die", expression: "1d3", rerolls: 1 };
  d.pages[0].components.push({ type: "roll", bind: "die" });
  child.minSelections = 1;
  const { mod } = await compile(p);
  const t = go(
    mod,
    { ...newTrial(mod), mode: "fixed", pending: "1 2" },
    name,
    { action: "roll.page", payload: {} },
    next,
    pick("rope"),
    back,
  );
  const changed = go(
    mod,
    t,
    { action: "reroll", payload: { target: "die" } },
    next,
  );
  expect(changed.draft.snapshot.values).toMatchObject({
    needs: "照明",
    ascent: 1,
  });
  expect(changed.draft.snapshot.values.gear).toBeUndefined();
  expect(choiceStatus(mod, changed.draft, child)?.paused).toEqual(["rope"]);
  const final = go(mod, changed, clean, pick("lamp"), next, next);
  expect(final.draft.snapshot.values).toMatchObject({ gear: "风灯", dark: 2 });
  verifyDraft(mod, final.draft);
});
it("leaves a reproducible trial at the exact failed action when records change classification", async () => {
  const p = sample(),
    { mod } = await compile(p);
  const sampleTrial = remember(mod, go(mod, loaded(mod), next, next));
  p.def.tables.collections![1].rows[0].values = { category: "aid" };
  const updated = (await compile(p)).mod;
  const result = replay(updated, sampleTrial);
  expect(result.issue).toMatch(/第 5 步.*对应分类/);
  expect(result.trial.draft.picks?.gear).toBeUndefined();
  expect(replay(mod, sampleTrial).issue).toBe("");
});

it("validates individual category quotas, tests the smallest two capacities and enforces each override even in an imported draft", async () => {
  const p = sample(),
    d = p.def,
    f = selection(d, "gear")!,
    rule = f.groupBy!;
  rule.limits = [{ category: "light", min: 1, max: 1 }];
  expect(groupProblem(d, f)).toBe("");
  const { mod } = await compile(p);
  const one = go(mod, start(mod), pick("lamp"));
  expect(() => go(mod, one, pick("oil"))).toThrow("「照明」最多可选 1 项");
  const valid = go(mod, one, pick("rope"), pick("piton"), next, next);
  verifyDraft(mod, valid.draft);
  const copy = structuredClone(valid.draft);
  copy.picks!.gear = ["rope", "lamp", "oil"];
  copy.snapshot = project(mod, copy);
  expect(() => verifyDraft(mod, copy)).toThrow("SAVE_INPUT_INVALID");
  rule.limits.push({ category: "aid", min: 1, max: 1 });
  expect(groupProblem(d, f)).toMatch(/照明、救护.*最多可选 2/);
  rule.limits[1] = { category: "light", min: 1, max: 2 };
  expect(groupProblem(d, f)).toContain("重复设置");
  rule.limits[1] = { category: "notPresent", min: 1, max: 2 };
  expect(groupProblem(d, f)).toContain("已失效");
  rule.limits = [
    { category: "light", min: 2, max: 2 },
    { category: "aid", min: 2, max: 2 },
  ];
  expect(groupProblem(d, f)).toContain("至少需选 4");
  rule.limits = [{ category: "light", min: 2, max: 2 }];
  const stricter = (await compile(p)).mod;
  const a = go(stricter, start(stricter), pick("rope"));
  expect(() => go(stricter, a, pick("piton"))).toThrow("保留 2 个名额");
  expect(() => go(stricter, a, pick("lamp"), next)).toThrow(
    "照明」还需选择 1 项",
  );
});
it("a paused selection stops deciding routes as soon as its source changes and the original branch can be recovered", async () => {
  const p = sample(),
    d = p.def;
  const pack = d.flows.nodes.find((n) => n.id === "step1")!;
  if (pack.type !== "page") throw Error("missing packing step");
  pack.out.confirm = "route";
  d.flows.nodes.push(
    {
      id: "route",
      type: "branch",
      title: "带了绳索",
      when: {
        type: "option",
        source: "gear",
        table: "supplies",
        row: "rope",
        expected: true,
      },
      out: { yes: "high", no: "low" },
    },
    {
      id: "high",
      type: "notice",
      title: "山路",
      body: "从山坡向上",
      out: { confirm: "step2", back: "step1" },
    },
    {
      id: "low",
      type: "notice",
      title: "溪边",
      body: "沿溪流前进",
      out: { confirm: "step2", back: "step1" },
    },
  );
  const { mod } = await compile(p);
  const old = loaded(mod);
  expect(old.draft.snapshot.route?.nodes).toContain("high");
  const changed = swap(mod, old);
  expect(changed.draft.picks?.gear).toContain("rope");
  expect(changed.draft.snapshot.route?.nodes).toContain("low");
  const restored = go(
    mod,
    changed,
    back,
    needs("aid"),
    needs("climb"),
    next,
    next,
  );
  expect(restored.draft.node).toBe("high");
  verifyDraft(mod, restored.draft);
});

it("prevents a dead end on a one-way page when only some nested parent combinations offer compatible parts", async () => {
  const p = sample(),
    d = p.def;
  const t = newTable(d, "配件表", "records", "parts");
  t.columns = [
    { type: "reference", id: "link", label: "所属装备", table: "supplies" },
  ];
  t.rows = [
    { id: "shield", name: "灯罩", description: "", values: { link: "lamp" } },
  ];
  d.model.fields.push({
    id: "part",
    type: "choice",
    label: "配件",
    table: "parts",
    required: true,
    groupBy: { column: "link", source: "gear" },
  });
  d.pages[2].components.unshift({ type: "choice", bind: "part" });
  const last = d.flows.nodes.find((n) => n.id === "step2")!;
  if (last.type === "page") delete last.out.back;
  const { mod } = await compile(p);
  const denied = go(mod, start(mod), pick("rope"), pick("piton"), pick("oil"));
  expect(downstreamChoiceIssue(mod, denied.draft, "gear")).toMatch(
    /配件.*最多可选 0 项.*随身装备/,
  );
  expect(() => go(mod, denied, next)).toThrow(/配件.*最多可选 0/);
  const valid = go(mod, denied, pick("oil"), pick("lamp"));
  expect(downstreamChoiceIssue(mod, valid.draft, "gear")).toBe("");
  const final = go(mod, valid, next, pick("shield", "part"), next);
  verifyDraft(mod, final.draft);
});
