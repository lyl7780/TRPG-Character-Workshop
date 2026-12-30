import { readFileSync } from "node:fs";
import type { Mod } from "../../src/contracts";
import { subflowById } from "../../src/subflows";
import { selection } from "../../src/data";
import type { Action } from "../../src/engine";
import { verifyCharacter } from "../../src/backup";
import { starterProject, starters } from "../../src/studio/start";
import { compile, type Project, requireSpec } from "../../src/studio/project";
import { act, newTrial, type Trial } from "../../src/studio/trial";
import {
  capture,
  classify,
  playSuite,
  type TrialCase,
  type Verdict,
} from "../../src/studio/trialCases";

const starter = (name: string) =>
  starterProject(starters.find((s) => s.name === name)!);
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const text = (target: string, value: string): Action => ({
  action: "input.set",
  payload: { target, value },
});
const pick = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const pay = (target: string, amount: number, pool = "study"): Action => ({
  action: "allocation.set",
  payload: { target, amount, pool },
});
const roll: Action = { action: "roll.page", payload: {} };
const deal = (target: string, again = false): Action => ({
  action: again ? "deck.redraw" : "deck.draw",
  payload: { target },
});
const reroll: Action = { action: "reroll", payload: { target: "pairTotal" } };
type Route = {
  name: string;
  partial?: true;
  input: string;
  actions: Action[];
  expect: Record<string, number | string | undefined>;
  after: "一致" | "变化" | "中断";
};
type Exercise = {
  key: string;
  name: string;
  modName?: string;
  change: string;
  project: Project;
  routes: Route[];
  revise: (project: Project) => void;
};
function paths(): Exercise {
  const project = starter("条件分支");
  project.def.rules.roll.expression = "1d100";
  const mountain = [
    pick("path", "hill"),
    next,
    text("hillNote", "松径"),
    pick("tools", "rope"),
    roll,
  ];
  const water = [
    pick("path", "river"),
    next,
    text("channel", "浅渡"),
    roll,
    pay("rowBoat", 2, "riverPool"),
  ];
  return {
    key: "paths",
    name: "百分骰与换路",
    project,
    change:
      "山路的百分骰改为二十面骰。含山路掷骰的案例应停在掷骰前，纯水路仍一致。",
    routes: [
      {
        name: "山路 · 百分骰",
        input: "76",
        actions: [...mountain, next, next],
        expect: { hillDie: 76, climb: 79 },
        after: "中断",
      },
      {
        name: "水路 · 用完训练点",
        input: "6",
        actions: [...water, next, next],
        expect: { waterDie: 6, rowBoat: 9 },
        after: "一致",
      },
      {
        name: "先涉水再转山路",
        input: "6 76",
        actions: [...water, back, ...mountain, next, next],
        expect: { hillDie: 76, climb: 79, waterDie: undefined, rowBoat: 1 },
        after: "中断",
      },
    ],
    revise: (p) => {
      p.def.rules.roll.expression = "1d20";
    },
  };
}
function buying(): Exercise {
  const project = starter("分段购点");
  project.def.rules.roll.expression = "(2d6+6)*5";
  const start = [pick("role", "reader"), roll, next, pay("search", 4)];
  return {
    key: "purchase",
    name: "分段购点与退款",
    project,
    change:
      "调查花费满 6 点的专精加值由 1 改为 2。达到门槛的路线改变，退款后低于门槛的路线不受影响。",
    routes: [
      {
        name: "保留专精",
        input: "4 3",
        actions: [...start, pay("note", 2), next],
        expect: { inspiration: 65, search: 7, note: 3 },
        after: "变化",
      },
      {
        name: "跨档退款再投入",
        input: "4 3",
        actions: [...start, pay("search", 2), pay("note", 4), next],
        expect: { inspiration: 65, search: 4, note: 5 },
        after: "一致",
      },
    ],
    revise: (p) => {
      p.def.rules.modifiers![0].amount = "2";
      p.def.tables.collections!.find(
        (t) => t.id === "studies",
      )!.rows[0].description = "调查花费满 6 点，额外加 2。";
    },
  };
}
function learning(): Exercise {
  const project = starter("前置条件");
  const start = [pick("basics", "trace"), pick("basics", "rope"), next];
  const advanced = [pick("advanced", "circle"), pick("advanced", "night")];
  return {
    key: "learning",
    name: "前置条件与重选",
    project,
    change:
      "合围改为需要寻迹和听风。旧的合围路线中断，未选合围的路线仍可完成。",
    routes: [
      {
        name: "两项前置同时满足",
        input: "",
        actions: [...start, ...advanced, next, next],
        expect: { move: 3, sense: 2 },
        after: "中断",
      },
      {
        name: "撤回基础后重选",
        input: "",
        actions: [
          ...start,
          pick("advanced", "climb"),
          pick("advanced", "night"),
          back,
          pick("basics", "rope"),
          pick("basics", "wind"),
          next,
          {
            action: "choice.clear",
            payload: { target: "advanced", pausedOnly: true },
          },
          pick("advanced", "thunder"),
          next,
          next,
        ],
        expect: { move: 1, sense: 4 },
        after: "一致",
      },
    ],
    revise: (p) => {
      selection(p.def, "advanced")!.prerequisites![0].options = [
        "trace",
        "wind",
      ];
    },
  };
}
function pairs(): Exercise {
  const project = starter("标签双骰"),
    d = project.def,
    beach = starter("加权抽取").def;
  d.tables.collections!.push(...beach.tables.collections!);
  d.model.fields.push(...beach.model.fields.filter((f) => f.id !== "name"));
  d.rules.effects.push(...beach.rules.effects);
  d.pages[0].components.push(
    { type: "choice", bind: "first" },
    { type: "choice", bind: "second" },
  );
  d.model.sheet!.sections.push(
    ...beach.model.sheet!.sections.filter((s) => s.id !== "title"),
  );
  requireSpec(d, "0.2.18");
  return {
    key: "tides",
    name: "标签双骰与加权抽牌",
    project,
    change: "两枚骰相等时的专注加值提高 1 点。比较结果和抽牌序列保持不变。",
    routes: [
      {
        name: "同点 · 拾完最后一张",
        input: "7 7 6 6",
        actions: [roll, deal("first"), deal("second"), next, next],
        expect: { pairTotal: 14, dawn: 7, dusk: 7, focus: 3, points: 8 },
        after: "变化",
      },
      {
        name: "重掷后弃置整手",
        input: "2 4 10 5 6 6",
        actions: [
          roll,
          reroll,
          deal("first"),
          deal("first", true),
          deal("second"),
          next,
          next,
        ],
        expect: {
          pairTotal: 15,
          dawn: 10,
          dusk: 5,
          focus: 2,
          points: 1,
          second: undefined,
        },
        after: "一致",
      },
    ],
    revise: (p) => {
      p.def.rules.effects.find((e) => e.source === "balance")!.add = 3;
    },
  };
}
function empty(): Exercise {
  const project = starter("无放回抽取");
  const tail = [next, deal("cache"), next, next, next];
  return {
    key: "restock",
    name: "空堆与补给分支",
    project,
    change:
      "驿站若遇到空堆就洗回。原空堆路线需要额外随机位置，复测必须中断。其余路线仍一致。",
    routes: [
      {
        name: "驿站仍有余牌",
        input: "1 1 1",
        actions: [deal("kit"), ...tail],
        expect: { load: 10 },
        after: "一致",
      },
      {
        name: "重抽后驿站为空",
        input: "1 1 1",
        actions: [deal("kit"), deal("kit", true), ...tail],
        expect: { load: 7, cache: undefined },
        after: "中断",
      },
    ],
    revise: (p) => {
      selection(p.def, "cache")!.deck!.empty = "shuffle";
    },
  };
}
function grouped(): Exercise {
  const project = starter("按组换算");
  return {
    key: "grouped",
    name: "按组换算与退款",
    project,
    change:
      "材料原本每满 3 级扣 2 点，现改为不足也算一组。工时不变。检查退款、整组和材料不足三条路线。",
    routes: [
      {
        name: "雕刻从三级退到两级",
        input: "",
        actions: [pay("carve", 3), pay("carve", 2), next, next],
        expect: { carve: 2, inlay: 0 },
        after: "变化",
      },
      {
        name: "两项各满一组",
        input: "",
        actions: [pay("carve", 3), pay("inlay", 3), next, next],
        expect: { carve: 4, inlay: 3 },
        after: "一致",
      },
      {
        name: "先雕刻四级再镶嵌三级",
        input: "",
        actions: [pay("carve", 4), pay("inlay", 3), next, next],
        expect: { carve: 5, inlay: 3 },
        after: "中断",
      },
    ],
    revise: (p) => {
      p.def.rules.pool.jointCosts![0].unit!.rounding = "ceil";
    },
  };
}
export function swapping(): Exercise {
  const project = starter("单张换牌");
  project.template = new Uint8Array(readFileSync("examples/cases/gems.pdf"));
  const { pdf } = project.def;
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "character_name", source: "name", type: "text" },
    { field: "main_gems", source: "pair", type: "text" },
    { field: "accent_gem", source: "accent", type: "text" },
    { field: "shine", source: "shine", type: "integer" },
  ];
  const gems = project.def.tables.collections!.find((t) => t.id === "gems")!;
  for (const { id } of gems.rows) {
    for (const source of ["pair", "accent"])
      pdf.bindings.push({
        field: source + "_" + id,
        source,
        type: "checkbox",
        equals: id,
      });
  }
  const swap = (row: string): Action => ({
    action: "deck.swap",
    payload: { target: "pair", row },
  });
  const initial = [deal("pair"), swap("violet")];
  const finish = [next, deal("accent"), next, next];
  return {
    key: "swap",
    name: "单张换牌与整手重抽",
    modName: "宝石匣",
    change:
      "把主石改成只允许单张换牌，两次机会不变。在第二次操作时比较两条路线。",
    project,
    routes: [
      {
        name: "依次换掉两张主石",
        input: "1 1 4 1",
        actions: [...initial, swap("moon"), ...finish],
        expect: { pair: "黑曜、白玉", accent: "青金", shine: 12 },
        after: "一致",
      },
      {
        name: "先换一张再整手重抽",
        input: "1 1 4 1",
        actions: [...initial, deal("pair", true), ...finish],
        expect: { pair: "白玉、青金", accent: undefined, shine: 7 },
        after: "中断",
      },
    ],
    revise: (p) => {
      selection(p.def, "pair")!.deck!.redrawMode = "single";
    },
  };
}
export function journal(): Exercise {
  const project = starter("最终值预算与动态上下限");
  project.template = new Uint8Array(readFileSync("examples/cases/journal.pdf"));
  const { pdf, rules, model, pages } = project.def;
  // This variant intentionally allows a surplus to demonstrate all three
  // kinds of PDF balance fields on the same completed character.
  rules.validation.spendAll = false;
  model.fields.push({
    type: "text",
    id: "memo",
    label: "沿途见闻",
    required: false,
    limit: 120,
  });
  pages[2].components.unshift({ type: "input", bind: "memo", wide: true });
  model.sheet!.sections.push({
    id: "log",
    title: "沿途见闻",
    wide: true,
    hideEmpty: true,
    layout: "list",
    items: [{ kind: "field", source: "memo" }],
  });
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "traveller", source: "name", type: "text" },
    { field: "post", source: "role", type: "text" },
    { field: "rolled", source: "inspiration", type: "integer" },
    { field: "insight", source: "insight", type: "integer" },
    {
      field: "budget",
      source: "training",
      type: "integer",
      poolValue: "budget",
    },
    { field: "observer", source: "role", type: "checkbox", equals: "observer" },
    { field: "scribe", source: "role", type: "checkbox", equals: "scribe" },
    { field: "investigate", source: "investigate", type: "integer" },
    { field: "note", source: "note", type: "integer" },
    { field: "paid", source: "training", type: "integer", poolValue: "paid" },
    {
      field: "remaining",
      source: "training",
      type: "integer",
      poolValue: "remaining",
    },
    { field: "memo", source: "memo", type: "text" },
  ];
  const observe = pick("role", "observer"),
    copy = pick("role", "scribe");
  const assign = (a: number, b: number) => [
    pay("investigate", a, "training"),
    pay("note", b, "training"),
  ];
  const retry: Action = {
    action: "reroll",
    payload: { target: "inspiration" },
  };
  return {
    key: "journal",
    name: "最终值预算与动态上下限",
    modName: "观星手记",
    project,
    change:
      "观星员的调查上限从 5 调至 4，抄录员的记录最终值增加 1。旧案中的 5 点投入将中断，保留重掷结果的一条仍一致。此练习允许剩余点数。",
    routes: [
      {
        name: "观星员 · 调查投满 5 点",
        input: "5 4",
        actions: [
          observe,
          roll,
          next,
          ...assign(5, 39),
          next,
          text("memo", "沿山脊向北，记下第一颗星的位置。"),
          next,
        ],
        expect: { insight: 11, investigate: 7, note: 40 },
        after: "中断",
      },
      {
        name: "改选职务 · 保留后退回 8 点",
        input: "5 4",
        actions: [
          observe,
          roll,
          next,
          ...assign(4, 40),
          back,
          copy,
          next,
          ...assign(2, 34),
          next,
          text("memo", "月亮落下时，山道的尽头亮起了一盏灯。"),
          next,
        ],
        expect: { insight: 9, investigate: 4, note: 35 },
        after: "变化",
      },
      {
        name: "重掷 · 从 44 点减至 16 点",
        input: "5 4 1 1",
        actions: [
          observe,
          roll,
          next,
          ...assign(2, 42),
          back,
          retry,
          next,
          pay("note", 14, "training"),
          next,
          next,
        ],
        expect: { insight: 4, investigate: 4, note: 15 },
        after: "一致",
      },
      {
        name: "抄录员 · 留下 20 点",
        input: "5 4",
        actions: [copy, roll, next, pay("note", 16, "training"), next, next],
        expect: { insight: 9, investigate: 2, note: 17 },
        after: "变化",
      },
    ],
    revise: (p) => {
      p.def.rules.pool.limits![1].max = 4;
      p.def.rules.effects.push({
        field: "role",
        source: "scribe",
        target: "note",
        add: 1,
      });
    },
  };
}

