// Produce paired, editable projects and separate trial files. Use the same
// portable files as an author would, then reopen and replay before delivery.
import { createServer } from "vite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { strToU8, unzipSync, zipSync } from "fflate";
import assert from "node:assert/strict";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { exercises, makeExercise, checkExercise } = await load(
    "examples/cases/mechanisms.ts",
  );
  const { packProject, unpackProject, compile } = await load(
    "src/studio/project.ts",
  );
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { classify, mergeCases } = await load("src/studio/trialCases.ts");
  const { loadMod } = await load("src/loader.ts");
  const files = {};
  const notes = [
    "车卡工坊 · 机制复测练习 · 共 " + exercises.length + " 组",
    "工坊 " + version + " · 原创示例 · Apache-2.0",
    "",
    "想先当玩家体验换牌和 PDF 导出，请点「导入规则包」，选择第 07 组的「宝石匣.trpgmod」。",
    "确认安装后开始车卡。选好主石和配石，保存角色，导出 PDF。正式角色随机抽取，试跑可以输入固定序列。",
    "第 07 组的工程和 MOD 已内含 14 个绑定，附带的「宝石匣.pdf」可另作空白表单使用。",
    "",
    "第 08 组的「观星手记.trpgmod」可试用改选后的预算与上限。旅途中可以留点，导出的 PDF 会列出预算、已花费与剩余点数。",
    "第 09 组的「旅团调令.trpgmod」可试用换岗。用通用点和专修点共同提升勘察，改选记录员，查看暂留的工时，再恢复岗位或确认退回。PDF 中未启用的池留空。",
    "",
    "第 10 组的「渡口行记.trpgmod」可从两页进入同一套行前准备，内含 16 个表单绑定。第一条案例停在已选两门语言时，可接着选第三门。另两条可对照取消和确认的结果。",
    "第 11 组的「双港手册.trpgmod」用同一套步骤分别填写两站的手记、任务和点数。第 1 条停在暮港选任务。第 2、3 条在核对页取消或确认外层，导出的表单有 17 个可填字段。",
    "",
    "完整解压，任选一组。请在本机启动工坊，使用 Studio 的工程列表导入「原工程.trpgproject」。",
    "打开「试跑 → 试跑案例」，点「导入案例」选择同一目录内的「路线.trpgtests」。",
    "导入后点「全部复测」，原工程的结果应全部一致。选择一项，点「带入试跑」查看角色或继续填写。",
    "再从工程列表导入「修改后.trpgproject」，用它单独导入同一份「路线.trpgtests」，重新全部复测。",
    "下列变化与中断都是刻意设计的。点击「从停点继续」可手动尝试新规则，点「定位停点」可查看对应的流程节点。",
    "若需重新对比，请保留文件中的原始预期。工程备份与案例文件分开保存，两者均在本机处理。",
    "练习使用虚构数据，展示通用机制。它们不包含任何商业规则书或完整游戏系统。",
    "",
  ];
  const checks = [];
  for (const [index, make] of exercises.entries()) {
    const { name, change, project, revised, items, before, after } =
      await makeExercise(make);
    const dir = String(index + 1).padStart(2, "0") + " " + name + "/";
    files[dir + "原工程.trpgproject"] = packProject(project);
    files[dir + "修改后.trpgproject"] = packProject(revised);
    files[dir + "路线.trpgtests"] = packCases(items, project.def.manifest.id);
    const sheet =
      project.def.pdf.mode === "editable"
        ? project.def.manifest.name
        : undefined;
    if (sheet) {
      files[dir + sheet + ".pdf"] = project.template;
      files[dir + sheet + ".trpgmod"] = (await compile(project)).bytes;
    }
    checks.push({
      dir,
      sheet,
      before: before.map(classify),
      after: after.map(classify),
    });
    notes.push(dir.slice(0, -1), change);
    for (const [i, item] of items.entries()) {
      const result = after[i];
      notes.push(
        "  " +
          item.name +
          "　" +
          classify(result) +
          "　" +
          (result.issue ||
            result.differences
              .map(
                (d) =>
                  d.label +
                  " " +
                  (d.before ?? "未填写") +
                  " → " +
                  (d.after ?? "未填写"),
              )
              .join("，")),
      );
    }
    notes.push("");
  }
  files["先看这里.txt"] = strToU8("\uFEFF" + notes.join("\r\n"));
  const zip = zipSync(files);
  const check = unzipSync(zip);
  assert.deepEqual(Object.keys(check), Object.keys(files));
  for (const { dir, sheet, before, after } of checks) {
    for (const [which, expected] of [
      ["原工程", before],
      ["修改后", after],
    ]) {
      const { mod } = await compile(
        unpackProject(check[dir + which + ".trpgproject"]),
      );
      const cases = unpackCases(check[dir + "路线.trpgtests"], mod.lock.id);
      const { items } = mergeCases([], cases);
      await checkExercise(mod, items, expected);
      if (sheet && which === "原工程") {
        const published = await loadMod(check[dir + sheet + ".trpgmod"]);
        assert.deepEqual(published.lock, mod.lock);
        assert.deepEqual(published.template, check[dir + sheet + ".pdf"]);
        await checkExercise(published, items, expected);
      }
    }
    console.log(dir, before.length + " 条", after.join("、"));
  }
  mkdirSync("output/studio", { recursive: true });
  const out = "output/studio/Studio-机制复测-" + version + ".zip";
  writeFileSync(out, zip);
  for (const { dir, sheet } of checks) {
    if (!sheet) continue;
    const name = sheet + ".trpgmod";
    const path = "output/studio/" + sheet + "-" + version + ".trpgmod";
    writeFileSync(path, check[dir + name]);
    console.log(path, check[dir + name].length, "bytes");
  }
  console.log(out, zip.length, "bytes");
} finally {
  await server.close();
}
