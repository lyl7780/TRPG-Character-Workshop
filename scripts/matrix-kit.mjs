import fs from "node:fs";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { createServer } from "vite";
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { scenarios } = await load("examples/cases/matrix.ts");
  const { packProject, unpackProject, compile } = await load(
    "src/studio/project.ts",
  );
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { blockSteps, mergeCases, caseReport, playSuite, classify } =
    await load("src/studio/trialCases.ts");
  const files = {};
  const lines = [
    "五类机制复测 · 工坊 " + version,
    "",
    "建议先试第 04 组。五组均为原创示例，每组有原工程、修订工程和同一份 .trpgtests 文件。",
    "1. 解压后进入 Studio，导入某一组的「原工程」。在试跑中打开「试跑案例」，导入同组的「正反案例」，选择「全部复测」。正常路线和拦截检查都应显示一致。",
    "2. 回到工程列表，导入该组的「修订工程」，在新工程的试跑中导入同一份案例。对照结果，点中断的案例，选「从停点继续」或「定位停点」。",
    "3. 新建自己的检查时，在试跑的当前步骤打开「试跑案例」，点「添加拦截检查」。只有当前无法通过的操作才可保存。案例独立导出，分享前请检查试填内容。",
    "4. 第 01 组另有四份角色档。在角色仓库分别导入，比较成长前、检定同点未通过、待确认和确认后的角色。原始勘察为 15，奖励掷出 4，受上限限制最终为 17。检定使用固定示例，角色档的成长记录会保留。",
    "5. 第 04 组修订后，第三次换牌已获准，后面的 3 和 2 会回到待用序列。整手重抽仍禁止，但拦截原因从机会用尽改为只能单张换牌。",
    "",
    "原工程与修订工程均只保存在导入的本机。下列是生成时实际复测的结果。",
  ];
  const examples = [];
  const evaluate = async (mod, items) => {
    const results = new Map();
    await playSuite(mod, items, new AbortController().signal, (item, v) =>
      results.set(item.id, v),
    );
    assert.equal(results.size, items.length);
    return {
      report: caseReport(mod, items, results),
      states: items.map((c) => classify(results.get(c.id))),
    };
  };
  for (const factory of scenarios) {
    const m = await factory();
    const folder = m.title + "/";
    const { mod, project, cases, revision, revised, change } = m;
    const initial = await evaluate(mod, cases);
    const edited = await evaluate(revised, cases);
    assert.deepEqual(
      initial.states,
      cases.map(() => "一致"),
    );
    assert.equal(edited.states[m.stop], "中断");
    files[folder + "原工程.trpgproject"] = packProject(project);
    files[folder + "修订工程.trpgproject"] = packProject(revision);
    files[folder + "正反案例.trpgtests"] = packCases(cases, mod.lock.id);
    files[folder + "原工程报告.json"] = initial.report;
    files[folder + "修订报告.json"] = edited.report;
    if (m.growth) {
      const bytes = (await compile(project)).bytes;
      for (const [key, label, complete] of [
        ["original", "01-成长前", true],
        ["failed", "02-同点未通过", false],
        ["pending", "03-待确认", false],
        ["completed", "04-成长后", true],
      ]) {
        files[folder + label + ".trpgchar"] = packCharacter(
          m.growth[key],
          complete,
          bytes,
        );
      }
    }
    lines.push(
      "",
      m.title,
      change,
      ...cases.map(
        (c, i) =>
          "  " + c.name + "　" + initial.states[i] + " → " + edited.states[i],
      ),
    );
    examples.push({ m, initial, edited, folder });
  }
  files["先读我.txt"] = strToU8("\ufeff" + lines.join("\r\n"));
  const bundle = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const unpacked = unzipSync(bundle);
  const totals = { cases: 0, checks: 0, allowed: 0, reason: 0, backups: 0 };
  for (const { folder, m, initial, edited } of examples) {
    const source = await compile(
      unpackProject(unpacked[folder + "原工程.trpgproject"]),
    );
    const update = await compile(
      unpackProject(unpacked[folder + "修订工程.trpgproject"]),
    );
    assert.deepEqual(source.mod.lock, m.mod.lock);
    assert.deepEqual(update.mod.lock, m.revised.lock);
    const records = unpackCases(
      unpacked[folder + "正反案例.trpgtests"],
      source.mod.lock.id,
    );
    const { items } = mergeCases([], records);
    totals.cases += items.length;
    totals.checks += items.flatMap(blockSteps).length;
    for (const [entry, expected, suffix] of [
      [source, initial, "原工程报告"],
      [update, edited, "修订报告"],
    ]) {
      const replay = await evaluate(entry.mod, items);
      assert.deepEqual(replay.states, expected.states);
      const clean = (bytes) =>
        JSON.parse(strFromU8(bytes)).cases.map(({ testedAt, ...r }) => r);
      const before = clean(unpacked[folder + suffix + ".json"]);
      assert.deepEqual(clean(replay.report), before);
      totals.allowed += before.filter((c) =>
        c.issue?.includes("已允许此操作"),
      ).length;
      totals.reason += before.filter((c) =>
        c.issue?.includes("拦截原因改变"),
      ).length;
    }
    for (const [name, file] of Object.entries(unpacked))
      if (name.startsWith(folder) && name.endsWith(".trpgchar")) {
        await verifyBackup(unpackCharacter(file), source.bytes);
        totals.backups++;
      }
    console.log(
      m.title,
      initial.states.join("/"),
      "->",
      edited.states.join("/"),
    );
  }
  assert.deepEqual(totals, {
    cases: 21,
    checks: 11,
    allowed: 5,
    reason: 1,
    backups: 4,
  });
  const output = "output/studio/五类机制复测-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(output, bundle);
  console.log(output, bundle.length, "bytes", JSON.stringify(totals));
} finally {
  await server.close();
}
