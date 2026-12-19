import { it, expect } from "vitest";
import {
  visibleSections,
  sheetIssues,
  sectionName,
  cardSources,
} from "../src/characterSheet";
import { create } from "../src/engine";
import { validate } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import {
  compile,
  packProject,
  unpackProject,
  fromMod,
} from "../src/studio/project";
import { setSpotlight } from "../src/studio/cardDesign";
import { act, newTrial } from "../src/studio/trial";

const sample = () =>
  starterProject(starters.find((s) => s.name === "成卡展示")!);
const name = { kind: "field", source: "name" } as const;
it("splits the exact name binding off an old sheet without altering its other fields, predicate or original table", async () => {
  const p = sample(),
    d = p.def,
    sections = d.model.sheet!.sections;
  expect(d.manifest.specVersion).toBe("0.2.8");
  const profile = sections[0];
  profile.when = { type: "filled", source: "name", expected: true };
  const before = structuredClone(profile);
  expect(setSpotlight(d, 0, name, "hero")).toBe("hero");
  expect(d.manifest.specVersion).toBe("0.2.9");
  expect(sections[0]).toEqual({
    id: "hero",
    layout: "spotlight",
    wide: true,
    when: before.when,
    hideEmpty: true,
    items: [before.items[0]],
  });
  expect(sections[1]).toEqual({ ...before, items: before.items.slice(1) });
  expect(sectionName(sections[0], cardSources(d))).toBe("角色名");
  const table = sections[2].items[0];
  if (table.kind !== "table") throw Error();
  table.signed = true;
  setSpotlight(d, 2, { kind: "record", source: "navigate" }, "trait");
  expect(sections[2].items).toEqual([
    { kind: "record", source: "navigate", signed: true },
  ]);
  expect(sections[3].items).toEqual([table]);
  expect(unpackProject(packProject(p)).def.model.sheet).toEqual(d.model.sheet);
  const { mod, bytes } = await compile(p);
  expect((await fromMod(bytes)).def.model.sheet).toEqual(mod.model.sheet);
  const start = newTrial(mod);
  expect(
    visibleSections(mod, mod.model.sheet!, start.draft).some(
      (s) => s.section.id === "hero",
    ),
  ).toBe(false);
  const named = act(mod, start, {
    action: "input.set",
    payload: { target: "name", value: "沈青" },
  });
  const shown = visibleSections(mod, mod.model.sheet!, named.draft);
  expect(shown[0].values).toEqual([
    { key: "field:name", label: "姓名", value: "沈青", empty: false },
  ]);
  expect(shown.find((v) => v.section.id === "trait")?.values[0].value).toMatch(
    /^\+/,
  );
  d.manifest.specVersion = "0.2.8";
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
});
it("keeps empty, zero and remaining points distinct, without showing a title, details or a progress meter", async () => {
  const p = sample(),
    d = p.def;
  d.manifest.specVersion = "0.2.9";
  const skills = d.tables.collections!.find((v) => v.id === "skills")!;
  skills.rows[0].base = 0;
  d.model.sheet = {
    columns: 1,
    sections: [
      {
        id: "empty",
        layout: "spotlight",
        items: [name],
        hideEmpty: true,
        note: "表内备注",
      },
      {
        id: "zero",
        layout: "spotlight",
        items: [{ kind: "record", source: "navigate", signed: true }],
        hideEmpty: true,
        details: true,
      },
      {
        id: "remaining",
        layout: "spotlight",
        items: [{ kind: "pool", source: "learning" }],
      },
    ],
  };
  const { mod } = await compile(p);
  const draft = create(mod, crypto.randomUUID());
  const shown = visibleSections(mod, d.model.sheet, draft);
  expect(shown.map((s) => s.values[0].value)).toEqual(["0", "4"]);
  expect(shown[0].values[0].detail).toBeUndefined();
  expect(shown[1].values[0].meter).toBeUndefined();
  delete d.model.sheet.sections[0].hideEmpty;
  expect(visibleSections(d, d.model.sheet, draft)[0].values[0]).toMatchObject({
    value: "—",
    empty: true,
  });
});
it("allows only a single stable binding and still requires list and tile titles", () => {
  const p = sample(),
    d = p.def;
  d.manifest.specVersion = "0.2.9";
  const s = d.model.sheet!.sections[0];
  delete s.title;
  for (const layout of ["list", "tiles"] as const) {
    s.layout = layout;
    expect(sheetIssues(d)[0].message).toContain("分组标题");
  }
  s.layout = "spotlight";
  for (const items of [
    [],
    [name, name],
    [{ kind: "table", source: "skills" }],
  ] as (typeof s.items)[]) {
    s.items = items;
    expect(sheetIssues(d)[0].message).toContain("单项特写");
    expect(() => validate(d)).toThrow();
  }
  s.items = [name];
  expect(sheetIssues(d)).toEqual([]);
  expect(() => validate(d)).not.toThrow();
});
