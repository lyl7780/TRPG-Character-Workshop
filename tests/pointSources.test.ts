import { it, expect } from "vitest";
import { pointSources } from "../examples/author/pointSources";
import { compile, packProject, unpackProject } from "../src/studio/project";
import {
  create,
  dispatch,
  problems,
  verifyDraft,
  type Action,
} from "../src/engine";
import { balance, fundedBudget, limitFor } from "../src/mechanics";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";

async function practice() {
  const { mod, bytes } = await compile(
    unpackProject(packProject(pointSources())),
  );
  const pool = mod.rules.pool;
  let draft = create(mod, "trial");
  function send(action: Action, face = 60) {
    draft = dispatch(
      mod,
      draft,
      {
        ...action,
        actionId: "a" + draft.revision,
        expectedRevision: draft.revision,
        draftId: draft.draftId,
      },
      () => face,
    ).draft;
  }
  const choose = (value: string) =>
    send({ action: "choice.set", payload: { target: "check", value } });
  const set = (amount: number) =>
    send({
      action: "allocation.set",
      payload: { pool: "training", target: "reading", amount },
    });
  send({ action: "input.set", payload: { target: "name", value: "松川" } });
  choose("keep");
  send({ action: "roll", payload: { target: "raw" } });
  const compare = () => {
    const { edu, calculated, reading, raw } = draft.snapshot.values;
    const budget = fundedBudget(mod.rules, pool, draft.rolls);
    verifyDraft(mod, draft);
    return [
      raw,
      edu,
      calculated,
      budget,
      balance(mod.rules, draft, pool),
      limitFor(pool, "reading", budget),
      reading,
    ];
  };
  return {
    send,
    choose,
    set,
    compare,
    bytes,
    issues: () => problems(mod, draft),
    draft: () => draft,
  };
}

it("uses the enhanced final value in a derived formula and the adopted die in an existing roll-funded pool", async () => {
  const { send, choose, set, compare } = await practice();
  expect(compare()).toEqual([60, 60, 240, 240, 240, 3, 10]);
  choose("raise");
  expect(compare()).toEqual([60, 65, 260, 240, 240, 3, 10]);
  set(2);
  expect(compare()).toEqual([60, 65, 260, 240, 238, 3, 12]);
  choose("keep");
  expect(compare()).toEqual([60, 60, 240, 240, 238, 3, 12]);
  send({ action: "reroll", payload: { target: "raw" } }, 55);
  expect(compare()).toEqual([55, 55, 220, 220, 218, 3, 12]);
  choose("raise");
  expect(compare()).toEqual([55, 60, 240, 220, 218, 3, 12]);
});

it("separates the per-pool hard cap from conditional final-value checks, including edits, refunds and restored data", async () => {
  const { send, choose, set, compare, issues, bytes, draft } = await practice();
  const finish = () => send({ action: "exit", payload: { port: "confirm" } });
  expect(issues()).toEqual([]);
  choose("raise");
  expect(issues()).toEqual([expect.stringContaining("至少为 11")]);
  expect(finish).toThrow("至少为 11");
  set(1);
  expect(issues()).toEqual([]);
  set(3);
  expect(issues()).toEqual([expect.stringContaining("最多为 12")]);
  expect(finish).toThrow("最多为 12");
  expect(() => set(4)).toThrow("ALLOCATION_LIMIT");
  expect(compare()).toEqual([60, 65, 260, 240, 237, 3, 13]);
  choose("keep");
  expect(issues()).toEqual([]);
  expect(compare()).toEqual([60, 60, 240, 240, 237, 3, 13]);
  choose("raise");
  set(2);
  finish();
  const saved = unpackCharacter(packCharacter(draft(), true, bytes));
  await verifyBackup(saved, bytes);
  expect(saved.draft.snapshot.values).toMatchObject({
    edu: 65,
    raw: 60,
    calculated: 260,
    reading: 12,
  });
  expect(saved.draft.ledger).toEqual({ reading: 2 });
});
