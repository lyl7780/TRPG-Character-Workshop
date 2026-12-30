import { growthExamples } from "./growth";
import { compile } from "../../src/studio/project";
import { verifyCharacter } from "../../src/backup";
import { beginGrowth } from "../../src/growth";
import { type Action, dispatch, type Draft } from "../../src/engine";

export async function checkExamples() {
  const source = (await growthExamples()).journal;
  const project = structuredClone(source.project);
  Object.assign(project.def.manifest, {
    specVersion: "0.2.27",
    version: "1.2.0",
    description:
      "每轮可花 1 见闻检定灵感，免费检定调查，再用剩余额度直接提升记录。每提高 1 点灵感，研习预算增加 4 点。",
  });
  project.def.rules.growth = {
    label: "见闻",
    budget: 2,
    targets: [
      {
        record: "insight",
        cost: 1,
        limit: 4,
        check: { expression: "1d100", compare: "gt", bound: 95, gain: "1d6" },
      },
      {
        record: "investigate",
        cost: 0,
        limit: 6,
        check: { expression: "1d20", compare: "lte", threshold: 8, gain: 2 },
      },
      { record: "note", cost: 1, limit: 8 },
    ],
  };
  const { mod, bytes } = await compile(project);
  const role = { ...source.role, lock: mod.lock };
  verifyCharacter(mod, role, true);
  const step = (d: Draft, a: Action, faces: number[] = []) => {
    let at = 0;
    const next = dispatch(
      mod,
      d,
      {
        ...a,
        actionId: "check" + d.revision,
        draftId: d.draftId,
        expectedRevision: d.revision,
      },
      () => {
        if (at >= faces.length) throw Error("缺少检定骰面");
        return faces[at++];
      },
      true,
    ).draft;
    if (at !== faces.length) throw Error("有未使用的骰面");
    return next;
  };
  const run = (target: string): Action => ({
    action: "growth.check",
    payload: { target },
  });
  const initial = beginGrowth(mod, role);
  const exact = step(initial, run("insight"), [9]);
  const failed = step(exact, run("investigate"), [9]);
  const start = step(initial, run("insight"), [76, 6]);
  const second = step(start, run("investigate"), [8]);
  const pending = step(
    step(second, {
      action: "growth.set",
      payload: { target: "note", amount: 1 },
    }),
    { action: "growth.session", payload: { value: "雨后登塔" } },
  );
  const complete = step(pending, { action: "growth.commit", payload: {} });
  verifyCharacter(mod, failed, false);
  verifyCharacter(mod, pending, false);
  verifyCharacter(mod, complete, true);
  return {
    project,
    mod,
    bytes,
    role,
    initial,
    failed,
    pending,
    complete,
    step,
    run,
    start,
    second,
    exact,
    source,
  };
}
