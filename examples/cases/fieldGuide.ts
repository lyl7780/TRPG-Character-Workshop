import { starterProject, starters } from "../../src/studio/start";
import { compile } from "../../src/studio/project";
import { act, newTrial, type Trial } from "../../src/studio/trial";
import type { Action } from "../../src/engine";
import { verifyCharacter } from "../../src/backup";

// An original example with optional background material that is never
// selected by a control. The background uses the same public table schema.
export async function fieldGuide() {
  const project = starterProject(starters.find((s) => s.name === "联动选择")!);
  const d = project.def;
  Object.assign(d.manifest, {
    name: "雾岭行装志",
    id: "tcw.exercises.guide",
    version: "1.0.0",
    license: "Apache-2.0",
    description:
      "为巡山队选择两类任务和三件装备。查阅用途、负重、路标和可借用的工具。",
  });
  const tables = d.tables.collections!;
  const supplies = tables.find((t) => t.id === "supplies")!;
  supplies.columns.push(
    { id: "weight", label: "负重", type: "integer" },
    { id: "shared", label: "可借用", type: "boolean" },
    { id: "material", label: "材质", type: "text" },
    { id: "stockCode", label: "旧版货号", type: "text", shown: false },
  );
  const variants = [
    [2, true, "亚麻与藤芯"],
    [1, false, "铸铁"],
    [1, true, "榉木"],
    [2, true, "铜与玻璃"],
    [1, false, "陶罐"],
    [0, true, "纤维"],
    [0, true, "棉布"],
    [2, false, "竹片"],
    [1, true, "帆布"],
  ] as const;
  supplies.rows.forEach((row, i) => {
    const [weight, shared, material] = variants[i];
    row.values = {
      ...row.values,
      weight,
      shared,
      material,
      stockCode: "仓底封签" + (i + 1),
    };
  });
  supplies.rows.push({
    id: "retired",
    name: "旧式铁锚",
    description: "已从行囊中撤下。",
    archived: true,
  });
  const entries = [
    [
      "断桥驿",
      "旧石桥只剩一对桥墩。驿站在日落前会升起白旗，指引巡山队寻找渡口。",
      0,
    ],
    ["北崖哨", "石墙上刻了三道斜线，旧时的信使在这里交接路书。", 1],
    ["雨线渡", "两岸悬着一条绳桥，河水涨起时，渡船改在下游停靠。", 2],
    [
      "松影道",
      "一排松树把山道分成两段。最后一株树下能看见守岭人的第一盏灯。",
      3,
    ],
    ["长灯亭", "亭顶收集的松脂在冬季用来补给过路人。", 4],
    ["白岩坡", "早春的积雪会掩住白岩上的路标。", 5],
    ["南麓医棚", "门前的木牌刻着初雪与解冻的日子，巡山队每年都来补写。", 6],
    ["青苔井", "老井已经封存，井旁的竹林向北长到第二座亭子。", 7],
    ["水声谷", "石壁回声仿佛一条看不见的河。", 8],
    ["望塔", "塔顶有一扇朝向星湖的小窗。", 3],
    ["石梯", "当地人说最后第七级台阶上能看到整条山脊。", 0],
    ["听风台", "旧铜铃取下后，巡山队给栏杆系上了七色布条。", 1],
  ] as const;
  tables.push({
    id: "places",
    name: "沿途路标",
    kind: "records",
    columns: [
      { id: "gear", label: "相关装备", type: "reference", table: supplies.id },
    ],
    rows: entries.map(([name, description, index], i) => ({
      id: "post" + (i + 1),
      name,
      description,
      values: { gear: supplies.rows[index].id },
    })),
  });
  const { mod, bytes } = await compile(project);
  const after = structuredClone(project);
  after.def.manifest.version = "1.1.0";
  after.def.tables.collections!.find(
    (t) => t.id === supplies.id,
  )!.rows[0].values!.material = "新编藤芯";
  after.def.manifest.specVersion = "0.2.28";
  const organized = after.def.tables.collections!;
  for (const t of organized)
    t.reader = { section: t.id === "places" ? "岭上见闻" : "出发准备" };
  // The ability entries still determine the actual character. This edition
  // excludes them from the reader without changing their use in play.
  organized.find((t) => t.id === "abilities")!.reader!.hidden = true;
  const updated = await compile(after);
  const step = (t: Trial, action: Action) =>
    act(mod, t, action, () => {
      throw Error("unexpected dice");
    });
  const choose = (target: string, value: string): Action => ({
    action: "choice.set",
    payload: { target, value },
  });
  const next: Action = { action: "exit", payload: { port: "confirm" } };
  const run = (t: Trial, ...actions: Action[]) => actions.reduce(step, t);
  const packed = run(
    newTrial(mod),
    { action: "input.set", payload: { target: "name", value: "晴川" } },
    choose("needs", "climb"),
    choose("needs", "light"),
    next,
    choose("gear", "rope"),
    choose("gear", "piton"),
    choose("gear", "lamp"),
  );
  const paused = run(
    packed,
    { action: "exit", payload: { port: "back" } },
    choose("needs", "climb"),
    choose("needs", "aid"),
    next,
  );
  const completed = run(packed, next, next);
  verifyCharacter(mod, completed.draft, true);
  return { project, after, mod, bytes, updated, packed, paused, completed };
}
