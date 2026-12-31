import assert from "node:assert/strict";
import type { Mod } from "../../src/contracts";
import { selection } from "../../src/data";
import { type Action, dispatch } from "../../src/engine";
import { beginGrowth } from "../../src/growth";
import { verifyCharacter } from "../../src/backup";
import { starterProject, starters } from "../../src/studio/start";
import { compile, requireSpec, type Project } from "../../src/studio/project";
import {
  act,
  addBlockCheck,
  newTrial,
  type Trial,
} from "../../src/studio/trial";
import type { Probe } from "../../src/studio/blockChecks";
import { capture, blockSteps } from "../../src/studio/trialCases";
import { mistMail } from "./mistMail";

const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const roll: Action = { action: "roll.page", payload: {} };
const pick = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const invest = (pool: string, target: string, amount: number): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const swap = (row: string): Action => ({
  action: "deck.swap",
  payload: { target: "pair", row },
});
const draw = (target: string): Action => ({
  action: "deck.draw",
  payload: { target },
});
const advance: Probe = { kind: "advance" };
const setup = (template: string, key: string, title: string) => {
  const project = starterProject(starters.find((s) => s.name === template)!);
  Object.assign(project.def.manifest, {
    name: title,
    id: "tcw.matrix." + key,
    license: "Apache-2.0",
    description: "五类机制复测 · " + title,
  });
  return project;
};
function controls(mod: Mod) {
  const run = (t: Trial, ...actions: Action[]) =>
    actions.reduce(
      (prev, action) =>
        act(mod, prev, action, () => {
          throw Error("不应使用未指定的随机数");
        }),
      t,
    );
  const start = (pending: string, ...actions: Action[]) =>
    run(
      { ...newTrial(mod), pending, mode: "fixed" },
      { action: "input.set", payload: { target: "name", value: "闻溪" } },
      ...actions,
    );
  const check = (t: Trial, probe: Probe) => {
    const copy = structuredClone(t);
    const result = addBlockCheck(mod, t, probe);
    assert.deepEqual(t, copy);
    assert.deepEqual(result.draft, copy.draft);
    assert.equal(result.pending, copy.pending);
    return result;
  };
  return { start, run, check };
}

type Scenario = [name: string, t: Trial, willAllow?: boolean];
async function finish(
  title: string,
  project: Project,
  mod: Mod,
  items: Scenario[],
  change: string,
  revise: (p: Project) => void,
) {
  const cases = items.map(([name, t, willAllow]) => {
    const item = capture(mod, t, name);
    verifyCharacter(mod, t.draft, item.recording.finished);
    if (willAllow) assert.ok(blockSteps(item).length);
    return item;
  });
  assert.ok(
    items.some(
      ([, t], i) =>
        !blockSteps(cases[i]).length &&
        cases[i].recording.finished &&
        !t.pending,
    ),
  );
  assert.equal(items.filter(([, , allow]) => allow).length, 1);
  const revision = structuredClone(project);
  Object.assign(revision.def.manifest, {
    version: "1.0.1",
    name: mod.manifest.name + " · 修订",
    description: change,
  });
  revise(revision);
  const revised = (await compile(revision)).mod;
  return {
    title,
    project,
    mod,
    cases,
    items,
    change,
    revision,
    revised,
    stop: items.findIndex(([, , allow]) => allow),
  };
}