export function expedition(): Exercise {
  const project = starter("按选择启用点数池");
  project.template = new Uint8Array(
    readFileSync("examples/cases/expedition.pdf"),
  );
  const { pdf } = project.def;
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "traveller", source: "name", type: "text" },
    { field: "role", source: "role", type: "text" },
    { field: "survey", source: "survey", type: "integer" },
    { field: "note", source: "note", type: "integer" },
    ...["general", "special", "office", "hours"].flatMap((source) =>
      (["budget", "paid", "remaining"] as const).map((poolValue) => ({
        field: source + "_" + poolValue,
        source,
        poolValue,
        type: "integer" as const,
      })),
    ),
  ];
  const observer = pick("role", "observer"),
    scribe = pick("role", "scribe");
  const common = [observer, next, pay("survey", 2, "general")];
  const split = [
    ...common,
    pay("survey", 2, "special"),
    pay("note", 1, "special"),
    back,
    scribe,
  ];
  return {
    key: "expedition",
    name: "按选择启用点数池",
    modName: "旅团调令",
    project,
    change:
      "修订后，勘察最多使用 2 点专修点，记录员的记录额外加 1。核对原岗位恢复、换岗退回与通用点保留。",
    routes: [
      {
        name: "勘察员 · 两池提升勘察",
        input: "",
        actions: [...common, pay("survey", 3, "special"), next, next],
        expect: { survey: 15, note: 5 },
        after: "中断",
      },
      {
        name: "转任记录员 · 退回两项投入",
        input: "",
        actions: [
          ...split,
          next,
          { action: "allocation.release", payload: { pool: "special" } },
          pay("note", 1, "office"),
          next,
          next,
        ],
        expect: { survey: 12, note: 6 },
        after: "变化",
      },
      {
        name: "恢复勘察员 · 免去重新分配",
        input: "",
        actions: [...split, observer, next, next, next],
        expect: { survey: 14, note: 6 },
        after: "一致",
      },
    ],
    revise: (p) => {
      p.def.rules.extraPools![0].limits = [{ record: "survey", max: 2 }];
      p.def.rules.effects.push({
        field: "role",
        source: "scribe",
        target: "note",
        add: 1,
      });
    },
  };
}

