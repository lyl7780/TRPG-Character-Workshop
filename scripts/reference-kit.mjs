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
  const { fieldGuide } = await load("examples/cases/fieldGuide.ts");
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { capture, playCase } = await load("src/studio/trialCases.ts");
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { loadMod } = await load("src/loader.ts");
  const { buildBook, browse, clearQuery, blankPersonal } =
    await load("src/compendium.ts");
  const { mod, bytes, updated, project, after, packed, paused, completed } =
    await fieldGuide();
  const cases = [
    capture(mod, completed, "攀登和照明"),
    capture(mod, paused, "改成救护后两件装备暂停"),
  ];
  const files = {
    "先读我.txt": strToU8(
      "\ufeff" +
        [
          "雾岭行装志 · 规则资料练习",
          "",
          "1. 在角色仓库导入「晴川-已成卡」。完整档带 1.0.0 版规则，也可在规则库安装同版 MOD。进入角色，点「查阅资料」。",
          "2. 在「装备清单」按用途筛选攀登，选中绳索。点击用途中的攀登，查看岩钉和滑轮。点返回上条，沿下方引用找到断桥驿。",
          "3. 将绳索加入对照，再选岩钉。勾选只看差异，应有说明、负重、可借用和材质四项。结束对照后可以收藏、写笔记。笔记只留在当前浏览器。",
          "4. 在 1.0.0 的角色页中点已选，应有 5 条。搜索攀越，基础值为 1，角色当前值为 3。导入「晴川-改成救护」后，绳索和岩钉暂停，已选只有 3 条，攀越回到 1。",
          "5. 安装 1.1.0，再从规则库打开查阅。新目录按出发准备和岭上见闻分组，绳索材质换成新编藤芯，原笔记仍留在旧版。新目录隐藏旅途能力表，车卡照常计算。",
          "6. 在 Studio 打开任一工程。到规则数据展开资料目录，试着改名或关闭一张表。进入试跑后点预览资料，核对分组和展示列。两个版本都可以导入附带的两条试跑案例。",
          "",
          "这里的物品和场景用于虚构游戏。隐藏的栏目和记录仍会随规则包发布，不适合放入保密信息。",
        ].join("\r\n"),
    ),
    "规则/雾岭行装志-1.0.0.trpgmod": bytes,
    "规则/雾岭行装志-1.1.0.trpgmod": updated.bytes,
    "作者/雾岭行装志-1.0.0.trpgproject": packProject(project),
    "作者/雾岭行装志-1.1.0.trpgproject": packProject(after),
    "作者/两种行程.trpgtests": packCases(cases, mod.lock.id),
    "角色/晴川-已成卡.trpgchar": packCharacter(completed.draft, true, bytes),
    "角色/晴川-整理背包.trpgchar": packCharacter(packed.draft, false, bytes),
    "角色/晴川-改成救护.trpgchar": packCharacter(paused.draft, false, bytes),
  };
  const bundle = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const data = unzipSync(bundle);
  const routes = unpackCases(data["作者/两种行程.trpgtests"], mod.lock.id);
  assert.equal(routes.length, 2);
  for (const v of ["1.0.0", "1.1.0"]) {
    const installed = await loadMod(data["规则/雾岭行装志-" + v + ".trpgmod"]);
    const editor = unpackProject(data["作者/雾岭行装志-" + v + ".trpgproject"]);
    assert.deepEqual((await compile(editor)).mod.lock, installed.lock);
    const source = buildBook(installed);
    assert.equal(source.list.length, v === "1.0.0" ? 27 : 24);
    assert.doesNotMatch(JSON.stringify(source), /仓底封签|旧式铁锚/);
    for (const [i, item] of routes.entries()) {
      const { trial, issue } = await playCase(
        installed,
        item,
        new AbortController().signal,
      );
      assert.ok(!issue, issue);
      assert.equal(trial.draft.snapshot.values.ascent, i === 0 ? 3 : 1);
      const book = buildBook(installed, trial.draft);
      assert.equal(
        browse(book, { ...clearQuery, shelf: "chosen" }, blankPersonal())
          .length,
        i === 0 ? 5 : 3,
      );
    }
    console.log(v, source.list.length, "条可查，工程与两条路线均已核对");
  }
  for (const [name, content] of Object.entries(data))
    if (name.endsWith(".trpgchar")) {
      const saved = unpackCharacter(content);
      await verifyBackup(saved, bytes);
      assert.equal(
        saved.draft.snapshot.values.ascent,
        name.includes("改成救护") ? 1 : 3,
      );
      console.log(name, "OK");
    }
  const file = "output/studio/资料查阅对照-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(file, bundle);
  console.log(file, bundle.length, "bytes");
} finally {
  await server.close();
}
