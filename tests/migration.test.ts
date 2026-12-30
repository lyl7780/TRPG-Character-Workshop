import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { migrationExamples } from "../examples/cases/migration";
import {
  makeExercise,
  exercises,
  journal,
  swapping,
  expedition,
} from "../examples/cases/mechanisms";
import { compile, fromMod, type Project } from "../src/studio/project";
import { playCase } from "../src/studio/trialCases";
import { complete } from "./scenario";
import { loadMod } from "../src/loader";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { create, dispatch, type Action, type Draft } from "../src/engine";
import { selection } from "../src/data";
import { compareVersions, isUpgrade, previewMigration } from "../src/migration";
import type { Mod } from "../src/contracts";
import { releaseChanges } from "../src/ruleChanges";

let kit: Awaited<ReturnType<typeof migrationExamples>>;
let old: Mod;
beforeAll(async () => {
  kit = await migrationExamples();
  old = (await compile(kit.original)).mod;
});
const current = async (p: Project) => (await compile(p)).mod;
async function variant(
  source: Project,
  change: (d: Project["def"]) => void = () => {},
) {
  const p = structuredClone(source);
  p.def.manifest.version = "2.0.0";
  change(p.def);
  return current(p);
}
async function example(make: (typeof exercises)[number], index = 0) {
  const { project, revised, items } = await makeExercise(make);
  const m = await current(project);
  const { trial, issue } = await playCase(
    m,
    items[index],
    new AbortController().signal,
  );
  expect(issue).toBe("");
  verifyCharacter(m, trial.draft, true);
  return { m, d: trial.draft, project, revised };
}
const use = (mod: Mod, d: Draft, ...actions: Action[]) =>
  actions.reduce(
    (draft, a) =>
      dispatch(
        mod,
        draft,
        {
          ...a,
          actionId: "step" + draft.revision,
          expectedRevision: draft.revision,
          draftId: draft.draftId,
        },
        () => {
          throw Error("unexpected random draw");
        },
      ).draft,
    d,
  );
