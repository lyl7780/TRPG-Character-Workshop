import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { compileModifier } from "../src/formula";
import { complete, run } from "./scenario";
import {
  fromMod,
  compile,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { editDraft } from "../src/revisions";
import { dispatch, editRoute } from "../src/engine";

const template = readFileSync("public/starlight.trpgmod");
const rule = {
  id: "focus",
  target: "skill.observe",
  label: "专注",
  when: "roll >= 10 and spent >= 2 or bonus < 0",
  amount: "min(3, floor(spent / 2))",
};
const values = {
  roll: 12,
  spent: 5,
  paid: 5,
  bonus: 2,
  base: 1,
  remaining: 1,
  source: 0,
};
it("evaluates typed expressions with precedence, identity and rounding", () => {
  expect(compileModifier(rule)(values)).toBe(2);
  expect(compileModifier(rule)({ ...values, roll: 8 })).toBeUndefined();
  expect(compileModifier(rule)({ ...values, roll: 8, bonus: -1 })).toBe(2);
  expect(
    compileModifier({ ...rule, identity: "test" })(values),
  ).toBeUndefined();
  expect(
    compileModifier({
      ...rule,
      when: "not (roll < 12 || spent != 5) && remaining == 1",
      amount: "max(-3,ceil((base + bonus) / 2)) * -2 + 1",
    })(values),
  ).toBe(-3);
});
it("diagnoses invalid or ambiguous formulas before play", () => {
  for (const amount of [
    "roll / 2",
    "floor(roll / 0)",
    "floor(roll / spent)",
    "2d6",
    "base * spent * roll * bonus",
    "base >= 2",
    "min(1)",
    "roll +",
    "constructor",
    "(1+2",
    "",
  ])
    expect(() => compileModifier({ ...rule, amount }), amount).toThrow();
  for (const when of [
    "spent",
    "roll > 2 > 0",
    "bonus == 2 or missing > 0",
    "a".repeat(161),
  ])
    expect(() => compileModifier({ ...rule, when }), when).toThrow();
});
it("preserves unfinished projects, validates versions and reverts bonuses on point changes", async () => {
  const p = await fromMod(template, true);
  expect((await compile(p)).mod.manifest.specVersion).toBe("0.1.0");
  p.def.rules.modifiers = [{ ...rule, when: "remaining == 0 and spent >= 2" }];
  await expect(compile(p)).rejects.toThrow("specVersion");
  p.def.manifest.specVersion = "0.2.0";
  const broken = structuredClone(p);
  broken.def.rules.modifiers![0].when = "spent >";
  await expect(compile(unpackProject(packProject(broken)))).rejects.toThrow(
    "第 8 位",
  );
  const { mod, bytes } = await compile(unpackProject(packProject(p)));
  const s = run(mod);
  s.exit();
  s.choose(0);
  s.exit();
  s.spend(0, 4);
  const before = s.draft.snapshot.skills[0].total;
  expect(s.spend(1, 2).snapshot.skills[0].total).toBe(before + 2);
  expect(s.spend(1, 1).snapshot.skills[0].total).toBe(before);
  expect(s.spend(1, 2).snapshot.skills[0].sources.at(-1)).toEqual({
    source: "focus",
    target: "skill.observe",
    add: 2,
  });
  const finished = complete(mod);
  await verifyBackup(
    unpackCharacter(packCharacter(finished, true, bytes)),
    bytes,
  );
  expect(finished.rolls).toHaveLength(1);
});
it("allows only editing sessions to jump to reachable pages, keeping valid backup paths", async () => {
  const { mod, bytes } = await compile(await fromMod(template, true));
  const head = complete(mod),
    d = editDraft(mod, head);
  const jump = (target: string, editing = true) =>
    dispatch(
      mod,
      d,
      {
        action: "edit.jump",
        payload: { target },
        draftId: d.draftId,
        actionId: "jump",
        expectedRevision: d.revision,
      },
      () => {
        throw Error("rerolled");
      },
      editing,
    ).draft;
  expect(() => jump("study", false)).toThrow("仅编辑");
  for (const id of ["check", "repair", "finish", "unknown"])
    expect(() => jump(id)).toThrow("步骤");
  for (const step of editRoute(mod)) {
    const next = jump(step.id);
    expect(next.rolls).toEqual(head.rolls);
    await verifyBackup(
      unpackCharacter(packCharacter(next, false, bytes)),
      bytes,
    );
  }
});
