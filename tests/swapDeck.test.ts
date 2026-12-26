import { it, expect } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import type { Definition, Mod } from "../src/contracts";
import { type Action, type Draft, dispatch, verifyDraft } from "../src/engine";
import { validate, loadMod } from "../src/loader";
import { selection, sourceTable } from "../src/data";
import {
  deckFields,
  deckStatus,
  drawHand,
  firstStocks,
  linearHandSizes,
  verifyDraws,
  type DeckAction,
} from "../src/deck";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { editDraft } from "../src/revisions";
import { starterProject, starters } from "../src/studio/start";
import {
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
import {
  newTrial,
  act,
  fixedFaces,
  restartTrial,
  type Trial,
} from "../src/studio/trial";
import {
  capture,
  playCase,
  mergeCases,
  verdict,
} from "../src/studio/trialCases";
import { packCases, unpackCases } from "../src/studio/caseArchive";

const sample = (name = "单张换牌") =>
  starterProject(starters.find((s) => s.name === name)!);
const hand = (m: Definition, id = "pair") => selection(m, id)!;
const deck = (m: Definition, id = "pair") => hand(m, id).deck!;
const no = (): never => {
  throw Error("unexpected random value");
};
const run = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce((a, c) => act(m, a, c, no), t);
const start = (m: Mod, pending = "1 1 4 1") =>
  run(
    m,
    { ...newTrial(m), mode: "fixed", pending },
    { action: "input.set", payload: { target: "name", value: "玉衡" } },
  );
const request = (d: Draft, action: Action) => ({
  ...action,
  draftId: d.draftId,
  expectedRevision: d.revision,
  actionId: "swap-1",
});
const pair: DeckAction = { action: "deck.draw", payload: { target: "pair" } };
const whole: DeckAction = {
  action: "deck.redraw",
  payload: { target: "pair" },
};
const swap = (row: string): DeckAction => ({
  action: "deck.swap",
  payload: { target: "pair", row },
});
const accent: DeckAction = {
  action: "deck.draw",
  payload: { target: "accent" },
};
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };

it("gates both exchange modes in projects and compiled rules while keeping prior templates unchanged", async () => {
  const p = sample();
  expect(p.def.manifest.specVersion).toBe("0.2.20");
  expect(sample("加权抽取").def.manifest.specVersion).toBe("0.2.18");
  expect(sample("无放回抽取").def.manifest.specVersion).toBe("0.2.16");
  const bytes = packProject(p);
  const compiled = await compile(unpackProject(bytes));
  const published = await fromMod(compiled.bytes);
  expect(deckFields(published.def)).toEqual(deckFields(p.def));
  const project = unzipSync(bytes);
  const json = JSON.parse(strFromU8(project["project.json"]));
  json.def.manifest.specVersion = "0.2.19";
  project["project.json"] = strToU8(JSON.stringify(json));
  expect(() => unpackProject(zipSync(project))).toThrow("0.2.20");
  const files = unzipSync(compiled.bytes);
  files["manifest.json"] = strToU8(JSON.stringify(json.def.manifest));
  await expect(loadMod(zipSync(files))).rejects.toThrow(/specVersion/);
  for (const mode of ["single", "either"] as const) {
    deck(p.def).redrawMode = mode;
    p.def.manifest.specVersion = "0.2.19";
    expect(() => validate(p.def)).toThrow(/specVersion/);
    p.def.manifest.specVersion = "0.2.20";
    hand(p.def).maxSelections = 1;
    expect(() => validate(p.def)).toThrow(/至少 2 张/);
    hand(p.def).maxSelections = 2;
    delete deck(p.def).redraws;
    expect(() => validate(p.def)).toThrow(/至少 1 次/);
    deck(p.def).redraws = 2;
  }
});

