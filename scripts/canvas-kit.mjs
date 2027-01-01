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
  const plans = {
    canvas: {
      name: "雾港航海证",
      dirs: ["01-自动分栏/", "02-自由画布/"],
      loadRoutes: async () =>
        (await load("examples/cases/canvas.ts")).harbourRoutes,
      instructions: [
        "雾港航海证 · 成卡自由画布",
        "1. 解压。两份工程使用相同规则，01 是之前的自动分栏，02 使用自由画布。",
        "2. 先把 01 目录的工程导入 Studio。在「成卡展示」点「自由画布」。选中角色名，调整坐标、宽高或拖动右下角。取消时不修改原工程。",
        "3. 再导入 02 的工程。点「编辑自由画布」。勾选两个图层一起移动，试着对齐、调整层级和锁定。应用后可从工程撤销。",
        "4. 在「试跑 → 试跑案例」导入同目录的三条路线，全部复测应一致。",
        "5. 在角色库分别导入 02 目录中的角色备份。栖遥显示领航手记，何砚不显示。黎照的长篇手记可以滚动，在顺序阅读中可见全文。",
        "6. 窄屏默认顺序阅读。打开大图，查找「回到雾港」应能定位到最后一段。清空查找可回到原排版。",
        "旧版需要使用 01 的文件。两版都包含独立的原创工程、MOD、三条试跑案例和三份角色备份。请勿用练习档覆盖自己的工程。",
      ],
    },
    styles: {
      name: "灯塔印记",
      dirs: ["01-原版/", "02-修订版/"],
      loadRoutes: async () =>
        (await load("examples/cases/styles.ts")).lightHouseRoutes,
      instructions: [
        "灯塔印记 · 分组样式模板",
        "1. 在 Studio 导入 01 目录中的工程，打开「成卡展示 → 分组样式」。",
        "2. 选「角色名」，点「编辑模板」。把「港口铭牌」换为羊皮纸配色，字号调为 96，圆角改为 6。",
        "3. 同一模板库中选择「航行册」，改用浅瓷配色，圆角改为 6。点「查看改动」检查姓名字号、行装圆角和固定版职务。",
        "4. 应用后与 02 目录对照。姓名仍是 122%，随身行装保留 22 像素圆角，职务保留海松色，另外三组跟随航行册。",
        "5. 分别在两版中导入三条试跑路线，复测应全部一致。角色仓库可直接导入各版的三份原创备份。",
        "练习使用与雾港航海证相同的原创角色。两版样式都需工坊 0.4.0-alpha.2 或更新版本。",
      ],
    },
    profiles: {
      name: "潮声手札",
      dirs: ["01-原版/", "02-窄屏版/"],
      loadRoutes: async () =>
        (await load("examples/cases/profiles.ts")).tideRoutes,
      instructions: [
        "潮声手札 · 手机和平板排版",
        "1. 在 Studio 导入 01 目录中的工程，打开「成卡展示 → 窄屏排版」。",
        "2. 启用手机排版，先把航行本领、登船记录移到随身行装的前面。让随身行装和领航手记初始收起。",
        "3. 选择平板，从手机复制，改成双栏。将行装和手记设为跨栏，其余各组设为单栏。在平板上取消两处初始收起。",
        "4. 在试读宽度依次输入 480、481、880、881。应分别看到手机、平板、平板和原排版。切回手机展开全部，所有本次可见内容都能读到。",
        "5. 应用后可和 02 目录的工程比较。两版试跑案例可互换。白塔来信有六组，港口记录不显示领航手记。打开长篇手记角色档，搜索「回到雾港」，核对最后一行。",
        "窄屏版需要工坊 0.4.0-alpha.3 或更高版本。请在角色仓库导入备份副本，不要覆盖自己的角色。",
      ],
    },
    grid: {
      name: "远潮测绘",
      dirs: ["01-原版/", "02-表格版/"],
      loadRoutes: async () =>
        (await load("examples/cases/grid.ts")).chartRoutes,
      instructions: [
        "远潮测绘 · 成卡数值表格",
        "1. 解压，在 Studio 导入 01 原版的工程。选择「成卡展示 → 航行本领 → 表格」，改好列设置后应用。",
        "2. 移除成长，添加领域并移到最前。把最终值改名为合计，设置每页 5 行。与 02 表格版对照。",
        "3. 在两份工程中互换试跑案例，三条路线均应一致。玩家也可以在角色仓库直接导入各自的备份。",
        "4. 查看白塔来信。聆听为基础值 1、修正 1、投入 2、合计 4。点击名称核对数值来源。",
        "5. 表内查找潮门航道，核对末行逆流操舵。清空筛选后可以按合计排序。窄屏时会按行重排。",
        "6. 试着添加研习点投入和花费、带队职务、适合值夜等不同来源。隐藏的内部备注和停用旗语不会展示。",
        "表格版需要 0.4.0-alpha.4 或更新的工坊。仅含原创练习数据。",
      ],
    },
    voyage: {
      name: "航迹手册",
      dirs: ["01-原版/", "02-附页版/"],
      loadRoutes: async () =>
        (await load("examples/cases/voyage.ts")).voyageRoutes,
      instructions: [
        "航迹手册 · 可填表单与长文附页",
        "1. 在 Studio 导入 01 原版的工程。在「PDF 映射」搜索 Notes，勾选长文附页。仅此字段在放不下时另附页。",
        "2. 导入三条路线，试跑对照 02 附页版。两份工程都可以互换案例。可直接在角色仓库导入各份备份查看。",
        "3. 白塔来信和港口记录均为一页。长篇手记的 388 字超过原框 48 字符上限，原版会提示修改，附页版在第 2 页提供完整可改的正文。",
        "4. 预览时点「查看附页」与「回到原框」。分享预设应只留 1 页，数值和勾选项保留，姓名、物品、笔记不导出。",
        "5. 展开导出选项，试着缩短笔记或恢复原文。只影响本次下载。导出的 PDF 也可以用表单阅读器修改后另存。",
        "附页版需要工坊 0.4.0-alpha.5 或更新版本。含原创表单和练习角色，不涉及外部规则。",
      ],
    },
  };
  const selected =
    process.argv
      .slice(2)
      .map((x) => x.slice(2))
      .find((k) => Object.hasOwn(plans, k)) ?? "canvas";
  const { name, dirs, loadRoutes, instructions } = plans[selected];
  const routes = await loadRoutes();
  const grid = selected === "grid";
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
  const files = { "先读我.txt": strToU8("\ufeff" + instructions.join("\r\n")) };
  const examples = await Promise.all([routes(false), routes(true)]);
  if (selected === "voyage") {
    const { preparePdf } = await load("src/pdf.ts"),
      { preset } = await load("src/pdfPlan.ts");
    const font = fs.readFileSync("public/form.ttf");
    files["空白模板.pdf"] = examples[0].project.template;
    for (const [i, { mod, voyages }] of examples.entries()) {
      for (const v of voyages) {
        const report = await preparePdf(mod, v.t.draft, font, preset(mod));
        const long = v.name === "长篇手记";
        if (!i && long) {
          assert.equal(report.issues[0].code, "PDF_OVERFLOW");
          assert.equal(report.bytes, undefined);
          continue;
        }
        assert.ok(report.bytes);
        assert.equal(report.appendices.length, long ? 1 : 0);
        if (i && long) files["示例导出/长篇手记.pdf"] = report.bytes;
      }
    }
    const { mod, voyages } = examples[1];
    const share = await preparePdf(
      mod,
      voyages[2].t.draft,
      font,
      preset(mod, true),
    );
    assert.ok(share.bytes);
    assert.equal(share.appendices.length, 0);
    files["示例导出/分享版.pdf"] = share.bytes;
  }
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
      const peer = examples[1 - i].voyages.find((x) => x.name === v.name).parts;
      if (grid) {
        assert.deepEqual(
          parts.map((p) => p.values),
          peer.map((p) => p.values),
        );
        const rows = parts.find((p) => p.section.id === "skills");
        assert.equal(rows.values.length, 23);
        if (i) {
          assert.equal(rows.table.cells.length, 23);
          assert.equal(rows.table.cells.at(-1)[0].text, "潮门航道");
          assert.equal(
            rows.table.cells[2].at(-1).number,
            v.name === "港口记录" ? 3 : 4,
          );
        }
      } else assert.deepEqual(parts, peer);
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
