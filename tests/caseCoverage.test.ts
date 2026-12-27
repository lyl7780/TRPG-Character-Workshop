import { describe, it, expect } from "vitest";
import { strFromU8 } from "fflate";
import templates from "../templates/studio.json";
import { exercises, makeExercise } from "../examples/cases/mechanisms";
import { create, dispatch, type FlowHop, type Action } from "../src/engine";
import type { Mod } from "../src/contracts";
import { starterProject } from "../src/studio/start";
import { addNode, compile, connect } from "../src/studio/project";
import {
  act,
  newTrial,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import {
  capture,
  caseReport,
  playCase,
  playSuite,
  verdict,
  type Verdict,
  type TrialCase,
} from "../src/studio/trialCases";
import {
  canvasReview,
  caseCoverage,
  type Coverage,
} from "../src/studio/caseCoverage";
import { packCases, unpackCases } from "../src/studio/caseArchive";

const route = () => starterProject(templates.branchJourney);
const go = (mod: Mod, trial: Trial, ...steps: Action[]) =>
  steps.reduce(
    (t, step) =>
      act(mod, t, step, () => {
        throw Error("unexpected roll");
      }),
    trial,
  );
const leave = (port: string): Action => ({ action: "exit", payload: { port } });
const next = leave("confirm"),
  back = leave("back");
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "试填隐私文本" },
};
const river: Action = {
  action: "choice.set",
  payload: { target: "path", value: "river" },
};
const channel: Action = {
  action: "input.set",
  payload: { target: "channel", value: "溪渡" },
};
const roll: Action = { action: "roll.page", payload: {} };
const pay: Action = {
  action: "allocation.set",
  payload: { pool: "riverPool", target: "rowBoat", amount: 2 },
};
const start = (m: Mod) => ({
  ...newTrial(m),
  mode: "fixed" as const,
  pending: "6 9 9 9",
});
const onWater = (m: Mod) =>
  go(m, start(m), name, river, next, channel, roll, next);
const signal = () => new AbortController().signal;
async function suite(m: Mod, items: TrialCase[]) {
  const results = new Map<string, Verdict>();
  await playSuite(m, items, signal(), (c, result) => results.set(c.id, result));
  return { results, report: caseCoverage(m, items, results) };
}
const node = (report: Coverage, id: string) =>
  report.byNode.find((n) => n.id === id)!;
const port = (report: Coverage, id: string, key: string) =>
  node(report, id).exits.find((e) => e.port === key)!;

