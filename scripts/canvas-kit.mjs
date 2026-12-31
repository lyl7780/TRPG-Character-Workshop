import { createServer } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8 } from "fflate";
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (file) => server.ssrLoadModule("/" + file);
  const styled = process.argv.includes("--styles");
  const profiles = process.argv.includes("--profiles");
  const name = profiles ? "潮声手札" : styled ? "灯塔印记" : "雾港航海证";
  const { harbourRoutes } = await load("examples/cases/canvas.ts");
  const routes = profiles
    ? (await load("examples/cases/profiles.ts")).tideRoutes
    : styled
      ? (await load("examples/cases/styles.ts")).lightHouseRoutes
      : harbourRoutes;
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { playSuite, mergeCases, classify } = await load(
    "src/studio/trialCases.ts",
  );
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { loadMod } = await load("src/loader.ts");
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const { visibleSections } = await load("src/characterSheet.ts");
  const files = {
    "先读我.txt": strToU8(
      "\ufeff" +
        (profiles
          ? [
              "潮声手札 · 手机和平板排版",
              "1. 在 Studio 导入 01 目录中的工程，打开「成卡展示 → 窄屏排版」。",
              "2. 启用手机排版，先把航行本领、登船记录移到随身行装的前面。让随身行装和领航手记初始收起。",
              "3. 选择平板，从手机复制，改成双栏。将行装和手记设为跨栏，其余各组设为单栏。在平板上取消两处初始收起。",
              "4. 在试读宽度依次输入 480、481、880、881。应分别看到手机、平板、平板和原排版。切回手机展开全部，所有本次可见内容都能读到。",
              "5. 应用后可和 02 目录的工程比较。两版试跑案例可互换。白塔来信有六组，港口记录不显示领航手记。打开长篇手记角色档，搜索「回到雾港」，核对最后一行。",
              "窄屏版需要工坊 0.4.0-alpha.3 或更高版本。请在角色仓库导入备份副本，不要覆盖自己的角色。",
            ]
          : styled
            ? [
                "灯塔印记 · 分组样式模板",
                "1. 在 Studio 导入 01 目录中的工程，打开「成卡展示 → 分组样式」。",
                "2. 选「角色名」，点「编辑模板」。把「港口铭牌」换为羊皮纸配色，字号调为 96，圆角改为 6。",
                "3. 同一模板库中选择「航行册」，改用浅瓷配色，圆角改为 6。点「查看改动」检查姓名字号、行装圆角和固定版职务。",
                "4. 应用后与 02 目录对照。姓名仍是 122%，随身行装保留 22 像素圆角，职务保留海松色，另外三组跟随航行册。",
                "5. 分别在两版中导入三条试跑路线，复测应全部一致。角色仓库可直接导入各版的三份原创备份。",
                "练习使用与雾港航海证相同的原创角色。两版样式都需工坊 0.4.0-alpha.2 或更新版本。",
              ]
            : [
                "雾港航海证 · 成卡自由画布",
                "1. 解压。两份工程使用相同规则，01 是之前的自动分栏，02 使用自由画布。",
                "2. 先把 01 目录的工程导入 Studio。在「成卡展示」点「自由画布」。选中角色名，调整坐标、宽高或拖动右下角。取消时不修改原工程。",
                "3. 再导入 02 的工程。点「编辑自由画布」。勾选两个图层一起移动，试着对齐、调整层级和锁定。应用后可从工程撤销。",
                "4. 在「试跑 → 试跑案例」导入同目录的三条路线，全部复测应一致。",
                "5. 在角色库分别导入 02 目录中的角色备份。栖遥显示领航手记，何砚不显示。黎照的长篇手记可以滚动，在顺序阅读中可见全文。",
                "6. 窄屏默认顺序阅读。打开大图，查找「回到雾港」应能定位到最后一段。清空查找可回到原排版。",
                "旧版需要使用 01 的文件。两版都包含独立的原创工程、MOD、三条试跑案例和三份角色备份。请勿用练习档覆盖自己的工程。",
              ]
        ).join("\r\n"),
    ),
  };
  const examples = await Promise.all([routes(false), routes(true)]);
  const dirs = profiles
    ? ["01-原版/", "02-窄屏版/"]
    : styled
      ? ["01-原版/", "02-修订版/"]
      : ["01-自动分栏/", "02-自由画布/"];
  for (const [i, s] of examples.entries()) {
    const prefix = dirs[i];
    files[prefix + "工程.trpgproject"] = packProject(s.project);
    files[prefix + name + ".trpgmod"] = s.bytes;
    files[prefix + "三条路线.trpgtests"] = packCases(
      s.voyages.map((v) => v.example),
      s.mod.lock.id,
    );
    for (const v of s.voyages)
      files[prefix + v.name + ".trpgchar"] = packCharacter(
        v.t.draft,
        true,
        s.bytes,
      );
  }
  const bundle = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const saved = unzipSync(bundle);
  for (const [i, prefix] of dirs.entries()) {
    const p = unpackProject(saved[prefix + "工程.trpgproject"]);
    const bytes = saved[prefix + name + ".trpgmod"];
    const mod = await loadMod(bytes);
    assert.deepEqual((await compile(p)).mod.lock, mod.lock);
    for (const dir of dirs) {
      const cases = mergeCases(
        [],
        unpackCases(saved[dir + "三条路线.trpgtests"], mod.lock.id),
      ).items;
      const result = [];
      await playSuite(mod, cases, new AbortController().signal, (_, r) =>
        result.push(classify(r)),
      );
      assert.deepEqual(result, Array(3).fill("一致"));
    }
    for (const v of examples[i].voyages) {
      const record = unpackCharacter(saved[prefix + v.name + ".trpgchar"]);
      await verifyBackup(record, bytes);
      const parts = visibleSections(mod, mod.model.sheet, record.draft);
      assert.deepEqual(parts, v.parts);
      assert.deepEqual(
        parts,
        examples[1 - i].voyages.find((x) => x.name === v.name).parts,
      );
    }
    console.log(
      prefix,
      mod.manifest.specVersion,
      "工程、MOD、3 份角色档，原路线与另一版各 3 条一致。",
    );
  }
  fs.mkdirSync("output/studio", { recursive: true });
  const file = "output/studio/" + name + "-" + version + ".zip";
  fs.writeFileSync(file, bundle);
  console.log(file, bundle.length, "bytes");
} finally {
  await server.close();
}
