import { describe, it, expect } from "vitest";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import {
  packProject,
  unpackProject,
  fromMod,
  checkProject,
  compile,
} from "../src/studio/project";
import {
  dispatch,
  verifyDraft,
  problems,
  type Action,
  type Draft,
} from "../src/engine";
import { newTrial, act, type Trial } from "../src/studio/trial";
import { packCases, unpackCases } from "../src/studio/caseArchive";
import { capture, playCase } from "../src/studio/trialCases";
import { releaseChanges } from "../src/studio/releaseChanges";
import { type Mod, type Subflow } from "../src/contracts";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { callMove, currentCall, type CallPort } from "../src/subflowState";
import { subflowIssues, visibleCalls } from "../src/subflows";
import { poolRules, balance } from "../src/mechanics";
import { validate } from "../src/loader";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";

const source = () => starterProject(templates.subflows);
const sample = () => compile(unpackProject(packProject(source())));
const enter = (target = "prepare"): Action => ({
  action: "subflow.open",
  payload: { target },
});
const edit = (target: string, value: string): Action => ({
  action: "input.set",
  payload: { target, value },
});
const choose = (value: string, target = "languages"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const buy = (amount: number, target = "interpret", pool = "study"): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const next: Action = { action: "exit", payload: { port: "confirm" } };
const strict = () => {
  throw Error("unexpected roll");
};
const start = (m: Mod) => act(m, newTrial(m), edit("name", "潮生"), strict);
function run(m: Mod, t: Trial, ...actions: (Action | CallPort)[]) {
  for (const a of actions) {
    const step =
      typeof a === "string" ? callMove(currentCall(m, t.draft)!, a) : a;
    t = act(m, t, step, strict);
    verifyDraft(m, t.draft);
  }
  return t;
}
const midway = (m: Mod) =>
  run(
    m,
    start(m),
    enter(),
    edit("note", "青鹭"),
    "next",
    enter("local"),
    choose("coast"),
    choose("river"),
  );
const training = (m: Mod) =>
  run(
    m,
    midway(m),
    choose("ridge"),
    "confirm",
    "next",
    buy(2),
    buy(1, "guide"),
  );
const hours = (m: Mod, d: Draft) =>
  balance(
    m.rules,
    d,
    poolRules(m.rules).find((p) => p.id === "hours")!,
  );
async function restore(m: Mod, bytes: Uint8Array, t: Trial, final = false) {
  const parsed = unpackCharacter(packCharacter(t.draft, final, bytes));
  const restored = await verifyBackup(parsed, bytes);
  expect(restored.lock).toEqual(m.lock);
  expect(parsed.final).toBe(final);
  return { ...t, draft: parsed.draft };
}

describe("Reusable subflows", () => {
  it("packs a rule-neutral definition, keeps both calls in the right slots and prevents implicit downgrades", async () => {
    const { mod: m, bytes } = await sample();
    expect(m.manifest.specVersion).toBe("0.2.23");
    expect((await fromMod(bytes)).def.flows.subflows).toEqual(m.flows.subflows);
    expect(visibleCalls(m, m.pages[0]).map((x) => x?.id ?? x)).toEqual([
      undefined,
      "prepare",
      null,
      null,
      undefined,
    ]);
    expect(visibleCalls(m, m.pages[1]).map((x) => x?.id ?? x)).toEqual([
      "prepare",
      null,
      null,
      undefined,
      undefined,
    ]);
    m.manifest.specVersion = "0.2.22";
    expect(() => validate(m)).toThrow(/0.2.23/);
    expect(checkProject(m)).toContain("0.2.23");
    const p = source();
    const zip = unzipSync(packProject(p));
    const raw = JSON.parse(strFromU8(zip["project.json"]));
    raw.def.manifest.specVersion = p.def.manifest.specVersion = "0.2.22";
    zip["project.json"] = strToU8(JSON.stringify(raw));
    expect(() => unpackProject(zipSync(zip))).toThrow(/0.2.23/);
    expect(() => packProject(p)).toThrow(/工程内容/);
  });
  it("FLOW-01 resumes exactly two choices out of three in a nested call, then commits each purchase once", async () => {
    const { mod: m, bytes } = await sample();
    const t = await restore(m, bytes, midway(m));
    expect(t.draft.path).toEqual(["step0"]);
    expect(t.draft.picks?.languages).toEqual(["coast", "river"]);
    expect(t.draft.subflow?.frames.map((f) => [f.flow, f.index])).toEqual([
      ["prepare", 1],
      ["local", 0],
    ]);
    expect(() => run(m, t, "confirm")).toThrow(/3 项/);
    const ready = run(
      m,
      t,
      choose("ridge"),
      "confirm",
      "next",
      buy(2),
      buy(1, "guide"),
    );
    expect(hours(m, ready.draft)).toBe(0);
    const again = await restore(m, bytes, ready);
    const locked = run(
      m,
      again,
      "confirm",
      next,
      enter(),
      "next",
      "next",
      "confirm",
      next,
    );
    expect(locked.draft.node).toBe("finish");
    expect(locked.draft.subflow).toBeUndefined();
    expect(locked.draft.purchases).toEqual(ready.draft.purchases);
    expect(locked.draft.purchases).toHaveLength(2);
    expect(locked.draft.snapshot.values.interpret).toBe(8);
    expect(locked.draft.snapshot.values.guide).toBe(5);
    expect(problems(m, locked.draft)).toEqual([]);
    await restore(m, bytes, locked, true);
  });
  it("cancels just the inner changes or the entire transaction and restores every original charge", async () => {
    const { mod: m, bytes } = await sample();
    const parent = run(m, midway(m), "cancel");
    expect(parent.draft.picks).toBeUndefined();
    expect(parent.draft.inputs.note).toBe("青鹭");
    expect(currentCall(m, parent.draft)?.frame.index).toBe(1);
    expect(() => run(m, parent, "next", "confirm")).toThrow(/至少/);
    const initial = run(m, training(m), "confirm", next);
    const update = run(
      m,
      initial,
      enter(),
      edit("note", "岩燕"),
      "next",
      enter("local"),
      choose("river"),
      choose("reed"),
      "confirm",
      "next",
      buy(0, "guide"),
      buy(3),
    );
    expect(update.draft.snapshot.values.interpret).toBe(9);
    const reverted = run(m, await restore(m, bytes, update), "cancel");
    expect(reverted.draft.node).toBe("step1");
    for (const k of [
      "path",
      "ledger",
      "allocations",
      "inputs",
      "picks",
      "snapshot",
      "purchases",
      "choiceChanges",
    ] as const)
      expect(reverted.draft[k]).toEqual(initial.draft[k]);
    expect(hours(m, reverted.draft)).toBe(0);
    const empty = run(m, training(m), "cancel");
    expect(empty.draft.snapshot).toEqual(start(m).draft.snapshot);
    expect(empty.draft.purchases).toBeUndefined();
    expect(hours(m, empty.draft)).toBe(6);
    expect(empty.draft.inputs).toEqual({ name: "潮生" });
  });
  it("blocks out-of-scope controls, main navigation and randomness while inside, and rejects stale step requests", async () => {
    const { mod: m } = await sample();
    const initial = start(m);
    for (const a of [
      buy(1),
      choose("ridge"),
      edit("note", "test"),
      enter("local"),
    ])
      expect(() => run(m, initial, a)).toThrow();
    const t = midway(m);
    const outside: Action[] = [
      buy(1),
      enter(),
      edit("name", "x"),
      { action: "choice.clear", payload: { target: "other" } },
      next,
      { action: "roll.page", payload: {} },
      { action: "edit.jump", payload: { target: "step1" } },
      { action: "check.return", payload: { target: "step0" } },
      { action: "deck.draw", payload: { target: "languages" } },
    ];
    for (const a of outside) expect(() => run(m, t, a)).toThrow();
    expect(() => run(m, t, "back")).toThrow(/第一步/);
    expect(() => run(m, t, "next")).toThrow(/最后一步/);
    const old = callMove(currentCall(m, t.draft)!, "cancel");
    expect(() => run(m, t, old, old)).toThrow(/步骤已改变/);
    expect(() => run(m, initial, enter(), "confirm")).toThrow(/其余步骤/);
    expect(() => packCharacter(t.draft, true)).toThrow(/子流程/);
  });
  it("accepts delayed duplicate receipts exactly once even after cancelling or finishing", async () => {
    const { mod: m } = await sample();
    const t = training(m);
    const request = {
      ...callMove(currentCall(m, t.draft)!, "confirm"),
      actionId: "once",
      draftId: t.draft.draftId,
      expectedRevision: t.draft.revision,
    };
    const a = dispatch(m, t.draft, request, strict),
      b = dispatch(m, a.draft, request, strict);
    expect(b.result).toEqual(a.result);
    expect(b.draft).toBe(a.draft);
    expect(b.draft.purchases).toHaveLength(2);
    expect(() =>
      dispatch(m, a.draft, { ...request, actionId: "other" }, strict),
    ).toThrow(/REV_CONFLICT/);
    const pending = {
      ...buy(0),
      actionId: "local",
      draftId: t.draft.draftId,
      expectedRevision: t.draft.revision,
    };
    const local = dispatch(m, t.draft, pending, strict);
    const cancelled = run(m, { ...t, draft: local.draft }, "cancel");
    const duplicate = dispatch(m, cancelled.draft, pending, strict);
    expect(duplicate.draft.ledger).toEqual({});
    expect(duplicate.draft.purchases).toBeUndefined();
  });
  it("a shared pool and a choice-dependent whole refund both roll back, including historical funding changes", async () => {
    const p = starterProject(templates.conditionalPools),
      d = p.def;
    d.manifest.specVersion = "0.2.23";
    const [profile, train] = d.pages;
    train.components.unshift({ type: "choice", bind: "role" });
    train.subflows = ["switch"];
    d.flows.subflows = [
      {
        id: "switch",
        title: "调整",
        steps: [
          { type: "choice", bind: "role" },
          { type: "pool", bind: "special" },
          { type: "pool", bind: "office" },
        ],
      },
    ];
    expect(profile.subflows).toBeUndefined();
    const { mod: m, bytes } = await compile(p);
    const base = run(
      m,
      start(m),
      choose("observer", "role"),
      next,
      buy(2, "survey", "general"),
      enter("switch"),
      "next",
      buy(2, "survey", "special"),
      buy(1, "note", "special"),
      "next",
      "confirm",
    );
    const switched = run(
      m,
      base,
      enter("switch"),
      choose("scribe", "role"),
      "next",
      { action: "allocation.release", payload: { pool: "special" } },
      "next",
      buy(1, "note", "office"),
    );
    const restored = await restore(m, bytes, switched);
    const cancelled = run(m, restored, "cancel");
    expect(cancelled.draft.purchases).toEqual(base.draft.purchases);
    expect(cancelled.draft.choiceChanges).toEqual(base.draft.choiceChanges);
    expect(cancelled.draft.snapshot).toEqual(base.draft.snapshot);
    const kept = run(m, restored, "confirm", next, next);
    expect(kept.draft.node).toBe("finish");
    expect(kept.draft.purchases?.filter((x) => x.release)).toHaveLength(2);
    await restore(m, bytes, kept, true);
  });
  it("rejects forged checkpoints, changed callers, impossible parents, bad ledgers and missing frame revisions", async () => {
    const { mod: m, bytes } = await sample();
    const one = training(m),
      two = midway(m);
    const broken = (
      t: Trial,
      change: (stack: NonNullable<Draft["subflow"]>) => void,
    ) => {
      const copy = structuredClone(t.draft);
      change(copy.subflow!);
      expect(() => verifyDraft(m, copy)).toThrow();
    };
    broken(two, (s) => (s.caller = "step1"));
    broken(two, (s) => (s.frames[0].index = 2));
    broken(two, (s) => (s.frames[1].index = 5));
    broken(two, (s) => (s.frames[1].opened = s.frames[0].opened));
    broken(two, (s) => (s.frames[1].inputs.name = "other"));
    broken(two, (s) => (s.frames[1].picks = { languages: ["wrong"] }));
    broken(one, (s) => (s.frames[0].ledger = { interpret: 1 }));
    broken(one, (s) => (s.frames[0].opened = one.draft.revision));
    broken(one, (s) => (s.frames[0].inputs.note = "a".repeat(41)));
    broken(one, (s) => (s.frames[0].flow = "local"));
    const zip = unzipSync(packCharacter(two.draft, false, bytes));
    const key = "state/flow.json",
      flow = JSON.parse(strFromU8(zip[key]));
    delete flow.subflow;
    zip[key] = strToU8(JSON.stringify(flow));
    expect(() => unpackCharacter(zipSync(zip))).toThrow(/版本或清单/);
  });
  it("uses the explicit free setting, cannot skip required fields, jump across calls or revisit a stale cursor", async () => {
    const { mod: m } = await sample();
    const a = run(m, start(m), enter());
    const jump = (from: number, to: number, flow = "prepare"): Action => ({
      action: "subflow.jump",
      payload: { flow, from, to },
    });
    const last = run(m, a, jump(0, 2));
    expect(() => run(m, last, "confirm")).toThrow(/3 项/);
    expect(() => run(m, last, jump(0, 1))).toThrow(/不能跳/);
    expect(() => run(m, last, jump(2, 1, "local"))).toThrow(/不能跳/);
    expect(() => run(m, last, jump(2, 3))).toThrow(/不能跳/);
    const rewrite = run(
      m,
      last,
      buy(3),
      jump(2, 1),
      enter("local"),
      choose("ridge"),
      choose("river"),
      choose("sand"),
      "confirm",
      jump(1, 0),
      edit("note", "晚帆"),
      jump(0, 2),
      "confirm",
    );
    expect(rewrite.draft.snapshot.values.note).toBe("晚帆");
    expect(rewrite.draft.purchases).toHaveLength(1);
    const copy = source();
    delete copy.def.flows.subflows![0].free;
    const linear = (await compile(copy)).mod;
    expect(() => run(linear, start(linear), enter(), jump(0, 2))).toThrow(
      /不能跳/,
    );
    expect(() => run(linear, start(linear), enter(), "next", "next")).toThrow(
      /3 项/,
    );
  });
  it("defers a branch change until the outer call is confirmed, preserves the die on cancel and redirects to the correct fork on commit", async () => {
    const p = starterProject(templates.branchJourney),
      d = p.def;
    d.manifest.specVersion = "0.2.23";
    d.flows.subflows = [
      { id: "outer", title: "改道", steps: [{ type: "call", bind: "inner" }] },
      {
        id: "inner",
        title: "选择路线",
        steps: [{ type: "choice", bind: "path" }],
      },
    ];
    const high = d.pages.find((page) => page.id === "summit")!;
    high.subflows = ["outer"];
    high.components.push({ type: "choice", bind: "path" });
    const { mod: m, bytes } = await compile(p);
    let a = run(m, start(m), choose("hill", "path"), next);
    a = act(m, a, { action: "roll.page", payload: {} }, () => 1);
    const old = a.draft.rolls;
    expect(old).toHaveLength(1);
    const changing = run(
      m,
      a,
      enter("outer"),
      enter("inner"),
      choose("river", "path"),
    );
    expect(changing.draft.node).toBe("high");
    expect(changing.draft.snapshot.route?.nodes).not.toContain("high");
    const pending = run(m, await restore(m, bytes, changing), "confirm");
    expect(pending.draft.node).toBe("high");
    const back = run(m, pending, "cancel");
    expect(back.draft.node).toBe("high");
    expect(back.draft.snapshot).toEqual(a.draft.snapshot);
    expect(back.draft.rolls).toEqual(old);
    const kept = run(m, pending, "confirm");
    expect(kept.draft.node).toBe("begin");
    expect(kept.draft.path).toEqual(["begin"]);
    const river = run(m, kept, next);
    expect(river.draft.node).toBe("low");
    expect(river.draft.rolls).toEqual(old);
    expect(river.draft.snapshot.values.hillDie).toBeUndefined();
    await restore(m, bytes, river);
  });
  it("guards against cyclic, dangling, ambiguous, overlapping and too deep call graphs", () => {
    function broken(
      change: (
        d: ReturnType<typeof source>["def"],
        a: Subflow,
        b: Subflow,
      ) => void,
      expected: RegExp,
    ) {
      const d = source().def,
        [a, b] = d.flows.subflows!;
      change(d, a, b);
      expect(
        subflowIssues(d)
          .map((i) => i.message)
          .join(" "),
      ).toMatch(expected);
      expect(() => validate(d)).toThrow();
    }
    broken((d, a, b) => (b.steps = [{ type: "call", bind: a.id }]), /循环/);
    broken(
      (d, a, b) => (b.steps = [{ type: "call", bind: "missing" }]),
      /找不到/,
    );
    broken((d, a) => a.steps.push(a.steps[1]), /重复调用/);
    broken((d, a, b) => a.steps.push(b.steps[0]), /重复使用/);
    broken((d, a, b) => d.pages[0].subflows!.push(b.id), /共用/);
    broken((d) => d.pages[0].components.splice(1, 1), /缺少组件/);
    broken(
      (d) => d.pages[0].components.push({ type: "pool", bind: "study" }),
      /重复放置/,
    );
    broken((d, a, b) => {
      for (let i = 0; i < 6; i++) {
        const id = "child" + i;
        d.flows.subflows!.push({ id, title: id, steps: b.steps });
        b.steps = [{ type: "call", bind: id }];
        b = d.flows.subflows!.at(-1)!;
      }
    }, /最多 6 层/);
  });
  it("replays pending and finished cases without saving checkpoints, stops at a changed call and compares shared definitions", async () => {
    const p = source();
    const { mod: m } = await compile(p);
    const trials = [
      midway(m),
      run(
        m,
        training(m),
        "confirm",
        next,
        enter(),
        edit("note", "换名"),
        "cancel",
        next,
      ),
    ];
    const cases = trials.map((t, i) => capture(m, t, "路线" + i));
    const items = unpackCases(packCases(cases, m.lock.id), m.lock.id).map(
      (c, i) => ({ ...c, id: cases[i].id }),
    );
    expect(JSON.stringify(items)).not.toContain('"opened"');
    for (const c of items) {
      const result = await playCase(m, c, new AbortController().signal);
      expect(result.issue).toBe("");
      expect(result.differences).toEqual([]);
    }
    const steps = p.def.flows.subflows![0].steps;
    [steps[0], steps[1]] = [steps[1], steps[0]];
    const { mod: other } = await compile(p);
    expect(JSON.stringify(releaseChanges(m, other))).toContain("子流程步骤");
    const changed = await playCase(
      other,
      items[0],
      new AbortController().signal,
    );
    expect(changed.issue).toMatch(/子流程.*步骤/);
    expect(changed.trial.draft.subflow).toBeUndefined();
    expect(changed.trial.draft.inputs.name).toBe("潮生");
  });
});
