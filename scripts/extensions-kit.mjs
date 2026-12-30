import { createServer } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { createHash } from "node:crypto";

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { layerKit, names, kitDraft } = await load("examples/cases/layers.ts");
  const { loadMod } = await load("src/loader.ts");
  const { packBundle, loadLayer } = await load("src/layerArchive.ts");
  const { planLayers } = await load("src/extensionRules.ts");
  const { packProject, unpackProject, compile } = await load(
    "src/studio/project.ts",
  );
  const { compareTables } = await load("src/studio/extensionDesign.ts");
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { capture, playCase } = await load("src/studio/trialCases.ts");
  const { newTrial, act } = await load("src/studio/trial.ts");
  const { packCharacter, unpackCharacter, verifyBackup, verifyCharacter } =
    await load("src/backup.ts");
  const { previewMigration } = await load("src/migration.ts");
  const k = await layerKit(),
    next = await layerKit(true);
  const files = {};
  const author = "作者/",
    base = "基础/",
    rules = "扩展/",
    sample = "对照/";
  function make(mod, index) {
    let trial = newTrial(mod);
    const route = k.routes[index];
    for (const step of [
      { action: "input.set", payload: { target: "name", value: "青屿" } },
      ...route.actions,
    ])
      trial = act(mod, trial, step, () => {
        throw Error("意外的随机步骤");
      });
    verifyCharacter(mod, trial.draft, !route.partial);
    return trial;
  }
  files[author + "基础工程.trpgproject"] = packProject(k.project);
  const cases = k.routes.map((route, i) =>
    capture(k.base.mod, make(k.base.mod, i), route.name),
  );
  files[author + "四条路线.trpgtests"] = packCases(cases, k.base.mod.lock.id);
  for (const [key, name] of Object.entries(names)) {
    files[author + name + "-修改稿.trpgproject"] = packProject(
      kitDraft(k.project, key),
    );
    files[rules + name + ".trpgmod"] = k[key].bytes;
    assert.deepEqual(k[key].lock, next[key].lock);
  }
  for (const item of [k, next]) {
    const suffix = "-" + item.mod.lock.version + ".trpgmod";
    files[base + "双港手册" + suffix] = item.base.bytes;
    files[sample + "选港口房规" + suffix] = item.bytes;
  }
  const role = make(k.mod, 1).draft;
  files[sample + "青屿-V1.trpgchar"] = packCharacter(role, true, k.bytes);
  files[sample + "青屿-快照.trpgchar"] = packCharacter(role, true);
  files[sample + "青屿-暮港停点.trpgchar"] = packCharacter(
    make(k.mod, 0).draft,
    false,
    k.bytes,
  );
  files["先看这里.txt"] = strToU8(
    "\uFEFF" +
      [
        "TRPG 车卡工坊 " +
          version +
          " · 数据表扩展与组合 · 原创示例 · Apache-2.0",
        "",
        "解压后任选一条路线。浏览器只在当前站点保存数据，角色备份未加密。",
        "",
        "1. 从已有角色开始",
        "在「角色仓库 → 导入角色」选「对照/青屿-V1.trpgchar」。文件自带组合，打开后能看到测绘 8、航行 8。导出可填 PDF 核对两站记录。",
        "在「规则库 → 导入规则包」安装「对照/选港口房规-1.2.0.trpgmod」。从原角色点「预览新版规则」可看到测绘从 8 到 9。创建新版副本不会改写原角色。",
        "「青屿-快照」不含规则，缺少完全相同的组合时只能阅读。「青屿-暮港停点」带有规则，可继续选任务，或取消回到进入暮港前。",
        "",
        "2. 自己组合",
        "在「规则库」安装「基础/双港手册-1.1.0.trpgmod」。再导入「扩展/引航班.trpgmod」，留意缺少水道图的提示。用「添加扩展」同时选择水道图和港口房规。",
        "三者都启用时，航行的两个 4 只计一次。测绘原为 1，水道图给 3，港口房规给 5。选择任意一项后可以下载组合包或安装组合。",
        "选港口房规时，试填姓名青屿。晨湾选踏勘，给测绘 2 点。暮港选领航，给航行 3 点。两站都要填写手记，确认回去后按「下一步 → 保存角色」。测绘和航行各为 8。",
        "选水道图时相同填法得到 6 / 8，保留原值时得到 4 / 8。只使用原版时为 4 / 6。改选守灯时，任务栏写守灯，该站两个勾选框都留空。",
        "可从「版本详情 → 查看来源与调整组合」再选一套。已安装的同一组合可以直接使用。",
        "",
        "3. 制作新扩展",
        "在 Studio 导入「作者/基础工程.trpgproject」。从「规则数据 → 扩展权限」查看两张表开放的范围。试跑时导入「四条路线.trpgtests」可复测原版。",
        "另导入「作者/水道图-修改稿.trpgproject」，在「工程信息 → 制作数据扩展」选择「基础/双港手册-1.1.0.trpgmod」对照。勾选要发布的内容，填写新的扩展名称、说明和实际许可。保留自动生成的新标识即可。",
        "另两份修改稿可以练习标注房规、添加依赖。导出的是独立扩展，只含选中改动和清单。不要把修改稿直接当成同版本基础包发布。",
        "沿用旧扩展的信息时会递增版本。各示例版本仅用于本次练习，其他项目请换用自己的标识。",
      ].join("\r\n"),
  );
  files["SHA256SUMS"] = strToU8(
    Object.entries(files)
      .map(([name, bytes]) => hash(bytes) + "  " + name + "\n")
      .join(""),
  );
  const zip = zipSync(files, { level: 6 });
  const read = unzipSync(zip);
  for (const [name, bytes] of Object.entries(files))
    assert.equal(hash(read[name]), hash(bytes));
  const source = await loadMod(read[base + "双港手册-1.1.0.trpgmod"]);
  const original = await compile(
    unpackProject(read[author + "基础工程.trpgproject"]),
  );
  assert.deepEqual(original.mod.lock, source.lock);
  const paths = unpackCases(
    read[author + "四条路线.trpgtests"],
    source.lock.id,
  );
  assert.equal(paths.length, 4);
  for (const [i, route] of paths.entries()) {
    const replay = await playCase(source, route, new AbortController().signal);
    assert.ok(!replay.issue, replay.issue);
    assert.equal(replay.differences.length, 0);
    assert.deepEqual(
      replay.trial.draft.snapshot,
      make(source, i).draft.snapshot,
    );
  }
  const layers = [];
  for (const name of Object.values(names)) {
    const draft = unpackProject(read[author + name + "-修改稿.trpgproject"]);
    const changes = compareTables(source, draft.def);
    const layer = await loadLayer(read[rules + name + ".trpgmod"]);
    assert.deepEqual(
      layer.changes,
      changes.changes.map((item) => item.change),
    );
    assert.ok(changes.changes.every((item) => !item.issue));
    layers.push(layer);
  }
  assert.match(planLayers(source, [layers[1]]).error, /缺少依赖/);
  assert.match(planLayers(source, layers).error, /1 项冲突/);
  assert.deepEqual(
    await packBundle(source, original.bytes, layers, [k.decision]),
    read[sample + "选港口房规-1.1.0.trpgmod"],
  );
  for (const item of [k, next]) {
    const suffix = "-" + item.mod.lock.version + ".trpgmod";
    const bytes = read[base + "双港手册" + suffix];
    const b = await loadMod(bytes);
    const merged = await loadMod(read[sample + "选港口房规" + suffix]);
    assert.deepEqual(merged.lock, item.mod.lock);
    for (const [pick, total] of [
      [b.lock.id, 4],
      [k.charts.lock.id, 6],
      [k.house.lock.id, 8],
    ]) {
      const actual = await loadMod(
        await packBundle(b, bytes, layers, [{ ...k.decision, use: pick }]),
      );
      const values = make(actual, 1).draft.snapshot.values;
      assert.deepEqual(
        [values.chart, values.sail],
        [total + Number(item === next), 8],
      );
    }
  }
  for (const key of ["青屿-V1", "青屿-快照", "青屿-暮港停点"]) {
    const backup = unpackCharacter(read[sample + key + ".trpgchar"]);
    const locked = await verifyBackup(backup, backup.bytes ?? k.bytes);
    assert.deepEqual(locked.lock, k.mod.lock);
    if (key.endsWith("停点")) {
      assert.equal(backup.draft.subflow.frames[0].flow, "evening");
      continue;
    }
    const result = previewMigration(locked, backup.draft, next.mod);
    assert.equal(result.status, "ready");
    assert.deepEqual(
      [
        backup.draft.snapshot.values.chart,
        result.draft.snapshot.values.chart,
        result.draft.snapshot.values.sail,
      ],
      [8, 9, 8],
    );
  }
  const filename = "output/studio/扩展组合对照-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(filename, zip);
  console.log(
    "两版基础包、三份扩展、四份工程、四条路线、六种组合结果与三份角色档已复核",
  );
  console.log(filename, zip.length, "bytes", hash(zip));
} finally {
  await server.close();
}
