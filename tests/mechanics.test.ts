import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  create,
  dispatch,
  verifyDraft,
  problems,
  project,
  type Action,
  type Draft,
} from "../src/engine";
import { changes, editDraft, appendRevision } from "../src/revisions";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import {
  compile,
  fromMod,
  packProject,
  unpackProject,
  requireSpec,
  checkProject,
} from "../src/studio/project";
import {
  createControl,
  removeDefinition,
  choiceRow,
  removeSkillReferences,
} from "../src/studio/components";
import {
  balance,
  diceRange,
  effectiveRoll,
  rollRules,
  poolRules,
} from "../src/mechanics";
import { validate } from "../src/loader";
import type { Mod } from "../src/contracts";
const template = readFileSync("public/starlight.trpgmod");
const prepare = async () => {
  const p = await fromMod(template, true);
  const { pages, rules: r, tables } = p.def;
  const [a, b] = tables.skills;
  pages[0].components.push(createControl(p.def, "roll"));
  pages[2].components.push(createControl(p.def, "pool"));
  Object.assign(r.roll, { rerolls: 1, expression: "4d6kh3", skill: a.id });
  Object.assign(r.extraRolls![0], {
    expression: "(2d6+6)*5",
    keep: "highest",
    skill: b.id,
  });
  Object.assign(r.extraPools![0], {
    budget: 5,
    targets: [{ skill: a.id, max: 5 }],
  });
  r.pool.targets = [{ skill: a.id, max: 4 }, { skill: b.id }];
  return p;
};
const next = (
  m: Mod,
  d: Draft,
  a: Action,
  faces: number[] = [],
  edit = false,
) =>
  dispatch(
    m,
    d,
    {
      ...a,
      draftId: d.draftId,
      expectedRevision: d.revision,
      actionId: "op" + d.revision,
    },
    () => faces.shift()!,
    edit,
  ).draft;

