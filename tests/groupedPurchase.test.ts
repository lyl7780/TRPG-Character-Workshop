import { it, expect } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { loadMod, validate } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import {
  checkProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { act, newTrial, type Trial } from "../src/studio/trial";
import { capture, classify, playCase, verdict } from "../src/studio/trialCases";
import {
  buyingLimit,
  changeCost,
  chargeAt,
  paidFrom,
  shareFor,
  type JointCost,
} from "../src/settlement";
import { unitTotals } from "../src/unitTotals";
import { costTo } from "../src/pricing";
import {
  balance,
  paymentSources,
  poolRules,
  rerollProblem,
  type PoolRule,
} from "../src/mechanics";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";
import { verifyDraft, type Action } from "../src/engine";
import type { Mod } from "../src/contracts";

const example = (name = "按组换算") =>
  starterProject(starters.find((s) => s.name === name)!);
const set = (amount: number, target = "carve", pool = "study"): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const next: Action = { action: "exit", payload: { port: "confirm" } };
const run = (mod: Mod, trial: Trial, ...actions: Action[]) =>
  actions.reduce(
    (t, a) =>
      act(mod, t, a, () => {
        throw Error("No random input");
      }),
    trial,
  );
const begin = (mod: Mod) =>
  run(mod, newTrial(mod), {
    action: "input.set",
    payload: { target: "name", value: "云石" },
  });
const left = (mod: Mod, t: Trial) =>
  poolRules(mod.rules).map((p) => balance(mod.rules, t.draft, p));
const fee = (p: PoolRule, l: JointCost, rank: number) => {
  const base = l.basis === "rank" ? rank : costTo(p, rank);
  return (l.unit ? Math[l.unit.rounding](base / l.unit.size) : base) * l.cost;
};

it("keeps old projects linear and round-trips grouped charges only in 0.2.19", async () => {
  const legacy = example("联合购点");
  expect(legacy.def.manifest.specVersion).toBe("0.2.10");
  expect(legacy.def.rules.pool.jointCosts![0]).not.toHaveProperty("unit");
  expect(changeCost(legacy.def.rules.pool, 2, 4).charges?.[0].delta).toBe(2);
  const p = example(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.19");
  const raw = unzipSync(packProject(p));
  const input = JSON.parse(strFromU8(raw["project.json"]));
  const reopened = unpackProject(zipSync(raw));
  expect(reopened.def.rules.pool.jointCosts).toEqual(d.rules.pool.jointCosts);
  const { bytes } = await compile(reopened);
  expect((await fromMod(bytes)).def.rules.pool.jointCosts).toEqual(
    d.rules.pool.jointCosts,
  );
  input.def.manifest.specVersion = "0.2.18";
  raw["project.json"] = strToU8(JSON.stringify(input));
  expect(() => unpackProject(zipSync(raw))).toThrow("0.2.19");
  const mod = unzipSync(bytes);
  mod["manifest.json"] = strToU8(JSON.stringify(input.def.manifest));
  await expect(loadMod(zipSync(mod))).rejects.toThrow(/specVersion/);
  d.manifest.specVersion = "0.2.18";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  d.manifest.specVersion = "0.2.19";
  for (const size of [1, 0, -1, 1.5, 10001]) {
    d.rules.pool.jointCosts![0].unit!.size = size;
    expect(checkProject(d)).toMatch(/每组数量|size|整数/);
    expect(() => packProject(p)).toThrow();
  }
  const rulesPath = d.manifest.files.rules;
  const bad = unzipSync(bytes);
  const rules = JSON.parse(strFromU8(bad[rulesPath]));
  rules.pools[0].jointCosts[0].unit.rounding = "nearest";
  bad[rulesPath] = strToU8(JSON.stringify(rules));
  await expect(loadMod(zipSync(bad))).rejects.toThrow();
});

it("bills the same cumulative amount for a jump or many increments, including full and partial refunds at each boundary", async () => {
  const { mod, bytes } = await compile(example());
  const initial = begin(mod);
  const expected = [
    [14, 4, 3],
    [13, 4, 2],
    [12, 4, 2],
    [10, 2, 2],
    [8, 2, 1],
    [6, 2, 1],
    [4, 0, 0],
    [2, 0, 0],
  ];
  let t = initial;
  for (const i of [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0]) {
    t = run(mod, t, set(i));
    expect(left(mod, t)).toEqual(expected[i]);
    const single = run(mod, initial, set(i));
    expect(left(mod, t)).toEqual(left(mod, single));
    expect(t.draft.snapshot.values.carve).toBe(i + (i >= 3 ? 1 : 0));
    verifyDraft(mod, t.draft);
  }
  expect(t.draft.purchases![1].charges?.map((c) => c.delta)).toEqual([0, 0]);
  expect(t.draft.purchases![6].charges?.map((c) => c.delta)).toEqual([0, 0]);
  const accepted = run(mod, t, set(4), set(3), next, next);
  verifyCharacter(mod, accepted.draft, true);
  await verifyBackup(
    unpackCharacter(packCharacter(accepted.draft, true, bytes)),
    bytes,
  );
  const bad = structuredClone(accepted.draft);
  bad.purchases![1].charges![0].delta = 2;
  bad.purchases![2].charges![0].delta = 0;
  expect(() => verifyDraft(mod, bad)).toThrow("SAVE_PURCHASE_INVALID");
});

it("rounds each target separately, preserves paid room with an empty balance, and commits no partial overspend", async () => {
  const { mod } = await compile(example());
  const pool = mod.rules.pool;
  const t = run(mod, begin(mod), set(2), set(2, "inlay"));
  expect(left(mod, t)).toEqual([10, 4, 1]);
  const both = run(mod, t, set(3), set(3, "inlay"));
  expect(left(mod, both)).toEqual([6, 0, 1]);
  const more = run(mod, both, set(4));
  expect(left(mod, more)).toEqual([4, 0, 0]);
  const sources = paymentSources(mod.rules, more.draft, pool);
  expect(buyingLimit(pool, 4, 4, 14, sources)).toBe(5);
  expect(buyingLimit(pool, 4, 3, 14, sources)).toBe(3);
  expect(
    paidFrom(mod.rules, more.draft, mod.rules.extraPools![1], "carve"),
  ).toBe(2);
  expect(paidFrom(mod.rules, more.draft, mod.rules.extraPools![1])).toBe(3);
  const copy = structuredClone(more);
  expect(() => run(mod, more, set(6))).toThrow("材料」还差 2 点");
  expect(() => run(mod, more, set(4, "inlay"))).toThrow("工时」还差 1 点");
  expect(more).toEqual(copy);
  const partial = run(mod, more, set(5), set(0, "inlay"), set(6));
  expect(left(mod, partial)).toEqual([4, 0, 0]);
  verifyDraft(mod, partial.draft);
  const clear = run(mod, partial, set(0));
  expect(left(mod, clear)).toEqual([14, 4, 3]);
});

it("matches an independent enumeration for limits, per-item fees and refunds across increasing and decreasing tiers", () => {
  const pool = example().def.rules.pool;
  let checked = 0;
  for (const pricing of [
    undefined,
    pool.pricing,
    [
      { from: 1, cost: 3 },
      { from: 3, cost: 1 },
      { from: 5, cost: 5 },
    ],
  ]) {
    pool.pricing = pricing;
    for (const basis of ["rank", "paid"] as const)
      for (const rounding of ["ceil", "floor"] as const)
        for (const size of [2, 3, 5, 10000]) {
          const link: JointCost = {
            pool: "extra",
            cost: 2,
            basis,
            unit: { size, rounding },
          };
          pool.jointCosts = [link];
          for (let a = 0; a <= 8; a++) {
            expect(chargeAt(pool, link, a)).toBe(fee(pool, link, a));
            expect(shareFor({ a, b: 3 }, pool, link)).toBe(
              fee(pool, link, a) + fee(pool, link, 3),
            );
            for (let b = 0; b <= 8; b++)
              expect(changeCost(pool, a, b).charges![0].delta).toBe(
                fee(pool, link, b) - fee(pool, link, a),
              );
            for (const room of [0, 1, 2, 7, 20])
              for (const remaining of [0, 1, 2, 4, 5, 20]) {
                const source = {
                  ...link,
                  remaining,
                  ready: true,
                  label: "测试",
                };
                let expected = a;
                while (
                  expected < 10 &&
                  costTo(pool, expected + 1) - costTo(pool, a) <= room &&
                  fee(pool, link, expected + 1) - fee(pool, link, a) <=
                    remaining
                )
                  expected++;
                const limit = buyingLimit(pool, room, a, 10, [source]);
                if (limit !== expected)
                  throw Error(
                    JSON.stringify({
                      a,
                      link,
                      remaining,
                      room,
                      expected,
                      limit,
                      pricing,
                    }),
                  );
                checked++;
              }
          }
        }
  }
  expect(checked).toBe(12960);
});

it("computes exact groups on small price curves and keeps safe bounds for large tables", () => {
  const pool = example().def.rules.pool;
  pool.pricing = [
    { from: 1, cost: 2 },
    { from: 3, cost: 5 },
    { from: 4, cost: 1 },
  ];
  for (const basis of ["rank", "paid"] as const)
    for (const rounding of ["ceil", "floor"] as const)
      for (const size of [2, 3, 5]) {
        const link: JointCost = {
          pool: "extra",
          cost: 1,
          basis,
          unit: { size, rounding },
        };
        for (let budget = 1; budget <= 18; budget++)
          for (const full of [true, false]) {
            let mask = 0n;
            for (let a = 0; a <= 4; a++)
              for (let b = 0; b <= 3; b++) {
                const cost = costTo(pool, a) + costTo(pool, b);
                if (full ? cost === budget : cost <= budget)
                  mask |= 1n << BigInt(fee(pool, link, a) + fee(pool, link, b));
              }
            const range = unitTotals(
              pool,
              link,
              [4, 3],
              budget,
              full ? 1 : undefined,
            );
            expect(range.mask).toBe(mask);
            if (mask) {
              expect(range.min).toBe((mask & -mask).toString(2).length - 1);
              expect(range.max).toBe(mask.toString(2).length - 1);
            }
          }
      }
  delete pool.pricing;
  const link: JointCost = {
    pool: "extra",
    cost: 1,
    basis: "paid",
    unit: { size: 3, rounding: "floor" },
  };
  expect(unitTotals(pool, link, Array(500).fill(10000), 10000, 10000)).toEqual({
    min: 3000,
    max: 3333,
  });
  link.unit!.rounding = "ceil";
  expect(unitTotals(pool, link, Array(500).fill(10000), 10000, 10000)).toEqual({
    min: 3334,
    max: 3666,
  });
  expect(unitTotals(pool, link, [10000], 10000, 10000)).toEqual({
    min: 3334,
    max: 3334,
    mask: 1n << 3334n,
  });
});

it("finds impossible mandatory charges without rejecting a valid split across targets", async () => {
  const p = example(),
    d = p.def,
    r = d.rules;
  delete r.pool.pricing;
  r.pool.budget = 4;
  r.validation.spendAll = true;
  const [supply, hours] = r.extraPools!;
  supply.budget = 0;
  hours.budget = 2;
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const split = run(mod, begin(mod), set(2), set(2, "inlay"), next, next);
  verifyCharacter(mod, split.draft, true);
  r.pool.budget = 5;
  expect(checkProject(d)).toContain("至少需要 2 点");
  r.pool.budget = 4;
  supply.budget = 1;
  supply.spendAll = true;
  expect(checkProject(d)).toContain("无法用完");
  supply.budget = 2;
  expect(checkProject(d)).toBe("");
  hours.spendAll = true;
  hours.budget = 3;
  expect(checkProject(d)).toContain("无法用完");
  hours.budget = 2;
  expect(checkProject(d)).toBe("");
});

it("replays saved routes with a visible revised fee or an interruption, without changing the original ledger", async () => {
  const p = example();
  const { mod } = await compile(p);
  const original = run(mod, begin(mod), set(2), next, next);
  const item = capture(mod, original, "未满三次");
  expect(item.recording.expected).toContainEqual({
    key: "pool:supply:carve",
    label: "材料 · 雕刻花费",
    value: 0,
  });
  expect(
    item.recording.expected.some((v) => v.key === "pool:supply:inlay"),
  ).toBe(false);
  p.def.rules.pool.jointCosts![0].unit!.rounding = "ceil";
  const edited = (await compile(p)).mod;
  const check = () => new AbortController().signal;
  const changed = verdict(await playCase(edited, item, check()));
  expect(classify(changed)).toBe("变化");
  expect(changed.differences).toEqual(
    expect.arrayContaining([
      { label: "材料 · 余额", before: 4, after: 2 },
      { label: "材料 · 雕刻花费", before: 0, after: 2 },
      { label: "雕刻", before: 2, after: 3 },
    ]),
  );
  p.def.rules.extraPools![0].budget = 1;
  const limited = (await compile(p)).mod;
  const stopped = verdict(await playCase(limited, item, check()));
  expect(classify(stopped)).toBe("中断");
  expect(stopped.issue).toContain("材料」还差 1 点");
  expect(left(mod, original)).toEqual([12, 4, 2]);
});

it("protects a roll that funds a secondary pool using only the actual rounded fee", async () => {
  const p = example("联合购点");
  const d = p.def;
  d.manifest.specVersion = "0.2.19";
  d.rules.pool.jointCosts![0] = {
    pool: "supply",
    basis: "rank",
    cost: 2,
    unit: { size: 3, rounding: "floor" },
  };
  const supply = d.rules.extraPools![0];
  supply.budget = 0;
  supply.budgetRoll = { target: "practiceDie", multiplier: 1 };
  d.rules.pool.budget = 7;
  delete d.rules.pool.budgetRoll;
  delete d.rules.pool.extraBudgetRolls;
  const { mod } = await compile(p);
  const active = run(
    mod,
    { ...begin(mod), mode: "fixed", pending: "2 5" },
    { action: "roll.page", payload: {} },
    next,
    set(3, "repair"),
  );
  const practice = mod.rules.extraRolls![0];
  expect(rerollProblem(mod.rules, active.draft, practice)).toContain(
    "材料」至少退回 1 点",
  );
  const below = run(mod, active, set(2, "repair"));
  expect(rerollProblem(mod.rules, below.draft, practice)).toBe("");
  verifyDraft(mod, below.draft);
});
