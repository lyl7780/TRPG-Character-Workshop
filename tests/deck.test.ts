import { it, expect } from "vitest";
import type { Definition, Mod } from "../src/contracts";
import {
  type Draft,
  type Action,
  create,
  dispatch,
  verifyDraft,
} from "../src/engine";
import { validate } from "../src/loader";
import { isSelected, selection, sourceTable, selectedIds } from "../src/data";
import {
  deckFields,
  firstStocks,
  deckProblem,
  deckStatus,
  linearHandSizes,
} from "../src/deck";
import { matchesTest } from "../src/characterTests";
import { projectFields, preset } from "../src/pdfPlan";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { editDraft } from "../src/revisions";
import { starterProject, starters, blankProject } from "../src/studio/start";
import {
  checkProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import {
  newTable,
  addRecord,
  bindTable,
  optionUses,
} from "../src/studio/records";
import { createRollSet } from "../src/studio/components";
import {
  deckSetupIssue,
  setupDeck,
  drawPreview,
  type DeckSetup,
} from "../src/studio/deckSetup";
import {
  act,
  newTrial,
  fixedFaces,
  replay,
  remember,
  restartTrial,
  type Trial,
} from "../src/studio/trial";
import { releaseChanges } from "../src/studio/releaseChanges";

const sample = (label = "无放回抽取") =>
  starterProject(starters.find((s) => s.name === label)!);
const hand = (d: Definition, id = "kit") => selection(d, id)!;
const deck = (d: Definition, id = "kit") => hand(d, id).deck!;
const launch = (m: Mod, pending = "1 1 1") =>
  run(
    m,
    { ...newTrial(m), mode: "fixed", pending },
    { action: "input.set", payload: { target: "name", value: "夏林" } },
  );
const take = (target = "kit"): Action => ({
  action: "deck.draw",
  payload: { target },
});
const again = (target = "kit"): Action => ({
  action: "deck.redraw",
  payload: { target },
});
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const no = (): never => {
  throw Error("unexpected draw");
};
const run = (mod: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce((a, c) => act(mod, a, c, no), t);
const req = (d: Draft, a: Action, actionId = "request-1") => ({
  ...a,
  draftId: d.draftId,
  actionId,
  expectedRevision: d.revision,
});
const played = (m: Mod) =>
  run(m, launch(m), take(), again(), next, take("cache"), next, next, next);
function trim(p: ReturnType<typeof sample>, amount: number) {
  const d = p.def,
    table = sourceTable(d, "kit")!;
  table.rows.splice(amount);
  d.rules.effects = d.rules.effects.filter((e) =>
    table.rows.some((row) => row.id === e.source),
  );
  return p;
}

it("persists only opted-in decks under spec 0.2.16 and reports field-level version differences", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.16");
  expect(sample("标签双骰").def.manifest.specVersion).toBe("0.2.15");
  const copy = unpackProject(packProject(p));
  expect(deckFields(copy.def)).toEqual(deckFields(d));
  const { mod, bytes } = await compile(copy);
  const roundtrip = await fromMod(bytes);
  expect(deckFields(roundtrip.def)).toEqual(deckFields(d));
  const prior = structuredClone(mod);
  delete hand(prior).deck;
  expect(releaseChanges(prior, mod)).toEqual([
    expect.objectContaining({ detail: "无放回抽取已调整" }),
  ]);
  d.manifest.specVersion = "0.2.15";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
});
it("DICE-04 preserves a spent one-card stock after restoration, awards nothing on the empty arm and consumes no random numbers", async () => {
  const p = trim(sample(), 1);
  const { mod, bytes } = await compile(p);
  const started = run(mod, launch(mod, "9 3"), take());
  expect(started.pending).toBe("9 3");
  expect(started.draft.draws).toEqual([
    { revision: 2, field: "kit", rows: ["lamp"], positions: [1], round: 1 },
  ]);
  const saved = unpackCharacter(packCharacter(started.draft, false, bytes));
  await verifyBackup(saved, bytes);
  expect(deckStatus(mod, hand(mod, "cache"), saved.draft).remaining).toBe(0);
  const arrived = run(mod, { ...started, draft: saved.draft }, next);
  expect(() => run(mod, arrived, next)).toThrow(/请确认.*牌堆已空/);
  const skipped = run(mod, arrived, take("cache"), next);
  expect(skipped.draft.node).toBe("empty");
  expect(skipped.draft.snapshot.values).toMatchObject({ kit: "风灯", load: 1 });
  expect(skipped.draft.snapshot.values.cache).toBeUndefined();
  expect(skipped.draft.draws!.at(-1)?.rows).toEqual([]);
  expect(isSelected(skipped.draft, "cache", "lamp")).toBe(false);
  expect(
    matchesTest(mod, skipped.draft, {
      type: "filled",
      source: "cache",
      expected: false,
    }),
  ).toBe(true);
  const final = run(mod, skipped, next, next);
  verifyCharacter(mod, final.draft, true);
  expect(fixedFaces(final.steps)).toEqual([]);
  expect(final.pending).toBe("9 3");
  const read = unpackCharacter(packCharacter(final.draft, true));
  await verifyBackup(read, bytes);
  expect(read.draft.draws).toEqual(final.draft.draws);
  mod.pdf.bindings = [
    { type: "text", field: "Extra", source: "cache" },
    { type: "checkbox", field: "HasLamp", source: "cache", equals: "lamp" },
  ];
  const fields = (t: Trial) => projectFields(mod, t.draft, preset(mod));
  expect(fields(arrived).every((r) => r.missing)).toBe(true);
  expect(fields(final)).toMatchObject([
    { value: "", included: true, missing: false },
    { value: false, included: true, missing: false },
  ]);
});
it("selects all 24 ordered permutations exactly once, preserving multi-select order and never sharing cards within a round", async () => {
  const { mod } = await compile(sample());
  const all = new Set<string>();
  for (let first = 1; first <= 4; first++)
    for (let second = 1; second <= 3; second++)
      for (let third = 1; third <= 2; third++) {
        const t = run(
          mod,
          launch(mod, [first, second, third].join(" ")),
          take(),
          next,
          take("cache"),
          next,
          next,
          next,
        );
        const ids = t.draft.draws!.flatMap((h) => h.rows);
        expect(new Set(ids).size).toBe(4);
        all.add(ids.join(","));
        expect(t.draft.picks?.kit).toEqual(ids.slice(0, 2));
        expect(t.draft.picks?.cache).toEqual(ids.slice(2));
        expect(t.draft.path).toContain("found");
        expect(t.draft.snapshot.values.load).toBe(10);
        expect(t.pending).toBe("");
        verifyCharacter(mod, t.draft, true);
      }
  expect(all.size).toBe(24);
});
it("replaces the whole hand and removes old bonuses, checkboxes and custom columns without restoring discarded cards", async () => {
  const p = sample(),
    tab = sourceTable(p.def, "kit")!;
  tab.columns.push({
    id: "code",
    type: "integer",
    label: "编号",
    shown: false,
  });
  tab.rows.forEach((r, i) => (r.values = { code: i + 1 }));
  const { mod } = await compile(p);
  const a = run(mod, launch(mod), take());
  const b = run(mod, a, again());
  expect(a.draft.snapshot.values).toMatchObject({ kit: "风灯、绳索", load: 3 });
  expect(b.draft.snapshot.values).toMatchObject({ kit: "水壶、毯子", load: 7 });
  expect(deckStatus(mod, hand(mod), b.draft).remaining).toBe(0);
  expect(() => run(mod, b, again())).toThrow(/重抽次数/);
  mod.pdf.bindings = [
    { type: "text", field: "A", source: "kit" },
    { type: "integer", field: "B", source: "load" },
    { type: "checkbox", field: "C", source: "kit", equals: "lamp" },
    { type: "text", field: "D", source: "kit", column: "code" },
    { type: "checkbox", field: "E", source: "cache", equals: "lamp" },
  ];
  const pdf = (t: Trial) =>
    projectFields(mod, t.draft, preset(mod)).map((r) => r.value);
  expect(pdf(a)).toEqual(["风灯、绳索", "3", true, "1、2", false]);
  expect(pdf(b)).toEqual(["水壶、毯子", "7", false, "3、4", false]);
  expect(b.draft.snapshot.skills[0].sources.map((s) => s.source)).toEqual([
    "flask",
    "blanket",
  ]);
});
it("allows a smaller last hand and keeps it when no redraw is possible", async () => {
  const p = trim(sample(), 3);
  deck(p.def).redraws = 3;
  const { mod } = await compile(p);
  const t = run(mod, launch(mod, "3 2 8"), take(), again());
  expect(t.pending).toBe("8");
  expect(t.draft.picks?.kit).toEqual(["lamp"]);
  expect(t.draft.snapshot.values.load).toBe(1);
  expect(() => run(mod, t, again())).toThrow(/牌堆已空/);
  expect(t.draft.draws).toHaveLength(2);
  verifyDraft(mod, t.draft);
});
it("does not refill mid-hand, reshuffles only at the next request and restores the correct round", async () => {
  const p = trim(sample(), 3);
  deck(p.def).empty = "shuffle";
  deck(p.def).redraws = 3;
  const { mod, bytes } = await compile(p);
  const a = run(mod, launch(mod, "1 1 2 2 3"), take(), again());
  expect(a.draft.picks?.kit).toEqual(["flask"]);
  expect(a.draft.draws?.at(-1)?.round).toBe(1);
  expect(deckStatus(mod, hand(mod), a.draft).next.shuffle).toBe(true);
  const b = run(mod, a, again(), next, take("cache"), next, next, next);
  expect(b.draft.picks).toEqual({ kit: ["rope", "flask"], cache: ["lamp"] });
  expect(b.draft.draws?.map((v) => v.round)).toEqual([1, 1, 2, 2]);
  expect(b.pending).toBe("3");
  const save = unpackCharacter(packCharacter(b.draft, true, bytes));
  await verifyBackup(save, bytes);
  expect(deckStatus(mod, hand(mod), save.draft).remaining).toBe(0);
  expect(replay(mod, remember(mod, b)).issue).toBe("");
});
it("a private field can draw independently while reusing a page control never grants a new hand", async () => {
  const p = sample();
  deck(p.def, "cache").scope = "field";
  p.def.pages[1].components.unshift({ type: "choice", bind: "kit" });
  const { mod } = await compile(p);
  const a = run(mod, launch(mod, "1 1 1 1"), take(), next);
  expect(() => run(mod, a, take())).toThrow(/已经抽取/);
  const b = run(mod, a, take("cache"));
  expect(b.draft.picks?.cache).toEqual(b.draft.picks?.kit);
  expect(b.draft.snapshot.values.load).toBe(6);
  expect(deckStatus(mod, hand(mod, "cache"), b.draft).log).toHaveLength(1);
  const c = run(mod, b, back, next, next, next, next);
  verifyCharacter(mod, c.draft, true);
  expect(c.draft.draws).toHaveLength(2);
});
it("distinguishes same-name IDs, skips archived cards and addresses remaining positions after every draw", async () => {
  const p = sample(),
    table = sourceTable(p.def, "kit")!;
  table.rows[1].name = table.rows[0].name;
  table.rows[2].archived = true;
  p.def.rules.effects = p.def.rules.effects.filter((e) => e.source !== "flask");
  const { mod } = await compile(p);
  const t = run(mod, launch(mod, "2 1"), take(), next, take("cache"));
  expect(t.draft.snapshot.values.kit).toBe("风灯、风灯");
  expect(t.draft.draws!.map((r) => r.rows)).toEqual([
    ["rope", "lamp"],
    ["blanket"],
  ]);
  expect(t.draft.snapshot.values.load).toBe(7);
  verifyDraft(mod, t.draft);
});
it("supports a single-card field in inputs, multi-card fields in picks and absent optional actions", async () => {
  const p = sample();
  const f = hand(p.def);
  delete f.maxSelections;
  f.required = false;
  const { mod } = await compile(p);
  const selected = run(mod, launch(mod), take());
  expect(selected.draft.inputs.kit).toBe("lamp");
  expect(selected.draft.picks).toBeUndefined();
  verifyDraft(mod, selected.draft);
  const skipped = run(mod, launch(mod), next, take("cache"), next, next, next);
  expect(skipped.draft.draws).toHaveLength(1);
  expect(skipped.draft.inputs.kit).toBeUndefined();
  verifyCharacter(mod, skipped.draft, true);
});
it("uses one receipt for a whole hand, rejects stale or manual actions and never draws before validation", async () => {
  const { mod } = await compile(sample()),
    start = create(mod, "draft");
  let calls = 0;
  const random = () => {
    calls++;
    return 1;
  };
  const first = req(start, take());
  const a = dispatch(mod, start, first, random);
  expect(calls).toBe(2);
  expect(a.draft.revision).toBe(1);
  expect(dispatch(mod, a.draft, first, no).draft).toBe(a.draft);
  expect(() => dispatch(mod, a.draft, req(start, again()), no)).toThrow(
    "ACTION_CONFLICT",
  );
  expect(() =>
    dispatch(mod, a.draft, req(start, again(), "stale"), no),
  ).toThrow("SAVE_REV_CONFLICT");
  for (const action of [
    take("cache"),
    take("name"),
    { action: "choice.set", payload: { target: "kit", value: "lamp" } },
    { action: "choice.clear", payload: { target: "kit" } },
  ] as Action[])
    expect(() =>
      dispatch(mod, a.draft, req(a.draft, action, "bad"), no),
    ).toThrow("CHOICE_INVALID");
  expect(() => dispatch(mod, start, req(start, again()), no)).toThrow(/重抽/);
  expect(() =>
    dispatch(mod, a.draft, req(a.draft, take(), "duplicate"), no),
  ).toThrow(/已经抽取/);
  expect(() =>
    dispatch(mod, a.draft, req(a.draft, again(), "edit"), no, true),
  ).toThrow(/锁定/);
  expect(a.draft.draws).toHaveLength(1);
});
it("leaves the queue and draft untouched on insufficient or invalid positions, including a second invalid position", async () => {
  const { mod } = await compile(sample());
  for (const pending of ["1", "1 4", "2 0", "2 -2", "1 1.5"]) {
    const t = launch(mod, pending),
      old = structuredClone(t);
    expect(() => run(mod, t, take())).toThrow(/抽牌|序列|位置/);
    expect(t).toEqual(old);
  }
  const m = launch(mod);
  for (const pos of [NaN, 3.4, 0, 5])
    expect(() =>
      dispatch(mod, m.draft, req(m.draft, take()), () => pos),
    ).toThrow(/位置/);
  expect(m.draft.draws).toBeUndefined();
});
it("shares one reproducible queue with dice and stops replay before a re-ordered or resized hand", async () => {
  const p = sample();
  createRollSet(p.def, "outfit", [{ name: "天气" }], "1d6", 1, false);
  const { mod } = await compile(p);
  const roll: Action = {
    action: "roll",
    payload: { target: mod.rules.roll.target },
  };
  const a = run(mod, launch(mod, "1 1 5 2 4"), take(), roll, again());
  expect(fixedFaces(a.steps)).toEqual([1, 1, 5, 2]);
  expect(a.pending).toBe("4");
  expect(restartTrial(mod, a).pending).toBe("1 1 5 2 4");
  const saved = remember(mod, a);
  expect(replay(mod, saved).differences).toEqual([]);
  const changed = structuredClone(mod);
  sourceTable(changed, "kit")!.rows.reverse();
  const paused = replay(changed, saved);
  expect(paused.issue).toContain("对应记录已变化");
  expect(paused.trial.pending).toBe("1 1 5 2 4");
  expect(paused.trial.draft.draws).toBeUndefined();
  const small = structuredClone(mod);
  sourceTable(small, "kit")!.rows.pop();
  expect(replay(small, saved).issue).toContain("牌堆余量");
});
it("validates actual draws against position, order, round, revision, allowance, published choices and exhaustion", async () => {
  const { mod } = await compile(sample()),
    a = played(mod).draft;
  verifyDraft(mod, a);
  const corrupt: ((d: Draft) => void)[] = [
    (d) => (d.draws![1].rows[0] = "lamp"),
    (d) => (d.draws![0].positions[0] = 4),
    (d) => (d.draws![1].positions[1] = 2),
    (d) => d.draws![1].positions.pop(),
    (d) => (d.draws![2].round = 2),
    (d) => (d.draws![2].revision = d.revision + 1),
    (d) => (d.draws![2].revision = d.draws![1].revision),
    (d) => (d.draws![0].field = "name"),
    (d) => d.draws!.reverse(),
    (d) => d.draws!.pop(),
    (d) => delete d.draws,
    (d) => d.picks!.kit.reverse(),
    (d) => (d.picks!.cache = ["lamp"]),
    (d) => d.draws!.push({ ...d.draws!.at(-1)!, revision: d.revision }),
  ];
  for (const mutate of corrupt) {
    const fake = structuredClone(a);
    mutate(fake);
    expect(() => verifyDraft(mod, fake)).toThrow(/SAVE_/);
  }
  const denied = structuredClone(mod);
  delete deck(denied).redraws;
  expect(() => verifyDraft(denied, a)).toThrow("SAVE_DRAW_INVALID");
  const legacy = (await compile(sample("标签双骰"))).mod;
  const old = create(legacy, "draft");
  old.draws = a.draws;
  expect(() => verifyDraft(legacy, old)).toThrow("SAVE_DRAW_INVALID");
});
it("keeps formal hands on jump, rename, return and reload, including a snapshot-only character archive", async () => {
  const { mod, bytes } = await compile(sample());
  const t = run(
    mod,
    launch(mod),
    take(),
    next,
    take("cache"),
    next,
    next,
    next,
  );
  const edit = editDraft(mod, t.draft);
  expect(edit.draws).toEqual(t.draft.draws);
  expect(() => dispatch(mod, edit, req(edit, again()), no, true)).toThrow(
    "已锁定",
  );
  const jump = dispatch(
    mod,
    edit,
    req(edit, { action: "edit.jump", payload: { target: "arrival" } }),
    no,
    true,
  ).draft;
  expect(() =>
    dispatch(mod, jump, req(jump, take("cache"), "other"), no, true),
  ).toThrow("已经抽取");
  const copy = unpackCharacter(packCharacter(jump, false));
  await verifyBackup(copy, bytes);
  expect(copy.draft.draws).toEqual(t.draft.draws);
  const restored = run(
    mod,
    { ...t, draft: copy.draft },
    back,
    { action: "input.set", payload: { target: "name", value: "秋林" } },
    next,
    next,
    next,
    next,
  );
  expect(restored.draft.snapshot.values.name).toBe("秋林");
  expect(restored.draft.draws).toEqual(t.draft.draws);
  verifyCharacter(mod, restored.draft, true);
});
it("resolves a wholly empty source only in stop mode without effects", async () => {
  const p = trim(sample(), 0),
    d = p.def;
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const t = run(
    mod,
    launch(mod, ""),
    take(),
    next,
    take("cache"),
    next,
    next,
    next,
  );
  expect(t.draft.snapshot.values.load).toBe(0);
  expect(t.draft.path).toContain("empty");
  verifyCharacter(mod, t.draft, true);
  deck(d).empty = "shuffle";
  expect(checkProject(d)).toContain("没有可洗回的牌");
});
it("preserves a confirmed empty field even if another field starts a new round later", async () => {
  const p = trim(sample(), 1);
  deck(p.def).empty = "shuffle";
  const { mod } = await compile(p);
  const empty = run(mod, launch(mod), take(), next, take("cache"), back);
  const t = run(mod, empty, again(), next, next, next, next);
  expect(t.draft.draws?.map((h) => h.round)).toEqual([1, 1, 2]);
  expect(t.draft.path).toContain("empty");
  expect(t.draft.snapshot.values.load).toBe(1);
  verifyCharacter(mod, t.draft, true);
});
it("rejects conflicting lookup, filtering and quota rules in the editor and loader", () => {
  const p = sample(),
    d = p.def;
  for (const incompatible of [
    { minSelections: 1 },
    { lookup: { roll: "none", mode: "order" } },
    { groupBy: { column: "invalid" } },
    {
      prerequisites: [
        {
          rows: ["lamp"],
          match: "any",
          options: ["lamp"],
          table: "pack",
          source: "cache",
        },
      ],
    },
    { exclusive: [{ rows: ["lamp", "rope"], label: "二选一" }] },
    {
      thresholds: [
        {
          rows: ["lamp"],
          test: { type: "record", source: "load", op: "gte", value: 1 },
        },
      ],
    },
  ]) {
    const test = structuredClone(d);
    Object.assign(hand(test), incompatible);
    expect(deckProblem(test, hand(test))).toContain("不能同时");
    expect(checkProject(test)).toContain("无放回抽取");
    expect(() => validate(test)).toThrow();
  }
  expect(optionUses(d, "kit")).toContain("无放回抽取");
  delete d.model.sheet;
  bindTable(d, "kit", "");
  expect(hand(d).deck).toBeUndefined();
});
const makeConfig = (table: string): DeckSetup => ({
  table,
  page: "",
  name: "抽签",
  count: 2,
  redraws: 0,
  scope: "table",
  empty: "stop",
  required: true,
});
it("inserts usable controls in a blank project or new page, validates settings and keeps manual data on conversion", async () => {
  const p = blankProject(),
    d = p.def,
    table = newTable(d, "签筒");
  addRecord(table, "长签");
  addRecord(table, "短签");
  const config = makeConfig(table.id);
  expect(drawPreview(table, config, 1)).toContain("取完");
  expect(drawPreview(table, config, 0)).toContain("牌堆已空");
  expect(drawPreview(table, { ...config, empty: "shuffle" }, 0)).toContain(
    "先洗回全部 2 张牌",
  );
  const original = structuredClone(d);
  for (const patch of [
    { count: 0 },
    { count: 121 },
    { count: 1.2 },
    { redraws: -1 },
    { redraws: 21 },
    { redraws: NaN },
    { name: "   " },
    { table: "none" },
    { page: "none" },
    { after: "none" },
  ]) {
    const broken = { ...config, ...patch };
    expect(deckSetupIssue(d, broken)).not.toBe("");
    expect(() => setupDeck(p, broken)).toThrow();
    expect(d).toEqual(original);
  }
  const to = setupDeck(p, config);
  expect(to.page).toBe(d.pages[0].id);
  const first = deckFields(d)[0];
  expect(checkProject(d)).toBe("");
  expect(d.flows.nodes).toHaveLength(2);
  setupDeck(p, {
    ...config,
    field: first.id,
    page: d.pages[0].id,
    count: 1,
    scope: "field",
  });
  expect(first.maxSelections).toBeUndefined();
  setupDeck(p, { ...config, after: d.flows.start });
  expect(d.flows.nodes).toHaveLength(3);
  expect(deckFields(d).map((f) => f.label)).toEqual(["抽签", "抽签 2"]);
  const { mod } = await compile(p);
  expect(mod.manifest.specVersion).toBe("0.2.16");
});
function straight() {
  const p = sample();
  p.def.flows.nodes = [
    { type: "page", id: "begin", page: "outfit", out: { confirm: "arrival" } },
    {
      type: "page",
      id: "arrival",
      page: "supplies",
      out: { back: "begin", confirm: "reviewStep" },
    },
    {
      type: "page",
      id: "reviewStep",
      page: "review",
      out: { back: "arrival", confirm: "finish" },
    },
    { id: "finish", type: "end", result: "created" },
  ];
  return p;
}
it("checks downstream required choices for attainable hands and the empty branch on a straight path", async () => {
  const p = straight(),
    d = p.def;
  expect(linearHandSizes(d, hand(d))).toEqual([2]);
  expect(linearHandSizes(d, hand(d, "cache"))).toEqual([0, 2]);
  deck(d, "cache").empty = "shuffle";
  expect(linearHandSizes(d, hand(d, "cache"))).toEqual([2]);
  deck(d, "cache").empty = "stop";
  const doors = newTable(d, "出口"),
    a = addRecord(doors, "夜路");
  d.model.fields.push({
    type: "choice",
    id: "door",
    label: "行进方向",
    required: true,
    table: doors.id,
    prerequisites: [
      {
        source: "kit",
        table: "pack",
        rows: [a.id],
        options: ["lamp"],
        match: "any",
      },
    ],
  });
  d.pages[1].components.push({ type: "choice", bind: "door" });
  expect(checkProject(d)).toMatch(/行进方向.*抽到.*无法选满/);
  const fallback = addRecord(doors, "大路");
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const t = run(mod, launch(mod, "2 2 1"), take(), next, take("cache"));
  const choose = (value: string): Action => ({
    action: "choice.set",
    payload: { target: "door", value },
  });
  expect(() => run(mod, t, choose(a.id))).toThrow(/风灯/);
  verifyCharacter(
    mod,
    run(mod, t, choose(fallback.id), next, next).draft,
    true,
  );
});
it("charges cards drawn on a hidden branch without counting them or their bonuses on the new path", async () => {
  const p = sample("条件分支"),
    d = p.def;
  const config = { ...makeConfig("toolsList"), count: 1 };
  setupDeck(p, { ...config, field: "tools", page: "summit" });
  setupDeck(p, { ...config, name: "渡船工具", page: "cross" });
  const other = deckFields(d).find((f) => f.id !== "tools")!;
  const { mod } = await compile(p);
  const choose = (value: string): Action => ({
    action: "choice.set",
    payload: { target: "path", value },
  });
  const hill = run(mod, launch(mod), choose("hill"), next, take("tools"));
  expect(hill.draft.snapshot.values).toMatchObject({ tools: "绳索", climb: 3 });
  const river = run(mod, hill, back, choose("river"), next, take(other.id));
  expect(river.draft.snapshot.values.tools).toBeUndefined();
  expect(river.draft.snapshot.values).toMatchObject({
    [other.id]: "提灯",
    climb: 1,
  });
  expect(deckStatus(mod, other, river.draft).remaining).toBe(0);
  const original = run(mod, river, back, choose("hill"), next);
  expect(original.draft.snapshot.values).toMatchObject({
    tools: "绳索",
    climb: 3,
  });
  expect(original.draft.snapshot.values[other.id]).toBeUndefined();
  expect(original.draft.draws).toEqual(river.draft.draws);
  verifyDraft(mod, original.draft);
});
it("can record the maximum 120 distinct positions and twenty whole-hand retries", async () => {
  const p = blankProject(),
    d = p.def,
    table = newTable(d, "样本");
  for (let i = 0; i < 120; i++) addRecord(table, "行 " + i);
  setupDeck(p, {
    ...makeConfig(table.id),
    count: 120,
    empty: "shuffle",
    redraws: 20,
  });
  const { mod, bytes } = await compile(p);
  const f = deckFields(mod)[0];
  let draft = create(mod, "many");
  for (let i = 0; i < 21; i++) {
    draft = dispatch(
      mod,
      draft,
      req(draft, i ? again(f.id) : take(f.id), "act-" + i),
      (size) => size,
    ).draft;
    expect(draft.draws?.at(-1)?.round).toBe(i + 1);
    expect(selectedIds(draft, f.id)).toEqual(
      table.rows.map((r) => r.id).reverse(),
    );
  }
  expect(() => dispatch(mod, draft, req(draft, again(f.id)), no)).toThrow(
    /重抽次数/,
  );
  await verifyBackup(
    unpackCharacter(packCharacter(draft, false, bytes)),
    bytes,
  );
});
it("previews only known prefixes, accounting for optional draws, page insertion and shared components", () => {
  const d = sample().def;
  expect(firstStocks(d, "pack", { field: "kit" })).toEqual([4]);
  expect(firstStocks(d, "pack", { field: "cache" })).toEqual([0, 2]);
  expect(firstStocks(d, "pack", { after: "begin" })).toEqual([0, 2]);
  expect(firstStocks(d, "pack", { page: "outfit" })).toEqual([0, 2]);
  expect(firstStocks(d, "pack", { page: "review" })).toBeUndefined();
  expect(firstStocks(d, "pack", { page: "supplies" })).toEqual([0]);
  hand(d).required = false;
  expect(firstStocks(d, "pack", { field: "cache" })).toEqual([0, 2, 4]);
  d.pages[1].components.unshift({ type: "choice", bind: "kit" });
  expect(firstStocks(d, "pack", { field: "cache" })).toEqual([0, 2, 4]);
  deck(d).scope = "field";
  expect(firstStocks(d, "pack", { field: "cache" })).toEqual([4]);
});
it("catches an impossible linked category when an upstream redraw exhausts a mandatory hand", async () => {
  const p = straight(),
    d = p.def,
    tab = newTable(d, "登记处");
  tab.columns.push({
    id: "supply",
    label: "来源",
    type: "reference",
    table: "pack",
  });
  for (const r of sourceTable(d, "kit")!.rows)
    addRecord(tab, r.name + "标签").values = { supply: r.id };
  d.model.fields.push({
    id: "label",
    type: "choice",
    label: "登记标签",
    required: true,
    table: tab.id,
    maxSelections: 2,
    groupBy: { column: "supply", source: "cache", min: 1, max: 1 },
  });
  d.pages[1].components.push({ type: "choice", bind: "label" });
  expect(checkProject(d)).toContain("可能遇到空堆");
  deck(d, "cache").empty = "shuffle";
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const t = run(
    mod,
    launch(mod, "1 1 1 1 1"),
    take(),
    again(),
    next,
    take("cache"),
  );
  const choose = (index: number): Action => ({
    action: "choice.set",
    payload: { target: "label", value: tab.rows[index].id },
  });
  expect(() => run(mod, t, choose(2))).toThrow();
  verifyCharacter(
    mod,
    run(mod, t, choose(0), choose(1), next, next).draft,
    true,
  );
});