it("keeps independent dice and reroll history, checks caps before drawing, replays deterministic results", async () => {
  const p = await prepare();
  const { mod: m, bytes } = await compile(unpackProject(packProject(p)));
  expect(m.manifest.specVersion).toBe("0.2.3");
  const [a, b] = rollRules(m.rules);
  let d = create(m, "pair");
  const reroll: Action = { action: "reroll", payload: { target: a.target } };
  expect(() => next(m, d, reroll)).toThrow("ROLL_LOCKED");
  d = next(m, d, { action: "roll.page", payload: {} }, [1, 2, 4, 6, 4, 2]);
  expect(d.rolls.map((r) => r.total)).toEqual([12, 60]);
  expect(() => next(m, d, { action: "roll.page", payload: {} })).toThrow(
    "ROLL_LOCKED",
  );
  expect(() =>
    next(m, d, { action: "roll", payload: { target: a.target } }),
  ).toThrow("ROLL_LOCKED");
  const first = d;
  d = next(m, d, reroll, [1, 2, 3, 1]);
  expect(
    dispatch(
      m,
      d,
      {
        ...reroll,
        draftId: d.draftId,
        expectedRevision: first.revision,
        actionId: "op" + first.revision,
      },
      () => {
        throw Error("Retry consumed a die");
      },
    ).draft,
  ).toBe(d);
  d = next(m, d, { action: "reroll", payload: { target: b.target } }, [1, 1]);
  expect(d.rolls.map((r) => r.total)).toEqual([12, 60, 6, 40]);
  expect(effectiveRoll(b, d.rolls)?.total).toBe(60);
  expect(d.snapshot.values[a.target]).toBe(6);
  expect(d.snapshot.values[b.target]).toBe(60);
  expect(d.snapshot.skills.map((s) => s.total - s.base)).toEqual([6, 60]);
  expect(() => next(m, d, reroll)).toThrow("ROLL_LOCKED");
  expect(() =>
    next(m, editDraft(m, first), reroll, [1, 2, 3, 4], true),
  ).toThrow("ROLL_LOCKED");
  const copy = unpackCharacter(packCharacter(d, false, bytes));
  await verifyBackup(copy, bytes);
  expect(copy.draft.rolls).toEqual(d.rolls);
  for (const mutate of [
    (d: Draft) => d.rolls[0].faces.push(1),
    (d: Draft) => (d.rolls[0].faces[0] = 7),
    (d: Draft) => d.rolls[0].total++,
    (d: Draft) => d.rolls.push(d.rolls[0]),
    (d: Draft) => (d.rolls[0].id = "unknown"),
  ]) {
    const tampered = structuredClone(d);
    mutate(tampered);
    expect(() => verifyDraft(m, tampered)).toThrow("SAVE_ROLL_INVALID");
  }
});
it("isolates point pools on a shared skill, persists refunds, enforces eligibility, insufficient budgets and per-pool completion", async () => {
  const p = await prepare();
  const r = p.def.rules,
    extra = r.extraPools![0];
  const [observe, note] = p.def.tables.skills;
  r.modifiers = [
    {
      id: "extraBoost",
      label: "奖励",
      target: note.id,
      when: "spent == 0 and remaining == 0 and roll == 60",
      amount: "3",
      pool: extra.id,
      rollTarget: r.extraRolls![0].target,
    },
  ];
  const { mod: m, bytes } = await compile(p);
  let d = create(m, "pool");
  const send = (a: Action, faces?: number[]) => (d = next(m, d, a, faces));
  send({
    action: "input.set",
    payload: { target: m.model.fields[0].id, value: "远行者" },
  });
  send({ action: "roll.page", payload: {} }, [1, 2, 4, 6, 4, 2]);
  const go = () => send({ action: "exit", payload: { port: "confirm" } });
  go();
  send({
    action: "choice.set",
    payload: { target: r.choice, value: m.tables.choices[0].id },
  });
  go();
  function put(pool: string, target: string, amount: number) {
    send({ action: "allocation.set", payload: { pool, target, amount } });
  }
  expect(() => put(extra.id, note.id, 1)).toThrow("ALLOCATION_INVALID");
  expect(() => put(r.pool.id, observe.id, 5)).toThrow("ALLOCATION_LIMIT");
  put(r.pool.id, observe.id, 4);
  put(r.pool.id, note.id, 2);
  put(extra.id, observe.id, 5);
  expect(d.snapshot.skills[0].spent).toBe(9);
  expect(
    d.snapshot.skills[1].sources.some((e) => e.source === "extraBoost"),
  ).toBe(true);
  const before = d;
  expect(() => put(extra.id, observe.id, 6)).toThrow("POOL_INSUFFICIENT");
  expect(d).toBe(before);
  put(extra.id, observe.id, 0);
  expect(balance(r, d, extra)).toBe(5);
  expect(d.snapshot.remaining).toBe(0);
  expect(problems(m, d)).toHaveLength(1);
  expect(changes(before, d).some((x) => x.label.includes(extra.label))).toBe(
    true,
  );
  put(extra.id, observe.id, 5);
  expect(problems(m, d)).toEqual([]);
  go();
  go();
  const copy = unpackCharacter(packCharacter(d, true, bytes));
  await verifyBackup(copy, bytes);
  expect(copy.draft.allocations).toEqual(d.allocations);
  copy.draft.allocations![extra.id][note.id] = 0;
  expect(() => verifyDraft(m, copy.draft)).toThrow("SAVE_ALLOCATION_INVALID");
});
it("retains the source of a contribution when the total is unchanged, including a versioned backup", async () => {
  const p = await prepare();
  const r = p.def.rules;
  r.extraPools![0].targets = undefined;
  const { mod: m, bytes } = await compile(p);
  const [a, b] = m.tables.skills;
  const [x, y] = poolRules(m.rules);
  let d = create(m, "swap");
  function input(action: Action, dice?: number[], editing = false) {
    d = next(m, d, action, dice, editing);
  }
  function exit() {
    input({ action: "exit", payload: { port: "confirm" } });
  }
  function put(pool: string, target: string, amount: number) {
    input({ action: "allocation.set", payload: { pool, target, amount } });
  }
  input({
    action: "input.set",
    payload: { target: m.model.fields[0].id, value: "月白" },
  });
  input({ action: "roll.page", payload: {} }, [6, 6, 5, 3, 4, 2]);
  exit();
  input({
    action: "choice.set",
    payload: { target: r.choice, value: m.tables.choices[0].id },
  });
  exit();
  const node = d.node;
  put(x.id, a.id, 4);
  put(x.id, b.id, 2);
  put(y.id, a.id, 2);
  put(y.id, b.id, 3);
  exit();
  exit();
  const v1 = d;
  d = editDraft(m, d);
  input({ action: "edit.jump", payload: { target: node } }, [], true);
  put(x.id, a.id, 3);
  put(x.id, b.id, 3);
  put(y.id, b.id, 2);
  put(y.id, a.id, 3);
  exit();
  exit();
  expect(d.snapshot.skills).toEqual(v1.snapshot.skills);
  expect(changes(v1, d)).toHaveLength(4);
  expect(changes(v1, d)[0]).toEqual({
    label: a.name + " · " + x.label + "投入",
    before: 4,
    after: 3,
  });
  const timeline = appendRevision(v1, undefined, 100);
  const data = unpackCharacter(
    packCharacter(d, true, bytes, {
      ancestors: timeline.past,
      stamp: timeline.head,
    }),
  );
  await verifyBackup(data, bytes);
  expect(data.history?.ancestors[0].draft.allocations).toEqual(v1.allocations);
  expect(data.draft.rolls).toEqual(v1.rolls);
});
it("creates independent choice groups, preserves linked effects, and cleans up unused definitions", async () => {
  const p = await prepare();
  const { def: d } = p;
  const item = createControl(d, "choice");
  if (item.type !== "choice") throw Error();
  d.pages[0].components.push(item);
  const opt = choiceRow(d, item.bind, "背景一");
  d.tables.choices.push(opt);
  d.rules.effects.push({
    target: d.tables.skills[0].id,
    source: opt.id,
    add: 5,
  });
  const { mod: m } = await compile(p);
  const input = (id: string) =>
    next(m, create(m, "groups"), {
      action: "choice.set",
      payload: { target: item.bind, value: id },
    });
  expect(() => input(d.tables.choices[0].id)).toThrow("CHOICE_INVALID");
  expect(input(opt.id).snapshot.skills[0].sources[0].add).toBe(5);
  d.pages[0].components.pop();
  removeDefinition(d, item);
  expect(d.tables.choices.some((v) => v.id === opt.id)).toBe(false);
  const extra = d.pages[0].components.pop()!;
  removeDefinition(d, extra);
  const pool = d.pages[2].components.pop()!;
  removeDefinition(d, pool);
  expect(poolRules(d.rules).length).toBe(1);
  expect(rollRules(d.rules).length).toBe(1);
  expect(checkProject(d)).toBe("");
  removeSkillReferences(d, d.tables.skills[0].id);
  expect(d.rules.roll.skill).toBeUndefined();
});
it("keeps prior formats strict, reports unreachable budgets in Studio, accepts unfinished drafts", async () => {
  const p = await prepare();
  const { def: d } = p;
  requireSpec(d, "0.2.1");
  expect(d.manifest.specVersion).toBe("0.2.3");
  const rule = d.rules.extraRolls![0];
  rule.expression = "2d";
  expect(
    unpackProject(packProject(p)).def.rules.extraRolls![0].expression,
  ).toBe("2d");
  expect(checkProject(d)).toContain("骰点公式");
  rule.expression = "3d6";
  d.manifest.specVersion = "0.2.2";
  expect(() => validate(d)).toThrow("specVersion");
  d.manifest.specVersion = "0.2.3";
  const pool = d.rules.extraPools![0];
  pool.targets![0].max = 4;
  expect(checkProject(d)).toContain("最多能分配");
  expect(() => validate(d)).toThrow("最多能分配");
  pool.spendAll = false;
  expect(checkProject(d)).toBe("");
  pool.targets!.push({ skill: "wrong" });
  expect(() => validate(d)).toThrow("targets");
  expect(diceRange("4d6kh3")).toEqual({ min: 3, max: 18 });
  expect(diceRange("(2d6+6)*5")).toEqual({ min: 40, max: 90 });
  for (const expr of ["2d6!", "100d1000", "2d6/4", "1d6+3d4kh5", "1d6*-4"])
    expect(() => diceRange(expr)).toThrow();
  const old = await fromMod(template);
  const { mod } = await compile(old);
  const initial = create(mod, "test");
  expect(initial.snapshot).toEqual(project(mod, initial));
  const rolled = next(
    mod,
    initial,
    { action: "roll", payload: { target: mod.rules.roll.target } },
    [3, 4, 5],
  );
  expect(() =>
    next(mod, rolled, {
      action: "reroll",
      payload: { target: mod.rules.roll.target },
    }),
  ).toThrow("ROLL_LOCKED");
});
