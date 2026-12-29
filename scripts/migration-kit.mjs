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
  const { migrationExamples } = await load("examples/cases/migration.ts");
  const { packProject, unpackProject, compile } = await load(
    "src/studio/project.ts",
  );
  const { loadMod } = await load("src/loader.ts");
  const { previewMigration } = await load("src/migration.ts");
  const { packCharacter, unpackCharacter, verifyBackup, verifyCharacter } =
    await load("src/backup.ts");
  const examples = await migrationExamples();
  const files = {};
  const status = {
    original: "原规则",
    ready: "可直接生成副本",
    repair: "需补填目的港",
    blocked: "名额冲突",
  };
  const names = {};
  for (const which of ["original", "repair", "blocked", "ready"]) {
    const p = examples[which];
    const name = (names[which] = "渡口行记-" + p.def.manifest.version);
    files[name + ".trpgmod"] = (await compile(p)).bytes;
    files["作者工程/" + name + ".trpgproject"] = packProject(p);
  }
  const role = "青屿-原角色.trpgchar";
  files[role] = packCharacter(
    examples.character,
    true,
    files[names.original + ".trpgmod"],
  );
  files["先看这里.txt"] = strToU8(
    "\uFEFF" +
      [
        "TRPG 车卡工坊 " + version + " · 角色迁移对照 · 原创示例 · Apache-2.0",
        "",
        "1. 解压后在「角色仓库 → 导入角色」选择「青屿-原角色.trpgchar」，确认导入副本。完整备份已含原规则 v1.0.0。",
        "2. 在「规则库 → 导入规则包」分别安装另外三个版本的 .trpgmod。三个版本均以初版为基础，彼此独立，可直接对照。",
        "3. 打开正式角色「青屿」，点「预览新版规则」。用右上方版本菜单切换。可先取消一次，查看原角色仍是传译 8、向导 5、工时剩余 0。",
        "4. 试用 v1.3.0，预览应显示传译 10、向导 7、工时剩余 3。展开「逐笔对照」核对传译从 4 减为 2 工时、向导从 2 减为 1 工时。创建副本，在角色仓库分别打开原角色和新角色核对。",
        "5. 回到原角色试用 v1.1.0，可创建草稿。填好目的港继续，确认成卡。v1.2.0 只允许选两门语言，会阻止带入三门。",
        "",
        "如果已经用第 10 组练习的「渡口行记」车卡，也可自行选择已有角色。结果会随原投入调整。",
        "作者工程目录内可分别导入 Studio。先递增版本号再改动规则，避免与这些练习版本冲突。",
        "示例没有商业规则数据。备份与报告未加密，请妥善保管自己的角色文件。",
      ].join("\r\n"),
  );
  const zip = zipSync(files);
  const reopened = unzipSync(zip);
  const source = unpackCharacter(reopened[role]);
  const prior = await verifyBackup(source, source.bytes);
  for (const [which, name] of Object.entries(names)) {
    const m = await loadMod(reopened[name + ".trpgmod"]);
    const project = unpackProject(
      reopened["作者工程/" + name + ".trpgproject"],
    );
    assert.deepEqual((await compile(project)).mod.lock, m.lock);
    if (which === "original") assert.deepEqual(m.lock, prior.lock);
    else {
      const result = previewMigration(prior, source.draft, m);
      assert.equal(result.status, which, result.issues.join(" / "));
      if (result.draft) verifyCharacter(m, result.draft, which === "ready");
      if (which === "ready") {
        assert.equal(result.draft.snapshot.values.interpret, 10);
        assert.equal(result.draft.snapshot.values.guide, 7);
        assert.equal(
          result.draft.snapshot.pools.find((p) => p.id === "hours").remaining,
          3,
        );
        assert.equal(result.quotes.length, 2);
      }
    }
    console.log(name, status[which]);
  }
  fs.mkdirSync("output/studio", { recursive: true });
  const file = "output/studio/渡口行记-角色迁移对照-" + version + ".zip";
  fs.writeFileSync(file, zip);
  console.log(file, zip.length, "bytes");
} finally {
  await server.close();
}