it("upgrades the edited field only and previews the usable number of single replacements", async () => {
  const p = sample("加权抽取");
  const settings: DeckSetup = {
    field: "first",
    table: "shore",
    name: "初探",
    page: "start",
    required: true,
    count: 2,
    redraws: 3,
    redrawMode: "single",
    scope: "table",
    empty: "stop",
    includeColumn: "open",
    weightColumn: "chance",
  };
  const table = sourceTable(p.def, "first")!;
  expect(deckSetupIssue(p.def, { ...settings, count: 1 })).toMatch(/至少 2 张/);
  expect(deckSetupIssue(p.def, { ...settings, redraws: 0 })).toMatch(
    /至少 1 次/,
  );
  expect(drawPreview(table, settings, 3)).toContain("最多可单张换牌 1 次");
  expect(drawPreview(table, settings, 2)).toContain("抽后没有余牌");
  expect(drawPreview(table, { ...settings, empty: "shuffle" }, 0)).toContain(
    "最多可单张换牌 1 次",
  );
  setupDeck(p, settings);
  expect(p.def.manifest.specVersion).toBe("0.2.20");
  expect(deck(p.def, "first").redrawMode).toBe("single");
  expect(deck(p.def, "second").redrawMode).toBeUndefined();
  const { mod } = await compile(p);
  const t = run(mod, start(mod, "6 6 8"), {
    action: "deck.draw",
    payload: { target: "first" },
  });
  expect(deckStatus(mod, hand(mod, "first"), t.draft).available).toBe(1);
  const done = run(mod, t, {
    action: "deck.swap",
    payload: { target: "first", row: "glass" },
  });
  expect(done.draft.draws!.at(-1)).toMatchObject({
    replaced: "glass",
    positions: [1],
    tickets: [],
    rows: ["shell", "amber"],
  });
  expect(done.pending).toBe("8");
  expect(deckStatus(mod, hand(mod, "first"), done.draft).available).toBe(0);
  verifyDraft(mod, done.draft);
  setupDeck(p, { ...settings, redrawMode: undefined });
  expect(deck(p.def, "first")).not.toHaveProperty("redrawMode");
});

it("computes possible arrivals for shared decks and never counts a swap as a shorter hand", () => {
  const d = sample().def;
  const stocks = () => firstStocks(d, "gems", { field: "accent" });
  expect(stocks()).toEqual([0, 1, 2, 3]);
  expect(linearHandSizes(d, hand(d))).toEqual([1, 2]);
  deck(d).redrawMode = "single";
  expect(stocks()).toEqual([1, 2, 3]);
  expect(linearHandSizes(d, hand(d))).toEqual([2]);
  delete deck(d).redrawMode;
  expect(stocks()).toEqual([0, 1, 3]);
  hand(d).required = false;
  expect(stocks()).toEqual([0, 1, 3, 5]);
});