export function crossing(): Exercise {
  const project = starter("可复用子流程");
  project.template = new Uint8Array(
    readFileSync("examples/cases/crossing.pdf"),
  );
  const { pdf, flows } = project.def;
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "traveller", source: "name", type: "text" },
    { field: "note", source: "note", type: "text" },
    { field: "languages", source: "languages", type: "text" },
    ...["coast", "ridge", "river", "sand", "reed"].map((equals) => ({
      field: equals,
      source: "languages",
      type: "checkbox" as const,
      equals,
    })),
    { field: "interpret", source: "interpret", type: "integer" },
    { field: "guide", source: "guide", type: "integer" },
    ...["study", "hours"].flatMap((source) =>
      (["budget", "paid", "remaining"] as const).map((poolValue) => ({
        field: source + "_" + poolValue,
        source,
        poolValue,
        type: "integer" as const,
      })),
    ),
  ];
  const open = (target: string): Action => ({
    action: "subflow.open",
    payload: { target },
  });
  const move = (
    index: number,
    port: "next" | "confirm" | "cancel",
    flow = "prepare",
  ): Action => ({
    action: "subflow.move",
    payload: {
      flow,
      index,
      port,
      ...flows.subflows!.find((f) => f.id === flow)!.steps[index],
    },
  });
  const language = (id: string) => pick("languages", id);
  const start = [
    open("prepare"),
    text("note", "青鹭"),
    move(0, "next"),
    open("local"),
    language("coast"),
    language("river"),
  ];
  const learn = (id: string) => [
    ...start,
    language(id),
    move(0, "confirm", "local"),
    move(1, "next"),
  ];
  const first = [
    pay("interpret", 2),
    pay("guide", 1),
    move(2, "confirm"),
    next,
  ];
  const jump: Action = {
    action: "subflow.jump",
    payload: { flow: "prepare", from: 0, to: 1 },
  };
  const again = [
    open("prepare"),
    text("note", "北风"),
    jump,
    open("local"),
    language("sand"),
    language("ridge"),
    move(0, "confirm", "local"),
    move(1, "next"),
    pay("guide", 0),
    pay("interpret", 3),
  ];
  return {
    key: "crossing",
    name: "可复用子流程",
    modName: "渡口行记",
    project,
    change:
      "修订后，选择沙原语会给传译加 1，向导最多投入 1 点。第一条停在选完两门语言时，可带入试跑继续。第二、三条在核对页重新打开同一子流程，分别取消和确认。",
    routes: [
      {
        name: "中途停点 · 已选两门语言",
        partial: true,
        input: "",
        actions: start,
        expect: {
          languages: "海湾语、河谷语",
          note: "青鹭",
          interpret: 6,
          guide: 4,
        },
        after: "一致",
      },
      {
        name: "再次进入 · 取消改动",
        input: "",
        actions: [
          ...learn("sand"),
          ...first,
          ...again,
          move(2, "cancel"),
          next,
        ],
        expect: {
          note: "青鹭",
          languages: "海湾语、河谷语、沙原语",
          interpret: 8,
          guide: 5,
        },
        after: "变化",
      },
      {
        name: "再次进入 · 确认改动",
        input: "",
        actions: [
          ...learn("sand"),
          ...first,
          ...again,
          move(2, "confirm"),
          next,
        ],
        expect: {
          note: "北风",
          languages: "海湾语、河谷语、山岭语",
          interpret: 9,
          guide: 4,
        },
        after: "一致",
      },
      {
        name: "向导投入两点",
        input: "",
        actions: [
          ...learn("reed"),
          pay("interpret", 1),
          pay("guide", 2),
          move(2, "confirm"),
          next,
          next,
        ],
        expect: {
          note: "青鹭",
          languages: "海湾语、河谷语、泽地语",
          interpret: 7,
          guide: 6,
        },
        after: "中断",
      },
    ],
    revise(p) {
      p.def.rules.pool.limits = [{ record: "guide", max: 1 }];
      p.def.rules.effects.push({
        field: "languages",
        source: "sand",
        target: "interpret",
        add: 1,
      });
    },
  };
}

