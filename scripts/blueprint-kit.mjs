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
  const { blueprintRoutes } = await load("examples/cases/blueprint.ts");
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { playSuite, caseReport, mergeCases, classify } = await load(
    "src/studio/trialCases.ts",
  );
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { loadMod } = await load("src/loader.ts");
  const { readBlueprint, writeBlueprint } = await load(
    "src/studio/blueprint.ts",
  );
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const files = {
    "先读我.txt": strToU8(
      "\ufeff" +
        [
          "星台校勘 · 逻辑蓝图练习",
          "1. 解压。进入 Studio，导入 02 目录中的「工程」。在「计算与条件」打开「星台专精」。在单条试算中将模拟等级设为 4、模拟骰点设为 9。",
          "2. 打开「逻辑蓝图」。点表示灵感至少为 8 的比较节点，设置断点，点「运行到断点」。灵感满足条件时会跳过余额判断。运行到底，调查获得 2 点加值。",
          "3. 在「临时试算输入」把灵感改为 3，调查不再触发。模拟余额改为 0，调查恢复 +2。临时数值只用于这次试算。",
          "4. 试跑案例中导入本目录的八条路线。全部复测应一致。用 01 目录中的路线单独复测蓝图版，将有 6 条变化、2 条一致。建议另导入一份工程副本做跨版对照。",
          "5. 自己搭建时，在 01 目录的工程中改动「调查」的门槛和加值。触发条件为调查花费至少 4，且灵感达到 8 或研习点余额为 0。每 3 点调查基础值与购买等级之和加 1，上限为 2。",
          "6. 每个目录还提供可直接安装的 MOD 及两份成卡。改选抄录员后，调查仍有 4 级手工投入，不再受观星员的专精影响。",
          "两套示例均使用原创数据。调试断点、缩放、临时输入与试跑案例不会写入 MOD。",
        ].join("\r\n"),
    ),
  };
  const names = ["01-单条件", "02-蓝图版"];
  const examples = await Promise.all([
    blueprintRoutes(),
    blueprintRoutes(true),
  ]);
  for (const [i, m] of examples.entries()) {
    const folder = names[i] + "/";
    files[folder + "工程.trpgproject"] = packProject(m.project);
    files[folder + "星台校勘.trpgmod"] = m.bytes;
    files[folder + "八条路线.trpgtests"] = packCases(m.cases, m.mod.lock.id);
    for (const index of [3, 4]) {
      const [name, t] = m.checks[index];
      files[folder + name + ".trpgchar"] = packCharacter(
        t.draft,
        true,
        m.bytes,
      );
    }
  }
  const assess = async (mod, items) => {
    const results = new Map();
    await playSuite(mod, items, new AbortController().signal, (c, r) =>
      results.set(c.id, r),
    );
    const states = items.map((c) => classify(results.get(c.id)));
    return { states, report: caseReport(mod, items, results) };
  };
  files["原路线在蓝图版复测.json"] = (
    await assess(examples[1].mod, examples[0].cases)
  ).report;
  const bundle = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const saved = unzipSync(bundle);
  const routes = [];
  for (const [i, name] of names.entries()) {
    const prefix = name + "/";
    const p = unpackProject(saved[prefix + "工程.trpgproject"]);
    const m = await loadMod(saved[prefix + "星台校勘.trpgmod"]);
    const rule = p.def.rules.modifiers[0];
    Object.assign(rule, writeBlueprint(readBlueprint(rule), rule));
    assert.deepEqual((await compile(p)).mod.lock, m.lock);
    const items = mergeCases(
      [],
      unpackCases(saved[prefix + "八条路线.trpgtests"], m.lock.id),
    ).items;
    routes.push(items);
    assert.deepEqual((await assess(m, items)).states, Array(8).fill("一致"));
    const revised = await assess(m, routes[0]);
    if (i === 1)
      assert.deepEqual(revised.states, [
        "变化",
        "变化",
        "变化",
        "变化",
        "一致",
        "变化",
        "一致",
        "变化",
      ]);
    let count = 0;
    for (const [key, bytes] of Object.entries(saved))
      if (key.startsWith(prefix) && key.endsWith(".trpgchar")) {
        const record = unpackCharacter(bytes);
        await verifyBackup(record, saved[prefix + "星台校勘.trpgmod"]);
        count++;
        assert.equal(
          record.draft.snapshot.values.search,
          key.includes("改选抄录员") ? 6 : i + 7,
        );
      }
    assert.equal(count, 2);
    console.log(
      name,
      "工程、规则包、8 条路线、2 份角色档一致。复测第一版",
      revised.states.join("/"),
    );
  }
  const path = "output/studio/星台校勘-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(path, bundle);
  console.log(path, bundle.length, "bytes");
} finally {
  await server.close();
}