// Compare the author's arrival forecast and each player's available count
// with all legal action sequences. Card identities affect odds but not sizes.
function checkForecast(d: Definition, last: boolean) {
  const [f] = deckFields(d);
  const stocks = new Set<number>(),
    hands = new Set<number>();
  const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);
  type State = Parameters<typeof drawHand>[1];
  function visit(s: State): number {
    const status = deckStatus(d, f, s);
    const h = status.current;
    const actions: DeckAction[] = [];
    if (!h) actions.push(pair);
    else {
      stocks.add(status.remaining);
      hands.add(h.rows.length);
      if (status.attempts.length <= f.deck.redraws!) {
        actions.push(whole, {
          action: "deck.swap",
          payload: { target: f.id, row: h.rows[0] },
        });
      }
    }
    let limit = 0;
    for (const action of actions) {
      const t = structuredClone(s);
      try {
        drawHand(d, t, action, (n) => (last ? n : 1));
      } catch (error) {
        if (!h) throw error;
        expect((error as Error).message).toMatch(
          /不允许单张|只允许单张|余牌已空|牌堆已空|手牌不足/,
        );
        expect(t).toEqual(s);
        continue;
      }
      t.revision++;
      verifyDraws(d, t);
      limit = Math.max(limit, (h ? 1 : 0) + visit(t));
    }
    expect(status.available).toBe(limit);
    return limit;
  }
  visit({ inputs: {}, revision: 0 });
  expect(firstStocks(d, "gems", { field: "accent" })).toEqual(sorted(stocks));
  expect(linearHandSizes(d, f)).toEqual(sorted(hands));
}
it("matches both previews to reachable states across 756 size, retry, refill and weight configurations", () => {
  const d = sample().def;
  d.rules.effects = [];
  const table = sourceTable(d, "pair")!,
    base = table.rows;
  const f = hand(d),
    rule = deck(d);
  for (const weighted of [false, true]) {
    for (const field of deckFields(d)) {
      if (weighted) field.deck.weightColumn = "chance";
      else delete field.deck.weightColumn;
    }
    for (let size = 1; size <= 7; size++) {
      table.rows = Array.from({ length: size }, (_, i) => ({
        ...base[i % base.length],
        id: "r" + i,
      }));
      for (const count of [2, 3, 4])
        for (const empty of ["stop", "shuffle"] as const)
          for (const mode of [undefined, "single", "either"] as const)
            for (const retries of [1, 2, 3]) {
              f.maxSelections = count;
              rule.empty = empty;
              rule.redrawMode = mode;
              rule.redraws = retries;
              checkForecast(d, weighted);
            }
    }
  }
});

it("retains ordered slots, replaces effects and shares the spent cards across a backup and an automatic final card", async () => {
  const { mod, bytes } = await compile(sample());
  const a = run(mod, start(mod), pair);
  expect(a.draft.snapshot.values).toMatchObject({
    pair: "紫晶、月石",
    shine: 3,
  });
  expect(deckStatus(mod, hand(mod), a.draft)).toMatchObject({
    retries: 2,
    available: 2,
    remaining: 3,
  });
  const b = run(mod, a, swap("violet"));
  expect(b.draft.draws!.at(-1)).toEqual({
    field: "pair",
    revision: 3,
    round: 1,
    rows: ["obsidian", "moon"],
    replaced: "violet",
    positions: [3],
    tickets: [4],
  });
  expect(b.draft.snapshot.values).toMatchObject({
    pair: "黑曜、月石",
    shine: 7,
  });
  expect(a.draft.picks!.pair).toEqual(["violet", "moon"]);
  const copy = unpackCharacter(packCharacter(b.draft, false, bytes));
  await verifyBackup(copy, bytes);
  const c = run(mod, { ...b, draft: copy.draft }, swap("moon"));
  expect(c.draft.picks!.pair).toEqual(["obsidian", "jade"]);
  expect(c.draft.snapshot.values.shine).toBe(8);
  expect(deckStatus(mod, hand(mod), c.draft)).toMatchObject({
    retries: 0,
    available: 0,
    remaining: 1,
  });
  for (const action of [swap("jade"), whole])
    expect(() => run(mod, c, action)).toThrow(/重抽次数/);
  const complete = run(mod, c, next, accent, next, next);
  expect(complete.draft.draws!.at(-1)).toMatchObject({
    positions: [1],
    tickets: [],
    rows: ["lapis"],
  });
  expect(complete.draft.snapshot.values).toMatchObject({
    pair: "黑曜、白玉",
    accent: "青金",
    shine: 12,
  });
  expect(
    complete.draft.snapshot.skills[0].sources.map((s) => s.source).sort(),
  ).toEqual(["jade", "lapis", "obsidian"]);
  expect(fixedFaces(complete.steps)).toEqual([1, 1, 4, 1]);
  expect(restartTrial(mod, complete).pending).toBe("1 1 4 1");
  verifyCharacter(mod, complete.draft, true);
  await verifyBackup(
    unpackCharacter(packCharacter(complete.draft, true)),
    bytes,
  );
});

