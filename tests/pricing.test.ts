import { expect, it } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  affordable,
  bill,
  costTo,
  pricingProblem,
  spendable,
  totalCost,
  type Tier,
} from "../src/pricing";
import { poolRules, balance } from "../src/mechanics";
import {
  create,
  dispatch,
  verifyDraft,
  problems,
  type Draft,
  type Action,
} from "../src/engine";
import { editDraft, appendRevision } from "../src/revisions";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { validate, loadMod } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import { createControl, createRollSet } from "../src/studio/components";
import { addRecord, newTable } from "../src/studio/records";
import {
  compile,
  checkProject,
  fromMod,
  packProject,
  unpackProject,
  requireSpec,
} from "../src/studio/project";
import { act, newTrial, remember, replay } from "../src/studio/trial";

const rates = [
  { from: 1, cost: 1 },
  { from: 3, cost: 2 },
  { from: 5, cost: 4 },
];
function sample() {
  const p = starterProject(starters[0]);
  const d = p.def;
  const t = newTable(d, "旅艺", "numbers");
  const a = addRecord(t, "辨路"),
    b = addRecord(t, "抄写");
  a.base = 8;
  d.pages[0].components.push(createControl(d, "pool"));
  const pool = d.rules.pool;
  Object.assign(pool, {
    label: "研习点",
    budget: 10,
    pricing: structuredClone(rates),
    targets: [
      { skill: a.id, max: 5 },
      { skill: b.id, max: 3 },
    ],
  });
  requireSpec(d, "0.2.5");
  return { p, d, a, b, pool };
}
function patch(data: Uint8Array, file: string, mutate: (value: any) => void) {
  const archive = unzipSync(data);
  const value = JSON.parse(strFromU8(archive[file]));
  mutate(value);
  archive[file] = strToU8(JSON.stringify(value));
  return zipSync(archive);
}
const buy = (pool: string, target: string, amount: number): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const confirm: Action = { action: "exit", payload: { port: "confirm" } };

