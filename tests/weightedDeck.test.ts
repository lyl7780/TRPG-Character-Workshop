import { it, expect } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import type { Definition, Mod } from "../src/contracts";
import { type Action, type Draft, verifyDraft } from "../src/engine";
import { validate, loadMod } from "../src/loader";
import { selection, sourceTable } from "../src/data";
import {
  deckFields,
  deckStatus,
  firstStocks,
  linearHandSizes,
} from "../src/deck";
import { cardIndex, deckPool, totalWeight } from "../src/deckPool";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { blankProject, starterProject, starters } from "../src/studio/start";
import {
  checkProject,
  inspectProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import {
  deckSetupIssue,
  setupDeck,
  drawPreview,
  type DeckSetup,
} from "../src/studio/deckSetup";
import { newTable, addRecord } from "../src/studio/records";
import {
  newTrial,
  act,
  fixedFaces,
  restartTrial,
  replay,
  remember,
  type Trial,
} from "../src/studio/trial";

const example = (name = "加权抽取") =>
  starterProject(starters.find((s) => s.name === name)!);
const field = (d: Definition, id = "first") => selection(d, id)!;
const table = (d: Definition) => sourceTable(d, "first")!;
const setting = (options: Partial<DeckSetup> = {}): DeckSetup => ({
  table: "shore",
  page: "start",
  field: "first",
  name: "初探",
  count: 2,
  redraws: 1,
  required: true,
  scope: "table",
  empty: "stop",
  includeColumn: "open",
  weightColumn: "chance",
  ...options,
});
const no = (): never => {
  throw Error("unexpected random input");
};
const run = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce((a, c) => act(m, a, c, no), t);
const start = (mod: Mod, pending = "6 6 9") =>
  run(
    mod,
    { ...newTrial(mod), mode: "fixed", pending },
    { action: "input.set", payload: { target: "name", value: "海青" } },
  );
const first: Action = { action: "deck.draw", payload: { target: "first" } };
const redraw: Action = { action: "deck.redraw", payload: { target: "first" } };
const second: Action = { action: "deck.draw", payload: { target: "second" } };
const next: Action = { action: "exit", payload: { port: "confirm" } };

it("only opts column-driven decks into 0.2.18 and rejects mislabelled projects and MODs", async () => {
  const p = example();
  expect(p.def.manifest.specVersion).toBe("0.2.18");
  expect(example("无放回抽取").def.manifest.specVersion).toBe("0.2.16");
  const project = unzipSync(packProject(p));
  const json = JSON.parse(strFromU8(project["project.json"]));
  const reopened = unpackProject(zipSync(project));
  const { bytes } = await compile(reopened);
  const published = await fromMod(bytes);
  expect(deckFields(published.def)).toEqual(deckFields(p.def));
  expect(table(published.def)).toEqual(table(p.def));
  json.def.manifest.specVersion = "0.2.17";
  project["project.json"] = strToU8(JSON.stringify(json));
  expect(() => unpackProject(zipSync(project))).toThrow("0.2.18");
  const mod = unzipSync(bytes);
  mod["manifest.json"] = strToU8(JSON.stringify(json.def.manifest));
  await expect(loadMod(zipSync(mod))).rejects.toThrow(/specVersion/);
  p.def.manifest.specVersion = "0.2.17";
  expect(() => validate(p.def)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
});

it("maps every first and second ticket onto a single remaining record in order", async () => {
  const { mod } = await compile(example());
  const pool = deckPool(table(mod), field(mod).deck!);
  expect(pool).toMatchObject({ filtered: 1, zero: 1, total: 10 });
  expect(pool.cards.map((c) => c.row.id)).toEqual(["shell", "glass", "amber"]);
  for (const invalid of [0, -1, 1.1, NaN, 11])
    expect(cardIndex(pool.cards, invalid)).toBe(-1);
  const intervals = [
    "shell",
    "shell",
    "shell",
    "shell",
    "shell",
    "glass",
    "glass",
    "glass",
    "amber",
    "amber",
  ];
  for (const [i, id] of intervals.entries()) {
    expect(pool.cards[cardIndex(pool.cards, i + 1)].row.id).toBe(id);
    const rest = intervals.filter((other) => other !== id);
    for (const [j, other] of rest.entries()) {
      const trial = run(mod, start(mod, [i + 1, j + 1].join(" ")), first);
      expect(trial.draft.picks!.first).toEqual([id, other]);
      expect(trial.steps.at(-1)!.draws).toEqual([
        { sides: 10, face: i + 1 },
        { sides: rest.length, face: j + 1 },
      ]);
    }
  }
  expect(totalWeight(pool.cards)).toBe(10);
  expect(firstStocks(mod, "shore", { field: "second" })).toEqual([0, 1]);
  expect(linearHandSizes(mod, field(mod, "second"))).toEqual([0, 1]);
});

it("leaves a failed hand untouched, restores the exact remaining stock and finishes with no extra draw", async () => {
  const { mod, bytes } = await compile(example());
  const invalid = start(mod, "6 8 9");
  expect(() => run(mod, invalid, first)).toThrow(
    /第 2 张需要 1 至 7 的权重位置/,
  );
  expect(invalid.draft.draws).toBeUndefined();
  expect(invalid.pending).toBe("6 8 9");
  const a = run(mod, start(mod), first);
  expect(a.draft.draws).toEqual([
    {
      field: "first",
      revision: 2,
      round: 1,
      positions: [2, 2],
      tickets: [6, 6],
      rows: ["glass", "amber"],
    },
  ]);
  expect(a.draft.snapshot.values.points).toBe(7);
  const backup = unpackCharacter(packCharacter(a.draft, false, bytes));
  await verifyBackup(backup, bytes);
  const status = deckStatus(mod, field(mod, "second"), backup.draft);
  expect(status).toMatchObject({ capacity: 3, remaining: 1 });
  const complete = run(
    mod,
    { ...a, draft: backup.draft },
    next,
    second,
    next,
    next,
  );
  expect(complete.draft.draws!.at(-1)).toMatchObject({
    round: 1,
    rows: ["shell"],
    positions: [1],
    tickets: [],
  });
  expect(complete.draft.snapshot.values).toMatchObject({
    name: "海青",
    first: "海玻璃、琥珀",
    second: "贝壳",
    points: 8,
  });
  expect(complete.pending).toBe("9");
  expect(fixedFaces(complete.steps)).toEqual([6, 6]);
  expect(restartTrial(mod, complete).pending).toBe("6 6 9");
  verifyCharacter(mod, complete.draft, true);
  await verifyBackup(
    unpackCharacter(packCharacter(complete.draft, true)),
    bytes,
  );
  expect(replay(mod, remember(mod, complete))).toMatchObject({
    issue: "",
    differences: [],
  });
});

it("spends a discarded hand, removes its bonuses and starts a fresh weighted round only when requested", async () => {
  const p = example();
  const { mod } = await compile(p);
  const skipped = run(mod, start(mod), first, redraw, next, second, next, next);
  expect(skipped.draft.picks!.first).toEqual(["shell"]);
  expect(skipped.draft.draws!.at(-1)).toMatchObject({
    round: 1,
    positions: [],
    tickets: [],
    rows: [],
  });
  expect(skipped.draft.snapshot.values.points).toBe(1);
  expect(skipped.pending).toBe("9");
  verifyDraft(mod, skipped.draft);
  field(p.def, "second").deck!.empty = "shuffle";
  const fresh = (await compile(p)).mod;
  const shuffled = run(
    fresh,
    start(fresh),
    first,
    redraw,
    next,
    second,
    next,
    next,
  );
  expect(shuffled.draft.draws!.at(-1)).toMatchObject({
    round: 2,
    positions: [3],
    tickets: [9],
    rows: ["amber"],
  });
  expect(shuffled.draft.snapshot.values.points).toBe(6);
  verifyDraft(fresh, shuffled.draft);
});

it("validates stored tickets, forced draws, ranks, published rows and unweighted history independently", async () => {
  const p = example();
  const { mod } = await compile(p);
  const a = run(mod, start(mod), first, next, second).draft;
  verifyDraft(mod, a);
  const corrupt: ((d: Draft) => void)[] = [
    (d) => delete d.draws![0].tickets,
    (d) => d.draws![0].tickets!.pop(),
    (d) => d.draws![0].tickets!.push(1),
    (d) => (d.draws![0].tickets![0] = 5),
    (d) => (d.draws![0].tickets![1] = 8),
    (d) => (d.draws![0].positions[1] = 1),
    (d) => (d.draws![0].rows[0] = "coin"),
    (d) => d.draws![1].tickets!.push(1),
    (d) => (d.draws![1].rows[0] = "sand"),
  ];
  for (const change of corrupt) {
    const bad = structuredClone(a);
    change(bad);
    expect(() => verifyDraft(mod, bad)).toThrow(/SAVE_/);
  }
  for (const f of deckFields(p.def)) delete f.deck.weightColumn;
  const fair = (await compile(p)).mod;
  const b = run(fair, start(fair, "2 2"), first).draft;
  expect(b.draws![0]).toEqual({
    field: "first",
    revision: 2,
    round: 1,
    positions: [2, 2],
    rows: ["glass", "amber"],
  });
  verifyDraft(fair, b);
  b.draws![0].tickets = [2, 2];
  expect(() => verifyDraft(fair, b)).toThrow("SAVE_DRAW_INVALID");
});

it("replays exact ranges, stopping before a changed total or matching a different row with the same total", async () => {
  const { mod } = await compile(example());
  const fixed = start(mod);
  const low = run(mod, { ...fixed, mode: "low" }, first);
  const high = run(mod, { ...fixed, mode: "high" }, first);
  expect(low.draft.draws![0]).toMatchObject({
    tickets: [1, 1],
    rows: ["shell", "glass"],
  });
  expect(high.draft.draws![0]).toMatchObject({
    tickets: [10, 8],
    rows: ["amber", "glass"],
  });
  const random = act(mod, { ...fixed, mode: "random" }, first, (n) => n);
  expect(random.draft.draws).toEqual(high.draft.draws);
  const saved = remember(mod, run(mod, fixed, first));
  const changed = structuredClone(mod);
  table(changed).rows[0].values!.chance = 7;
  const stopped = replay(changed, saved);
  expect(stopped.issue).toContain("权重总和");
  expect(stopped.trial.pending).toBe("6 6 9");
  expect(stopped.trial.draft.draws).toBeUndefined();
  const reordered = structuredClone(mod);
  // Keep both ranges at 10 and 7 while exchanging the outer intervals' IDs.
  const rows = table(reordered).rows;
  [rows[0], rows[2]] = [rows[2], rows[0]];
  rows[0].values!.chance = 5;
  rows[2].values!.chance = 2;
  expect(replay(reordered, saved).issue).toContain("对应记录");
  const identical = structuredClone(mod);
  for (const row of table(identical).rows) row.values!.chance = 1;
  const unit = remember(
    identical,
    run(identical, start(identical, "1 1"), first),
  );
  for (const f of deckFields(identical)) delete f.deck.weightColumn;
  expect(replay(identical, unit).issue).toContain("对应记录");
});

it("skips archived, unset and disabled records before validating weights, and identifies the exact offending cell", () => {
  const d = example().def,
    t = table(d),
    cfg = setting();
  t.rows.push(
    { id: "silent", name: "休眠", description: "", values: {} },
    {
      id: "old",
      name: "旧物",
      archived: true,
      description: "",
      values: { open: true, chance: -8 },
    },
  );
  delete t.rows[4].values!.chance;
  expect(deckPool(t, cfg)).toMatchObject({ filtered: 2, zero: 1, total: 10 });
  expect(deckSetupIssue(d, setting({ weightColumn: "open" }))).toContain(
    "整数",
  );
  expect(deckSetupIssue(d, setting({ includeColumn: "chance" }))).toContain(
    "开关",
  );
  expect(deckSetupIssue(d, setting({ includeColumn: undefined }))).toContain(
    "星砂",
  );
  for (const weight of [-1, 1.2, 1_000_001, NaN, undefined]) {
    if (weight === undefined) delete t.rows[1].values!.chance;
    else t.rows[1].values!.chance = weight;
    expect(deckPool(t, cfg)).toMatchObject({
      cards: [],
      total: 0,
      issue: { row: "glass" },
    });
    expect(drawPreview(t, cfg, 1)).toContain("海玻璃");
  }
  expect(inspectProject(d)).toContainEqual(
    expect.objectContaining({
      panel: "规则数据",
      table: "shore",
      row: "glass",
      message: expect.stringContaining("出现权重"),
    }),
  );
  expect(() => validate(d)).toThrow(/海玻璃/);
  t.rows[1].values!.chance = 3;
  expect(deckSetupIssue(d, cfg)).toBe("");
  expect(drawPreview(t, cfg, 4)).toContain("0 至 3");
  expect(deckPool(t, { includeColumn: "open" }).cards).toHaveLength(4);
  expect(deckPool(t, {}).cards).toHaveLength(6);
});

it("requires confirmation when synchronizing peers, allows independent settings, and can repair empty shared stocks one by one", async () => {
  const p = example(),
    d = p.def,
    peer = field(d, "second");
  const alt = setting({ weightColumn: undefined });
  expect(() => setupDeck(p, alt)).toThrow(/确认同步/);
  expect(peer.deck!.weightColumn).toBe("chance");
  setupDeck(p, { ...alt, scope: "field" });
  expect(peer.deck!.weightColumn).toBe("chance");
  expect(firstStocks(d, "shore", { field: "second" })).toEqual([3]);
  field(d).deck!.scope = "table";
  expect(checkProject(d)).toContain("不一致");
  expect(() => validate(d)).toThrow(/不一致/);
  setupDeck(p, { ...alt, syncPeers: true });
  expect(peer.deck).toEqual({
    scope: "table",
    empty: "stop",
    includeColumn: "open",
  });
  expect(peer.maxSelections).toBeUndefined();
  expect(field(d).deck!.redraws).toBe(1);
  expect(firstStocks(d, "shore", { field: "second" })).toEqual([0, 2]);
  for (const f of deckFields(d)) f.deck.empty = "shuffle";
  for (const r of table(d).rows) r.values!.open = false;
  expect(checkProject(d)).toContain("可洗回");
  expect(deckSetupIssue(d, setting({ syncPeers: true }))).toContain("可洗回");
  setupDeck(p, alt);
  setupDeck(p, {
    ...alt,
    field: "second",
    page: "return",
    count: 1,
    redraws: 0,
  });
  const { mod } = await compile(p);
  const t = run(mod, start(mod), first, next, second, next, next);
  expect(t.draft.draws!.map((x) => x.rows)).toEqual([[], []]);
  expect(t.draft.snapshot.values.points).toBe(0);
  expect(t.pending).toBe("6 6 9");
  verifyDraft(mod, t.draft);
});

it("checks prerequisite, grouped and exclusive dependencies against reachable draws without deleting dormant data", async () => {
  const p = example(),
    d = p.def;
  delete field(d).deck!.redraws;
  const tags = newTable(d, "记录标签");
  tags.columns.push({
    id: "origin",
    label: "来源",
    type: "reference",
    table: "shore",
  });
  const ids = table(d)
    .rows.slice(0, 3)
    .map((row) => {
      const item = addRecord(tags, row.name + "记号");
      item.values = { origin: row.id };
      return item.id;
    });
  d.model.fields.push({
    type: "choice",
    label: "记号",
    id: "tags",
    required: true,
    table: tags.id,
    maxSelections: 2,
    groupBy: { column: "origin", source: "second", min: 1, max: 1 },
    prerequisites: [
      {
        source: "second",
        table: "shore",
        rows: ids,
        options: ["coin", "sand"],
        match: "none",
      },
    ],
    exclusive: [{ label: "同类", rows: ids.slice(0, 2) }],
  });
  d.pages[1].components.push({ type: "choice", bind: "tags" });
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const t = run(
    mod,
    start(mod),
    first,
    next,
    second,
    { action: "choice.set", payload: { target: "tags", value: ids[0] } },
    next,
    next,
  );
  verifyCharacter(mod, t.draft, true);
  table(d).rows[3].values!.chance = 1;
  expect(checkProject(d)).toContain("古币");
  delete field(d, "tags").exclusive;
  delete field(d, "tags").groupBy;
  expect(checkProject(d)).toMatch(/抽到「古币」.*无法选满/);
});

it("handles a weight-only table at the maximum range without allocating a card for every ticket", async () => {
  const p = blankProject(),
    list = newTable(p.def, "范围");
  list.columns.push({ id: "mass", label: "比重", type: "integer" });
  for (let i = 0; i < 500; i++)
    addRecord(list, "样本" + i).values = { mass: 1_000_000 };
  setupDeck(
    p,
    setting({
      field: undefined,
      page: "",
      table: list.id,
      includeColumn: undefined,
      weightColumn: "mass",
      count: 120,
    }),
  );
  const { mod, bytes } = await compile(p);
  expect(mod.manifest.specVersion).toBe("0.2.18");
  const f = deckFields(mod)[0];
  const t = act(
    mod,
    { ...newTrial(mod), mode: "high" },
    { action: "deck.draw", payload: { target: f.id } },
    no,
  );
  const record = t.draft.draws![0];
  expect(record.tickets).toHaveLength(120);
  expect(record.tickets![0]).toBe(500_000_000);
  expect(record.tickets!.at(-1)).toBe(381_000_000);
  expect(record.positions[0]).toBe(500);
  expect(record.rows).toEqual(
    list.rows
      .slice(-120)
      .reverse()
      .map((r) => r.id),
  );
  await verifyBackup(
    unpackCharacter(packCharacter(t.draft, false, bytes)),
    bytes,
  );
});