it("handles every equal-weight draw order and either position, even if all visible names match", async () => {
  const p = sample();
  for (const f of deckFields(p.def)) delete f.deck.weightColumn;
  const table = sourceTable(p.def, "pair")!;
  for (const r of table.rows) r.name = "宝石";
  const { mod } = await compile(p);
  const seen = new Set<string>();
  for (let a = 1; a <= 5; a++)
    for (let b = 1; b <= 4; b++)
      for (let c = 1; c <= 3; c++)
        for (let e = 1; e <= 2; e++) {
          const t = run(mod, start(mod, [a, b, c, e].join(" ")), pair);
          const before = t.draft.picks!.pair;
          const rest = table.rows
            .map((r) => r.id)
            .filter((id) => !before.includes(id));
          const [third] = rest.splice(c - 1, 1);
          const [fourth] = rest.splice(e - 1, 1);
          for (const slot of [0, 1]) {
            const first = run(mod, t, swap(before[slot]));
            expect(first.draft.draws![1]).not.toHaveProperty("tickets");
            expect(first.draft.draws![1].positions).toEqual([c]);
            expect(first.draft.picks!.pair[1 - slot]).toBe(before[1 - slot]);
            expect(first.draft.picks!.pair[slot]).toBe(third);
            const finish = run(
              mod,
              first,
              swap(third),
              next,
              accent,
              next,
              next,
            );
            expect(finish.draft.picks!.pair[slot]).toBe(fourth);
            expect(finish.draft.inputs.accent).toBe(rest[0]);
            verifyCharacter(mod, finish.draft, true);
            seen.add([...before, third, fourth, rest[0], slot].join(","));
          }
        }
  expect(seen.size).toBe(240);
});

it("rejects missing, stale and forbidden choices before asking for randomness and never consumes a failed input", async () => {
  const { mod } = await compile(sample());
  const s = start(mod, "1 1 5 1");
  expect(() => run(mod, s, swap("violet"))).toThrow(/重抽次数/);
  const t = run(mod, s, pair);
  const before = structuredClone(t);
  expect(() => run(mod, t, swap("jade"))).toThrow(/不在当前/);
  expect(() => run(mod, t, swap("violet"))).toThrow(/1 至 4 的权重位置/);
  expect(() => run(mod, { ...t, pending: "" }, swap("moon"))).toThrow(
    /序列不足/,
  );
  expect(t).toEqual(before);
  const d = t.draft,
    q = request(d, swap("moon"));
  expect(() =>
    dispatch(mod, d, { ...q, payload: { target: "pair" } } as typeof q, no),
  ).toThrow("ACTION_INVALID");
  const done = dispatch(mod, d, q, () => 1).draft;
  expect(dispatch(mod, done, q, no).draft).toBe(done);
  expect(() => dispatch(mod, done, request(done, swap("violet")), no)).toThrow(
    "ACTION_CONFLICT",
  );
  expect(() => dispatch(mod, done, { ...q, actionId: "new" }, no)).toThrow(
    "SAVE_REV_CONFLICT",
  );
  expect(() => run(mod, { ...t, draft: done }, swap("moon"))).toThrow(
    /不在当前/,
  );
  const legacy = structuredClone(mod);
  delete deck(legacy).redrawMode;
  expect(() => dispatch(legacy, d, q, no)).toThrow(/不允许单张/);
  const only = structuredClone(mod);
  deck(only).redrawMode = "single";
  expect(() => dispatch(only, d, request(d, whole), no)).toThrow(/只允许单张/);
});

