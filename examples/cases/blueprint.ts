import assert from "node:assert/strict";
import { starterProject, starters } from "../../src/studio/start";
import { compile } from "../../src/studio/project";
import { type Action } from "../../src/engine";
import {
  newTrial,
  act,
  addBlockCheck,
  type Trial,
} from "../../src/studio/trial";
import { capture } from "../../src/studio/trialCases";
import { readBlueprint, writeBlueprint } from "../../src/studio/blueprint";
import { verifyCharacter } from "../../src/backup";

export const nestedFormula = {
  when: "paid >= 4 and (roll >= 8 or remaining == 0)",
  amount: "min(2, floor((base + spent) / 3))",
};
export function observatory(nested = false) {
  const project = starterProject(starters.find((s) => s.name === "分段购点")!);
  const { manifest, rules, tables } = project.def;
  Object.assign(manifest, {
    name: nested ? "星台校勘 · 蓝图版" : "星台校勘 · 单条件",
    id: "tcw.practice.proof",
    version: nested ? "1.0.1" : "1.0.0",
    license: "Apache-2.0",
    description: "原创试跑 · 从单项门槛到分支条件，观察改选职务后调查的变化。",
  });
  const modifier = rules.modifiers![0];
  modifier.label = "星台专精";
  modifier.selected = { field: "role", row: "reader" };
  if (nested)
    Object.assign(
      modifier,
      writeBlueprint(
        readBlueprint({ ...modifier, ...nestedFormula }),
        modifier,
      ),
    );
  const row = tables
    .collections!.find((t) => t.id === "studies")!
    .rows.find((r) => r.id === "search")!;
  row.description = nested
    ? "观星员调查花费满 4 点，且灵感至少 8 或研习点用尽。每满 3 点基础与等级之和，加 1，最多加 2。"
    : "观星员调查花费满 6 点，加 1。";
  return project;
}
export async function blueprintRoutes(nested = false) {
  const project = observatory(nested);
  const { mod, bytes } = await compile(project);
  const run = (t: Trial, ...moves: Action[]) =>
    moves.reduce(
      (before, a) =>
        act(mod, before, a, () => {
          throw Error("固定输入不足");
        }),
      t,
    );
  const next: Action = { action: "exit", payload: { port: "confirm" } },
    back: Action = { action: "exit", payload: { port: "back" } };
  const role = (value: string): Action => ({
    action: "choice.set",
    payload: { target: "role", value },
  });
  const pay = (target: string, amount: number): Action => ({
    action: "allocation.set",
    payload: { pool: "study", target, amount },
  });
  const first = (pending: string) =>
    run(
      { ...newTrial(mod), mode: "fixed", pending },
      { action: "input.set", payload: { target: "name", value: "江榆" } },
      role("reader"),
      { action: "roll.page", payload: {} },
      next,
      pay("search", 4),
    );
  const high = first("4 5"),
    low = first("1 2");
  const full = run(high, pay("note", 2));
  const repeat = run(full, back, next);
  const changed = run(repeat, back, role("scribe"), next);
  const active = nested ? 8 : 7;
  const checks: [string, Trial, number, boolean][] = [
    ["灵感 9，尚余 2 点", high, active, false],
    ["灵感 3，尚余 2 点", low, nested ? 6 : 7, false],
    ["灵感 3，用完点数", run(low, pay("note", 2), next), active, true],
    ["回到本页，不重复增加", run(repeat, next), active, true],
    ["改选抄录员，保留原投入", run(changed, next), 6, true],
    [
      "改回观星员，恢复专精",
      run(changed, back, role("reader"), next, next),
      active,
      true,
    ],
    [
      "调查退回两级，专精撤回",
      run(high, pay("search", 2), pay("note", 4), next),
      4,
      true,
    ],
    [
      "点数已用尽，不能再买一级",
      addBlockCheck(mod, full, {
        kind: "rank",
        target: "study",
        table: "studies",
        row: "search",
        amount: 5,
      }),
      active,
      false,
    ],
  ];
  const cases = checks.map(([name, t, value, done]) => {
    assert.equal(t.draft.snapshot.values.search, value, name);
    assert.equal(t.pending, "");
    verifyCharacter(mod, t.draft, done);
    return capture(mod, t, name);
  });
  return { project, mod, bytes, checks, cases };
}
