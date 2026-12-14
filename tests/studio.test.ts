import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import {
  addPage,
  compile,
  connect,
  fromMod,
  packProject,
  removePage,
  unpackProject,
} from "../src/studio/project";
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
