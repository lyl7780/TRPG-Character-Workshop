import { beforeAll, describe, it, expect } from "vitest";
import { unzipSync, strFromU8, zipSync, strToU8 } from "fflate";
import { readFileSync } from "node:fs";
import { starterProject, starters } from "../src/studio/start";
import { growthExamples } from "../examples/cases/growth";
import {
  beginGrowth,
  growthBase,
  growthBill,
  verifyGrowth,
  requireGrowthBase,
} from "../src/growth";
import {
  type Action,
  type Draft,
  dispatch,
  previewGrowth,
  project,
  editRoute,
  create,
} from "../src/engine";
import { type Mod, type GrowthRules } from "../src/contracts";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { editDraft, changes } from "../src/revisions";
import {
  compile,
  packProject,
  unpackProject,
  checkProject,
  fromMod,
} from "../src/studio/project";
import { projectIndex } from "../src/studio/projectIndex";
import { upgradeTables, rowUses, tableUses } from "../src/studio/records";
import { previewMigration } from "../src/migration";
import { releaseChanges } from "../src/ruleChanges";
import { complete } from "./scenario";
import { loadMod, validate } from "../src/loader";

let kit: Awaited<ReturnType<typeof growthExamples>>;
beforeAll(async () => {
  kit = await growthExamples();
});
const settle: Action = { action: "growth.commit", payload: {} };
const grant = (target: string, amount: number): Action => ({
  action: "growth.set",
  payload: { target, amount },
});
const title = (value: string): Action => ({
  action: "growth.session",
  payload: { value },
});
const req = (d: Draft, a: Action) => ({
  ...a,
  actionId: "claim" + d.revision,
  expectedRevision: d.revision,
  draftId: d.draftId,
});
const random = (): never => {
  throw Error("unexpected die");
};
const send = (m: Mod, d: Draft, ...steps: Action[]) =>
  steps.reduce((s, a) => dispatch(m, s, req(s, a), random, true).draft, d);
