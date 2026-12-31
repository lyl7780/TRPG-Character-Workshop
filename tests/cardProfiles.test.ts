import { it, expect } from "vitest";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { parse, type ProfileKind } from "../src/contracts";
import { tideBook, tideRoutes } from "../examples/cases/profiles";
import {
  compile,
  fromMod,
  inspectProject,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { validate } from "../src/loader";
import { profileAt, profileIssue, projectProfile } from "../src/cardProfiles";
import { newProfile, syncProfiles } from "../src/studio/profileDesign";
import { blankSection, setSpotlight } from "../src/studio/cardDesign";
import { previewValue } from "../src/studio/spotlightPreview";
import { visibleSections } from "../src/characterSheet";
import { minimumCardSpec } from "../src/characterTests";
import { releaseChanges } from "../src/ruleChanges";
import { remember, previewDraft } from "../src/studio/trial";

const sheet = () => tideBook(true).def.model.sheet!;
const phones = (kind: ProfileKind = "phone") => sheet().responsive![kind]!;
it("upgrades only when a profile exists and preserves the original layout, bindings, history, rules and routes through export", async () => {
  const original = tideBook();
  const { mod, bytes, project, voyages } = await tideRoutes(true);
  expect(minimumCardSpec(original.def)).toBe("0.2.31");
  expect(minimumCardSpec(project.def)).toBe("0.2.32");
  const saved = unpackProject(packProject(project));
  expect((await compile(saved)).mod.lock).toEqual(mod.lock);
  expect((await fromMod(bytes)).def.model.sheet).toEqual(mod.model.sheet);
  const { responsive, ...base } = mod.model.sheet!;
  expect(base).toEqual(original.def.model.sheet);
  expect(responsive!.phone!.groups).toHaveLength(6);
  expect(mod.rules).toEqual((await compile(original)).mod.rules);
  for (const v of voyages) {
    const copy = unpackCharacter(packCharacter(v.t.draft, true, bytes));
    await verifyBackup(copy, bytes);
    expect(copy.draft.snapshot).toEqual(v.t.draft.snapshot);
    const previous = previewDraft(original.def, remember(mod, v.t))!;
    expect(previous).toEqual(v.t.draft);
    expect(
      visibleSections(original.def, original.def.model.sheet!, previous),
    ).toEqual(v.parts);
  }
  saved.def.manifest.specVersion = "0.2.31";
  expect(() => packProject(saved)).toThrow("0.2.32");
  expect(() => validate(saved.def)).toThrow();
});
it("the smallest matching card width wins, with either or both profiles optional", () => {
  const { responsive: r } = sheet();
  expect(
    [0, 1, 320, 480, 481, 880, 881, 1500].map((w) => profileAt(r, w)),
  ).toEqual([
    undefined,
    "phone",
    "phone",
    "phone",
    "tablet",
    "tablet",
    undefined,
    undefined,
  ]);
  expect(profileAt({ tablet: phones("tablet") }, 320)).toBe("tablet");
  expect(profileAt({ phone: phones() }, 481)).toBeUndefined();
  expect(profileAt(undefined, 440)).toBeUndefined();
});
it("folds only visible groups, keeps all values available, never changes the source or reintroduces a hidden group", async () => {
  const { voyages } = await tideRoutes(true);
  const profile = phones();
  profile.groups[2].layout = "list";
  profile.groups[0].wide = false;
  for (const [i, v] of voyages.entries()) {
    const src = structuredClone(v.parts);
    const { parts, initial } = projectProfile(v.parts, profile);
    expect(parts.map((p) => p.section.id)).toEqual([
      "heading",
      "duty",
      "skills",
      "history",
      "cargo",
      ...(i === 1 ? [] : ["guide"]),
    ]);
    expect(parts[0].section.wide).toBeUndefined();
    expect(parts[2].section.layout).toBe("list");
    expect([...initial]).toEqual(i === 1 ? ["cargo"] : ["cargo", "guide"]);
    expect(v.parts).toEqual(src);
    for (const item of parts)
      expect(item.values).toBe(
        v.parts.find((s) => s.section.id === item.section.id)!.values,
      );
    if (i === 2) expect(JSON.stringify(parts.at(-1))).toContain("回到雾港");
  }
});
it("works with flow layouts and no custom appearance, including a partial draft being edited", async () => {
  const p = tideBook(),
    layout = p.def.model.sheet!;
  delete layout.canvas;
  delete layout.styles;
  delete layout.defaultStyle;
  layout.sections.forEach((s) => delete s.appearance);
  p.def.manifest.specVersion = "0.2.32";
  layout.responsive = { phone: newProfile(layout, "phone") };
  await compile(p);
  const parts = visibleSections(p.def, layout);
  const profile = layout.responsive.phone!;
  profile.groups[2] = profile.groups[0];
  expect(
    projectProfile(parts, profile)
      .parts.map((p) => p.section.id)
      .sort(),
  ).toEqual(parts.map((p) => p.section.id).sort());
  expect(profileIssue(layout)?.message).toContain("重复");
});
it("keeps order by id while removing, adding and changing desktop groups", () => {
  const layout = sheet();
  const old = structuredClone(layout.responsive);
  layout.sections.reverse();
  syncProfiles(layout);
  expect(layout.responsive).toEqual(old);
  layout.sections = layout.sections.filter((s) => s.id !== "cargo");
  layout.sections.push(blankSection("newGroup"));
  syncProfiles(layout);
  for (const config of Object.values(layout.responsive!)) {
    expect(config.groups.some((g) => g.section === "cargo")).toBe(false);
    expect(config.groups.at(-1)).toEqual({ section: "newGroup" });
  }
  expect(profileIssue(layout)).toBeUndefined();
});
it("a split spotlight gets a place before its parent and changing the parent removes only incompatible options", () => {
  const d = tideBook(true).def,
    s = d.model.sheet!;
  const src = s.sections[2],
    profile = s.responsive!.phone!;
  const g = profile.groups.find((g) => g.section === src.id)!;
  g.layout = "tiles";
  g.wide = true;
  expect(setSpotlight(d, 2, src.items[0], "split")).toBe("split");
  expect(profile.groups[profile.groups.indexOf(g) - 1]).toEqual({
    section: "split",
  });
  expect(profileIssue(s)).toBeUndefined();
  expect(setSpotlight(d, 3, src.items[0], "unused")).toBe(src.id);
  expect(g).toEqual({ section: "cargo", wide: true });
  expect(profileIssue(s)).toBeUndefined();
});
it("a blank spotlight has a useful author sample without changing a real empty value", () => {
  const d = tideBook(true).def,
    group = visibleSections(d, d.model.sheet!)[0];
  expect(previewValue(group, false).values[0].value).toBe("角色名");
  expect(previewValue(group, true, "  临时测试  ").values[0].value).toBe(
    "临时测试",
  );
  expect(previewValue(group, true)).toBe(group);
  expect(group.values[0].empty).toBe(true);
});
it("rejects malformed sizes, unsupported layout keys and hidden or duplicate references at import and publication", () => {
  for (const change of [
    { maxWidth: 319 },
    { maxWidth: 601 },
    { maxWidth: 401.1 },
    { columns: 3 },
    { groups: [] },
    { hidden: true },
    { groups: [{ section: "bad", folded: false }] },
    { groups: [{ section: "test", layout: "spotlight" }] },
  ]) {
    const { model } = tideBook(true).def;
    Object.assign(model.sheet!.responsive!.phone!, change);
    expect(() => parse("model", "model.json", model)).toThrow();
  }
  const p = tideBook(true),
    s = p.def.model.sheet!;
  const files = unzipSync(packProject(p));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  raw.def.model.sheet.responsive.phone.groups[2].section = "ghost";
  expect(() =>
    unpackProject(
      zipSync({ ...files, "project.json": strToU8(JSON.stringify(raw)) }),
    ),
  ).toThrow("不存在");
  const r = s.responsive!.phone!;
  r.groups[1].folded = true;
  expect(inspectProject(p.def).some((x) => x.anchor === "sheet:duty")).toBe(
    true,
  );
  expect(() => validate(p.def)).toThrow("单项特写");
  delete r.groups[1].folded;
  r.groups[1].section = "heading";
  expect(() => packProject(p)).toThrow("重复");
  r.groups.splice(1, 1);
  expect(profileIssue(s)?.id).toBe("duty");
  expect(() => validate(p.def)).toThrow("缺少分组");
});
it("version comparison reports global styles, geometry and breakpoint edits even when no section was edited", async () => {
  const { mod } = await compile(tideBook(true));
  const changed = structuredClone(mod);
  const s = changed.model.sheet!;
  s.styles![0].settings.radius = 9;
  s.defaultStyle = "cover";
  s.canvas!.frames[0].x++;
  s.responsive!.phone!.groups.reverse();
  s.responsive!.tablet!.maxWidth = 940;
  const diff = releaseChanges(mod, changed);
  expect(diff.map((d) => d.label)).toEqual([
    "成卡自由画布",
    "全卡默认模板",
    "样式模板 · 港口铭牌",
    "手机排版",
    "平板排版",
  ]);
  expect(diff.at(-1)?.detail).toContain("880 → 940");
  expect(diff[3].detail).toContain("分组顺序");
  expect(releaseChanges(mod, structuredClone(mod))).toEqual([]);
});
