import { describe, it, expect } from "vitest";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import {
  compile,
  packProject,
  unpackProject,
  fromMod,
  checkProject,
} from "../src/studio/project";
import {
  type Mod,
  type Definition,
  type SubflowInstance,
  type Subflow,
} from "../src/contracts";
import { validate } from "../src/loader";
import {
  allSubflows,
  bindSubflow,
  callingPages,
  expandSubflow,
  subflowById,
  subflowIssues,
  visibleCalls,
} from "../src/subflows";
import {
  applyCall,
  callUsers,
  independentFlow,
  planCall,
  removeCall,
  unlinkCall,
  sourceEdits,
  changeTarget,
} from "../src/studio/subflowDesign";
import { projectIndex, relations } from "../src/studio/projectIndex";
import { changeFieldType, removeDefinition } from "../src/studio/components";
import { flowIndex, findNodes } from "../src/studio/flowIndex";
import { releaseChanges } from "../src/ruleChanges";
import { verifyDraft, type Action } from "../src/engine";
import { newTrial, act, type Trial } from "../src/studio/trial";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { callMove, currentCall, type CallPort } from "../src/subflowState";
import { makeExercise, stations } from "../examples/cases/mechanisms";
import { playCase } from "../src/studio/trialCases";
import { strToU8, strFromU8, zipSync, unzipSync } from "fflate";

const model = () => starterProject(templates.instances);
const first = (d: Definition) => d.flows.subflows![0];
const link = (d: Definition) => d.flows.instances![0];
const plan = (d: Definition, instance: SubflowInstance, place?: string) => ({
  flow: bindSubflow(d, instance),
  instance,
  place,
});
const enter = (target: string): Action => ({
  action: "subflow.open",
  payload: { target },
});
const text = (target: string, value: string): Action => ({
  action: "input.set",
  payload: { target, value },
});
const pick = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const pay = (pool: string, target: string, amount: number): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const go: Action = { action: "exit", payload: { port: "confirm" } };
function run(m: Mod, t: Trial, ...steps: (Action | CallPort)[]) {
  for (const s of steps) {
    const action =
      typeof s === "string" ? callMove(currentCall(m, t.draft)!, s) : s;
    t = act(m, t, action, () => {
      throw Error("unexpected die");
    });
    verifyDraft(m, t.draft);
  }
  return t;
}
const dawn = (m: Mod) =>
  run(
    m,
    newTrial(m),
    text("name", "清和"),
    enter("morning"),
    text("dawnNote", "晨雾"),
    "next",
    pick("dawnTask", "scout"),
    "next",
    pay("dawnStudy", "chart", 2),
    "confirm",
  );
const both = (m: Mod) =>
  run(
    m,
    dawn(m),
    enter("evening"),
    text("duskNote", "潮起"),
    "next",
    pick("duskTask", "guide"),
    "next",
    pay("duskStudy", "sail", 3),
    "confirm",
    go,
  );
const nested = (m: Mod) =>
  run(
    m,
    both(m),
    enter("tour"),
    "next",
    enter("evening"),
    text("duskNote", "转向"),
    "next",
    pick("duskTask", "scout"),
    "next",
    pay("duskStudy", "sail", 1),
    pay("duskStudy", "chart", 2),
  );

