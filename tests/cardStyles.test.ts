import { it, expect } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { maxStyles, parse, type GroupStyle } from "../src/contracts";
import {
  baseStyle,
  groupStyle,
  styleId,
  styleIssue,
  styleProps,
  tones,
  contrast,
} from "../src/cardStyles";
import {
  createTemplate,
  detachStyle,
  pinStyle,
  removeTemplate,
  setLocal,
  useTemplate,
  styleChanges,
  clearOverrides,
  swatches,
} from "../src/studio/styleDesign";
import { setSpotlight } from "../src/studio/cardDesign";
import { harbourProject } from "../examples/cases/canvas";
import { lightHouse, lightHouseRoutes } from "../examples/cases/styles";
import {
  fromMod,
  compile,
  inspectProject,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { remember, previewDraft } from "../src/studio/trial";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { minimumCardSpec } from "../src/characterTests";
import { visibleSections } from "../src/characterSheet";
import { loadMod, validate } from "../src/loader";

const documentSheet = (rev = false) => lightHouse(rev).def.model.sheet!;
it("uses 0.2.31 only for the new presentation and keeps geometry, fields, rules, archives and V1 independent", async () => {
  const original = harbourProject();
  expect(minimumCardSpec(original.def)).toBe("0.2.30");
  const { mod, bytes, voyages, project } = await lightHouseRoutes();
  expect(minimumCardSpec(project.def)).toBe("0.2.31");
  const saved = unpackProject(packProject(project));
  const imported = await fromMod(bytes);
  expect((await compile(saved)).mod.lock).toEqual(mod.lock);
  expect(imported.def.model.sheet).toEqual(mod.model.sheet);
  expect(imported.def.model.sheet?.canvas).toEqual(
    original.def.model.sheet?.canvas,
  );
  expect(mod.rules).toEqual((await compile(original)).mod.rules);
  const revised = lightHouse(true).def;
  for (const v of voyages) {
    const trial = remember(mod, v.t);
    const live = previewDraft(revised, trial)!;
    expect(live).toEqual(v.t.draft);
    expect(visibleSections(revised, revised.model.sheet!, live)).toEqual(
      v.parts,
    );
    const copy = unpackCharacter(packCharacter(v.t.draft, true, bytes));
    await verifyBackup(copy, bytes);
    expect(copy.draft.snapshot).toEqual(v.t.draft.snapshot);
  }
  saved.def.manifest.specVersion = "0.2.30";
  expect(() => packProject(saved)).toThrow("0.2.31");
  expect(() => validate(saved.def)).toThrow(/specVersion/);
});
it("compares individual changes, inherited values and a snapshot in the same update", () => {
  const first = documentSheet(),
    revised = documentSheet(true);
  const report = styleChanges(first, revised);
  expect(report.filter((x) => x.changes.length)).toHaveLength(5);
  expect(report.filter((x) => x.retained.length)).toHaveLength(2);
  expect(report.filter((x) => x.pinned)).toHaveLength(1);
  expect(report[0].retained).toEqual(["scale"]);
  expect(report[1].changes).toEqual([]);
  expect(report[2].retained).toEqual(["radius"]);
  expect(groupStyle(revised, revised.sections[0])).toMatchObject({
    background: "#f7ebd4",
    scale: 122,
  });
  expect(groupStyle(revised, revised.sections[1])).toMatchObject({
    background: "#123337",
    scale: 105,
  });
  expect(groupStyle(revised, revised.sections[2])).toMatchObject({
    background: "#e0eee9",
    radius: 22,
  });
});
it("keeps explicit overrides even if the template temporarily uses the same value", () => {
  const sheet = documentSheet();
  const [s] = sheet.sections,
    cover = sheet.styles![0];
  cover.settings.scale = 122;
  expect(groupStyle(sheet, s).scale).toBe(122);
  cover.settings.scale = 150;
  expect(groupStyle(sheet, s).scale).toBe(122);
  setLocal(s, "scale", undefined);
  expect(groupStyle(sheet, s).scale).toBe(150);
  clearOverrides(s);
  expect(s.appearance).toEqual({ template: "cover" });
  useTemplate(s);
  expect(s.appearance).toBeUndefined();
  expect(styleId(sheet, s)).toBe("logbook");
});
it("pins inherited settings as an independent snapshot, restores following and detaches while retaining per-field choices", () => {
  const sheet = documentSheet();
  const s = sheet.sections[2],
    base = sheet.styles![1];
  pinStyle(sheet, s);
  expect(s.appearance?.snapshot).not.toBe(base.settings);
  expect(s.appearance?.template).toBe("logbook");
  base.settings.background = "#ff0000";
  sheet.defaultStyle = "cover";
  expect(groupStyle(sheet, s)).toMatchObject({
    background: "#152638",
    radius: 22,
  });
  useTemplate(s, "logbook");
  expect(groupStyle(sheet, s).background).toBe("#ff0000");
  detachStyle(sheet, s);
  base.settings.background = "#411111";
  expect(styleId(sheet, s)).toBeUndefined();
  expect(groupStyle(sheet, s)).toMatchObject({
    background: "#ff0000",
    radius: 22,
  });
  useTemplate(s);
  expect(groupStyle(sheet, s)).toMatchObject({
    background: "#123337",
    radius: 22,
  });
});
it("deletes both shared templates without changing a single existing group or their next export", async () => {
  const p = lightHouse(true),
    s = p.def.model.sheet!;
  const before = s.sections.map((part) => groupStyle(s, part));
  removeTemplate(s, "cover");
  removeTemplate(s, "logbook");
  expect(s.styles).toBeUndefined();
  expect(s.defaultStyle).toBeUndefined();
  expect(s.sections.map((part) => groupStyle(s, part))).toEqual(before);
  const loaded = (await loadMod((await compile(p)).bytes)).model.sheet!;
  expect(loaded.sections.map((part) => groupStyle(loaded, part))).toEqual(
    before,
  );
  expect(styleIssue(s)).toBeUndefined();
});
it("supports a locally styled group on flow sheets, and splits a single value without aliasing its style", () => {
  const p = harbourProject(false),
    sheet = p.def.model.sheet!;
  const cargo = sheet.sections[2];
  setLocal(cargo, "background", "#ffdddd");
  expect(minimumCardSpec(p.def)).toBe("0.2.31");
  setSpotlight(p.def, 2, cargo.items[0], "split");
  const focus = sheet.sections[2];
  expect(focus.appearance).toEqual(cargo.appearance);
  setLocal(focus, "background", "#abcdef");
  expect(groupStyle(sheet, cargo).background).toBe("#ffdddd");
  clearOverrides(focus);
  clearOverrides(cargo);
  expect(minimumCardSpec(p.def)).toBe("0.2.9");
  expect(styleProps(sheet, cargo)).toBeUndefined();
});
it("creates deterministic template names up to the limit, snapshots an overridden group and validates normalized names", () => {
  const sheet = documentSheet();
  const group = sheet.sections[0];
  const expected = groupStyle(sheet, group);
  const created = createTemplate(sheet, group, "new1")!;
  expect(created.settings).toEqual(expected);
  expect(group.appearance).toEqual({ template: "new1" });
  created.name = "样式 １ ";
  expect(createTemplate(sheet, group, "new2")!.name).toBe("样式 2");
  for (let i = 4; i < maxStyles; i++) createTemplate(sheet, group, "new" + i);
  expect(sheet.styles).toHaveLength(24);
  expect(createTemplate(sheet, group, "over")).toBeUndefined();
  sheet.styles![0].name = "样式 1";
  expect(styleIssue(sheet)?.message).toContain("重复");
  sheet.styles![0].name = "   ";
  expect(styleIssue(sheet)?.message).toContain("不能为空");
});
it("blocks stale default, repeated and stale pinned refs before import or publish, with a group anchor", () => {
  const p = lightHouse(),
    sheet = p.def.model.sheet!;
  const archive = unzipSync(packProject(p));
  const file = JSON.parse(strFromU8(archive["project.json"]));
  file.def.model.sheet.sections[1].appearance.template = "ghost";
  archive["project.json"] = strToU8(JSON.stringify(file));
  expect(() => unpackProject(zipSync(archive))).toThrow("样式模板不存在");
  sheet.defaultStyle = "ghost";
  expect(() => packProject(p)).toThrow("全卡默认模板不存在");
  sheet.defaultStyle = "cover";
  sheet.styles![1].id = "cover";
  expect(() => validate(p.def)).toThrow("模板标识或名称重复");
  sheet.styles![1].id = "logbook";
  sheet.sections[1].appearance!.template = "missing";
  expect(inspectProject(p.def).some((i) => i.anchor === "sheet:duty")).toBe(
    true,
  );
  expect(() => validate(p.def)).toThrow("第 2 组的样式模板不存在");
});
it("admits only bounded typed data for templates and per-section changes", () => {
  const mutations = [
    { accent: "#fff" },
    { accent: "#abcdef\n" },
    { background: "url(file.png)" },
    { font: "body" },
    { scale: 84 },
    { scale: 100.1 },
    { scale: 161 },
    { radius: 33 },
    { density: "wide" },
    { tone: "red" },
    { border: "solid" },
    { alignment: "middle" },
  ];
  for (const x of mutations) {
    const { model } = lightHouse().def;
    Object.assign(model.sheet!.styles![0].settings, x);
    expect(() => parse("model", "model.json", model)).toThrow();
    const m = lightHouse().def.model;
    Object.assign(m.sheet!.sections[0].appearance!.overrides!, x);
    expect(() => parse("model", "model.json", m)).toThrow();
  }
});
it("keeps author colors intact and computes legible foregrounds on light, dark and mid-tone backgrounds", () => {
  const sample: GroupStyle = {
    ...baseStyle,
    background: "#777777",
    accent: "#777777",
  };
  const inputs = [
    ...swatches.map(([, bg, accent]) => [bg, accent]),
    [sample.background, sample.accent],
    ["#151619", "#151619"],
    ["#ffffff", "#FFFFFA"],
  ];
  for (let i = 0; i < 256; i++) {
    const hex = "#" + i.toString(16).padStart(2, "0").repeat(3);
    inputs.push([hex, hex]);
  }
  for (const [bg, accent] of inputs) {
    const t = tones(bg, accent);
    for (const color of [t.text, t.muted, t.accent]) {
      expect(contrast(bg, color)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.panel, color)).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(tones(sample.background, sample.accent).adjusted).toBe(true);
  expect(sample.background).toBe(sample.accent);
});
