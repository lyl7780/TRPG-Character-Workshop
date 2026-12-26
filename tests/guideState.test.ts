import { expect, test } from "vitest";
import { filePart } from "../src/fileName";
import { blankProject, startPage } from "../src/studio/start";
import {
  inspectProject,
  compile,
  addNode,
  connect,
  insertFormPage,
} from "../src/studio/project";
import { guideState } from "../src/studio/guideState";
import { localVersion } from "../src/studio/publication";
import { sheetFromPages } from "../src/studio/cardDesign";
import { createControl } from "../src/studio/components";

test("starting a single page is explicit, valid without a PDF, and never replaces the author's work", () => {
  const p = blankProject();
  const status = () =>
    guideState(p.def, { issues: inspectProject(p.def), pending: false });
  expect(status().next).toBe("pages");
  expect(status().empty).toBe(true);
  expect(p.def.model.fields).toEqual([]);
  const pg = startPage(p);
  expect(p.def.pages).toEqual([pg]);
  expect(p.def.flows.nodes.map((n) => n.type)).toEqual(["page", "end"]);
  expect(pg.components).toEqual([
    { type: "input", bind: p.def.model.nameField },
  ]);
  expect(status().next).toBe("details");
  expect(status().valid).toBe(true);
  expect(status().steps[1].summary).toBe("可选");
  const copy = structuredClone(p);
  expect(() => startPage(p)).toThrow();
  expect(p).toEqual(copy);
  connect(p.def, p.def.flows.start, "confirm", "");
  expect(status().pageIssue?.node).toBe(p.def.flows.start);
  expect(status().next).toBe("pages");
  const partial = blankProject();
  addNode(partial, "notice");
  expect(() => startPage(partial)).toThrow();
});

test("a PDF is optional until selected, and pending or bad bindings cannot be treated as a finished check", () => {
  const p = blankProject();
  startPage(p);
  p.def.pdf.mode = "editable";
  const state = guideState(p.def, {
    issues: inspectProject(p.def),
    pending: false,
    total: 8,
  });
  expect(state.missingName).toMatchObject({ label: "角色名" });
  expect(state.next).toBe("pdf");
  expect(state.valid).toBe(false);
  const pending = guideState(p.def, { issues: [], pending: true });
  expect(pending.valid).toBe(false);
  expect(pending.steps[1].done).toBe(false);
  const partial = guideState(p.def, {
    issues: [],
    pending: false,
    total: 8,
    matched: 3,
  });
  expect(partial.steps[1].summary).toBe("3 / 8 已绑定");
  expect(partial.valid).toBe(true);
});

test("a trial only counts at the end with the exact rules, export and test are independent", async () => {
  const p = blankProject();
  startPage(p);
  const { lock } = (await compile(p)).mod;
  const ctx = { issues: [], pending: false, release: { digest: lock.digest } };
  const trial = { lock, node: p.def.flows.start };
  const progress = () => guideState(p.def, { ...ctx, trial });
  expect(progress().tested).toBe(false);
  trial.node = p.def.flows.nodes[1].id;
  expect(progress().tested).toBe(true);
  expect(progress().exported).toBe(false);
  expect(progress().next).toBe("release");
  const reloaded = guideState(p.def, { ...ctx, release: { exported: true } });
  expect(reloaded.tested).toBe(false);
  expect(reloaded.exported).toBe(true);
  p.def.manifest.description = "一次修订";
  const newLock = (await compile(p)).mod.lock;
  const status = localVersion(
    newLock,
    [{ published: { [lock.id + "@" + lock.version]: lock.digest } }],
    [],
  );
  const edited = guideState(p.def, {
    ...ctx,
    trial,
    release: {
      digest: newLock.digest,
      exported: status.exported,
      suggested: status.conflict?.suggested,
    },
  });
  expect(edited.tested).toBe(false);
  expect(edited.steps[3].summary).toBe("修改后待复测");
  expect(edited.conflict).toBe("1.0.1");
  expect(edited.exported).toBe(false);
});

test("download parts strip paths and text direction controls and keep Unicode characters intact", () => {
  expect(filePart(" ../海:岬?*\u202e图鉴 ")).toBe("_海_岬_图鉴");
  expect(filePart("🪶".repeat(53))).toBe("🪶".repeat(36));
  expect(filePart(" ... ")).toBe("");
});

test("only the sole group below a generated heading spans both columns, leaving previous layouts untouched", () => {
  const p = blankProject();
  const first = startPage(p);
  first.components.push(createControl(p.def, "input"));
  const sheet = sheetFromPages(p.def);
  expect(sheet.sections.map((s) => s.wide)).toEqual([true, true]);
  p.def.model.sheet = sheet;
  delete sheet.sections[1].wide;
  expect(sheetFromPages(p.def).sections[1].wide).toBe(true);
  const second = insertFormPage(p, "下一页", p.def.flows.start);
  second.components.push(createControl(p.def, "input"));
  expect(sheetFromPages(p.def).sections.map((s) => !!s.wide)).toEqual([
    true,
    false,
    false,
  ]);
  expect(p.def.model.sheet.sections[1].wide).toBeUndefined();
});