it("prices the ranks inside each interval and reverses those intervals on a refund", () => {
  const pool = { pricing: rates };
  expect(Array.from({ length: 7 }, (_, i) => costTo(pool, i))).toEqual([
    0, 1, 2, 4, 6, 10, 14,
  ]);
  expect(bill(pool, 5, 1)).toEqual([
    { start: 5, end: 5, cost: 4 },
    { start: 3, end: 4, cost: 2 },
    { start: 2, end: 2, cost: 1 },
  ]);
  expect(totalCost(pool, { a: 4, b: 2 })).toBe(8);
  expect(affordable(pool, 9, 10)).toBe(4);
  expect(affordable(pool, 100, 3)).toBe(3);
  expect(costTo({}, 10000)).toBe(10000);
  expect(spendable({}, [1, 3, 2], 10)).toBe(6);
  expect(
    spendable(
      { pricing: [{ from: 1, cost: 2 }] },
      Array(500).fill(10000),
      9999,
    ),
  ).toBe(9998);
  expect(
    spendable(
      {
        pricing: Array.from({ length: 32 }, (_, i) => ({
          from: i + 1,
          cost: 1,
        })),
      },
      [10000],
      10000,
    ),
  ).toBe(10000);
  expect(
    spendable({ pricing: [{ from: 1, cost: 10000 }] }, [10000], 9999),
  ).toBe(0);
});
it("matches exhaustive allocations including decreasing prices, caps and partially purchased ranks", () => {
  // Independent, level-at-a-time oracle. Keep the search spaces small enough
  // to enumerate each possible combination of purchases, including no change.
  let checks = 0;
  for (let first = 1; first <= 4; first++)
    for (let next = 1; next <= 4; next++)
      for (let last = 1; last <= 3; last++) {
        const pool = {
          pricing: [
            { from: 1, cost: first },
            { from: 2, cost: next },
            { from: 4, cost: last },
          ],
        };
        const price = (rank: number) =>
          [first, next, next, last, last]
            .slice(0, rank)
            .reduce((a, b) => a + b, 0);
        for (const caps of [
          [1, 4, 2],
          [4, 0, 5],
          [3, 2, 5],
          [0, 0, 0],
        ]) {
          for (const ranks of [
            undefined,
            caps.map((n) => Math.max(0, n - 2)),
          ]) {
            let totals = [0];
            for (const [i, cap] of caps.entries()) {
              const initial = ranks?.[i] ?? 0;
              totals = totals.flatMap((t) =>
                Array.from(
                  { length: cap - initial + 1 },
                  (_, n) => t + price(initial + n) - price(initial),
                ),
              );
            }
            for (let budget = 0; budget <= 25; budget++) {
              const best = Math.max(...totals.filter((n) => n <= budget));
              if (spendable(pool, caps, budget, ranks) !== best)
                throw Error(
                  JSON.stringify({ pool, caps, ranks, budget, best }),
                );
              checks++;
            }
          }
        }
      }
  expect(checks).toBe(9984);
});
it("rejects gaps in mandatory spending even where the sum of per-item caps looks sufficient", async () => {
  const { p, d, pool } = sample();
  pool.pricing = [{ from: 1, cost: 2 }];
  pool.budget = 7;
  expect(checkProject(d)).toContain("最多能分配 6 点");
  expect(() => validate(d)).toThrow("最多能分配 6 点");
  d.rules.validation.spendAll = false;
  expect(checkProject(d)).toBe("");
  await compile(p);
  d.rules.validation.spendAll = true;
  pool.budget = 8;
  expect(checkProject(d)).toBe("");
  pool.budget = 0;
  expect(checkProject(d)).toBe("");
  for (const pricing of [
    [],
    [{ from: 2, cost: 1 }],
    [{ from: 1, cost: 0 }],
    [{ from: 1, cost: 0.5 }],
    [{ from: 1, cost: 10001 }],
    [...rates, { from: 4, cost: 1 }],
    [...rates, { from: 5, cost: 1 }],
    Array.from({ length: 33 }, (_, i) => ({ from: i + 1, cost: 1 })),
  ] as Tier[][]) {
    pool.pricing = pricing;
    expect(pricingProblem(pool)).not.toBe("");
    expect(checkProject(d)).not.toBe("");
  }
});
it("isolates prices by pool, recalculates earned levels and actual spending, and records only committed differences", async () => {
  const { p, d, pool, a, b } = sample();
  d.pages[0].components.push(createControl(d, "pool"));
  const other = d.rules.extraPools![0];
  Object.assign(other, {
    budget: 6,
    pricing: [{ from: 1, cost: 3 }],
    targets: [{ skill: a.id }],
  });
  createRollSet(
    d,
    d.pages[0].id,
    [{ name: "起步", skill: a.id }],
    "1d6",
    0,
    false,
  );
  d.rules.modifiers = [
    {
      id: "extra",
      label: "加值",
      target: a.id,
      when: "spent == 4 and remaining == 4 and paid == 6",
      amount: "floor(paid / 3)",
    },
    {
      id: "other",
      label: "另池",
      target: a.id,
      pool: other.id,
      when: "spent == 2 and paid == 6",
      amount: "1",
    },
  ];
  const { mod: m, bytes } = await compile(unpackProject(packProject(p)));
  const [main, second] = poolRules(m.rules);
  expect(main.pricing).toEqual(rates);
  expect(second.pricing).toEqual(other.pricing);
  let state = create(m, "buyer");
  const request = (action: Action) => ({
    ...action,
    draftId: state.draftId,
    expectedRevision: state.revision,
    actionId: "op" + state.revision,
  });
  const send = (action: Action) =>
    (state = dispatch(m, state, request(action), () => 4).draft);
  send({ action: "input.set", payload: { target: "name", value: "旅人" } });
  send({ action: "roll.page", payload: {} });
  const req = request(buy(pool.id, a.id, 5));
  send(buy(pool.id, a.id, 5));
  expect(state.snapshot.remaining).toBe(0);
  expect(dispatch(m, state, req, () => 4).draft).toBe(state);
  const before = state;
  expect(() => send(buy(pool.id, b.id, 1))).toThrow("POOL_INSUFFICIENT");
  expect(() => send(buy(other.id, b.id, 1))).toThrow("ALLOCATION_INVALID");
  expect(state).toBe(before);
  send(buy(pool.id, a.id, 1));
  expect(state.snapshot.remaining).toBe(9);
  expect(() => send(buy(pool.id, b.id, 4))).toThrow("ALLOCATION_LIMIT");
  send(buy(pool.id, a.id, 4));
  send(buy(pool.id, a.id, 4));
  send(buy(other.id, a.id, 2));
  expect(state.snapshot.skills[0]).toMatchObject({
    base: 8,
    spent: 6,
    total: 21,
  });
  expect(balance(m.rules, state, second)).toBe(0);
  expect(state.purchases?.map((e) => e.delta)).toEqual([10, -9, 5, 6]);
  expect(problems(m, state)).toEqual(["请分配剩余的 4 点研习点"]);
  send(buy(pool.id, b.id, 3));
  expect(state.snapshot.skills[0].total).toBe(19);
  expect(problems(m, state)).toEqual([]);
  send(confirm);
  verifyDraft(m, state);
  const head = state;
  state = editDraft(m, head);
  send(buy(pool.id, b.id, 0));
  send(buy(pool.id, a.id, 5));
  send(confirm);
  expect(state.purchases?.map((e) => e.delta)).toEqual([
    10, -9, 5, 6, 4, -4, 4,
  ]);
  const timeline = appendRevision(head, undefined, 100);
  const saved = packCharacter(state, true, bytes, {
    ancestors: timeline.past,
    stamp: timeline.head,
  });
  const restored = unpackCharacter(saved);
  await verifyBackup(restored, bytes);
  expect(restored.draft.purchases).toEqual(state.purchases);
  expect(restored.history!.ancestors[0].draft.purchases).toEqual(
    head.purchases,
  );
  const snapshot = unpackCharacter(packCharacter(state, true));
  await verifyBackup(snapshot, bytes);
  const reopened = editDraft(m, snapshot.draft);
  expect(() =>
    dispatch(
      m,
      reopened,
      { ...req, expectedRevision: reopened.revision },
      () => 4,
    ),
  ).toThrow("ACTION_CONFLICT");
  for (const mutate of [
    (v: Draft) => delete v.purchases,
    (v: Draft) => v.purchases![1].delta++,
    (v: Draft) => v.purchases![1].from--,
    (v: Draft) => (v.purchases![2].pool = other.id),
    (v: Draft) => (v.purchases![2].revision = v.purchases![1].revision),
    (v: Draft) => (v.purchases![2].actionId = v.purchases![1].actionId),
    (v: Draft) => (v.purchases![1].target = "missing"),
    (v: Draft) => v.purchases!.pop(),
    (v: Draft) => (v.purchases![1].revision = state.revision + 1),
  ]) {
    const altered = unpackCharacter(patch(saved, "character.json", mutate));
    await expect(verifyBackup(altered, bytes)).rejects.toThrow(
      "SAVE_PURCHASE_INVALID",
    );
  }
  const altered = unpackCharacter(
    patch(
      saved,
      "history/versions.json",
      (h) => h.ancestors[0].draft.purchases[1].delta++,
    ),
  );
  await expect(verifyBackup(altered, bytes)).rejects.toThrow(
    "SAVE_PURCHASE_INVALID",
  );
});
it("rejects an overspent intermediate balance even after the final amount is refunded", async () => {
  const { p, pool, a, b } = sample();
  const { mod } = await compile(p);
  const d = create(mod, "overdraw");
  const steps = [
    { target: a.id, from: 0, to: 5, delta: 10 },
    { target: b.id, from: 0, to: 1, delta: 1 },
    { target: b.id, from: 1, to: 0, delta: -1 },
    { target: a.id, from: 5, to: 0, delta: -10 },
  ];
  d.purchases = steps.map((item, i) => ({
    ...item,
    pool: pool.id,
    actionId: "k" + i,
    revision: i + 1,
  }));
  d.revision = 4;
  expect(() => verifyDraft(mod, d)).toThrow("SAVE_PURCHASE_INVALID");
});
it("keeps flat MODs and saves compatible, round-trips graded prices and prevents undeclared price rules", async () => {
  const { p, d, pool, a } = sample();
  const { bytes } = await compile(p);
  const round = await fromMod(bytes);
  expect(round.def.rules.pool.pricing).toEqual(pool.pricing);
  const file = d.manifest.files.rules;
  expect(
    JSON.parse(strFromU8(unzipSync(bytes)[file])).pools[0].pricing,
  ).toEqual(rates);
  await expect(
    loadMod(patch(bytes, "manifest.json", (x) => (x.specVersion = "0.2.4"))),
  ).rejects.toThrow("specVersion");
  await expect(
    loadMod(patch(bytes, file, (x) => (x.pools[0].pricing[0].cost = -2))),
  ).rejects.toThrow("MOD_SCHEMA");
  await expect(
    loadMod(patch(bytes, file, (x) => (x.pools[0].pricing[1].from = 1))),
  ).rejects.toThrow("起始等级");
  expect(() =>
    unpackProject(
      patch(
        packProject(p),
        "project.json",
        (x) => (x.def.manifest.specVersion = "0.2.4"),
      ),
    ),
  ).toThrow("0.2.5");
  d.manifest.specVersion = "0.2.4";
  expect(() => packProject(p)).toThrow();
  delete pool.pricing;
  pool.budget = 8;
  d.rules.modifiers = [
    {
      id: "bonus",
      label: "激励",
      target: a.id,
      when: "paid >= 3",
      amount: "1",
    },
  ];
  expect(() => validate(d)).toThrow("specVersion");
  delete d.rules.modifiers;
  const { mod } = await compile(p);
  const ordinary = act(mod, newTrial(mod), buy(pool.id, a.id, 4));
  expect(ordinary.draft.purchases).toBeUndefined();
  expect(ordinary.draft.snapshot.remaining).toBe(4);
  verifyDraft(mod, ordinary.draft);
});
it("shows price-only differences in replay and stops at a newly unaffordable operation", async () => {
  const { p, pool, a } = sample();
  const { mod } = await compile(p);
  const original = remember(
    mod,
    act(mod, newTrial(mod), buy(pool.id, a.id, 4)),
  );
  expect(replay(mod, original).differences).toEqual([]);
  pool.pricing![1].cost = 3;
  const changed = replay((await compile(p)).mod, original);
  expect(changed.differences).toEqual([
    { label: "研习点 · 余额", before: 4, after: 2 },
    { label: "研习点 · 辨路花费", before: 6, after: 8 },
  ]);
  pool.pricing![1].cost = 5;
  p.def.rules.validation.spendAll = false;
  const stopped = replay((await compile(p)).mod, original);
  expect(stopped.issue).toContain("余额不足");
  expect(stopped.trial.draft.purchases).toBeUndefined();
  expect(original.trial.draft.purchases![0].delta).toBe(6);
});
