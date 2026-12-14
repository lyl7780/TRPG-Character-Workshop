import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import {
  addPage,
  addNode,
  detachNode,
  compile,
  connect,
  fromMod,
  packProject,
  removePage,
  unpackProject,
} from "../src/studio/project";
import { blankProject, startWithForm } from "../src/studio/start";
import { PDFDocument, PDFName } from "pdf-lib";
import { checkBindings } from "../src/pdf";
const template = readFileSync("public/starlight.trpgmod");
it("round-trips an unfinished project and excludes editor state from a stable player archive", async () => {
  const p = await fromMod(template, true);
  const first = await compile(p);
  p.layout.profile.x = 301;
  const next = await compile(p);
  expect(next.mod.lock).toEqual(first.mod.lock);
  expect(Object.keys(unzipSync(first.bytes))).not.toContain("project.json");
  p.def.rules.roll.expression = "2d";
  const saved = unpackProject(packProject(p));
  expect(saved.layout.profile.x).toBe(301);
  expect(saved.def.rules.roll.expression).toBe("2d");
  await expect(compile(saved)).rejects.toThrow("骰点");
});
it("rewires inserted pages and blocks broken routes before publishing", async () => {
  const p = await fromMod(template, true);
  addPage(p, "profile", "inserted");
  expect((await compile(p)).mod.pages).toHaveLength(5);
  removePage(p, "inserted");
  expect((await compile(p)).mod.pages).toHaveLength(4);
  addPage(p, "profile", "intro", "notice");
  expect(
    (await compile(p)).mod.flows.nodes.find((n) => n.id === "intro")?.type,
  ).toBe("notice");
  removePage(p, "intro");
  expect((await compile(p)).mod.flows.nodes.some((n) => n.id === "intro")).toBe(
    false,
  );
  connect(p.def, "check", "fail", "finish");
  await expect(compile(p)).rejects.toThrow("未通过校验");
  connect(p.def, "check", "fail", "repair");
  connect(p.def, "study", "confirm", "profile");
  await expect(compile(p)).rejects.toThrow("结束节点");
});
it("rejects unrecognized package resources and invalid project structures, catches a missing PDF field", async () => {
  const f = unzipSync(template);
  f["other.json"] = strToU8("{}");
  await expect(fromMod(zipSync(f))).rejects.toThrow("额外文件");
  const p = await fromMod(template);
  const docs = unzipSync(packProject(p));
  docs["project.json"] = strToU8(
    JSON.stringify({ format: "tcw.project/1", def: { pages: [] } }),
  );
  expect(() => unpackProject(zipSync(docs))).toThrow("工程");
  p.def.pdf.bindings[0].field = "Missing";
  await expect(checkBindings((await compile(p)).mod)).rejects.toThrow(
    "Missing",
  );
});
it("round-trips page controls, keeps spec upgrades and rejects unknown placements", async () => {
  const p = await fromMod(template, true);
  const page = p.def.pages[0];
  page.columns = 2;
  page.navigation = { placement: "top", align: "center", next: "选择身份" };
  const field = page.components[1];
  if (field.type !== "input") throw Error("Unexpected template");
  field.wide = true;
  p.def.manifest.specVersion = "0.2.0";
  await expect(compile(p)).rejects.toThrow("specVersion");
  p.def.manifest.specVersion = "0.2.1";
  addPage(p, "profile", "guide", "notice");
  expect(p.def.manifest.specVersion).toBe("0.2.1");
  const { bytes } = await compile(unpackProject(packProject(p)));
  expect((await fromMod(bytes)).def.pages[0]).toEqual(page);
  page.navigation.next = " ";
  await expect(compile(p)).rejects.toThrow("MOD_SCHEMA");
  page.navigation.next = "进入下一步";
  Object.assign(page.navigation, { placement: "overlay" });
  await expect(compile(p)).rejects.toThrow("MOD_SCHEMA");
});
it("keeps unconnected ports in backups and leaves existing edges untouched", async () => {
  const p = blankProject();
  addNode(p, "end", "finish");
  addNode(p, "page", "intro");
  for (const type of ["notice", "validate", "repair"] as const)
    addNode(p, type, type);
  expect(p.def.flows.start).toBe("intro");
  const copy = unpackProject(packProject(p));
  expect(copy.def.flows).toEqual(p.def.flows);
  expect(copy.def.pages[0].components).toEqual([]);
  connect(copy.def, "intro", "confirm", "finish");
  addNode(copy, "page", "extra");
  expect(copy.def.flows.nodes.find((n) => n.id === "intro")).toMatchObject({
    out: { confirm: "finish" },
  });
  detachNode(copy, "finish");
  expect(copy.def.flows.nodes.find((n) => n.id === "intro")).toMatchObject({
    out: { confirm: "" },
  });
  detachNode(copy, "intro");
  expect(copy.def.flows.start).toBe("extra");
  expect(copy.def.pages).toHaveLength(1);
});
it("repairs only stale checkbox values with explicitly Off widgets, preserves real input protections", async () => {
  const pdf = await PDFDocument.create(),
    pg = pdf.addPage([7084, 9167]);
  const box = pdf.getForm().createCheckBox("Flags.2");
  box.addToPage(pg);
  box.check();
  const save = () => pdf.save({ updateFieldAppearances: false });
  await expect(startWithForm(await save())).rejects.toThrow("空白模板");
  box.acroField.getWidgets()[0].setAppearanceState(PDFName.of("Off"));
  const input = await save();
  const copy = await startWithForm(input);
  const selected = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes))
      .getForm()
      .getCheckBox("Flags.2")
      .isChecked();
  expect(await selected(input)).toBe(true);
  expect(await selected(copy.template)).toBe(false);
  const text = pdf.getForm().createTextField("Prefilled");
  text.addToPage(pg);
  text.setText("Hello");
  await expect(startWithForm(await save())).rejects.toThrow("Prefilled");
});