export function stations(): Exercise {
  const project = starter("同一流程分开填写");
  project.template = new Uint8Array(
    readFileSync("examples/cases/stations.pdf"),
  );
  const { pdf } = project.def;
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "traveller", source: "name", type: "text" },
    ...["dawn", "dusk"].flatMap((prefix) => [
      {
        field: prefix + "Note",
        source: prefix + "Note",
        type: "text" as const,
      },
      {
        field: prefix + "Task",
        source: prefix + "Task",
        type: "text" as const,
      },
      ...["scout", "guide"].map((equals) => ({
        field: prefix + "_" + equals,
        source: prefix + "Task",
        type: "checkbox" as const,
        equals,
      })),
      ...(["budget", "paid", "remaining"] as const).map((poolValue) => ({
        field: prefix + "_" + poolValue,
        source: prefix + "Study",
        type: "integer" as const,
        poolValue,
      })),
    ]),
    { field: "chart", source: "chart", type: "integer" },
    { field: "sail", source: "sail", type: "integer" },
  ];
  const open = (target: string): Action => ({
    action: "subflow.open",
    payload: { target },
  });
  const move = (
    flow: string,
    index: number,
    port: "next" | "confirm" | "cancel",
  ): Action => ({
    action: "subflow.move",
    payload: {
      flow,
      index,
      port,
      ...subflowById(project.def, flow)!.steps[index],
    },
  });
  const begin = [
    open("morning"),
    text("dawnNote", "灯塔外的浅滩"),
    move("morning", 0, "next"),
    pick("dawnTask", "scout"),
    move("morning", 1, "next"),
    pay("chart", 2, "dawnStudy"),
    move("morning", 2, "confirm"),
    open("evening"),
    text("duskNote", "潮水向东"),
    move("evening", 0, "next"),
  ];
  const register = [
    ...begin,
    pick("duskTask", "guide"),
    move("evening", 1, "next"),
  ];
  const review: Action[] = [
    ...register,
    pay("sail", 3, "duskStudy"),
    move("evening", 2, "confirm"),
    next,
    open("tour"),
    { action: "subflow.jump", payload: { flow: "tour", from: 0, to: 1 } },
    open("evening"),
    text("duskNote", "潮水转向"),
    move("evening", 0, "next"),
    pick("duskTask", "scout"),
    move("evening", 1, "next"),
    pay("sail", 1, "duskStudy"),
    pay("chart", 2, "duskStudy"),
    move("evening", 2, "confirm"),
  ];
  return {
    key: "stations",
    name: "同一流程分开填写",
    modName: "双港手册",
    project,
    change:
      "修改后，暮港的领航任务额外增加 1 点航行。暮港测绘最多投入 2 点，晨湾的任务和投入不变。第二、三条在两站核对中改动暮港，分别取消和确认外层。",
    routes: [
      {
        name: "中途停点 · 暮港选任务",
        input: "",
        partial: true,
        actions: begin,
        expect: {
          chart: 4,
          sail: 2,
          dawnNote: "灯塔外的浅滩",
          duskNote: "潮水向东",
        },
        after: "一致",
      },
      {
        name: "核对两站 · 取消外层",
        input: "",
        actions: [...review, move("tour", 1, "cancel"), next],
        expect: {
          chart: 4,
          sail: 6,
          dawnNote: "灯塔外的浅滩",
          duskNote: "潮水向东",
        },
        after: "变化",
      },
      {
        name: "核对两站 · 确认外层",
        input: "",
        actions: [...review, move("tour", 1, "confirm"), next],
        expect: {
          chart: 7,
          sail: 3,
          dawnNote: "灯塔外的浅滩",
          duskNote: "潮水转向",
        },
        after: "一致",
      },
      {
        name: "暮港投入三点测绘",
        input: "",
        actions: [
          ...register,
          pay("chart", 3, "duskStudy"),
          move("evening", 2, "confirm"),
          next,
          next,
        ],
        expect: { chart: 7, sail: 3 },
        after: "中断",
      },
    ],
    revise(p) {
      const rules = p.def.rules;
      p.template = new Uint8Array(
        readFileSync("examples/cases/stations-revised.pdf"),
      );
      rules.extraPools![0].limits = [{ record: "chart", max: 2 }];
      rules.effects.find(
        (e) => e.field === "duskTask" && e.source === "guide",
      )!.add = 2;
    },
  };
}

