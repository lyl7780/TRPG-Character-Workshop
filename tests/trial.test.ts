import { it, expect, vi } from "vitest";
import { verifyDraft } from "../src/engine";
import { starterProject, starters } from "../src/studio/start";
import { createRollSet } from "../src/studio/components";
import { compile } from "../src/studio/project";
import { addRecord, newTable, bindTable } from "../src/studio/records";
import {
  act,
  fixedFaces,
  newTrial,
  remember,
  replay,
  restartTrial,
  type Trial,
} from "../src/studio/trial";
import { rollRules } from "../src/mechanics";

function example() {
  const p = starterProject(starters[0]);
  const table = newTable(p.def, "测量", "numbers");
  const row = addRecord(table, "读数");
  row.base = 2;
  createRollSet(
    p.def,
    p.def.pages[0].id,
    [{ name: "甲", skill: row.id }, { name: "乙" }],
    "4d6kh3",
    1,
    true,
  );
  p.def.rules.extraRolls![0].expression = "(1d10 + 1d4) * 2";
  return p;
}
const batch = { action: "roll.page", payload: {} } as const;
const exit = { action: "exit", payload: { port: "confirm" } } as const;
const text = (value: string) =>
  ({ action: "input.set", payload: { target: "name", value } }) as const;

it("validates each face, rolls back incomplete batches and rewinds used dice on restart", async () => {
  const { mod } = await compile(example());
  const random = vi.fn(() => 1);
  const trial: Trial = {
    ...newTrial(mod),
    mode: "fixed",
    pending: "6，4、2 3 10",
  };
  expect(() => act(mod, trial, batch, random)).toThrow(/第 6 颗需要 1 至 4/);
  for (const token of ["0", "-1", "1.5", "d4", "5", "3e0", "x"]) {
    expect(() =>
      act(
        mod,
        { ...trial, pending: trial.pending + " " + token },
        batch,
        random,
      ),
    ).toThrow(/第 6 颗/);
  }
  expect(trial.draft.rolls).toEqual([]);
  expect(trial.steps).toEqual([]);
  const valid = act(
    mod,
    { ...trial, pending: trial.pending + " 4；1 2 3 4" },
    batch,
    random,
  );
  expect(valid.draft.rolls.map((r) => r.total)).toEqual([13, 28]);
  expect(fixedFaces(valid.steps)).toEqual([6, 4, 2, 3, 10, 4]);
  expect(valid.pending).toBe("1 2 3 4");
  const rr = act(
    mod,
    valid,
    { action: "reroll", payload: { target: mod.rules.roll.target } },
    random,
  );
  expect(rr.draft.snapshot.skills[0].total).toBe(15);
  expect(rr.draft.rolls[2].total).toBe(9);
  expect(rr.pending).toBe("");
  const restarted = restartTrial(mod, rr);
  expect(restarted.pending).toBe("6 4 2 3 10 4 1 2 3 4");
  expect(restarted.steps).toEqual([]);
  expect(restarted.draft.rolls).toEqual([]);
  expect(random).not.toHaveBeenCalled();
});

it("tests both range boundaries without changing the default roll source or MOD", async () => {
  const p = example();
  const { mod, bytes } = await compile(p);
  const random = vi.fn(() => 2);
  for (const [mode, expected] of [
    ["low", [3, 4]],
    ["high", [18, 28]],
  ] as const) {
    const state = act(mod, { ...newTrial(mod), mode }, batch, random);
    expect(state.draft.rolls.map((r) => r.total)).toEqual(expected);
  }
  expect(random).not.toHaveBeenCalled();
  const state = act(mod, newTrial(mod), batch, random);
  expect(state.draft.rolls.map((r) => r.total)).toEqual([6, 8]);
  expect(random).toHaveBeenCalledTimes(6);
  expect((await compile(p)).bytes).toEqual(bytes);
});