const next: Action = { action: "exit", payload: { port: "confirm" } };
describe("Rule migration on an independent copy", () => {
  it("compares release numbers numerically, not as decimals or text", () => {
    expect(compareVersions("1.0.10", "1.0.9")).toBeGreaterThan(0);
    expect(compareVersions("1.1.0", "1.10.0")).toBeLessThan(0);
    expect(compareVersions("2.0.0", "1.99.99")).toBeGreaterThan(0);
    expect(
      compareVersions(
        "1.0.999999999999999999999999999999",
        "1.0.999999999999999999999999999998",
      ),
    ).toBeGreaterThan(0);
    expect(isUpgrade(old.lock, old.lock)).toBe(false);
    expect(isUpgrade(old.lock, { ...old.lock, digest: "other" })).toBe(false);
    expect(
      isUpgrade(old.lock, {
        ...old.lock,
        version: "9.0.0",
        id: "foreign",
        digest: "other",
      }),
    ).toBe(false);
  });
  it("previews changed base, derived value, joint payment and balance without modifying the original", async () => {
    const before = structuredClone(kit.character);
    const { mod, bytes } = await compile(kit.ready);
    const r = previewMigration(old, kit.character, mod);
    expect(r.status).toBe("ready");
    const d = r.draft!;
    expect(r.quotes.length).toBe(2);
    expect(r.quotes).toMatchObject([
      {
        position: 1,
        target: "interpret",
        from: 0,
        to: 2,
        amounts: [{ pool: "hours", kind: "payment", before: 4, after: 2 }],
      },
      {
        position: 2,
        target: "guide",
        from: 0,
        to: 1,
        amounts: [{ pool: "hours", kind: "payment", before: 2, after: 1 }],
      },
    ]);
    expect(d.snapshot.values).toMatchObject({ interpret: 10, guide: 7 });
    expect(r.changes.map((c) => [c.label, c.before, c.after])).toEqual(
      expect.arrayContaining([
        ["传译 · 基础值", 6, 8],
        ["传译 · 最终值", 8, 10],
        ["向导 · 最终值", 5, 7],
        ["工时 · 花费", 6, 3],
        ["工时 · 剩余", 0, 3],
      ]),
    );
    expect(d.purchases?.map((p) => p.charges![0].delta)).toEqual([2, 1]);
    expect(d.ledger).toEqual(before.ledger);
    expect(d.picks).toEqual(before.picks);
    expect(d.receipts).toEqual({});
    await verifyBackup(unpackCharacter(packCharacter(d, true, bytes)), bytes);
    const tampered = structuredClone(d);
    tampered.purchases = before.purchases;
    expect(() => verifyCharacter(mod, tampered, true)).toThrow(/SAVE_PURCHASE/);
    d.inputs.note = "copy";
    expect(kit.character).toEqual(before);
    verifyCharacter(old, kit.character, true);
  });
  it("creates a verifiable waiting draft when new inputs are required, then completes the whole route", async () => {
    const { mod, bytes } = await compile(kit.repair);
    const r = previewMigration(old, kit.character, mod);
    expect(r.status).toBe("repair");
    expect(r.issues.join()).toMatch(/目的港/);
    const d = r.draft!;
    expect(d.path).toEqual([mod.flows.start]);
    const imported = unpackCharacter(packCharacter(d, false, bytes));
    await verifyBackup(imported, bytes);
    expect(() => use(mod, d, next)).toThrow(/目的港/);
    const final = use(
      mod,
      imported.draft,
      { action: "input.set", payload: { target: "port", value: "星湾" } },
      next,
      next,
    );
    verifyCharacter(mod, final, true);
    expect(final.snapshot.values.port).toBe("星湾");
    expect(final.purchases).toEqual(kit.character.purchases);
  });
  it("rejects stale source data, incomplete drafts, same and older releases and unrelated packages", async () => {
    const m = await current(kit.ready);
    for (const [from, d, to] of [
      [old, kit.character, old],
      [old, create(old, "pending"), m],
      [m, kit.character, old],
      [
        old,
        {
          ...kit.character,
          snapshot: { ...kit.character.snapshot, remaining: 88 },
        },
        m,
      ],
      [
        old,
        kit.character,
        await variant(kit.original, (d) => {
          d.manifest.id = "foreign";
        }),
      ],
    ] as const)
      expect(previewMigration(from, d, to)).toMatchObject({
        status: "blocked",
        changes: [],
      });
  });
  it("never drops selections or truncates text to fit changed data", async () => {
    const cap = previewMigration(
      old,
      kit.character,
      await current(kit.blocked),
    );
    expect(cap.status).toBe("blocked");
    expect(cap.draft).toBeUndefined();
    expect(cap.issues.join()).toMatch(/原选 3 项.*最多选择 2/);
    const target = await variant(kit.original, (d) => {
      const name = d.model.fields[0];
      if (name.type === "text") name.limit = 1;
      d.pdf.bindings = d.pdf.bindings.filter((b) => b.field !== "coast");
      d.tables.collections![0].rows = d.tables.collections![0].rows.filter(
        (r) => r.id !== "coast",
      );
    });
    expect(previewMigration(old, kit.character, target).issues.join()).toMatch(
      /不会截短.*海湾语/,
    );
    expect(kit.character.picks?.languages).toEqual(["coast", "river", "sand"]);
  });
  it("joins field and numeric values by ID after reordering and shows rule-only changes", async () => {
    const target = await variant(kit.original, (d) => {
      d.model.fields.reverse();
      d.tables.collections![1].rows.reverse();
      d.tables.collections![0].rows[0].description = "修订说明";
    });
    const r = previewMigration(old, kit.character, target);
    expect(r.status).toBe("ready");
    expect(r.changes).toEqual([]);
    expect(releaseChanges(old, target).length).toBeGreaterThan(0);
    expect(r.draft?.inputs).toEqual(kit.character.inputs);
  });
  it("keeps the point sources attached to their IDs if the primary and secondary slots swap", async () => {
    const m = await variant(kit.original, (d) => {
      const [other] = d.rules.extraPools!;
      const { spendAll, ...first } = other;
      d.rules.extraPools = [
        { ...d.rules.pool, spendAll: d.rules.validation.spendAll },
      ];
      d.rules.pool = first;
      d.rules.validation.spendAll = spendAll;
    });
    const r = previewMigration(old, kit.character, m);
    expect(r.status).toBe("ready");
    expect(r.draft!.ledger).toEqual({});
    expect(r.draft!.allocations).toEqual({ study: kit.character.ledger });
    expect(r.changes).toEqual([]);
    expect(r.draft!.purchases).toEqual(kit.character.purchases);
  });
  it("recomputes final-value budgets and quotes each original purchase at its historical sources", async () => {
    const { m, d, project } = await example(journal, 1);
    const next = await variant(project, (def) => {
      def.tables.collections!.find((t) => t.id === "traits")!.rows[0].base = 1;
    });
    const r = previewMigration(m, d, next);
    expect(r.status).toBe("ready");
    expect(r.draft?.rolls).toEqual(d.rolls);
    expect(r.draft?.choiceChanges).toEqual(d.choiceChanges);
    expect(r.draft?.purchases?.map((p) => p.budgetAtPurchase)).toEqual(
      d.purchases!.map((p) => p.budgetAtPurchase! + 4),
    );
    expect(r.draft!.snapshot.remaining).toBe(d.snapshot.remaining + 4);
    expect(r.quotes.length).toBe(d.purchases!.length);
    expect(
      r.quotes.every((item) =>
        item.amounts.some(
          (c) => c.kind === "budget" && c.after === c.before! + 4,
        ),
      ),
    ).toBe(true);
    verifyCharacter(next, r.draft!, true);
  });
  it("keeps whole-pool releases atomic when the secondary price changes", async () => {
    const { m, d, project } = await example(expedition, 1);
    const target = await variant(project, (def) => {
      def.rules.extraPools![2].budget = 12;
      def.rules.extraPools![0].jointCosts![0].cost = 3;
    });
    const r = previewMigration(m, d, target);
    expect(r.status).toBe("ready");
    expect(r.quotes.length).toBeGreaterThan(0);
    const releases = r.draft!.purchases!.filter((p) => p.release);
    expect(releases).toHaveLength(2);
    const returns = r.quotes.filter((p) => p.release);
    expect(returns).toHaveLength(2);
    expect(new Set(returns.map((p) => p.revision)).size).toBe(1);
    for (const refund of returns)
      expect(
        refund.amounts.some((c) => c.after! < c.before! && c.before! < 0),
      ).toBe(true);
    expect(new Set(releases.map((x) => x.actionId)).size).toBe(1);
    verifyCharacter(target, r.draft!, true);
  });
  it("rejects a formerly legal purchase if it would have overspent or exceeded the cap, even after a later refund", async () => {
    const { m, d, project } = await example(journal, 1);
    expect(
      d.purchases!.filter((r) => r.target === "investigate").map((p) => p.to),
    ).toEqual([4, 2]);
    const cap = (limit: number) =>
      variant(project, (def) => {
        def.rules.pool.limits!.find((l) => l.max === 5)!.max = limit;
      });
    expect(previewMigration(m, d, await cap(4)).status).toBe("ready");
    const target = await cap(3);
    const r = previewMigration(m, d, target);
    expect(r.status).toBe("blocked");
    expect(r.issues.join()).toMatch(
      /按原顺序核对到第 \d+ 笔.*调查.*0 → 4.*观星员.*2 至 3 点/,
    );
    verifyCharacter(m, d, true);
  });
  it("reuses recorded hands and single swaps only when the original deck can be reconstructed", async () => {
    const { m, d, project, revised } = await example(swapping);
    const r = previewMigration(m, d, await current(revised));
    expect(r.status).toBe("ready");
    expect(r.draft!.draws).toEqual(d.draws);
    const other = await variant(project, (def) =>
      def.tables.collections![0].rows.reverse(),
    );
    expect(previewMigration(m, d, other).issues.join()).toContain("候选牌");
  });
  it("keeps legacy dice without rerolling, blocks different dice even for coincidentally valid faces", async () => {
    const bytes = readFileSync("public/starlight.trpgmod");
    const m = await loadMod(bytes),
      d = complete(m);
    const p = await fromMod(bytes);
    p.def.tables.skills[0].base += 1;
    const r = previewMigration(m, d, await current(p));
    expect(r.status).toBe("ready");
    expect(r.draft?.rolls).toEqual(d.rolls);
    expect(d.snapshot.skills[0]).toMatchObject({ base: 2, total: 7 });
    expect(r.draft!.snapshot.skills[0]).toMatchObject({ base: 3, total: 8 });
    expect(r.changes).toContainEqual({
      group: "数值",
      label: "观测 · 最终值",
      before: 7,
      after: 8,
    });
    p.def.rules.roll.expression = "3d8";
    expect(previewMigration(m, d, await current(p)).issues.join()).toContain(
      "原骰面",
    );
  });
  it("resumes linked fields after widening a single choice to a list", async () => {
    const { m, d, project } = await example(exercises[1]);
    const target = await variant(project, (def) => {
      const f = selection(def, "role")!;
      f.maxSelections = 2;
      f.minSelections = 1;
    });
    const r = previewMigration(m, d, target);
    expect(r.status).toBe("ready");
    expect(r.draft!.picks?.role).toEqual(["reader"]);
    expect(r.draft!.inputs.role).toBeUndefined();
    verifyCharacter(target, r.draft!, true);
  });
  it("preserves each completed practice character on a pure version bump, including inactive routes", async () => {
    let total = 0;
    for (const make of exercises) {
      const { project, items } = await makeExercise(make);
      const m = await current(project),
        target = await variant(project);
      for (const item of items) {
        if (!item.recording.finished) continue;
        const { trial } = await playCase(m, item, new AbortController().signal);
        const d = trial.draft;
        const r = previewMigration(m, d, target);
        expect(
          [r.status, r.issues, r.changes, r.quotes.length],
          item.name,
        ).toEqual(["ready", [], [], 0]);
        expect(r.draft!.snapshot).toEqual(d.snapshot);
        expect(r.draft!.inputs).toEqual(d.inputs);
        expect(r.draft!.picks).toEqual(d.picks);
        expect(r.draft!.draws).toEqual(d.draws);
        expect(r.draft!.rolls).toEqual(d.rolls);
        expect(r.draft!.purchases).toEqual(d.purchases);
        total++;
      }
    }
    expect(total).toBe(29);
  });
});