describe("parameterized subflows", () => {
  it("stores one source, resolves a stable separate entrance, and never serializes generated steps", async () => {
    const p = model();
    const copied = unpackProject(packProject(p));
    expect(copied.def.flows).toEqual(p.def.flows);
    const { mod, bytes } = await compile(copied);
    expect(mod.manifest.specVersion).toBe("0.2.25");
    expect((await fromMod(bytes)).def.flows).toEqual(p.def.flows);
    const raw = JSON.parse(
      strFromU8(unzipSync(bytes)[mod.manifest.files.flows]),
    );
    expect(raw.instances[0]).toEqual(link(p.def));
    expect(raw.instances[0].steps).toBeUndefined();
    expect(allSubflows(mod)).toHaveLength(3);
    expect(subflowById(mod, "evening")).toMatchObject({
      free: true,
      steps: [
        { type: "input", bind: "duskNote" },
        { type: "choice", bind: "duskTask" },
        { type: "pool", bind: "duskStudy" },
      ],
    });
    expect(visibleCalls(mod, mod.pages[0]).map((x) => x?.id ?? x)).toEqual([
      undefined,
      "morning",
      null,
      null,
      "evening",
      null,
      null,
    ]);
    expect(expandSubflow(mod, subflowById(mod, "tour")!).controls).toHaveLength(
      6,
    );
    expect(callingPages(mod, "evening").map((p) => p.id)).toEqual([
      "signup",
      "review",
    ]);
    const old = model();
    old.def.manifest.specVersion = "0.2.24";
    expect(() => validate(old.def)).toThrow("0.2.25");
    expect(checkProject(old.def)).toContain("0.2.25");
    expect(() => packProject(old)).toThrow("0.2.25");
    const zip = unzipSync(packProject(p));
    const file = JSON.parse(strFromU8(zip["project.json"]));
    file.def.manifest.specVersion = "0.2.24";
    zip["project.json"] = strToU8(JSON.stringify(file));
    expect(() => unpackProject(zipSync(zip))).toThrow("0.2.25");
  });
  it("reports mismatches even for an unused entry and refuses missing, duplicate or incompatible bindings", () => {
    const rejected = (
      change: (i: SubflowInstance, d: Definition) => void,
      expected: RegExp,
    ) => {
      const d = model().def;
      change(link(d), d);
      expect(
        subflowIssues(d)
          .map((x) => x.message)
          .join(),
      ).toMatch(expected);
      expect(() => validate(d)).toThrow();
    };
    rejected((i) => (i.template = "evening"), /来源子流程/);
    rejected((i) => (i.id = "morning"), /重复/);
    rejected((i) => i.bindings.push(i.bindings[0]), /同一步骤/);
    rejected((i) => (i.bindings[0].from = "absent"), /不再包含/);
    rejected((i) => (i.bindings[0].to = "duskTask"), /文本字段/);
    rejected((i) => (i.bindings[0].to = "dawnNote"), /移除此项/);
    rejected((i) => (i.bindings[1].to = "duskNote"), /选项列表/);
    rejected((i) => (i.bindings[2].to = "absent"), /找不到点数池/);
    rejected((i) => i.bindings.pop(), /共用|重复使用/);
    rejected((i, d) => {
      d.flows.subflows!.pop();
      delete d.pages[1].subflows;
      d.pages[0].subflows = ["morning"];
      i.bindings[0].to = "absent";
    }, /文本字段/);
  });
  it("keeps individual writing, choices and spending separate, including attempts to address the source directly", async () => {
    const { mod: m } = await compile(model());
    const one = dawn(m);
    const edit = run(m, one, enter("evening"));
    expect(currentCall(m, edit.draft)?.step.bind).toBe("duskNote");
    expect(() => run(m, edit, text("dawnNote", "覆盖"))).toThrow();
    const choice = run(m, edit, text("duskNote", "新月"), "next");
    expect(() => run(m, choice, pick("dawnTask", "guide"))).toThrow();
    const pool = run(m, choice, pick("duskTask", "guide"), "next");
    expect(() => run(m, pool, pay("dawnStudy", "chart", 1))).toThrow();
    const cancelled = run(m, pool, pay("duskStudy", "sail", 3), "cancel");
    expect(cancelled.draft.inputs).toEqual(one.draft.inputs);
    expect(cancelled.draft.snapshot).toEqual(one.draft.snapshot);
    expect(cancelled.draft.allocations).toBeUndefined();
    const whole = run(m, both(m), go);
    expect(whole.draft.snapshot.values).toMatchObject({
      chart: 4,
      sail: 6,
      dawnNote: "晨雾",
      duskNote: "潮起",
    });
    verifyCharacter(m, whole.draft, true);
  });
  it("restores a nested parameterized wait, isolates each cancel checkpoint and validates the actual write set", async () => {
    const { mod: m, bytes } = await compile(model());
    const trial = nested(m),
      d = trial.draft;
    expect(d.subflow!.frames.map((f) => f.flow)).toEqual(["tour", "evening"]);
    expect(trial.steps.at(-1)!.callPath).toEqual([
      "tour:1:call:evening",
      "evening:2:pool:duskStudy",
    ]);
    const restored = unpackCharacter(packCharacter(d, false, bytes));
    await verifyBackup(restored, bytes);
    expect(restored.draft.subflow!.frames[1].ledger).toBeUndefined();
    expect(restored.draft.subflow!.frames[1].inputs).toEqual({
      duskNote: "潮起",
      duskTask: "guide",
    });
    const waiting = { ...trial, draft: restored.draft };
    const prior = both(m).draft;
    const reverted = run(m, waiting, "confirm", "cancel", go).draft;
    const child = run(m, waiting, "cancel", "confirm", go).draft;
    for (const state of [reverted, child]) {
      expect(state.snapshot).toEqual(prior.snapshot);
      expect(state.inputs).toEqual(prior.inputs);
      verifyCharacter(m, state, true);
    }
    const accepted = run(m, waiting, "confirm", "confirm", go).draft;
    expect(accepted.snapshot.values).toMatchObject({
      chart: 7,
      sail: 3,
      dawnNote: "晨雾",
      duskNote: "转向",
    });
    expect(accepted.ledger).toEqual(prior.ledger);
    expect(accepted.allocations).toEqual({ duskStudy: { chart: 2, sail: 1 } });
    const spoof = structuredClone(d);
    spoof.subflow!.frames[1].inputs.dawnNote = "伪造";
    expect(() => verifyDraft(m, spoof)).toThrow("停点");
    const moved = structuredClone(d);
    moved.subflow!.frames[1].flow = "morning";
    expect(() => verifyDraft(m, moved)).toThrow("停点");
  });
  it("propagates source reordering and jump policy to every affected page without moving values by index", async () => {
    const p = model(),
      d = p.def;
    const { mod } = await compile(p);
    const source = structuredClone(first(d));
    source.steps.reverse();
    delete source.free;
    const preview = planCall(d, { flow: source });
    expect(preview.error).toBe("");
    expect(preview.impacts.map((i) => i.title)).toEqual([
      "分站登记",
      "核对手册",
    ]);
    expect(preview.impacts.every((i) => !i.added && !i.released)).toBe(true);
    expect(first(d).free).toBe(true);
    applyCall(d, { flow: source });
    const after = (await compile(p)).mod;
    const effective = subflowById(after, "evening")!;
    expect(effective.free).toBeUndefined();
    expect(effective.steps.map((s) => s.bind)).toEqual([
      "duskStudy",
      "duskTask",
      "duskNote",
    ]);
    expect(releaseChanges(mod, after).some((x) => x.label === "晨湾登记")).toBe(
      true,
    );
    const t = run(after, newTrial(after), enter("evening"));
    expect(() =>
      run(after, t, {
        action: "subflow.jump",
        payload: { flow: "evening", from: 0, to: 2 },
      }),
    ).toThrow();
    const removed = structuredClone(source);
    removed.steps.shift();
    expect(planCall(d, { flow: removed }).error).toContain("不再包含");
  });
  it("can explicitly release and rebind both sets in an atomic source edit on direct and nested pages", async () => {
    const project = model(),
      d = project.def;
    const before = structuredClone(d),
      flow = structuredClone(first(d)),
      input = flow.steps.shift()!;
    const edits = sourceEdits(d, flow, new Map());
    expect(edits).toHaveLength(1);
    expect(edits[0].removed).toEqual([{ type: "input", bind: "duskNote" }]);
    const related = new Map(
      edits.map((c) => [c.entry.id, c.bindings] as const),
    );
    const preview = planCall(d, { flow, related });
    expect(preview.error).toBe("");
    expect(preview.impacts.map((p) => p.released)).toEqual([2, 2]);
    expect(d).toEqual(before);
    applyCall(d, { flow, related });
    expect(link(d).bindings).toHaveLength(2);
    expect(d.pages).toEqual(before.pages);
    await compile(project);
    const shorter = structuredClone(d);
    flow.steps.push(input);
    expect(sourceEdits(d, flow, new Map())[0].added).toEqual([input]);
    expect(() => applyCall(d, { flow, related })).toThrow(/重复使用|共用/);
    expect(d).toEqual(shorter);
    const alongside = changeTarget(link(d).bindings, input, "duskNote");
    const invalid = new Map([["morning", alongside]]);
    expect(() => applyCall(d, { flow, related: invalid })).toThrow(/关联入口/);
    expect(() =>
      applyCall(d, { flow, related: new Map([["evening", []]]) }),
    ).toThrow(/保留/);
    expect(d).toEqual(shorter);
    applyCall(d, { flow, related: new Map([["evening", alongside]]) });
    expect(subflowById(d, "evening")!.steps.map((s) => s.bind)).toEqual([
      "duskTask",
      "duskStudy",
      "duskNote",
    ]);
    expect(d.pages).toEqual(before.pages);
    await compile(project);
  });
  it("supports partial bindings across pages, previews new components and detects collisions before any write", async () => {
    const p = model(),
      d = p.def;
    delete d.flows.instances;
    d.flows.subflows!.pop();
    d.pages[0].subflows = ["morning"];
    delete d.pages[1].subflows;
    d.pages[1].components = [{ type: "summary" }];
    d.manifest.specVersion = "0.2.23";
    const partial = structuredClone(link(model().def));
    partial.bindings = partial.bindings.slice(0, 1);
    const before = structuredClone(d);
    const conflict = plan(d, partial, "signup");
    expect(() => applyCall(d, conflict)).toThrow(/共用/);
    expect(d).toEqual(before);
    const second = plan(d, partial, "review");
    expect(planCall(d, second).impacts).toEqual([
      { title: "核对手册", added: 3, released: 0, folded: [] },
    ]);
    applyCall(d, second);
    expect(d.manifest.specVersion).toBe("0.2.25");
    expect(callingPages(d, "morning").map((page) => page.id)).toEqual([
      "signup",
      "review",
    ]);
    expect(callUsers(d, "morning").instances).toHaveLength(1);
    const { mod: m } = await compile(p);
    const t = run(
      m,
      bothOnMain(m),
      enter("evening"),
      text("duskNote", "另一处"),
      "next",
    );
    expect(t.draft.inputs.dawnNote).toBe("晨雾");
    expect(t.draft.inputs.dawnTask).toBe("scout");
    const finish = run(m, t, pick("dawnTask", "guide"), "next", "confirm", go);
    verifyCharacter(m, finish.draft, true);
    expect(finish.draft.inputs.dawnTask).toBe("guide");
    function bothOnMain(m: Mod) {
      return run(
        m,
        dawn(m),
        text("duskNote", "潮起"),
        pick("duskTask", "guide"),
        pay("duskStudy", "sail", 3),
        go,
      );
    }
  });
  it("can target a related child and nest it without leaking the source checkpoint", async () => {
    const p = model(),
      d = p.def;
    const outer: Subflow = {
      id: "front",
      title: "首站",
      steps: [{ type: "call", bind: "morning" }],
    };
    d.flows.subflows!.push(outer);
    const sub: SubflowInstance = {
      id: "back",
      title: "末站",
      template: "front",
      bindings: [{ type: "call", from: "morning", to: "evening" }],
    };
    const invalid = { ...sub, bindings: [{ ...sub.bindings[0], to: "tour" }] };
    expect(planCall(d, plan(d, invalid)).error).toContain("同一个来源子流程");
    const trial = plan(d, sub, "signup");
    expect(planCall(d, trial).impacts[0].folded).toEqual(["暮港登记"]);
    applyCall(d, trial);
    const { mod: m } = await compile(p);
    expect(m.pages[0].subflows).toEqual(["morning", "back"]);
    expect(independentFlow(d, "evening").error).toContain("末站");
    const edit = run(
      m,
      dawn(m),
      enter("back"),
      enter("evening"),
      text("duskNote", "灯火"),
    );
    const back = run(
      m,
      edit,
      "next",
      pick("duskTask", "guide"),
      "next",
      pay("duskStudy", "sail", 3),
      "confirm",
      "cancel",
    );
    expect(back.draft.inputs.duskNote).toBeUndefined();
    expect(back.draft.inputs.dawnNote).toBe("晨雾");
    expect(back.draft.ledger).toEqual({ chart: 2 });
  });
  it("indexes source, instance and actual field dependencies, then detaches safely without breaking references", async () => {
    const p = model(),
      d = p.def;
    const idx = projectIndex(p),
      instance = idx.items.get("subflow:evening")!;
    expect(relations(idx, instance).reads.map((v) => v.item.key)).toEqual(
      expect.arrayContaining(["subflow:morning", "pool:duskStudy"]),
    );
    expect(
      findNodes(flowIndex(d, []), "暮港登记", "all").map((hit) => hit.entry.id),
    ).toEqual(["step0", "step1"]);
    const initial = structuredClone(d);
    changeFieldType(d, "dawnNote", "choice");
    changeFieldType(d, "duskNote", "choice");
    removeDefinition(d, { type: "pool", bind: "duskStudy" });
    expect(d).toEqual(initial);
    expect(() => removeCall(d, "morning")).toThrow("关联");
    expect(() => removeCall(d, "evening")).toThrow("解除页面");
    const separated = independentFlow(d, "evening");
    expect(separated.error).toBe("");
    d.flows = separated.flows!;
    expect(d.flows.instances).toBeUndefined();
    first(d).steps.reverse();
    expect(subflowById(d, "evening")!.steps[0].bind).toBe("duskNote");
    const { mod: m } = await compile(p);
    expect(
      run(m, newTrial(m), enter("evening")).draft.subflow!.frames[0].flow,
    ).toBe("evening");
  });
  it("keeps a released component inline and removes a link only after its callers are unlinked", () => {
    const d = model().def;
    const replacement = structuredClone(link(d));
    d.model.fields.push({
      id: "alt",
      label: "备用",
      required: false,
      type: "text",
      limit: 80,
    });
    replacement.bindings[0].to = "alt";
    const update = plan(d, replacement);
    expect(
      planCall(d, update).impacts.every(
        (p) => p.added === 1 && p.released === 1,
      ),
    ).toBe(true);
    applyCall(d, update);
    expect(
      d.pages.every((pg) =>
        pg.components.some((c) => c.type === "input" && c.bind === "duskNote"),
      ),
    ).toBe(true);
    unlinkCall(d, "review", "tour");
    removeCall(d, "tour");
    unlinkCall(d, "signup", "evening");
    removeCall(d, "evening");
    expect(d.flows.instances).toBeUndefined();
    expect(first(d).id).toBe("morning");
  });
  it("stops replay at a changed parameter and reports the actual affected entry in the version comparison", async () => {
    const sample = await makeExercise(stations);
    const { mod: original } = await compile(sample.project);
    const d = sample.project.def;
    d.model.fields.push({
      id: "alt",
      label: "备用",
      type: "text",
      limit: 80,
      required: false,
    });
    const replacement = structuredClone(link(d));
    replacement.bindings[0].to = "alt";
    applyCall(d, plan(d, replacement));
    const { mod } = await compile(sample.project);
    const result = await playCase(
      mod,
      sample.items[0],
      new AbortController().signal,
    );
    expect(result.issue).toContain("子流程");
    expect(result.trial.draft.inputs.dawnNote).toBe("灯塔外的浅滩");
    expect(result.trial.draft.inputs.alt).toBeUndefined();
    expect(releaseChanges(original, mod)).toContainEqual(
      expect.objectContaining({
        group: "子流程",
        type: "调整",
        label: "暮港登记",
      }),
    );
  });
});
