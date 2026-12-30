import { readFileSync } from "node:fs";
import { starterProject, starters } from "../../src/studio/start";
import { compile } from "../../src/studio/project";
import { act, newTrial, type Trial } from "../../src/studio/trial";
import { callMove, currentCall, type CallPort } from "../../src/subflowState";
import type { Action, Draft } from "../../src/engine";
import { verifyCharacter } from "../../src/backup";
export function lettersProject() {
  const p = starterProject(starters.find((s) => s.name === "嵌套随机经历")!);
  Object.assign(p.def.manifest, {
    name: "雾海来信",
    id: "tcw.exercises.mistmail",
    version: "1.0.0",
    license: "Apache-2.0",
  });
  p.template = new Uint8Array(readFileSync("examples/cases/mist-mail.pdf"));
  p.def.pdf.mode = "editable";
  p.def.pdf.bindings = [
    { field: "name", source: "name", type: "text" },
    { field: "day", source: "shift", type: "checkbox", equals: "day" },
    { field: "night", source: "shift", type: "checkbox", equals: "night" },
    { field: "sight", source: "sight", type: "integer" },
    { field: "story", source: "story", type: "text" },
    { field: "beacon", source: "story", column: "beacon", type: "text" },
    { field: "friend", source: "friend", type: "text" },
    { field: "reply", source: "reply", type: "text" },
  ];
  return p;
}

export async function mistMail() {
  const project = lettersProject();
  const { mod, bytes } = await compile(project);
  const input = (target: string, value: string): Action => ({
    action: "input.set",
    payload: { target, value },
  });
  const choose = (target: string, value: string): Action => ({
    action: "choice.set",
    payload: { target, value },
  });
  const draw: Action = {
    action: "choice.generate",
    payload: { target: "story", onward: true },
  };
  const friend: Action = {
    action: "choice.generate",
    payload: { target: "friend", onward: true },
  };
  const open: Action = { action: "subflow.open", payload: { target: "write" } };
  const run = (trial: Trial, ...actions: Action[]) =>
    actions.reduce(
      (t, a) =>
        act(mod, t, a, () => {
          throw Error("固定序列以外的抽取");
        }),
      trial,
    );
  const move = (t: Trial, port: CallPort) =>
    run(t, callMove(currentCall(mod, t.draft)!, port));
  const start = (shift: string, pending: string) =>
    run(
      { ...newTrial(mod), mode: "fixed", pending },
      input("name", "白露"),
      choose("shift", shift),
      open,
    );
  const finish = (t: Trial, note: string) => {
    const result = run(move(run(t, input("reply", note)), "confirm"), {
      action: "exit",
      payload: { port: "confirm" },
    });
    verifyCharacter(mod, result.draft, true);
    return result;
  };
  const waiting = run(start("day", "1 1 4"), draw);
  const completed = finish(waiting, "我会沿着羽毛的方向寻找那座岛。");
  const night = finish(
    run(start("night", "4"), draw),
    "两短一长，愿你也听到我的回音。",
  );
  const stopped = run(start("day", "5 3"), draw);
  const empty = run(
    move(run(stopped, choose("story", "port")), "next"),
    friend,
  );
  const manual = finish(
    move(run(empty, choose("friend", "clerk")), "next"),
    "一封普通的回信，请寄往港口。",
  );
  const paused = run(
    move(run(waiting, input("reply", "留给下一班。")), "confirm"),
    choose("shift", "night"),
  );
  const resumed = run(paused, choose("shift", "day"), {
    action: "exit",
    payload: { port: "confirm" },
  });
  const examples: [string, Trial][] = [
    ["绕过空栈桥，停在回信", waiting],
    ["白班收到鸥羽", completed],
    ["夜班自动选中唯一同行人", night],
    ["外海转回声礁，重试用尽", stopped],
    ["码头手选后同行人无候选", empty],
    ["手选邮差完成", manual],
    ["换班暂停", paused],
    ["恢复白班，不重新抽取", resumed],
  ];
  const stored = (draft: Draft) =>
    verifyCharacter(mod, draft, draft.node === "finish");
  for (const [, t] of examples) stored(t.draft);
  return {
    project,
    mod,
    bytes,
    examples,
    waiting,
    completed,
    night,
    stopped,
    empty,
    manual,
    paused,
    resumed,
  };
}
