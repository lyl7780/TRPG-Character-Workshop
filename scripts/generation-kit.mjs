import { createServer } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8 } from "fflate";
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { mistMail } = await load("examples/cases/mistMail.ts");
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { capture, playCase } = await load("src/studio/trialCases.ts");
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { loadMod } = await load("src/loader.ts");
  const { mod, project, bytes, examples } = await mistMail();
  const cases = examples.map(([name, t]) => capture(mod, t, name));
  const files = {
    "先读我.txt": strToU8(
      "\ufeff" +
        [
          "雾海来信 · 嵌套随机经历",
          "",
          "1. 角色仓库导入「01-绕过空栈桥，停在回信」，查看两段记录，写回信，确认手记并成卡。打开成卡的「角色资料」页可复查。",
          "2. 打开「04-外海转回声礁，重试用尽」，手选港口便笺并进入下一步。尝试随机填写，遇到空表，手选邮差即可继续。",
          "3. 在「07-换班暂停」中恢复白班。核对来信、同行人和辨向，原来的结果会恢复。",
          "4. Studio 导入工程后，在试跑中导入八条案例并全部复测。白班试用固定序列 1 1 4，夜班试用 4。两次都点「连续填写」。",
          "5. 页面布局中选「收到的来信」，打开「编辑随机填写」。把空分支重试从 1 改为 0，重新试跑白班第一条路线，原来在第二次抽取后换到白塔的路线将停在旧栈桥。",
          "6. 试跑带入第 02、03、06 条案例，分别测试导出 PDF。白班关联白塔，夜班关联回声浮标，港口便笺不填航标。可与表单目录中的成品对照。",
          "全套角色和设定均为原创示例。每次导入角色都会创建副本。",
        ].join("\r\n"),
    ),
    "表单/雾海来信-空白.pdf": project.template,
    "规则/雾海来信.trpgmod": bytes,
    "作者/雾海来信.trpgproject": packProject(project),
    "作者/八条航线.trpgtests": packCases(cases, mod.lock.id),
  };
  for (const [i, [name, t]] of examples.entries())
    files["角色/" + String(i + 1).padStart(2, "0") + "-" + name + ".trpgchar"] =
      packCharacter(t.draft, t.draft.node === "finish", bytes);
  const { fill } = await load("src/pdf.ts");
  const font = new Uint8Array(fs.readFileSync("public/form.ttf"));
  for (const i of [1, 2, 5]) {
    const [name, t] = examples[i];
    files["表单/" + name + ".pdf"] = await fill(mod, t.draft, font);
  }
  const bundle = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const data = unzipSync(bundle);
  const installed = await loadMod(data["规则/雾海来信.trpgmod"]);
  assert.deepEqual(
    (await compile(unpackProject(data["作者/雾海来信.trpgproject"]))).mod.lock,
    installed.lock,
  );
  const routes = unpackCases(data["作者/八条航线.trpgtests"], mod.lock.id);
  assert.equal(routes.length, 8);
  for (const [i, item] of routes.entries()) {
    const { trial, issue, differences } = await playCase(
      installed,
      item,
      new AbortController().signal,
    );
    assert.equal(issue, "");
    assert.deepEqual(differences, []);
    const saved = unpackCharacter(
      data[
        "角色/" + String(i + 1).padStart(2, "0") + "-" + item.name + ".trpgchar"
      ],
    );
    await verifyBackup(saved, bytes);
    assert.deepEqual(trial.draft.generated, saved.draft.generated);
    // A missing field has an undefined preview value, omitted on the wire.
    assert.deepEqual(
      JSON.parse(JSON.stringify(trial.draft.snapshot)),
      saved.draft.snapshot,
    );
    console.log(
      item.name,
      trial.draft.generated?.map((g) => g.result).join(", ") ?? "manual",
      "OK",
    );
  }
  const file = "output/studio/雾海来信-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(file, bundle);
  console.log(file, bundle.length, "bytes");
} finally {
  await server.close();
}