function readVersion(bytes: Uint8Array) {
  return JSON.parse(strFromU8(unzipSync(bytes)["manifest.json"])).specVersion;
}
describe("MOD-defined growth", () => {
  it("uses an independent growth starter in an empty catalog", async () => {
    const entry = starters.find((s) => s.name === "角色成长与补分")!;
    const p = starterProject(entry);
    expect(p.def.manifest.specVersion).toBe("0.2.24");
    const { mod } = await compile(p);
    const initial = create(mod, "generic");
    expect(initial.snapshot.remaining).toBe(6);
    expect(mod.rules.growth!.label).toBe("阅历");
    expect(starterProject(entry).def.manifest.id).not.toBe(p.def.manifest.id);
  });
  it("opts in with a declared spec, keeps archived data, active references, and open drafts separate", async () => {
    const { project: p, mod, old } = kit.crossing;
    expect(checkProject(p.def)).toBe("");
    const ready = unpackProject(packProject(p));
    expect(ready.def.rules.growth).toEqual(mod.rules.growth);
    expect((await compile(ready)).mod.lock).toEqual(mod.lock);
    const { def: d } = ready;
    const numbers = d.tables.collections!.find((t) => t.id === "skills")!;
    expect(rowUses(d, numbers, numbers.rows[0]).join()).toContain("角色成长");
    expect(tableUses(d, numbers).join()).toContain("角色成长");
    expect(projectIndex(ready).reads.get("growth")?.size).toBe(2);
    expect(
      releaseChanges(old.mod, mod).some((c) => c.group === "角色成长"),
    ).toBe(true);
    d.manifest.specVersion = "0.2.23";
    expect(() => validate(d)).toThrow("0.2.24");
    expect(() => unpackProject(packProject(ready))).toThrow("0.2.24");
    d.manifest.specVersion = "0.2.24";
    d.rules.growth!.targets = [];
    expect(unpackProject(packProject(ready)).def.rules.growth!.targets).toEqual(
      [],
    );
    expect(checkProject(d)).toContain("至少一个");
  });
  it("rejects unknown, duplicate, archived, unaffordable and invalid targets", () => {
    const { project: p } = kit.crossing;
    for (const [update, expected] of [
      [
        (g: GrowthRules) => {
          g.targets[0].record = "gone";
        },
        "缺少",
      ],
      [
        (g: GrowthRules) => {
          g.targets[0].record = "guide";
        },
        "重复",
      ],
      [
        (g: GrowthRules) => {
          g.targets[0].cost = g.budget + 1;
        },
        "单价",
      ],
      [
        (g: GrowthRules) => {
          g.targets[0].limit = 0;
        },
        "上限",
      ],
      [
        (g: GrowthRules) => {
          g.label = "  ";
        },
        "名称",
      ],
      [
        (g: GrowthRules) => {
          g.budget = 0;
        },
        "可用点数",
      ],
    ] as const) {
      const d = structuredClone(p.def);
      update(d.rules.growth!);
      expect(checkProject(d)).toContain(expected);
    }
    const d = structuredClone(p.def);
    d.tables.collections!.find((t) => t.id === "skills")!.rows[0].archived =
      true;
    expect(() => validate(d)).toThrow("缺少可用数值项");
  });
  it("does not offer grants before finishing or on an unconfigured MOD", () => {
    const { mod, role, old } = kit.crossing;
    expect(() => beginGrowth(old.mod, old.role)).toThrow("没有启用");
    expect(() => beginGrowth(mod, create(mod, "empty"))).toThrow("先完成");
    expect(
      previewMigration(mod, beginGrowth(mod, role), {
        ...mod,
        lock: { ...mod.lock, version: "9.0.0", digest: "changed" },
      }).issues.join(),
    ).toContain("正式角色");
    expect(() => send(mod, role, grant("interpret", 1))).toThrow(
      "先从正式角色",
    );
    const pending = beginGrowth(mod, role);
    expect(() =>
      dispatch(mod, pending, req(pending, grant("interpret", 1)), random),
    ).toThrow("先从正式角色");
    expect(() =>
      send(mod, pending, { action: "edit.jump", payload: { target: "step0" } }),
    ).toThrow("成长期间");
    expect(() => send(mod, pending, settle)).toThrow("至少提升");
    expect(() => send(mod, pending, grant("other", 1))).toThrow("不能成长");
    expect(() => send(mod, pending, grant("interpret", -1))).toThrow(
      "ACTION_INVALID",
    );
    expect(() => send(mod, pending, grant("interpret", 1.5))).toThrow(
      "ACTION_INVALID",
    );
    expect(() => send(mod, pending, title("字".repeat(81)))).toThrow(
      "ACTION_INVALID",
    );
  });
  it("previews a permanent contribution and derived bonus without changing the old inputs, spent ranks or route", () => {
    const { mod, role } = kit.crossing;
    const old = structuredClone(role);
    const pending = send(
      mod,
      beginGrowth(mod, role),
      title("  渡海  "),
      grant("interpret", 5),
    );
    expect(pending.snapshot.values).toMatchObject({ interpret: 10, guide: 7 });
    expect(growthBill(mod, pending)).toMatchObject({ spent: 5, remaining: 0 });
    const future = previewGrowth(mod, pending);
    expect(future.issues).toEqual([]);
    expect(future.draft.snapshot.values).toMatchObject({
      interpret: 15,
      guide: 8,
    });
    expect(pending.advances).toBeUndefined();
    expect(
      future.draft.snapshot.skills.find((s) => s.id === "interpret"),
    ).toMatchObject({ base: 8, spent: 2, growth: 5, total: 15 });
    const request = req(pending, settle);
    const final = dispatch(mod, pending, request, random, true).draft;
    verifyCharacter(mod, final, true);
    expect(final.snapshot).toEqual(future.draft.snapshot);
    expect(final.advances).toEqual([
      {
        revision: final.revision,
        session: "渡海",
        entries: [{ record: "interpret", amount: 5, paid: 5 }],
      },
    ]);
    expect(dispatch(mod, final, request, random, true).draft).toBe(final);
    expect(() =>
      dispatch(mod, final, { ...request, ...title("a") }, random, true),
    ).toThrow("ACTION_CONFLICT");
    expect(final.purchases).toEqual(old.purchases);
    expect(final.path).toEqual(old.path);
    expect(final.ledger).toEqual(old.ledger);
    expect(role).toEqual(old);
    expect(changes(role, final, mod.rules)).toContainEqual({
      label: "传译 · 累计成长",
      before: 0,
      after: 5,
    });
    expect(() => verifyCharacter(mod, pending, true)).toThrow();
    verifyCharacter(mod, pending, false);
  });
  it("does not carry unused money into the next session and enforces cumulative caps across sessions", () => {
    const { mod, role } = kit.crossing;
    let d = send(mod, beginGrowth(mod, role), grant("guide", 2));
    expect(growthBill(mod, d).remaining).toBe(1);
    expect(() => send(mod, d, grant("interpret", 2))).toThrow("阅历不足");
    d = send(mod, d, grant("guide", 0), grant("guide", 1), settle);
    expect(d.advances?.[0].session).toBe("第 1 次成长");
    const next = beginGrowth(mod, d);
    expect(growthBill(mod, next).remaining).toBe(5);
    expect(() => send(mod, next, grant("guide", 3))).toThrow("累计最多");
    const after = send(
      mod,
      next,
      grant("guide", 2),
      grant("interpret", 1),
      settle,
    );
    expect(after.advances).toHaveLength(2);
    expect(after.snapshot.values).toMatchObject({ interpret: 11, guide: 10 });
    expect(() => send(mod, beginGrowth(mod, after), grant("guide", 1))).toThrow(
      "累计最多",
    );
    verifyCharacter(mod, after, true);
  });
  it("recalculates current funding, but applies it to spending only after the growth revision", () => {
    const { mod, role } = kit.journal;
    const prior = structuredClone(role.purchases);
    const after = send(
      mod,
      beginGrowth(mod, role),
      grant("insight", 1),
      settle,
    );
    expect(after.snapshot.remaining).toBe(4);
    expect(after.purchases).toEqual(prior);
    expect(after.snapshot.values.insight).toBe(10);
    expect(after.rolls).toEqual(role.rolls);
    verifyCharacter(mod, after, true);
    const page = editRoute(mod, after)[1];
    const later = send(
      mod,
      editDraft(mod, after),
      { action: "edit.jump", payload: { target: page.id } },
      {
        action: "allocation.set",
        payload: { pool: "training", target: "note", amount: 38 },
      },
    );
    expect(later.purchases?.at(-1)?.budgetAtPurchase).toBe(40);
    expect(later.snapshot.remaining).toBe(0);
    verifyCharacter(mod, later, false);
    const tampered = structuredClone(later);
    tampered.purchases![0].budgetAtPurchase! += 4;
    expect(() => verifyCharacter(mod, tampered, false)).toThrow(
      "SAVE_PURCHASE_INVALID",
    );
    const late = structuredClone(later);
    late.advances![0].revision = late.purchases!.at(-1)!.revision;
    expect(() => verifyCharacter(mod, late, false)).toThrow("顺序");
  });
  it("settles mandatory supplemental points atomically, saving only the intended final additions", async () => {
    const custom = structuredClone(kit.journal.project);
    custom.def.rules.validation.spendAll = true;
    const { mod, bytes } = await compile(custom);
    const base = { ...kit.journal.role, lock: mod.lock };
    verifyCharacter(mod, base, true);
    const start = send(mod, beginGrowth(mod, base), grant("insight", 1));
    const adjust = (
      amount: number,
      target = "note",
      pool = "training",
    ): Action => ({
      action: "growth.allocate",
      payload: { pool, target, amount },
    });
    expect(() => send(mod, start, settle)).toThrow("请分配剩余的 4 点研习点");
    expect(() => send(mod, start, adjust(33))).toThrow("原有点数");
    expect(() => send(mod, start, adjust(39))).toThrow("POOL_INSUFFICIENT");
    expect(() => send(mod, start, adjust(6, "investigate"))).toThrow(
      "ALLOCATION_LIMIT",
    );
    expect(() => send(mod, start, adjust(1, "insight"))).toThrow("补分");
    expect(() => send(mod, start, adjust(1, "note", "bogus"))).toThrow("补分");
    const preview = send(mod, start, adjust(35), adjust(37));
    expect(preview.growthDraft!.topUps).toHaveLength(1);
    expect(preview.ledger).toEqual(base.ledger);
    expect(preview.purchases).toEqual(base.purchases);
    expect(previewGrowth(mod, preview).draft.snapshot.remaining).toBe(1);
    expect(() => send(mod, preview, grant("insight", 0))).toThrow("撤回");
    expect(send(mod, preview, adjust(34)).growthDraft!.topUps).toBeUndefined();
    expect(
      send(mod, preview, { action: "growth.reset", payload: {} }).growthDraft,
    ).toEqual(start.growthDraft);
    const data = unpackCharacter(
      packCharacter(preview, false, bytes, {
        ancestors: [{ draft: base, at: 1 }],
      }),
    );
    await verifyBackup(data, bytes);
    const tamper = structuredClone(preview);
    tamper.growthDraft!.topUps![0].revision = base.revision;
    expect(() => verifyCharacter(mod, tamper, false)).toThrow("补分");
    const final = send(mod, data.draft, adjust(38), settle);
    expect(final.snapshot.values).toMatchObject({
      insight: 10,
      investigate: 4,
      note: 39,
    });
    expect(final.snapshot.remaining).toBe(0);
    expect(final.purchases?.slice(0, -1)).toEqual(base.purchases);
    expect(final.purchases?.at(-1)).toMatchObject({
      budgetAtPurchase: 40,
      delta: 4,
      from: 34,
      to: 38,
    });
    expect(final.advances![0].revision).toBeLessThan(
      final.purchases!.at(-1)!.revision,
    );
    expect(final.rolls).toEqual(base.rolls);
    verifyCharacter(mod, final, true);
  });
  it("keeps a temporary unfinishable choice editable but refuses to publish it", async () => {
    const { project: p, role } = kit.crossing;
    const changed = structuredClone(p);
    changed.def.rules.validation.checks = [
      {
        id: "ceiling",
        message: "传译最多为 12",
        test: { type: "record", source: "interpret", op: "lte", value: 12 },
      },
    ];
    const { mod } = await compile(changed);
    const d = { ...role, lock: mod.lock };
    verifyCharacter(mod, d, true);
    const pending = send(mod, beginGrowth(mod, d), grant("interpret", 5));
    expect(previewGrowth(mod, pending).issues.join()).toContain(
      "传译最多为 12",
    );
    expect(() => send(mod, pending, settle)).toThrow("传译最多为 12");
    verifyCharacter(mod, pending, false);
    const final = send(mod, pending, grant("interpret", 2), settle);
    verifyCharacter(mod, final, true);
  });
  it("validates uncapped cumulative grants against actual source ranges without relaxing formula safeguards", async () => {
    const { project: p, role } = kit.crossing;
    const custom = structuredClone(p);
    delete custom.def.rules.growth!.targets[0].limit;
    const { mod } = await compile(custom);
    let d = { ...role, lock: mod.lock };
    for (let i = 0; i < 5; i++) {
      d = send(mod, beginGrowth(mod, d), grant("interpret", 5), settle);
      verifyCharacter(mod, d, true);
    }
    expect(d.snapshot.values).toMatchObject({ interpret: 35, guide: 12 });
    custom.def.rules.growth!.targets[0].limit = 10000;
    custom.def.rules.modifiers![0].amount = "source * 10000 * 10000";
    expect(checkProject(custom.def)).toMatch(/数值可能超出范围/);
  });
  it("retains a pending session with its exact base, and verifies history even after restoring a pre-growth version", async () => {
    const { mod, bytes, role } = kit.crossing;
    const pending = send(
      mod,
      beginGrowth(mod, role),
      grant("interpret", 3),
      title("灯塔"),
    );
    const packed = packCharacter(pending, false, bytes, {
      ancestors: [{ at: 1, draft: role }],
    });
    expect(readVersion(packed)).toBe("0.4.0");
    const data = unpackCharacter(packed);
    await verifyBackup(data, bytes);
    expect(growthBase(data.draft)).toEqual({ ...role, receipts: {} });
    const copy = unpackCharacter(packCharacter(pending, false));
    await verifyBackup(copy, bytes);
    verifyCharacter(mod, growthBase(copy.draft), true);
    const wrong = structuredClone(role);
    wrong.revision += 1;
    expect(() => requireGrowthBase(pending, wrong)).toThrow("原正式版本");
    const final = send(mod, data.draft, settle);
    const restored = { ...role, revision: final.revision + 1 };
    const full = packCharacter(restored, true, bytes, {
      ancestors: [
        { at: 1, draft: role },
        { at: 2, draft: final },
      ],
      stamp: { at: 3, restoredFrom: 1 },
    });
    expect(readVersion(full)).toBe("0.4.0");
    await verifyBackup(unpackCharacter(full), bytes);
    const downgraded = unzipSync(full);
    const manifest = JSON.parse(strFromU8(downgraded["manifest.json"]));
    manifest.specVersion = "0.2.0";
    downgraded["manifest.json"] = strToU8(JSON.stringify(manifest));
    expect(() => unpackCharacter(zipSync(downgraded))).toThrow("版本");
    expect(() => packCharacter(pending, true, bytes)).toThrow("确认或取消");
    expect(readVersion(packCharacter(role, true, bytes))).toBe("0.1.0");
  });
  it("rejects altered payment records, duplicate entries, out-of-order and illegal session data even after recalculating a snapshot", () => {
    const { mod, role } = kit.crossing;
    const final = send(
      mod,
      beginGrowth(mod, role),
      grant("interpret", 4),
      settle,
    );
    const tamper = (change: (d: Draft) => void) => {
      const d = structuredClone(final);
      change(d);
      d.snapshot = project(mod, d);
      expect(() => verifyCharacter(mod, d, true)).toThrow();
    };
    tamper((d) => {
      d.advances![0].entries[0].paid++;
    });
    tamper((d) => {
      const row = { record: "interpret", amount: 2, paid: 2 };
      d.advances![0].entries = [row, { ...row }];
    });
    tamper((d) => {
      d.advances![0].session = "   ";
    });
    tamper((d) => {
      d.advances![0].entries[0].record = "notfound";
    });
    tamper((d) => {
      d.advances![0].revision = d.revision + 1;
    });
    tamper((d) => {
      d.advances![0].revision = d.purchases![0].revision;
    });
    const invalid = beginGrowth(mod, role);
    invalid.growthDraft!.amounts.interpret = 9;
    expect(() => verifyGrowth(mod, invalid)).toThrow();
  });
  it("carries growth into compatible copies only, and identifies changed prices or lost targets", async () => {
    const { mod, role, project: p } = kit.crossing;
    const final = send(
      mod,
      beginGrowth(mod, role),
      grant("interpret", 2),
      settle,
    );
    const next = structuredClone(p);
    next.def.manifest.version = "2.0.0";
    const migrate = async () =>
      previewMigration(mod, final, (await compile(next)).mod);
    expect((await migrate()).draft?.advances).toEqual(final.advances);
    next.def.rules.growth!.targets[0].cost = 2;
    expect((await migrate()).issues.join()).toContain("历史成长费用");
    next.def.rules.growth!.targets.shift();
    expect((await migrate()).issues.join()).toContain("不在可成长");
    delete next.def.rules.growth;
    expect((await migrate()).status).toBe("blocked");
  });
  it("upgrades a player-created legacy character, then follows the charter's 7 → 8 example without touching the original", async () => {
    const bytes = readFileSync("public/starlight.trpgmod");
    const from = await loadMod(bytes),
      d = complete(from),
      p = await fromMod(bytes);
    upgradeTables(p.def);
    p.def.manifest.specVersion = "0.2.24";
    const record = d.snapshot.skills[0].id;
    p.def.rules.growth = {
      label: "成长点",
      budget: 1,
      targets: [{ record, cost: 1 }],
    };
    const { mod } = await compile(p);
    const copy = previewMigration(from, d, mod);
    expect(copy.status, copy.issues.join()).toBe("ready");
    const after = send(
      mod,
      beginGrowth(mod, copy.draft!),
      grant(record, 1),
      settle,
    );
    expect(after.snapshot.values[record]).toBe(8);
    expect(d.snapshot.values[record]).toBe(7);
    expect(after.rolls).toEqual(d.rolls);
    verifyCharacter(mod, after, true);
  });
});
