import { describe, test, expect } from "vitest";
import templates from "../templates/studio.json";
import { blankProject, starterProject } from "../src/studio/start";
import {
  addNode,
  compile,
  connect,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { findNodes, flowIndex } from "../src/studio/flowIndex";
import {
  between,
  intersecting,
  moveGroup,
  paperSize,
  planArrangement,
  selectedBox,
} from "../src/studio/flowLayout";

describe("Flow canvas geometry", () => {
  const layout = {
    first: { x: 54, y: 102 },
    last: { x: 598, y: 486 },
    middle: { x: 382, y: 220 },
    other: { x: 910, y: 680 },
  };
  const ids = ["last", "first", "middle"];
  test("reverse selection intersects only cards with a non-empty overlap", () => {
    const rect = between({ x: 383, y: 240 }, { x: 210, y: 90 });
    expect(intersecting(layout, rect)).toEqual(["first", "middle"]);
    expect(intersecting(layout, { x: 238, y: 102, w: 144, h: 40 })).toEqual([]);
    expect(selectedBox(layout, ids)).toEqual({ x: 54, y: 102, w: 728, h: 472 });
    expect(paperSize({})).toEqual({ w: 850, h: 624 });
    expect(paperSize(layout)).toEqual({ w: 1168, h: 822 });
  });
  test("an entire gesture is one bounded translation, also at the edges of old backups", () => {
    expect(moveGroup(layout, ids, { x: 1, y: -1 })).toBe(layout);
    expect(moveGroup(layout, [], { x: 9, y: -1 })).toBe(layout);
    const near = moveGroup(layout, ids, { x: -300, y: -500 });
    expect(near.first).toEqual({ x: 20, y: 52 });
    const far = moveGroup(layout, ids, { x: 16000, y: 32000 });
    expect(far.last).toEqual({ x: 11980, y: 11980 });
    for (const moved of [near, far]) {
      expect(moved.other).toBe(layout.other);
      expect(moved.last.x - moved.middle.x).toBe(216);
      expect(moved.last.y - moved.first.y).toBe(384);
    }
    const imported = { a: { x: 0, y: 0 }, b: { x: 12000, y: 12000 } };
    expect(moveGroup(imported, ["a", "b"], { x: 100, y: -100 })).toBe(imported);
    expect(layout.first).toEqual({ x: 54, y: 102 });
  });
  test("alignment and distribution preserve edges and ignore selection order", () => {
    expect(planArrangement(layout, ids, "top").layout?.middle).toEqual({
      x: 382,
      y: 102,
    });
    expect(planArrangement(layout, ids, "left").layout?.last).toEqual({
      x: 54,
      y: 486,
    });
    expect(planArrangement(layout, ids, "horizontal").layout?.middle).toEqual({
      x: 326,
      y: 220,
    });
    expect(planArrangement(layout, ids, "vertical").layout?.middle).toEqual({
      x: 382,
      y: 294,
    });
    expect(planArrangement(layout, ids, "row").layout?.last).toEqual({
      x: 598,
      y: 102,
    });
    expect(planArrangement(layout, ids, "column").layout?.middle).toEqual({
      x: 54,
      y: 294,
    });
    expect(planArrangement(layout, ids, "row").layout?.other).toBe(
      layout.other,
    );
  });
  test("infeasible layouts never move a subset or cover another node", () => {
    expect(
      planArrangement(layout, ["first", "last"], "horizontal").issue,
    ).toContain("三个");
    const conflict = { ...layout, other: { x: 326, y: 102 } };
    expect(planArrangement(conflict, ids, "row")).toEqual({
      issue: expect.stringContaining("其他节点"),
    });
    const close = { ...layout, last: { x: 600, y: 120 } };
    expect(planArrangement(close, ids, "left")).toEqual({
      issue: expect.stringContaining("重叠"),
    });
    const large = Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => ["n" + i, { x: 80, y: i * 100 }]),
    );
    for (const mode of ["row", "column"] as const)
      expect(planArrangement(large, Object.keys(large), mode).issue).toContain(
        "过多",
      );
    expect(
      planArrangement(large, ["n118", "n119"], "column").layout?.n119.y,
    ).toBe(11980);
  });
  test("project backups preserve grouped layout while a published MOD stays byte-identical", async () => {
    const p = starterProject(templates.branchJourney);
    const previous = await compile(p);
    const before = structuredClone(p.layout);
    p.layout = moveGroup(p.layout, ["high", "low"], { x: 100, y: 52 });
    const copy = unpackProject(packProject(p));
    expect(copy.layout).toEqual(p.layout);
    expect(copy.layout).not.toEqual(before);
    expect((await compile(copy)).bytes).toEqual(previous.bytes);
  });
});
describe("Node finder", () => {
  test("normalizes IDs and finds fields, data sources, branch tests and multiple terms", () => {
    const entries = flowIndex(starterProject(templates.branchJourney).def, []);
    const found = (q: string) =>
      findNodes(entries, q, "all").map((x) => x.entry.id);
    expect(found("ＨＩＧＨ  攀登工具")).toEqual(["high"]);
    expect(found("  入口 路线 ")).toEqual(["begin"]);
    expect(found("渡口名称")).toEqual(["low"]);
    expect(found("分支 山路")).toEqual(["fork"]);
    expect(found("hillDie 渡口名称")).toEqual([]);
    expect(findNodes(entries, "", "missing")).toHaveLength(0);
    expect(findNodes(entries, "", "page")).toHaveLength(4);
    const tableRolls = flowIndex(starterProject(templates.tableRolls).def, []);
    expect(findNodes(tableRolls, "随行物资 观察骰点", "all")[0].entry.id).toBe(
      "step0",
    );
    expect(findNodes(tableRolls, "行路本领 历练点", "page")[0].entry.id).toBe(
      "step1",
    );
    const swap = flowIndex(starterProject(templates.swapDeck).def, []);
    expect(findNodes(swap, "宝石匣 无放回抽取", "page")).toHaveLength(2);
  });
  test("distinguishes unattached components, missing mandatory ports and page issues from optional back handles", () => {
    const p = blankProject();
    addNode(p, "page", "home");
    addNode(p, "notice", "detached");
    addNode(p, "end", "end");
    connect(p.def, "home", "confirm", "end");
    const notice = p.def.flows.nodes[1];
    if (notice.type === "notice") notice.body = "行前准备";
    const entries = flowIndex(p.def, [
      { panel: "页面布局", page: p.def.pages[0].id, message: "填写标题" },
    ]);
    expect(findNodes(entries, "", "missing").map((x) => x.entry.id)).toEqual([
      "detached",
    ]);
    expect(findNodes(entries, "", "issues").map((x) => x.entry.id)).toEqual([
      "home",
      "detached",
    ]);
    expect(findNodes(entries, "标题", "issues")[0].match).toBe("填写标题");
    expect(findNodes(entries, "行前准备", "notice")[0].entry.links).toEqual([
      "未接入入口",
      "确认出口未连接",
    ]);
    expect(findNodes(entries, "", "end")[0].entry.links).toEqual([]);
  });
});
