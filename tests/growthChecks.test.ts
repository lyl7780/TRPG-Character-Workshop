import { beforeAll, describe, expect, it } from "vitest";
import { strFromU8, unzipSync, strToU8, zipSync } from "fflate";
import { checkExamples } from "../examples/cases/checks";
import { starterProject, starters } from "../src/studio/start";
import {
  compile,
  checkProject,
  packProject,
  unpackProject,
  fromMod,
} from "../src/studio/project";
import {
  verifyBackup,
  packCharacter,
  unpackCharacter,
  verifyCharacter,
} from "../src/backup";
import {
  beginGrowth,
  growthBill,
  verifyGrowth,
  growthProblem,
} from "../src/growth";
import {
  checkThreshold,
  checkPasses,
  runCheck,
  verifyCheck,
  verifyReserved,
  resumeChecks,
  reservedAfterRestore,
  checkProblem,
} from "../src/growthChecks";
import {
  dispatch,
  previewGrowth,
  type Draft,
  type Action,
} from "../src/engine";
import { previewMigration } from "../src/migration";
import { loadMod, validate } from "../src/loader";
import { newTrial, act } from "../src/studio/trial";
import { packBundle } from "../src/layerArchive";
import { layerKit } from "../examples/cases/layers";
import {
  checkSave,
  type GrowthAttempt,
  type GrowthCheck,
} from "../src/contracts";

let ex: Awaited<ReturnType<typeof checkExamples>>;
beforeAll(async () => {
  ex = await checkExamples();
});
const commit: Action = { action: "growth.commit", payload: {} };
const decline = (target: string, value = true): Action => ({
  action: "growth.decline",
  payload: { target, decline: value },
});
const grant = (target: string, amount: number): Action => ({
  action: "growth.set",
  payload: { target, amount },
});
const dice: GrowthCheck = { expression: "1d100", compare: "gt", gain: "1d6" };
const version = (data: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(data)["manifest.json"])).specVersion;
const checks = (d: Draft) => d.growthDraft!.checks!;
const id = (d: Draft, a: Action) => ({
  ...a,
  draftId: d.draftId,
  actionId: "same",
  expectedRevision: d.revision,
});
const never = (): never => {
  throw Error("unexpected die");
};

