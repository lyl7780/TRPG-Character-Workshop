import { expect, it } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import {
  parse,
  type CardCanvas,
  type CardFrame,
  type CardLayout,
} from "../src/contracts";
import { validate, loadMod } from "../src/loader";
import {
  canvasIssue,
  insets,
  limits,
  overlaps,
  overlappingGroups,
} from "../src/cardCanvas";
import { minimumCardSpec } from "../src/characterTests";
import { sheetIssues, visibleSections } from "../src/characterSheet";
import {
  compile,
  fromMod,
  inspectProject,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { setSpotlight } from "../src/studio/cardDesign";
import { previewDraft, remember } from "../src/studio/trial";
import {
  arrangeCanvas,
  alignFrames,
  extent,
  moveFrames,
  place,
  resizeFrame,
  restack,
  syncCanvas,
} from "../src/studio/canvasDesign";
import { harbourProject, harbourRoutes } from "../examples/cases/canvas";
const simple = (section = "a", x = 10, y = 12): CardFrame => ({
  section,
  x,
  y,
  width: 240,
  height: 120,
});
const canvas = (): CardCanvas => ({
  width: 800,
  height: 650,
  frames: [simple(), simple("b", 300, 200), simple("c", 540, 420)],
});
function layout(c = canvas()): CardLayout {
  return {
    canvas: c,
    columns: 2,
    sections: c.frames.map((f) => ({
      title: f.section,
      id: f.section,
      layout: "list",
      items: [],
      note: "航线",
    })),
  };
}
it("opts in on the first canvas, keeps the previous starter round-trip exact and handles the separate flow graph metadata", async () => {
  const old = harbourProject(false);
  const before = await compile(old);
  expect(minimumCardSpec(old.def)).toBe("0.2.9");
  expect((await compile(unpackProject(packProject(old)))).mod.lock).toEqual(
    before.mod.lock,
  );
  const p = harbourProject();
  const { mod, bytes } = await compile(p);
  expect(minimumCardSpec(p.def)).toBe("0.2.30");
  expect(mod.manifest.specVersion).toBe("0.2.30");
  expect((await loadMod(bytes)).model.sheet).toEqual(p.def.model.sheet);
  const copy = unpackProject(packProject(p));
  expect(copy.def.model.sheet).toEqual(p.def.model.sheet);
  expect(copy.layout).toEqual(p.layout);
  expect((await fromMod(bytes)).def.model.sheet).toEqual(p.def.model.sheet);
  expect((await compile(copy)).mod.lock).toEqual(mod.lock);
  copy.def.manifest.specVersion = "0.2.29";
  expect(() => packProject(copy)).toThrow("0.2.30");
  expect(() => validate(copy.def)).toThrow(/specVersion/);
});
it("persists the same values and finished trial when only geometry, stacking and default presentation change", async () => {
  const { mod, project, voyages } = await harbourRoutes();
  const live = remember(mod, voyages[0].t),
    before = structuredClone(voyages[0].t.draft);
  const sheet = project.def.model.sheet!,
    c = sheet.canvas!;
  c.frames.reverse();
  c.flow = true;
  c.frames[0].locked = true;
  expect(previewDraft(project.def, live)).toEqual(before);
  expect(visibleSections(project.def, sheet, before)).toEqual(voyages[0].parts);
  expect(
    visibleSections(project.def, sheet, voyages[1].t.draft).map(
      (s) => s.section.id,
    ),
  ).not.toContain("guide");
  expect(
    (await compile(unpackProject(packProject(project)))).mod.model.sheet
      ?.canvas,
  ).toEqual(c);
  expect(voyages[0].t.draft).toEqual(before);
});
it.each([
  ["缺少位置", (c: CardCanvas) => c.frames.shift()],
  ["重复放置", (c: CardCanvas) => c.frames.push({ ...c.frames[0] })],
  [
    "分组不存在",
    (c: CardCanvas) => {
      c.frames[0].section = "ghost";
    },
  ],
  [
    "超出画布",
    (c: CardCanvas) => {
      c.frames[0].x = c.width - 1;
    },
  ],
  [
    "超出画布",
    (c: CardCanvas) => {
      c.frames[5].rotation = 45;
    },
  ],
] as const)(
  "surfaces %s in diagnostics, project files and player packages",
  (msg, breakIt) => {
    const p = harbourProject();
    const saved = unzipSync(packProject(p));
    const data = JSON.parse(strFromU8(saved["project.json"]));
    const sheet = p.def.model.sheet!;
    breakIt(sheet.canvas!);
    const issue = sheetIssues(p.def)[0];
    expect(issue.message).toContain(msg);
    expect(
      inspectProject(p.def).some((i) => i.anchor === "sheet:" + issue.id),
    ).toBe(true);
    expect(() => validate(p.def)).toThrow(msg);
    expect(() => packProject(p)).toThrow(msg);
    data.def.model.sheet = sheet;
    saved["project.json"] = strToU8(JSON.stringify(data));
    expect(() => unpackProject(zipSync(saved))).toThrow(msg);
  },
);
it("refuses noninteger and out-of-range geometry, extra styles and unsupported properties", () => {
  for (const patch of [
    { width: 0 },
    { height: 4200 },
    { x: 1.5 },
    { y: -2 },
    { rotation: -181 },
    { locked: "yes" },
    { style: "color:red" },
  ]) {
    const d = harbourProject().def;
    Object.assign(d.model.sheet!.canvas!.frames[0], patch);
    expect(() => parse("model", "model.json", d.model)).toThrow();
  }
});
it("inserts a spotlight, reorders the narrow view and deletes only the corresponding frame", () => {
  const d = harbourProject().def;
  const sheet = d.model.sheet!,
    c = sheet.canvas!;
  const original = structuredClone(c.frames);
  setSpotlight(d, 2, sheet.sections[2].items[0], "new.heading");
  expect(sheet.sections[2].id).toBe("new.heading");
  expect(c.frames.at(-1)?.section).toBe("new.heading");
  expect(c.frames.slice(0, -1)).toEqual(original);
  sheet.sections.reverse();
  syncCanvas(sheet);
  expect(c.frames.slice(0, -1)).toEqual(original);
  sheet.sections = sheet.sections.filter((s) => s.id !== "new.heading");
  syncCanvas(sheet);
  expect(c.frames).toEqual(original);
  expect(sheetIssues(d)).toEqual([]);
});
it("moves selected layers together across the grid, honours locks and clamps by the most constrained member", () => {
  const c = canvas(),
    [a, b, z] = c.frames;
  moveFrames(c, ["a", "b"], 33, 0, 8);
  expect([a.x, a.y, b.x, b.y]).toEqual([40, 12, 330, 200]);
  moveFrames(c, ["b", "a"], 1000, -1000, 8);
  expect([a.x, a.y, b.x, b.y]).toEqual([270, 0, 560, 188]);
  b.locked = true;
  const snapshot = structuredClone(c);
  moveFrames(c, ["b", "a"], -200, 13, 1);
  alignFrames(c, ["b", "a"], "x", 0);
  restack(c, b.section, 0);
  resizeFrame(c, b, 20, 50, 1);
  expect(place(c, b, { height: 80 })).toBe(false);
  expect(c).toEqual(snapshot);
  restack(c, z.section, 0);
  expect(c.frames.map((f) => f.section)).toEqual(["c", "a", "b"]);
});
it("allows touching edges, detects rotated overlap and drops hidden groups from overlap reports", () => {
  const a = simple("a", 100, 100),
    b = simple("b", 340, 100);
  expect(overlaps(a, b)).toBe(false);
  a.rotation = 30;
  expect(overlaps(a, b)).toBe(true);
  expect([...overlappingGroups([a, b])].sort()).toEqual(["a", "b"]);
  expect(overlappingGroups([b]).size).toBe(0);
  b.y = 200;
  expect(overlaps(a, b)).toBe(false);
  a.rotation = 90;
  expect(insets(a)).toEqual({ x: 0, y: 60 });
});
it("keeps rotated corners inside the board during moves, resizes, alignment and changes of angle", () => {
  const c = canvas(),
    f = c.frames[0];
  for (let i = -180; i <= 180; i += 5) {
    expect(
      place(c, f, { rotation: i, width: 240, height: 120, x: 0, y: 0 }),
    ).toBe(true);
    const range = limits(c, f);
    expect(f.x).toBe(range.minX);
    expect(f.y).toBe(range.minY);
    moveFrames(c, ["a"], 900, 900, 8);
    expect(f.x).toBe(range.maxX);
    expect(f.y).toBe(range.maxY);
    resizeFrame(c, f, 65, -34, 8);
    alignFrames(c, ["a"], "x", 0.5);
    alignFrames(c, ["a", "b"], "y", 0);
    expect(canvasIssue(layout(c))).toBeUndefined();
    const tight = { ...c, ...extent(c) };
    expect(canvasIssue(layout(tight))).toBeUndefined();
  }
  const before = structuredClone(f);
  expect(place(c, f, { width: 800, rotation: 90 })).toBe(false);
  expect(f).toEqual(before);
});
it("lays out a maximum-size card using stable ids without touching column or item settings", () => {
  const sections = Array.from({ length: 32 }, (_, i) => ({
    id: "p" + i,
    title: "项目 " + i,
    layout: "list" as const,
    items: [],
    wide: i % 3 === 0 ? (true as const) : undefined,
  }));
  const sheet: CardLayout = { columns: 2, sections };
  for (const w of [480, 561, 896, 1920]) {
    const c = arrangeCanvas(
      sheet,
      new Map(sections.map((s) => [s.id, 120])),
      w,
    );
    expect(c.frames).toHaveLength(32);
    expect(canvasIssue({ ...sheet, canvas: c })).toBeUndefined();
    expect(overlappingGroups(c.frames).size).toBe(0);
    expect(c.height).toBeLessThanOrEqual(65536);
  }
  expect(sheet.canvas).toBeUndefined();
});