describe("Actual flow coverage for saved cases", () => {
  it("counts only replayed cases, excludes predicted nodes and optional editor-only return handles", async () => {
    const { mod } = await compile(route());
    const input = go(mod, start(mod), name, river);
    expect(input.draft.snapshot.route?.nodes).toContain("finish");
    const first = capture(mod, input, "部分进度"),
      unrun = capture(mod, onWater(mod), "没有复测");
    const items = [unrun, first];
    expect(caseCoverage(mod, items, new Map()).nodes).toEqual({
      hit: 0,
      total: 6,
    });
    const verdicts = new Map([
      [first.id, verdict(await playCase(mod, first, signal()))],
    ]);
    const report = caseCoverage(mod, items, verdicts);
    expect(report).toMatchObject({
      tested: 1,
      interrupted: 0,
      nodes: { hit: 1, total: 6 },
      exits: { hit: 0, total: 9 },
      decisions: { hit: 0, total: 2 },
    });
    expect(node(report, "begin").cases).toEqual([2]);
    expect(node(report, "begin").exits.map((e) => e.port)).toEqual(["confirm"]);
    expect(node(report, "finish").cases).toEqual([]);
    expect(canvasReview(report, 2).nodes.get("begin")).toEqual({
      count: 1,
      missing: ["confirm"],
    });
  });
  it("counts each branch outcome once per case, including earlier routes that were left", async () => {
    const example = await makeExercise(exercises[0]);
    const { mod } = await compile(example.project);
    const { report } = await suite(mod, example.items);
    expect(report.nodes).toEqual({ hit: 6, total: 6 });
    expect(report.decisions).toEqual({ hit: 2, total: 2 });
    expect(node(report, "begin").cases).toEqual([1, 2, 3]);
    expect(node(report, "fork").cases).toEqual([1, 2, 3]);
    expect(port(report, "fork", "yes").cases).toEqual([1, 3]);
    expect(port(report, "fork", "no").cases).toEqual([2, 3]);
    expect(port(report, "low", "back").cases).toEqual([3]);
    expect(port(report, "high", "back").cases).toEqual([]);
    expect(node(report, "finish").cases).toEqual([1, 2, 3]);
    const revised = (await compile(example.revised)).mod;
    const after = (await suite(revised, example.items)).report;
    expect(after.interrupted).toBe(2);
    expect(port(after, "high", "confirm").cases).toEqual([]);
    expect(node(after, "finish").cases).toEqual([2]);
  });
  it("records the actual return arm, repeated passes and dynamic correction jumps without inventing coverage", async () => {
    const { mod } = await compile(route());
    const viaBack = go(mod, onWater(mod), back, pay, next, back, next, next);
    const correction = go(
      mod,
      onWater(mod),
      { action: "check.return", payload: { target: "low" } },
      pay,
      next,
      next,
    );
    const items = [
      capture(mod, viaBack, "多次返回"),
      capture(mod, correction, "修正"),
    ];
    const { report } = await suite(mod, items);
    expect(port(report, "join", "back")).toEqual({
      port: "back",
      target: "high",
      cases: [1],
      redirected: [{ target: "low", cases: [1] }],
    });
    expect(node(report, "high").cases).toEqual([]);
    expect(port(report, "low", "confirm").cases).toEqual([1, 2]);
    expect(report.decisions).toEqual({ hit: 1, total: 2 });
  });
  it("observes automatic validation, failure, repeat and repair even if the player returns to an earlier page", async () => {
    const p = route();
    addNode(p, "validate", "check");
    addNode(p, "repair", "patch");
    for (const [from, via, to] of [
      ["join", "confirm", "check"],
      ["check", "pass", "finish"],
      ["check", "fail", "patch"],
      ["patch", "done", "check"],
      ["patch", "cancel", "low"],
    ])
      connect(p.def, from, via, to);
    const { mod } = await compile(p);
    const failed = go(mod, onWater(mod), next);
    expect(failed.draft.node).toBe("patch");
    const repaired = go(
      mod,
      failed,
      leave("done"),
      leave("cancel"),
      pay,
      next,
      next,
    );
    expect(repaired.draft.node).toBe("finish");
    const { report } = await suite(mod, [
      capture(mod, failed, "不通过"),
      capture(mod, repaired, "复查"),
    ]);
    expect(port(report, "check", "fail").cases).toEqual([1, 2]);
    expect(port(report, "check", "pass").cases).toEqual([2]);
    expect(port(report, "patch", "done").cases).toEqual([2]);
    expect(port(report, "patch", "cancel").cases).toEqual([2]);
    expect(report.decisions).toEqual({ hit: 3, total: 4 });
  });
  it("discards speculative transitions when a changed branch invalidates replay after the engine accepted the move", async () => {
    const p = route();
    const original = (await compile(p)).mod;
    const item = capture(original, onWater(original), "修改分支判断");
    const fork = p.def.flows.nodes.find((n) => n.type === "branch")!;
    if (fork.when?.type !== "option") throw Error();
    fork.when.expected = false;
    const { mod } = await compile(p);
    const { results, report } = await suite(mod, [item]);
    expect(results.get(item.id)?.issue).toContain("流程出口");
    expect(report).toMatchObject({
      interrupted: 1,
      nodes: { hit: 1 },
      exits: { hit: 0 },
      decisions: { hit: 0 },
    });
    expect(node(report, "high").cases).toEqual([]);
    expect(node(report, "low").cases).toEqual([]);
  });
  it("does not record failed or duplicate requests and never persists a replay trace in a draft, case file or expected steps", async () => {
    const { mod } = await compile(route());
    const draft = create(mod, "test");
    const hops: FlowHop[] = [];
    const request = {
      ...next,
      draftId: "test",
      actionId: "empty",
      expectedRevision: 0,
    };
    expect(() => dispatch(mod, draft, request, () => 1, false, hops)).toThrow();
    expect(hops).toEqual([]);
    const ready = go(mod, start(mod), name, river).draft;
    const move = {
      ...next,
      draftId: ready.draftId,
      actionId: "move",
      expectedRevision: ready.revision,
    };
    const result = dispatch(mod, ready, move, () => 1, false, hops);
    dispatch(mod, result.draft, move, () => 1, false, hops);
    expect(hops).toEqual([
      { node: "begin", port: "confirm", target: "fork" },
      { node: "fork", port: "no", target: "low" },
    ]);
    const trial = onWater(mod);
    const item = capture(mod, replay(mod, remember(mod, trial)).trial, "水路");
    const copy = unpackCases(packCases([item], mod.lock.id), mod.lock.id);
    expect(JSON.stringify([copy, result.draft])).not.toMatch(
      /"trace"|"visited"|"redirected"/,
    );
    const { results, report } = await suite(mod, [item]);
    const json = strFromU8(caseReport(mod, [item], results));
    expect(JSON.parse(json).coverage).toEqual(report);
    expect(json).not.toMatch(/试填隐私文本|溪渡|pending|recording|input\.set/);
    expect(json).not.toContain(item.id);
  });
});