it("shares a single allowance in both directions including a shortened last hand", async () => {
  const { mod } = await compile(sample());
  const a = run(mod, start(mod, "1 1 4 1"), pair, swap("violet"), whole);
  const b = run(mod, start(mod, "1 1 4 1"), pair, whole, swap("obsidian"));
  expect(a.draft.picks!.pair).toEqual(["jade", "lapis"]);
  expect(b.draft.picks!.pair).toEqual(["lapis", "jade"]);
  for (const t of [a, b]) {
    expect(t.pending).toBe("");
    expect(t.draft.snapshot.values.shine).toBe(7);
    expect(deckStatus(mod, hand(mod), t.draft)).toMatchObject({
      available: 0,
      retries: 0,
      remaining: 0,
    });
    const finish = run(mod, t, next, accent, next, next);
    expect(finish.draft.draws!.at(-1)!.rows).toEqual([]);
    verifyCharacter(mod, finish.draft, true);
  }
  const c = run(mod, start(mod), pair, whole, whole);
  expect(c.draft.picks!.pair).toEqual(["lapis"]);
  verifyDraft(mod, c.draft);
});

it("does not shuffle to replace one card or take replacements from a later round started on another page", async () => {
  const p = sample();
  deck(p.def).empty = "shuffle";
  deck(p.def).redraws = 6;
  deck(p.def, "accent").empty = "shuffle";
  deck(p.def, "accent").redraws = 1;
  const { mod } = await compile(p);
  const t = run(
    mod,
    start(mod, "1 1 1 1 1 1 1 1 1"),
    pair,
    swap("violet"),
    swap("moon"),
    swap("jade"),
  );
  expect(deckStatus(mod, hand(mod), t.draft)).toMatchObject({
    available: 3,
    remaining: 0,
    next: { shuffle: true },
  });
  expect(() => run(mod, t, swap("obsidian"))).toThrow(/本轮余牌已空/);
  const u = run(mod, t, whole);
  expect(u.draft.draws!.at(-1)).toMatchObject({
    round: 2,
    rows: ["violet", "moon"],
  });
  const v = run(mod, t, next, accent, back);
  expect(deckStatus(mod, hand(mod), v.draft)).toMatchObject({
    round: 2,
    remaining: 4,
    available: 3,
  });
  expect(() => run(mod, v, swap("obsidian"))).toThrow(/上一轮/);
  const w = run(mod, v, whole, swap("moon"));
  expect(w.draft.draws!.at(-1)).toMatchObject({
    round: 2,
    rows: ["lapis", "jade"],
  });
  verifyDraft(mod, w.draft);
  const bad = structuredClone(w.draft);
  bad.draws![5].replaced = "obsidian";
  expect(() => verifyDraft(mod, bad)).toThrow(/SAVE_DRAW/);
  const only = structuredClone(mod);
  deck(only).redrawMode = "single";
  for (const old of [t, v])
    expect(deckStatus(only, hand(only), old.draft).available).toBe(0);
});

it("reconstructs the replaced slot and verifies retained cards, tickets, positions, retries, revision, round and picks", async () => {
  const { mod } = await compile(sample());
  const d = run(mod, start(mod), pair, swap("violet"), swap("moon")).draft;
  verifyDraft(mod, d);
  const corrupt: ((d: Draft) => void)[] = [
    (d) => (d.draws![0].replaced = "violet"),
    (d) => delete d.draws![1].replaced,
    (d) => (d.draws![1].replaced = "moon"),
    (d) => (d.draws![1].replaced = "jade"),
    (d) => (d.draws![1].rows[1] = "violet"),
    (d) => d.draws![1].rows.pop(),
    (d) => d.draws![1].rows.reverse(),
    (d) => d.draws![1].positions.push(2),
    (d) => (d.draws![1].positions[0] = 1),
    (d) => (d.draws![1].tickets![0] = 2),
    (d) => delete d.draws![1].tickets,
    (d) => (d.draws![1].round = 2),
    (d) => (d.draws![2].revision = d.draws![1].revision),
    (d) => (d.picks!.pair[1] = "moon"),
  ];
  for (const mutate of corrupt) {
    const copy = structuredClone(d);
    mutate(copy);
    expect(() => verifyDraft(mod, copy)).toThrow(/SAVE_/);
  }
  const restricted = structuredClone(mod);
  deck(restricted).redraws = 1;
  expect(() => verifyDraft(restricted, d)).toThrow("SAVE_DRAW_INVALID");
  const legacy = structuredClone(mod);
  delete deck(legacy).redrawMode;
  expect(() => verifyDraft(legacy, d)).toThrow("SAVE_DRAW_INVALID");
  const full = run(mod, start(mod), pair, whole).draft;
  deck(legacy).redrawMode = "single";
  expect(() => verifyDraft(legacy, full)).toThrow("SAVE_DRAW_INVALID");
});

