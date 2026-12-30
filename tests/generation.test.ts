import { starterProject } from "../src/studio/start";
import templates from "../templates/studio.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8, zipSync, strToU8 } from "fflate";
import { lettersProject, mistMail } from "../examples/cases/mistMail";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { selection, sourceTable } from "../src/data";
import {
  generationIssue,
  generatorColumnUsers,
  generateChoice,
} from "../src/generation";
import {
  create,
  dispatch,
  verifyDraft,
  type Action,
  type Draft,
} from "../src/engine";
import { currentCall, callMove, type CallPort } from "../src/subflowState";
import {
  act,
  newTrial,
  remember,
  replay,
  restartTrial,
  type Trial,
} from "../src/studio/trial";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { packCases, unpackCases } from "../src/studio/caseArchive";
import { capture, playCase } from "../src/studio/trialCases";
import { previewMigration } from "../src/migration";
import { evaluateDice } from "../src/dice";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { preset, projectFields } from "../src/pdfPlan";
import { preparePdf } from "../src/pdf";
import type { Mod } from "../src/contracts";

const open: Action = { action: "subflow.open", payload: { target: "write" } };
const chain: Action = {
  action: "choice.generate",
  payload: { target: "story", onward: true },
};
const pick = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const start = (m: Mod, pending: string) => {
  let t: Trial = { ...newTrial(m), mode: "fixed", pending };
  t = act(m, t, pick("shift", "day"));
  return act(m, t, open);
};
function move(mod: Mod, t: Trial, port: CallPort) {
  return act(mod, t, callMove(currentCall(mod, t.draft)!, port));
}
const all = async () => mistMail();
describe("nested random assistance", () => {
  it("accepts an empty property of a required answer, but never skips a required answer or a required PDF widget", async () => {
    const { mod, manual, stopped, night } = await all();
    const fields = (t: Trial) =>
      projectFields(mod, t.draft, preset(mod)).find(
        (r) => r.field === "beacon",
      )!;
    expect(fields(manual)).toMatchObject({ value: "", missing: false });
    expect(fields(stopped).missing).toBe(true);
    expect(fields(night)).toMatchObject({ value: "回声浮标", missing: false });
    const doc = await PDFDocument.load(mod.template);
    doc.getForm().getTextField("beacon").enableRequired();
    const template = await doc.save();
    const font = new Uint8Array(readFileSync("public/form.ttf"));
    for (const edits of [new Map(), new Map([["beacon", "  "]])]) {
      const report = await preparePdf(
        { ...mod, template },
        manual.draft,
        font,
        { ...preset(mod), edits },
      );
      expect(report.bytes).toBeUndefined();
      expect(report.issues).toContainEqual(
        expect.objectContaining({ field: "beacon", code: "PDF_MAPPING" }),
      );
    }
  });

  it("the same frozen path survives a live budget, an authorized manual edit, and a purchase conflict", async () => {
    const p = starterProject(templates.liveBudget);
    selection(p.def, "role")!.generator = {};
    p.def.manifest.specVersion = "0.2.29";
    const { mod, bytes } = await compile(p);
    let t: Trial = { ...newTrial(mod), mode: "fixed", pending: "1 5 4" };
    const go = (a: Action) => {
      t = act(mod, t, a);
      verifyDraft(mod, t.draft);
    };
    go({ action: "input.set", payload: { target: "name", value: "夕雨" } });
    go({ action: "choice.generate", payload: { target: "role" } });
    expect(t.draft.inputs.role).toBe("observer");
    expect(t.draft.choiceChanges?.[0]?.revision).toBe(
      t.draft.generated![0].revision,
    );
    go({ action: "roll", payload: { target: "inspiration" } });
    go({ action: "exit", payload: { port: "confirm" } });
    expect(t.draft.snapshot.remaining).toBe(44);
    go({
      action: "allocation.set",
      payload: { pool: "training", target: "investigate", amount: 5 },
    });
    go({
      action: "allocation.set",
      payload: { pool: "training", target: "note", amount: 39 },
    });
    go({ action: "exit", payload: { port: "back" } });
    go(pick("role", "scribe"));
    expect(t.draft.generated).toBeUndefined();
    expect(t.draft.snapshot.remaining).toBe(-8);
    const read = unpackCharacter(packCharacter(t.draft, false, bytes));
    await verifyBackup(read, bytes);
    expect(read.draft.choiceChanges?.map((c) => c.rows)).toEqual([
      ["observer"],
      ["scribe"],
    ]);
  });
  it("filters by pre-choice numeric values and leaves the draw paused if ranks are retracted", async () => {
    const p = starterProject(templates.thresholds);
    const field = selection(p.def, "talents")!;
    delete field.maxSelections;
    delete field.minSelections;
    field.generator = {};
    p.def.manifest.specVersion = "0.2.29";
    const { mod, bytes } = await compile(p);
    let t: Trial = { ...newTrial(mod), mode: "fixed", pending: "2 1" };
    const go = (a: Action) => {
      t = act(mod, t, a);
      verifyDraft(mod, t.draft);
    };
    go({ action: "input.set", payload: { target: "name", value: "夕雨" } });
    go({ action: "roll", payload: { target: "check" } });
    go({
      action: "allocation.set",
      payload: { pool: "training", target: "force", amount: 3 },
    });
    go({ action: "exit", payload: { port: "confirm" } });
    go({ action: "choice.generate", payload: { target: "talents" } });
    expect(t.draft.inputs.talents).toBe("lift");
    expect(t.draft.generated?.[0].eligible).toBe("10011");
    expect(t.draft.snapshot.values.force).toBe(14);
    go({ action: "exit", payload: { port: "back" } });
    go({
      action: "allocation.set",
      payload: { pool: "training", target: "force", amount: 2 },
    });
    expect(t.draft.snapshot.values.force).toBe(12);
    const read = unpackCharacter(packCharacter(t.draft, false, bytes));
    await verifyBackup(read, bytes);
    expect(read.draft.generated).toEqual(t.draft.generated);
  });
  it("rolls back nested acceptance on cancelling an outer call, and never overwrites a prior manual or paused choice", async () => {
    const p = lettersProject();
    p.def.flows.subflows!.push({
      id: "outer",
      title: "航程",
      steps: [{ type: "call", bind: "write" }],
    });
    p.def.pages[0].subflows = ["outer"];
    const { mod, bytes } = await compile(p);
    let t: Trial = { ...newTrial(mod), mode: "fixed", pending: "2 2 1 1 2 1" };
    t = act(mod, t, pick("shift", "day"));
    t = act(mod, t, { action: "subflow.open", payload: { target: "outer" } });
    t = act(mod, t, open);
    t = act(mod, t, chain);
    t = act(mod, t, {
      action: "input.set",
      payload: { target: "reply", value: "灯塔" },
    });
    t = move(mod, t, "confirm");
    const read = unpackCharacter(packCharacter(t.draft, false, bytes));
    await verifyBackup(read, bytes);
    t = act(mod, { ...t, draft: read.draft }, open);
    t = act(mod, t, { action: "choice.clear", payload: { target: "story" } });
    t = act(mod, t, chain);
    expect(currentCall(mod, t.draft)?.step.bind).toBe("friend");
    expect(t.draft.inputs.friend).toBe("keeper");
    expect(t.draft.generated?.at(-1)?.field).toBe("story");
    t = move(mod, move(mod, t, "cancel"), "cancel");
    verifyDraft(mod, t.draft);
    expect(t.draft.generated).toBeUndefined();
    expect(t.draft.inputs).toEqual({ shift: "day" });
  });
  it("walks weighted siblings without replacement, retries the nearest parent, and stops at handwriting (FLOW-04)", async () => {
    const { waiting, completed, mod, night, paused, resumed } = await all();
    expect(
      waiting.draft.generated?.map((g) =>
        g.steps.map((e) => [e.table, e.row, e.total, e.ticket]),
      ),
    ).toEqual([
      [
        ["waters", "bay", 5, 1],
        ["beacons", "old", 2, 1],
        ["stories", undefined, 0, undefined],
        ["beacons", "tower", 1, undefined],
        ["stories", "gull", 4, 4],
      ],
      [["people", "keeper", 1, undefined]],
    ]);
    expect(currentCall(mod, waiting.draft)?.step.bind).toBe("reply");
    expect(waiting.draft.inputs.reply).toBeUndefined();
    expect(waiting.pending).toBe("");
    expect(completed.draft.snapshot.values.sight).toBe(5);
    expect(night.draft.generated?.map((g) => g.steps.at(-1)?.row)).toEqual([
      "bell",
      "pilot",
    ]);
    expect(night.draft.snapshot.values.sight).toBe(5);
    expect(paused.draft.inputs.story).toBe("gull");
    expect(paused.draft.snapshot.values.sight).toBe(2);
    expect(resumed.draft.generated).toEqual(completed.draft.generated);
    expect(resumed.draft.snapshot.values.sight).toBe(5);
  });
  it("distinguishes limited retries from a fully empty pool and awards no benefit for either", async () => {
    const { mod, stopped, empty, manual } = await all();
    expect(stopped.draft.generated?.[0]).toMatchObject({
      result: "limit",
      steps: [
        { row: "far", ticket: 5 },
        { table: "beacons", total: 0 },
        { row: "reef", ticket: 3, total: 4 },
        { row: "buoy" },
        { table: "stories", total: 0 },
      ],
    });
    expect(currentCall(mod, stopped.draft)?.step.bind).toBe("story");
    expect(stopped.draft.inputs.story).toBeUndefined();
    expect(empty.draft.generated).toMatchObject([
      {
        field: "friend",
        result: "empty",
        steps: [{ table: "people", total: 0 }],
      },
    ]);
    expect(manual.draft.generated).toBeUndefined();
    for (const trial of [stopped, empty, manual])
      expect(trial.draft.snapshot.values.sight).toBe(2);
    expect(manual.draft.node).toBe("finish");
  });
  it("rolls back the entire batch on missing or invalid fixed positions; deterministic steps consume nothing", async () => {
    const { mod, waiting } = await all();
    for (const pending of ["", "1", "1 1", "1 1 5", "6", "0 1"]) {
      const t = start(mod, pending),
        copy = structuredClone(t);
      expect(() => act(mod, t, chain)).toThrow(/位置/);
      expect(t).toEqual(copy);
    }
    const t = act(mod, start(mod, "1 1 4 7"), chain);
    expect(t.pending).toBe("7");
    expect(t.steps.at(-1)?.draws).toEqual([
      { sides: 5, face: 1 },
      { sides: 2, face: 1 },
      { sides: 4, face: 4 },
    ]);
    expect(restartTrial(mod, waiting).pending).toBe("1 1 4");
    expect(() =>
      act(mod, move(mod, t, "back"), {
        action: "choice.generate",
        payload: { target: "friend" },
      }),
    ).toThrow("已有选择");
  });
  it("uses one idempotent receipt, refuses off-step and unsupported targets, and restores the prior path on cancel", async () => {
    const { mod, waiting, completed } = await all();
    const before = start(mod, "").draft;
    const request = {
      ...chain,
      actionId: "once",
      expectedRevision: before.revision,
      draftId: before.draftId,
    };
    const faces = [1, 1, 4];
    const first = dispatch(mod, before, request, () => faces.shift()!);
    const again = dispatch(mod, first.draft, request, () => {
      throw Error("unexpected");
    });
    expect(again.draft).toBe(first.draft);
    expect(again.result).toEqual(first.result);
    expect(() => act(mod, newTrial(mod), chain)).toThrow();
    expect(() =>
      act(mod, newTrial(mod), {
        action: "choice.generate",
        payload: { target: "shift" },
      }),
    ).toThrow("手动选择");
    expect(() => act(mod, waiting, chain)).toThrow();
    const clear = move(mod, waiting, "cancel");
    expect(clear.draft.generated).toBeUndefined();
    const reopened = act(
      mod,
      {
        ...completed,
        draft: { ...completed.draft, node: "step0", path: ["step0"] },
      },
      open,
    );
    const changed = act(mod, reopened, pick("story", "song"));
    expect(changed.draft.generated?.map((g) => g.field)).toEqual(["friend"]);
    const read = unpackCharacter(packCharacter(changed.draft, false));
    verifyDraft(mod, read.draft);
    const back = move(mod, { ...changed, draft: read.draft }, "cancel");
    expect(back.draft.generated).toEqual(completed.draft.generated);
    expect(back.draft.inputs.story).toBe("gull");
  });
  it("requires 0.2.29, valid parent links, acyclic tables, integer weights and single choices", async () => {
    const p = lettersProject(),
      d = p.def,
      f = selection(d, "story")!;
    expect(d.manifest.specVersion).toBe("0.2.29");
    d.manifest.specVersion = "0.2.28";
    expect(() => unpackProject(packProject(p))).toThrow("0.2.29");
    await expect(compile(p)).rejects.toThrow();
    d.manifest.specVersion = "0.2.29";
    expect(generatorColumnUsers(d, "beacons", "water")).toEqual([f.label]);
    expect(generatorColumnUsers(d, "waters", "weight")).toEqual([f.label]);
    expect(generatorColumnUsers(d, "beacons", "open")).toEqual([f.label]);
    const original = structuredClone(f);
    f.maxSelections = 2;
    expect(generationIssue(d, f)?.message).toContain("单选");
    delete f.maxSelections;
    f.generator!.parents![0].table = "waters";
    expect(generationIssue(d, f)?.message).toContain("关联列");
    await expect(compile(p)).rejects.toThrow();
    Object.assign(f, original);
    const waters = d.tables.collections!.find((t) => t.id === "waters")!;
    waters.columns.push({
      id: "via",
      label: "来信",
      type: "reference",
      table: "stories",
    });
    f.generator!.parents!.push({ table: "stories", via: "via" });
    expect(generationIssue(d, f)?.message).toContain("循环");
    f.generator!.parents!.pop();
    waters.rows[0].values!.weight = -1;
    expect(generationIssue(d, f)).toMatchObject({
      table: "waters",
      row: "bay",
    });
    await expect(compile(p)).rejects.toThrow();
  });
  it("rejects fabricated paths, totals, tickets, decisions, revisions and conflicting saved checkpoints", async () => {
    const { mod, completed, waiting, bytes } = await all();
    const check = (change: (d: Draft) => void) => {
      const d = structuredClone(completed.draft);
      change(d);
      expect(() => verifyDraft(mod, d)).toThrow();
    };
    check((d) => (d.generated![0].steps[0].ticket = 5));
    check((d) => (d.generated![0].steps[1].total = 7));
    check((d) => (d.generated![0].steps[2].table = "waters"));
    check((d) => (d.generated![0].steps[3].ticket = 1));
    check((d) => (d.generated![0].steps.at(-1)!.row = "song"));
    check((d) => d.generated![0].steps.splice(2, 1));
    check((d) => (d.generated![0].result = "empty"));
    check((d) => (d.generated![1].eligible = ""));
    check((d) => (d.generated![1].revision = d.generated![0].revision));
    check((d) =>
      d.generated!.push({ ...d.generated![0], revision: d.revision }),
    );
    const zip = unzipSync(packCharacter(waiting.draft, false, bytes));
    const manifest = JSON.parse(strFromU8(zip["manifest.json"]));
    expect(manifest.specVersion).toBe("0.8.0");
    zip["manifest.json"] = strToU8(
      JSON.stringify({ ...manifest, specVersion: "0.3.0" }),
    );
    expect(() => unpackCharacter(zipSync(zip))).toThrow("版本");
    const read = unpackCharacter(packCharacter(waiting.draft, false, bytes));
    await verifyBackup(read, bytes);
    expect(read.draft.generated).toEqual(waiting.draft.generated);
    read.draft.subflow!.frames[0].generated = [waiting.draft.generated![0]];
    expect(() => verifyDraft(mod, read.draft)).toThrow();
  });
  it("replays all eight independent routes and detects equal-weight remaps even when no second random value is needed", async () => {
    const { project, mod, examples, night, completed } = await all();
    const pack = packCases(
      examples.map(([name, t]) => capture(mod, t, name)),
      mod.lock.id,
    );
    const cases = unpackCases(pack, mod.lock.id);
    expect(cases).toHaveLength(8);
    for (const c of cases) {
      const result = await playCase(
        mod,
        { ...c, id: crypto.randomUUID() },
        new AbortController().signal,
      );
      expect(result.issue).toBe("");
      expect(result.differences).toEqual([]);
    }
    const p = structuredClone(project);
    p.def.manifest.version = "1.1.0";
    sourceTable(p.def, "story")!.rows[0].name = "海上的短歌";
    const renamed = (await compile(p)).mod;
    expect(previewMigration(mod, completed.draft, renamed).status).not.toBe(
      "blocked",
    );
    const beacons = p.def.tables.collections!.find((t) => t.id === "beacons")!;
    const buoy = beacons.rows[2];
    buoy.id = "replacement";
    sourceTable(p.def, "story")!.rows[2].values!.beacon = buoy.id;
    const changed = (await compile(p)).mod;
    expect(replay(changed, remember(mod, night)).issue).toContain("路径");
    expect(
      previewMigration(mod, completed.draft, changed).issues.join(""),
    ).toContain("随机表");
  });
  it("accepts empty filtered pools with a manual fallback and bounds every retry on maximum tickets", async () => {
    const p = lettersProject(),
      f = selection(p.def, "story")!;
    f.generator!.retries = 5;
    for (const row of sourceTable(p.def, "story")!.rows) row.values!.weight = 0;
    const { mod } = await compile(p);
    const s = create(mod, "test");
    let calls = 0;
    generateChoice(mod, s, selection(mod, "story")!, (sides) => {
      calls++;
      return sides;
    });
    expect(s.generated![0].result).toBe("empty");
    expect(calls).toBe(3);
    expect(s.inputs.story).toBeUndefined();
    let dice = 0;
    expect(() =>
      evaluateDice("2+1d6!", (sides) => {
        dice++;
        return sides;
      }),
    ).toThrow(/爆骰.*第 3 位/);
    expect(dice).toBe(33);
  });
});