describe("MOD growth checks", () => {
  it("keeps the direct starter on .24, creates a separate reusable .27 starter, preserves a round trip and rejects undeclared checks", async () => {
    const entry = starters.find((s) => s.name === "成长检定与奖励")!;
    const p = starterProject(entry);
    expect(p.def.manifest.specVersion).toBe("0.2.27");
    expect(checkProject(p.def)).toBe("");
    expect(starterProject(entry).def.manifest.id).not.toEqual(
      p.def.manifest.id,
    );
    const m = await compile(unpackProject(packProject(p)));
    expect((await fromMod(m.bytes)).def.rules.growth).toEqual(
      p.def.rules.growth,
    );
    expect(
      (await compile(unpackProject(packProject(ex.project)))).mod.lock,
    ).toEqual(ex.mod.lock);
    p.def.manifest.specVersion = "0.2.26";
    expect(() => validate(p.def)).toThrow("0.2.27");
    expect(() => unpackProject(packProject(p))).toThrow("0.2.27");
    expect(ex.source.mod.manifest.specVersion).toBe("0.2.24");
  });
  it("archives an extended ruleset with the original selection and uses its final score as the check threshold", async () => {
    const kit = await layerKit();
    const p = structuredClone(kit.project);
    p.def.manifest.specVersion = "0.2.27";
    p.def.rules.growth = {
      label: "见闻",
      budget: 0,
      targets: [
        {
          record: "chart",
          cost: 0,
          check: { expression: "1d20", compare: "gt", gain: 1 },
        },
      ],
    };
    const base = await compile(p);
    const bytes = await packBundle(base.mod, base.bytes, kit.layers, [
      kit.decision,
    ]);
    const mod = await loadMod(bytes);
    let trial = act(
      mod,
      newTrial(mod),
      { action: "input.set", payload: { target: "name", value: "青屿" } },
      () => 1,
    );
    for (const action of kit.routes[1].actions)
      trial = act(mod, trial, action, () => 1);
    verifyCharacter(mod, trial.draft, true);
    expect(trial.draft.snapshot.values.chart).toBe(8);
    expect(version(packCharacter(trial.draft, true, bytes))).toBe("0.5.0");
    const initial = beginGrowth(mod, trial.draft);
    const checked = dispatch(
      mod,
      initial,
      id(initial, ex.run("chart")),
      () => 9,
      true,
    ).draft;
    const result = previewGrowth(mod, checked).draft;
    expect(result.snapshot.values.chart).toBe(9);
    expect(checks(checked)[0].threshold).toBe(8);
    const full = packCharacter(result, true, bytes);
    expect(version(full)).toBe("0.6.0");
    const original = await verifyBackup(unpackCharacter(full), bytes);
    expect(original.lock.recipe).toEqual(mod.lock.recipe);
    expect(original.lock.recipe!.resolutions).toContainEqual(kit.decision);
  });
  it("only allows free checks with zero budget and never admits a zero cost manual purchase", async () => {
    const p = structuredClone(ex.project);
    const plan = p.def.rules.growth!;
    plan.budget = 0;
    expect(growthProblem(p.def)).toContain("可用点数");
    plan.targets = [plan.targets[1]];
    expect(growthProblem(p.def)).toBe("");
    const { mod } = await compile(p);
    const initial = beginGrowth(mod, { ...ex.role, lock: mod.lock });
    const d = dispatch(
      mod,
      initial,
      id(initial, ex.run("investigate")),
      () => 8,
      true,
    ).draft;
    expect(growthBill(mod, d)).toMatchObject({ remaining: 0, spent: 0 });
    expect(previewGrowth(mod, d).draft.snapshot.values.investigate).toEqual(6);
    delete plan.targets[0].check;
    plan.budget = 2;
    expect(growthProblem(p.def)).toContain("正整数");
  });
  it("limits dice ranges and rejects non-dice tests, explosions, negative outcomes and incompatible thresholds", () => {
    for (const expression of [
      "",
      "100",
      "1d6!",
      "2d6-3",
      "2d1000*6",
      "1d6*0",
      "d1001",
      "100d100*2",
      "1d6+9007199254740999",
    ])
      expect(checkProblem({ ...dice, expression })).toContain("检定骰");
    for (const gain of [0, 0.5, 10001, "1d0", "d3!", "d6-9", ""])
      expect(checkProblem({ ...dice, gain })).toContain("通过后");
    expect(checkProblem({ ...dice, threshold: 5, bound: 7 })).toContain("固定");
    expect(checkProblem({ ...dice, bound: 3.5 })).toContain("整数");
    expect(
      checkProblem({ ...dice, expression: "2d20kh1", gain: "2d6+1" }),
    ).toBe("");
    const t = {
      record: "try",
      cost: 0,
      check: { ...dice, expression: "2d20kh1", gain: "2d6+1" },
    };
    const faces = [4, 17, 2, 6];
    const roll = runCheck(t, 1, 12, () => faces.shift()!);
    expect(roll.test).toEqual({ faces: [4, 17], total: 17 });
    expect(roll.reward).toEqual({ faces: [2, 6], total: 9 });
    verifyCheck(t, roll, 1);
  });
  it("handles all four comparisons, fixed and capped/floored dynamic thresholds exactly at equality", () => {
    for (const compare of ["gt", "gte", "lt", "lte"] as const) {
      const high = compare === "gt" || compare === "gte";
      expect(checkPasses(compare, 7, 7)).toBe(compare.endsWith("e"));
      expect(checkPasses(compare, 8, 7)).toBe(high);
      expect(checkPasses(compare, 6, 7)).toBe(!high);
      expect(checkThreshold({ ...dice, compare, threshold: 5 }, 23)).toBe(5);
      expect(checkThreshold({ ...dice, compare }, 23)).toBe(23);
      expect(checkThreshold({ ...dice, compare, bound: 7 }, 9)).toBe(
        high ? 7 : 9,
      );
      expect(checkThreshold({ ...dice, compare, bound: 7 }, 4)).toBe(
        high ? 4 : 7,
      );
    }
  });
  it("fixes thresholds at the formal version, clips the reward, coexists with manual purchases and reprojects funding", () => {
    const { mod, role, start, pending, complete, step, run } = ex;
    expect(checks(start)[0]).toMatchObject({
      round: 1,
      price: 1,
      before: 9,
      threshold: 9,
      limit: 4,
      test: { faces: [76], total: 76 },
      reward: { faces: [6], total: 6 },
    });
    expect(checks(pending)[1]).toMatchObject({
      price: 0,
      threshold: 8,
      reward: { faces: [], total: 2 },
    });
    expect(growthBill(mod, pending)).toMatchObject({
      spent: 2,
      remaining: 0,
      entries: [
        { record: "note", paid: 1, amount: 1 },
        { record: "insight", amount: 4, paid: 1 },
        { record: "investigate", amount: 2, paid: 0 },
      ],
    });
    expect(complete.snapshot.values).toMatchObject({
      investigate: 6,
      note: 36,
      insight: 13,
    });
    expect(complete.snapshot.remaining).toBe(16);
    expect(complete.purchases).toEqual(role.purchases);
    expect(complete.rolls).toEqual(role.rolls);
    expect(() => step(beginGrowth(mod, complete), run("insight"))).toThrow(
      "上限",
    );
    const small = step(ex.initial, run("insight"), [80, 1]);
    const later = step(
      beginGrowth(mod, step(small, commit)),
      run("insight"),
      [11, 6],
    );
    expect(checks(later)[0]).toMatchObject({
      before: 10,
      threshold: 10,
      round: 2,
    });
    expect(growthBill(mod, later).entries[0].amount).toBe(3);
    verifyCharacter(mod, step(later, commit), true);
  });
  it("settles an all-failed round, charging only the attempt, with no reward die and no fake change", () => {
    const { mod, role, failed, step } = ex;
    for (const c of checks(failed)) expect(c.reward).toBeUndefined();
    expect(growthBill(mod, failed)).toMatchObject({ remaining: 1, spent: 1 });
    expect(() => step(failed, decline("insight"))).toThrow("可调整");
    const after = step(failed, commit);
    expect(after.advances![0].entries.map((e) => e.amount)).toEqual([0, 0]);
    expect(after.snapshot.values).toEqual(role.snapshot.values);
    verifyCharacter(mod, after, true);
  });
  it("never rerolls on retries or title changes, and rejects overdrafts and unsupported direct actions before consuming dice", () => {
    const { initial, step, run, mod } = ex;
    const payload = id(initial, run("insight"));
    const one = dispatch(mod, initial, payload, () => 1, true).draft;
    expect(dispatch(mod, one, payload, never, true).draft).toBe(one);
    expect(() =>
      dispatch(mod, one, id(initial, run("note")), never, true),
    ).toThrow("ACTION_CONFLICT");
    const rename = step(one, {
      action: "growth.session",
      payload: { value: "新名字" },
    });
    expect(() => step(rename, run("insight"))).toThrow("检定过");
    expect(() => step(initial, run("note"))).toThrow("不使用");
    for (const x of [0, 1])
      expect(() => step(initial, grant("insight", x))).toThrow("不能直接");
    const full = step(initial, grant("note", 2));
    expect(() => step(full, run("insight"))).toThrow("点数不足");
    expect(checks(step(full, run("investigate"), [8]))).toHaveLength(1);
    expect(() => step(initial, run("insight"), [76, 7])).toThrow("ROLL_RANGE");
    expect(initial.growthDraft?.checks).toBeUndefined();
  });
  it("allows a player to forego and restore a reward without returning the cost or rolling again", () => {
    const { start, mod, role, step, run } = ex;
    const skipped = step(start, decline("insight"));
    expect(growthBill(mod, skipped)).toMatchObject({
      remaining: 1,
      spent: 1,
      entries: [{ amount: 0, declined: true }],
    });
    expect(() => step(skipped, run("insight"))).toThrow("检定过");
    expect(() => step(skipped, grant("note", 2))).toThrow("不足");
    expect(previewGrowth(mod, skipped).draft.snapshot.values.insight).toBe(9);
    const after = step(skipped, commit);
    verifyCharacter(mod, after, true);
    expect(after.snapshot.values).toEqual(role.snapshot.values);
    const back = step(skipped, decline("insight", false));
    expect(checks(back)).toEqual(checks(start));
    expect(step(back, commit).snapshot.values.insight).toBe(13);
  });
  it("locks decisions while supplementing a derived mandatory pool and retains checks on reset", async () => {
    const p = structuredClone(ex.project);
    p.def.rules.validation.spendAll = true;
    const { mod } = await compile(p);
    const begin = beginGrowth(mod, { ...ex.role, lock: mod.lock });
    const act = (d: Draft, a: Action, faces: number[] = []) =>
      dispatch(
        mod,
        d,
        { ...id(d, a), actionId: "pay" + d.revision },
        () => faces.shift()!,
        true,
      ).draft;
    const start = act(begin, ex.run("insight"), [45, 1]);
    expect(() => act(start, commit)).toThrow("4 点");
    const paid = act(start, {
      action: "growth.allocate",
      payload: { pool: "training", target: "note", amount: 38 },
    });
    expect(() => act(paid, decline("insight"))).toThrow("撤回");
    expect(() => act(paid, ex.run("investigate"))).toThrow("撤回");
    const reset = act(paid, { action: "growth.reset", payload: {} });
    expect(checks(reset)).toEqual(checks(start));
    expect(act(act(reset, decline("insight")), commit).snapshot.remaining).toBe(
      0,
    );
    const done = act(paid, commit);
    expect(done.purchases?.at(-1)?.budgetAtPurchase).toBe(40);
    verifyCharacter(mod, done, true);
  });
  it("replays each die and checks revision, reward, fee and declaration when loading an archive", () => {
    const changes: ((a: GrowthAttempt) => void)[] = [
      (a) => a.price++,
      (a) => (a.rule.expression = "1d99"),
      (a) => (a.rule.gain = "1d8"),
      (a) => (a.rule.compare = "gte"),
      (a) => a.before++,
      (a) => a.threshold++,
      (a) => a.round++,
      (a) => a.test.faces.push(2),
      (a) => (a.test.faces[0] = 101),
      (a) => a.test.total++,
      (a) => delete a.reward,
      (a) => a.reward!.faces.pop(),
      (a) => a.reward!.total--,
    ];
    for (const edit of changes) {
      const d = structuredClone(ex.pending);
      edit(checks(d)[0]);
      expect(() => verifyCharacter(ex.mod, d, false)).toThrow();
    }
    const missing = structuredClone(ex.pending);
    checks(missing).push(checks(ex.pending)[0]);
    expect(() => verifyGrowth(ex.mod, missing)).toThrow("重复");
    const mixed = structuredClone(ex.pending);
    mixed.growthDraft!.amounts.insight = 1;
    expect(() => verifyGrowth(ex.mod, mixed)).toThrow("不能直接");
    const done = structuredClone(ex.complete);
    done.advances![0].entries[1].amount = 5;
    expect(() => verifyGrowth(ex.mod, done)).toThrow("实际提升");
    const bad = structuredClone(ex.complete);
    bad.advances![0].entries[1].paid = 0;
    expect(() => verifyGrowth(ex.mod, bad)).toThrow("费用");
    const wrong = structuredClone(ex.pending);
    wrong.growthDraft!.declined = ["note"];
    expect(() => verifyGrowth(ex.mod, wrong)).toThrow("找不到");
    const other = structuredClone(ex.pending);
    other.growthDraft!.declined = ["insight", "insight"];
    expect(() => verifyGrowth(ex.mod, other)).toThrow("重复");
    const negative = structuredClone(ex.complete);
    negative.advances![0].entries[0].amount = 0;
    expect(checkSave(negative)).toBe(false);
  });

  it("holds the results on cancellation, restores several future rounds and cannot bypass a check by switching history branches", () => {
    const { mod, role, step, run, pending, complete } = ex;
    const first = checks(pending);
    verifyReserved(mod, role, first);
    const active = beginGrowth(mod, role, resumeChecks(role, first).checks);
    expect(checks(active)).toEqual(first);
    expect(() => step(active, run("insight"))).toThrow("检定过");
    expect(() => verifyReserved(mod, role, [...first, first[0]])).toThrow(
      "重复",
    );
    expect(() => verifyReserved(mod, active, first)).toThrow("草稿");
    expect(() => verifyReserved(mod, complete, first)).toThrow("重复");
    const late = step(
      step(beginGrowth(mod, complete), run("investigate"), [14]),
      commit,
    );
    const held = reservedAfterRestore(late, role);
    expect(held?.map((c) => c.round)).toEqual([1, 1, 2]);
    const split = resumeChecks(role, held);
    expect(split.checks).toEqual(first);
    expect(split.later?.[0].round).toBe(2);
    const other = step(step(ex.initial, grant("note", 2)), commit);
    const archived = reservedAfterRestore(role, other, held);
    verifyReserved(mod, other, archived);
    expect(resumeChecks(other, archived).checks?.[0].test.total).toBe(14);
    const back = reservedAfterRestore(other, role, archived);
    expect(resumeChecks(role, back).checks).toEqual(first);
    const returned = reservedAfterRestore(role, complete, back);
    expect(returned?.map((c) => c.round)).toEqual([2]);
    expect(reservedAfterRestore(complete, late, returned)).toBeUndefined();
  });
  it("marks only actual checks or held results as 0.6, supports full and snapshot restore and rejects mismatched history", async () => {
    const { mod, role, pending, complete, bytes, step } = ex;
    const checks1 = checks(pending);
    const direct = step(step(ex.initial, grant("note", 1)), commit);
    expect(version(packCharacter(role, true, bytes))).toBe("0.1.0");
    expect(version(packCharacter(direct, true, bytes))).toBe("0.4.0");
    for (const rules of [bytes, undefined]) {
      for (const [d, final, held] of [
        [pending, false, undefined],
        [complete, true, undefined],
        [role, true, checks1],
      ] as const) {
        const packed = packCharacter(d, final, rules, undefined, held);
        expect(version(packed)).toBe("0.6.0");
        const unpacked = unpackCharacter(packed);
        await verifyBackup(unpacked, bytes);
        expect(unpacked.draft.advances).toEqual(d.advances);
        expect(unpacked.reserved).toEqual(held);
        expect(unpacked.draft.growthDraft).toEqual(d.growthDraft);
      }
    }
    const archive = packCharacter(
      role,
      true,
      bytes,
      {
        ancestors: [
          { draft: role, at: 1 },
          { draft: complete, at: 2 },
        ],
        stamp: { at: 3, restoredFrom: 1 },
      },
      checks1,
    );
    const data = unpackCharacter(archive);
    await verifyBackup(data, bytes);
    const inconsistent = structuredClone(data);
    delete inconsistent.reserved;
    await expect(verifyBackup(inconsistent, bytes)).rejects.toThrow("历史版本");
    const forged = structuredClone(data);
    forged.reserved![0].test = { total: 77, faces: [77] };
    verifyReserved(mod, role, forged.reserved);
    await expect(verifyBackup(forged, bytes)).rejects.toThrow("历史版本");
    const modified = unzipSync(archive);
    const state = JSON.parse(strFromU8(modified["state/flow.json"]));
    state.reserved[0].test.faces = [0];
    modified["state/flow.json"] = strToU8(JSON.stringify(state));
    expect(() => unpackCharacter(zipSync(modified))).toThrow("格式");
  });
  it("blocks changed check rules or prices on migration, preserves clipped history across a higher limit and refuses a lower one", async () => {
    const { mod, project, role, complete, pending } = ex;
    const p = structuredClone(project);
    p.def.manifest.version = "1.3.0";
    const item = p.def.rules.growth!.targets[0];
    const held = checks(pending);
    item.limit = 10;
    const higher = (await compile(p)).mod;
    const ready = previewMigration(mod, complete, higher);
    expect(ready.status).toBe("ready");
    expect(ready.draft?.snapshot.values.insight).toBe(13);
    expect(ready.draft?.advances).toEqual(complete.advances);
    item.limit = 3;
    expect(previewMigration(mod, complete, (await compile(p)).mod).status).toBe(
      "blocked",
    );
    item.limit = 4;
    item.check!.expression = "1d99";
    const changed = (await compile(p)).mod;
    expect(previewMigration(mod, role, changed).status).toBe("ready");
    expect(previewMigration(mod, role, changed, held).issues.join()).toContain(
      "成长检定",
    );
    expect(previewMigration(mod, complete, changed).status).toBe("blocked");
    item.check!.expression = "1d100";
    item.cost = 2;
    expect(
      previewMigration(mod, role, (await compile(p)).mod, held).status,
    ).toBe("blocked");
  });
});