it("distinguishes automatic unweighted replacement from drawing position 1 after a peer draws", async () => {
  const p = sample();
  for (const f of deckFields(p.def)) delete f.deck.weightColumn;
  const { mod } = await compile(p);
  const a = run(
    mod,
    start(mod, "1 1 1 1 6"),
    pair,
    next,
    accent,
    back,
    swap("violet"),
  );
  const b = run(mod, a, swap("moon"));
  expect(a.draft.draws!.at(-1)!.positions).toEqual([1]);
  expect(b.draft.draws!.at(-1)!.positions).toEqual([1]);
  expect(deckStatus(mod, hand(mod), a.draft).automatic.size).toBe(0);
  expect([...deckStatus(mod, hand(mod), b.draft).automatic]).toEqual([
    b.draft.revision,
  ]);
  expect(b.pending).toBe("6");
  verifyDraft(mod, b.draft);
});

it("locks even unspent chances after a finished character enters edit mode", async () => {
  const { mod, bytes } = await compile(sample());
  const done = run(
    mod,
    start(mod),
    pair,
    swap("violet"),
    next,
    accent,
    next,
    next,
  );
  verifyCharacter(mod, done.draft, true);
  const edit = editDraft(mod, done.draft);
  expect(deckStatus(mod, hand(mod), edit).retries).toBe(1);
  for (const action of [swap("moon"), whole])
    expect(() => dispatch(mod, edit, request(edit, action), no, true)).toThrow(
      /锁定/,
    );
  const copy = unpackCharacter(packCharacter(edit, false));
  await verifyBackup(copy, bytes);
  expect(copy.draft.draws).toEqual(done.draft.draws);
});

it("replays a portable exchange and rewinds only unused inputs when a new mode or mapping stops the case", async () => {
  const p = sample();
  const { mod } = await compile(p);
  const trial = run(
    mod,
    start(mod, "1 1 4 1 8"),
    pair,
    swap("violet"),
    swap("moon"),
  );
  const c = capture(mod, trial, "保留牌位");
  const [imported] = mergeCases(
    [],
    unpackCases(packCases([c], mod.lock.id), mod.lock.id),
  ).items;
  const replay = (m: Mod) =>
    playCase(m, imported, new AbortController().signal);
  const complete = await replay(mod);
  expect(complete.issue).toBe("");
  expect(complete.trial.pending).toBe("8");
  expect(complete.trial.draft.draws).toEqual(trial.draft.draws);
  const changed = structuredClone(p);
  delete deck(changed.def).redrawMode;
  const stopped = await replay((await compile(changed)).mod);
  expect(stopped.issue).toMatch(/第 3 步.*不允许单张/);
  expect(stopped.trial.pending).toBe("4 1 8");
  expect(verdict(stopped).reached).toBe(2);
  expect(stopped.trial.draft.picks!.pair).toEqual(["violet", "moon"]);
  const rows = sourceTable(p.def, "pair")!.rows;
  [rows[2], rows[3]] = [rows[3], rows[2]];
  const mismatch = await replay((await compile(p)).mod);
  expect(mismatch.issue).toMatch(/第 4 步.*对应记录/);
  expect(mismatch.trial.pending).toBe("1 8");
  expect(mismatch.trial.draft.picks!.pair).toEqual(["obsidian", "moon"]);
  expect(trial.pending).toBe("8");
});