it("replays accepted actions under edited definitions with the original faces and freshly calculated totals", async () => {
  const p = example();
  const { mod } = await compile(p);
  let t = newTrial(mod);
  t = act(mod, t, text("旅"));
  t = act(mod, t, text("旅人"));
  const faces = [1, 2, 3, 6, 9, 3];
  t = act(mod, t, batch, () => faces.shift()!);
  t = act(mod, t, exit);
  expect(t.steps).toHaveLength(3);
  const previous = remember(mod, t);
  const repeat = replay(mod, previous);
  expect(repeat.issue).toBe("");
  expect(repeat.differences).toEqual([]);
  expect(repeat.trial.draft.snapshot).toEqual(t.draft.snapshot);
  expect(repeat.trial.draft.draftId).not.toBe(t.draft.draftId);
  verifyDraft(mod, repeat.trial.draft);
  p.def.rules.roll.expression = "4d6kl3";
  const changed = (await compile(p)).mod;
  const rerun = replay(changed, previous);
  expect(rerun.issue).toBe("");
  expect(rerun.trial.draft.rolls[0].faces).toEqual([1, 2, 3, 6]);
  expect(rerun.differences).toEqual([
    { label: "甲", before: 11, after: 6 },
    { label: "读数", before: 13, after: 8 },
  ]);
  expect(t.draft.snapshot.skills[0].total).toBe(13);
  verifyDraft(changed, rerun.trial.draft);
});
it("stops before changed dice, routes or removed records, retaining the last valid state", async () => {
  const p = example();
  const { mod } = await compile(p);
  const t = act(
    mod,
    act(
      mod,
      { ...newTrial(mod), mode: "fixed", pending: "1 2 3 4 5 1 3" },
      text("旅人"),
    ),
    batch,
  );
  const sample = remember(mod, t);
  for (const expr of ["4d8", "2d6"]) {
    p.def.rules.roll.expression = expr;
    const current = (await compile(p)).mod;
    const result = replay(current, sample);
    expect(result.issue).toContain("第 2 步");
    expect(result.trial.draft.inputs.name).toBe("旅人");
    expect(result.trial.draft.rolls).toHaveLength(0);
    expect(result.trial.pending).toBe("1 2 3 4 5 1 3");
  }
  const [first, second] = rollRules(p.def.rules);
  first.expression = second.expression = "4d6kh3";
  const same = (await compile(p)).mod;
  const pair = remember(
    same,
    act(same, newTrial(same), batch, () => 2),
  );
  p.def.rules.roll = second;
  p.def.rules.extraRolls = [first];
  expect(replay((await compile(p)).mod, pair).issue).toContain("顺序");
  const shared = starterProject(starters[1]);
  const original = (await compile(shared)).mod;
  const chosen = act(
    original,
    act(original, newTrial(original), text("旅人")),
    { action: "choice.set", payload: { target: "first", value: "river" } },
  );
  const old = remember(original, act(original, chosen, exit));
  const fork = structuredClone(shared);
  const node = fork.def.flows.nodes[0];
  if (node.type !== "page") throw Error();
  node.out.confirm = "pause";
  fork.def.flows.nodes.push({
    type: "notice",
    id: "pause",
    title: "间歇",
    body: "小憩",
    out: { confirm: "step1" },
  });
  const forked = replay((await compile(fork)).mod, old);
  expect(forked.issue).toContain("出口");
  expect(forked.trial.draft.node).toBe("step0");
  const switched = structuredClone(shared);
  const alternate = newTable(switched.def, "备用表");
  alternate.rows.push({ id: "river", name: "同标识的另一项", description: "" });
  bindTable(switched.def, "first", alternate.id);
  const blocked = replay((await compile(switched)).mod, old);
  expect(blocked.issue).toContain("来源表已更换");
  expect(blocked.trial.draft.inputs).toEqual({ name: "旅人" });
  shared.def.tables.collections![0].rows[0].archived = true;
  const failed = replay((await compile(shared)).mod, old);
  expect(failed.issue).toContain("归档");
  expect(failed.trial.draft.inputs).toEqual({ name: "旅人" });
});