export const exercises = [
  paths,
  buying,
  learning,
  pairs,
  empty,
  grouped,
  swapping,
  journal,
  expedition,
  crossing,
  stations,
];

function record(mod: Mod, route: Route) {
  let trial: Trial = { ...newTrial(mod), mode: "fixed", pending: route.input };
  for (const action of [text("name", "青屿"), ...route.actions])
    trial = act(mod, trial, action, () => {
      throw Error("练习不应额外取随机数");
    });
  verifyCharacter(mod, trial.draft, !route.partial);
  if (trial.pending) throw Error(route.name + " · 还有未使用的固定输入");
  for (const [key, value] of Object.entries(route.expect)) {
    if (trial.draft.snapshot.values[key] !== value)
      throw Error(
        route.name +
          " · " +
          key +
          " 实际得到 " +
          trial.draft.snapshot.values[key] +
          "，预期 " +
          value,
      );
  }
  return capture(mod, trial, route.name);
}
export async function checkExercise(
  mod: Mod,
  items: TrialCase[],
  expected: string[],
) {
  const reports: Verdict[] = [];
  await playSuite(mod, items, new AbortController().signal, (_case, value) =>
    reports.push(value),
  );
  if (reports.length !== expected.length) throw Error("案例数量不符");
  for (const [i, r] of reports.entries()) {
    if (classify(r) !== expected[i])
      throw Error(
        items[i].name +
          " · 预期" +
          expected[i] +
          "，实际" +
          classify(r) +
          " " +
          r.issue,
      );
  }
  return reports;
}
export async function makeExercise(create: (typeof exercises)[number]) {
  const { key, name, modName, change, project, routes, revise } = create();
  Object.assign(project.def.manifest, {
    name: modName ?? "练习 · " + name,
    id: "tcw.exercises." + key,
    license: "Apache-2.0",
    description: "原创机制复测练习 · " + name,
  });
  const base = (await compile(project)).mod;
  const items = routes.map((r) => record(base, r));
  const revised = structuredClone(project);
  revised.def.manifest.version = "1.0.1";
  revised.def.manifest.name += " · 修订";
  revised.def.manifest.description = change;
  revise(revised);
  const revisedMod = (await compile(revised)).mod;
  const before = await checkExercise(
    base,
    items,
    routes.map(() => "一致"),
  );
  const after = await checkExercise(
    revisedMod,
    items,
    routes.map((r) => r.after),
  );
  return { key, name, change, project, revised, items, before, after };
}
