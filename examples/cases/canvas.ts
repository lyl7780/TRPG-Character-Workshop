import assert from "node:assert/strict";
import { starterProject, starters } from "../../src/studio/start";
import { compile } from "../../src/studio/project";
import { act, newTrial, type Trial } from "../../src/studio/trial";
import { capture } from "../../src/studio/trialCases";
import { verifyCharacter } from "../../src/backup";
import type { Action } from "../../src/engine";
import { visibleSections } from "../../src/characterSheet";

export function harbourProject(free = true) {
  const project = starterProject(
    starters.find((s) => s.name === "成卡自由画布")!,
  );
  Object.assign(project.def.manifest, {
    name: "雾港航海证 · " + (free ? "自由画布" : "自动分栏"),
    id: "tcw.practice.harbour",
    version: free ? "1.1.0" : "1.0.0",
    license: "Apache-2.0",
    description: "原创练习 · 在相同的两次登船和一份长手记上核对成卡排版。",
  });
  if (!free) {
    delete project.def.model.sheet!.canvas;
    project.def.manifest.specVersion = "0.2.9";
  }
  return project;
}

export async function harbourRoutes(free = true) {
  return sail(harbourProject(free));
}
export async function sail(project: ReturnType<typeof harbourProject>) {
  const { mod, bytes } = await compile(project);
  const text = (target: string, value: string): Action => ({
    action: "input.set",
    payload: { target, value },
  });
  const pay = (target: string, amount: number): Action => ({
    action: "allocation.set",
    payload: { pool: "learning", target, amount },
  });
  const next: Action = { action: "exit", payload: { port: "confirm" } };
  const tracks = [
    [
      "白塔来信",
      "栖遥",
      "pilot",
      "白、白、蓝",
      "罗盘、雾号簿",
      "向东绕过沉船，过夜前记下返航时的水深。",
    ],
    [
      "港口记录",
      "何砚",
      "keeper",
      "绿、白、绿",
      "钢笔、潮汐表",
      "记录员已将离港时刻记入总册。",
    ],
    [
      "长篇手记",
      "黎照",
      "pilot",
      "红、绿、蓝",
      "防水灯、绳尺",
      "夜航笔记\n" +
        Array.from(
          { length: 16 },
          (_, i) => "第" + (i + 1) + "段，涨潮时靠近南侧，沿白塔灯光穿过浅滩。",
        ).join("\n") +
        "\n终点，回到雾港。",
    ],
  ] as const;
  const voyages = tracks.map(([name, owner, job, code, item, notes]) => {
    const actions: Action[] = [
      text("name", owner),
      { action: "choice.set", payload: { target: "role", value: job } },
      text("item", item),
      text("code", code),
      { action: "roll.page", payload: {} },
      next,
      text("notes", notes),
      pay("navigate", 2),
      pay("listen", 2),
      next,
      next,
    ];
    const t = actions.reduce<Trial>(
      (s, a) =>
        act(mod, s, a, () => {
          throw Error("示例骰面不足");
        }),
      { ...newTrial(mod), mode: "fixed", pending: "5" },
    );
    verifyCharacter(mod, t.draft, true);
    const parts = visibleSections(mod, mod.model.sheet!, t.draft);
    assert.equal(parts.length, job === "pilot" ? 6 : 5);
    assert.equal(parts[0].values[0].value, owner);
    assert.equal(t.draft.snapshot.values.navigate, 3);
    return { name, t, parts, example: capture(mod, t, name) };
  });
  return { project, mod, bytes, voyages };
}