export async function survey() {
  const project = setup("按选择启用点数池", "survey", "雾岭勘察队");
  const d = project.def;
  delete d.rules.inactiveRoll;
  d.rules.roll = { id: "reading", target: "weather", expression: "1d100" };
  d.model.fields.push({
    id: "weather",
    label: "测风",
    type: "roll",
    required: true,
  });
  d.pages[0].components.push({ type: "roll", bind: "weather" });
  d.rules.growth = {
    label: "行记",
    budget: 1,
    targets: [
      {
        record: "survey",
        cost: 1,
        limit: 2,
        check: { expression: "1d100", compare: "gt", bound: 95, gain: "1d4" },
      },
    ],
  };
  requireSpec(d, "0.2.27");
  const { mod } = await compile(project);
  const { start, run, check } = controls(mod);
  const observer = pick("role", "observer"),
    scribe = pick("role", "scribe");
  const first = start("76", observer, roll);
  const full = run(
    first,
    next,
    invest("general", "survey", 2),
    invest("special", "survey", 3),
  );
  const changed = run(full, back, scribe, next);
  const restore = run(changed, back, observer, next, next, next);
  const record = run(
    changed,
    { action: "allocation.release", payload: { pool: "special" } },
    invest("office", "note", 1),
    next,
    next,
  );
  assert.equal(full.draft.snapshot.values.survey, 15);
  assert.equal(changed.draft.snapshot.values.survey, 12);
  assert.deepEqual(changed.draft.snapshot.suspended, ["special"]);
  assert.equal(restore.draft.snapshot.values.survey, 15);
  assert.equal(record.draft.snapshot.values.note, 6);
  assert.equal(record.draft.snapshot.values.survey, 12);
  const main = await finish(
    "01-百分骰与技能点",
    project,
    mod,
    [
      ["换岗再恢复，勘察回到 15", restore],
      ["退回专修点，保留通用 2 点", record],
      [
        "已掷 76，不能再掷",
        check(first, { kind: "reroll", target: "weather" }),
        true,
      ],
      [
        "工时已预留，不能重复消费",
        check(changed, {
          kind: "rank",
          target: "office",
          row: "note",
          amount: 1,
          table: "study",
        }),
      ],
    ],
    "允许测风重掷一次。原先拦住第二次测风的检查将停下。",
    (p) => {
      p.def.rules.roll.rerolls = 1;
    },
  );
  // Growth runs on a real completed character and never enters a Studio test file.
  const raise = (draft: Trial["draft"], a: Action, faces: number[] = []) => {
    const queue = [...faces];
    const after = dispatch(
      mod,
      draft,
      {
        ...a,
        actionId: "raise" + draft.revision,
        draftId: draft.draftId,
        expectedRevision: draft.revision,
      },
      () => {
        const face = queue.shift();
        if (face === undefined) throw Error("成长取值超出预期");
        return face;
      },
      true,
    ).draft;
    assert.equal(queue.length, 0);
    return after;
  };
  const original = restore.draft;
  const before = structuredClone(original);
  const attempt: Action = {
    action: "growth.check",
    payload: { target: "survey" },
  };
  const failed = raise(beginGrowth(mod, original), attempt, [15]);
  const pending = raise(beginGrowth(mod, original), attempt, [76, 4]);
  const completed = raise(
    raise(pending, {
      action: "growth.session",
      payload: { value: "踏过山口" },
    }),
    { action: "growth.commit", payload: {} },
  );
  assert.deepEqual(original, before);
  assert.equal(completed.snapshot.values.survey, 17);
  verifyCharacter(mod, failed, false);
  verifyCharacter(mod, pending, false);
  verifyCharacter(mod, completed, true);
  return { ...main, growth: { original, failed, pending, completed } };
}
export async function carving() {
  const project = setup("按组换算", "carve", "工坊订单");
  const { mod } = await compile(project);
  const { start, run, check } = controls(mod);
  const initial = start("", invest("study", "carve", 4));
  const both = run(initial, invest("study", "inlay", 3));
  const refund = run(
    initial,
    invest("study", "carve", 1),
    invest("study", "inlay", 4),
    next,
    next,
  );
  const full = run(both, next, next);
  assert.equal(refund.draft.snapshot.values.inlay, 4);
  assert.equal(full.draft.snapshot.values.carve, 5);
  const checkRank = (t: Trial, row: string, amount: number) =>
    check(t, { kind: "rank", target: "study", table: "craft", row, amount });
  return finish(
    "02-非线性购点",
    project,
    mod,
    [
      ["雕刻 4 降至 1，再镶嵌 4", refund],
      ["分项舍入，工时恰好用完", full],
      ["镶嵌升 4，工时不够", checkRank(both, "inlay", 4), true],
      ["雕刻升 8，研习点不足", checkRank(both, "carve", 8)],
    ],
    "工时从 3 增至 4。镶嵌升到 4 将获准，研习点不足仍会拦截。",
    (p) => {
      p.def.rules.extraPools!.find((v) => v.id === "hours")!.budget = 4;
    },
  );
}
export async function learning() {
  const project = setup("前置条件", "study", "听风学舍");
  project.def.rules.effects.push({
    field: "basics",
    source: "trace",
    target: "sense",
    add: 1,
  });
  const { mod } = await compile(project);
  const { start, run, check } = controls(mod);
  const base = start("", pick("basics", "trace"), pick("basics", "rope"), next);
  const two = run(base, pick("advanced", "climb"), pick("advanced", "night"));
  const changed = run(
    two,
    back,
    pick("basics", "rope"),
    pick("basics", "wind"),
    next,
  );
  const newChoice = run(
    changed,
    {
      action: "choice.clear",
      payload: { target: "advanced", pausedOnly: true },
    },
    pick("advanced", "thunder"),
    next,
    next,
  );
  assert.equal(two.draft.snapshot.values.sense, 3);
  assert.equal(two.draft.snapshot.values.move, 3);
  assert.equal(changed.draft.snapshot.values.move, 1);
  assert.equal(newChoice.draft.snapshot.values.sense, 5);
  return finish(
    "03-分层成长",
    project,
    mod,
    [
      ["寻迹和夜行同时影响察觉", run(two, next, next)],
      ["撤回结绳，清掉攀岩，改选听雷", newChoice],
      [
        "尚未听风，不能学习听雷",
        check(base, {
          kind: "choice",
          target: "advanced",
          row: "thunder",
          table: "techniques",
        }),
        true,
      ],
      ["攀岩已暂停，不能直接通过", check(changed, advance)],
    ],
    "听雷改成听风或寻迹满足其一即可。原本只有寻迹的路线将获准。",
    (p) => {
      selection(p.def, "advanced")!
        .prerequisites!.find((x) => x.rows.includes("thunder"))!
        .options.push("trace");
    },
  );
}
export async function twin() {
  const project = setup("单张换牌", "twins", "双曜宝石匣");
  const d = project.def;
  const pair = setup("标签双骰", "stars", "天象").def;
  d.rules.roll = pair.rules.roll;
  delete d.rules.inactiveRoll;
  d.model.fields.push(...pair.model.fields.filter((f) => f.id !== "name"));
  d.tables.collections!.push(...pair.tables.collections!);
  d.rules.effects.push(...pair.rules.effects);
  d.pages[0].components.splice(
    1,
    0,
    ...pair.pages[0].components.filter((c) => c.type !== "input"),
  );
  d.model.sheet!.sections.push(
    ...pair.model.sheet!.sections.filter((s) => s.id !== "hero"),
  );
  const { mod } = await compile(project);
  const { start, run, check } = controls(mod);
  const hand = start(
    "7 7 1 1 4 1 3 2",
    roll,
    draw("pair"),
    swap("violet"),
    swap("moon"),
  );
  const stop = check(hand, {
    kind: "swap",
    target: "pair",
    table: "gems",
    row: "obsidian",
  });
  const repeat: Action = { action: "reroll", payload: { target: "pairTotal" } };
  const done = run(hand, repeat, next, draw("accent"), next, next);
  const final = run(stop, repeat, next, draw("accent"), next, next);
  assert.equal(hand.pending, "3 2");
  for (const t of [done, final]) {
    const { dawn, dusk, pairTotal, sign, shine, pair, accent } =
      t.draft.snapshot.values;
    assert.deepEqual(
      [dawn, dusk, pairTotal, sign, shine, pair, accent],
      [7, 7, 14, "交辉", 12, "黑曜、白玉", "青金"],
    );
  }
  return finish(
    "04-双骰与卡组",
    project,
    mod,
    [
      ["同点交辉，换两张，青金作配石", done],
      ["第三次换牌应失败，再抽配石", final, true],
      [
        "不能再整手重抽",
        check(hand, { kind: "redraw", target: "pair", table: "gems" }),
      ],
    ],
    "只允许单张换牌，次数从 2 调至 3。第三次换牌将获准。整手重抽仍被拦截，但原因已改变。",
    (p) => {
      const deck = selection(p.def, "pair")!.deck!;
      deck.redraws = 3;
      deck.redrawMode = "single";
    },
  );
}
export async function letters() {
  const { mod, project, completed, stopped, waiting, empty, manual, resumed } =
    await mistMail();
  const { check } = controls(mod);
  return finish(
    "05-嵌套随机经历",
    project,
    mod,
    [
      ["绕过空栈桥后完成", completed],
      ["两次落空再手动寄信", manual],
      ["恢复白班的同行人", resumed],
      ["缺少回信不能退出", check(waiting, advance), true],
      ["重试已尽，不能空着来信", check(stopped, advance)],
      ["无候选也要手选同行人", check(empty, advance)],
    ],
    "将回信调成选填。未写回信时能退出，来信与同行人仍然必选。",
    (p) => {
      p.def.model.fields.find((f) => f.id === "reply")!.required = false;
    },
  );
}
export const scenarios = [survey, carving, learning, twin, letters];
