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
  const { checkExamples } = await load("examples/cases/checks.ts");
  const { journal, makeExercise } = await load("examples/cases/mechanisms.ts");
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { capture, playCase } = await load("src/studio/trialCases.ts");
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const { previewMigration } = await load("src/migration.ts");
  const { loadMod } = await load("src/loader.ts");
  const { beginGrowth } = await load("src/growth.ts");
  const { previewGrowth } = await load("src/engine.ts");
  const { role, mod, bytes, project, failed, pending, complete } =
    await checkExamples();
  const route = (await makeExercise(journal)).items[1];
  const { trial, issue } = await playCase(
    mod,
    route,
    new AbortController().signal,
  );
  assert.ok(!issue, issue);
  assert.deepEqual(trial.draft.snapshot, role.snapshot);
  const item = capture(mod, trial, "成长前 · 登塔");
  const next = structuredClone(project);
  next.def.manifest.version = "1.3.0";
  next.def.manifest.description =
    "提高灵感累计成长上限至 6。过去的奖励按当时的上限保留。";
  next.def.rules.growth.targets[0].limit = 6;
  const expanded = await compile(next);
  next.def.manifest.version = "1.4.0";
  next.def.manifest.description = "修改灵感检定骰式，不能沿用已投的旧检定。";
  next.def.rules.growth.targets[0].check.expression = "1d20";
  const changed = await compile(next);
  const at = Date.now();
  const history = { ancestors: [{ at, draft: role }] };
  const files = {
    "作者/观星手记.trpgproject": packProject(project),
    "作者/成卡案例.trpgtests": packCases([item], mod.lock.id),
    "规则/观星手记-1.2.0.trpgmod": bytes,
    "规则/提高上限-1.3.0.trpgmod": expanded.bytes,
    "规则/更换骰式-1.4.0.trpgmod": changed.bytes,
    "角色/从这里开始-V1.trpgchar": packCharacter(role, true, bytes),
    "角色/已取消并保留检定.trpgchar": packCharacter(
      role,
      true,
      bytes,
      undefined,
      pending.growthDraft.checks,
    ),
    "角色/两项未通过.trpgchar": packCharacter(failed, false, bytes, history),
    "角色/待确认成长.trpgchar": packCharacter(pending, false, bytes, history),
    "角色/完成对照-V2.trpgchar": packCharacter(complete, true, bytes, {
      ...history,
      stamp: { at },
    }),
    "角色/成长中快照.trpgchar": packCharacter(pending, false),
    "先读我.txt": strToU8(
      "\uFEFF" +
        [
          "观星手记 · 成长检定练习",
          "",
          "玩家可直接导入「从这里开始-V1」，点击「角色成长」。正式角色使用随机骰面。",
          "若要和图解一致，请导入「待确认成长」。灵感原为 9，掷出 76，通过。奖励骰为 6，累计上限为 4，所以灵感升到 13，研习预算从 36 变成 52。",
          "调查掷出 8，等于门槛，免费提升 2 点。记录直接提升 1 点。总共花费 2 见闻，确认后可与「完成对照-V2」比较。",
          "可先放弃提升，再恢复。取消成长会丢弃本次直接加点，重进时仍保留已投骰面、检定费用和原门槛。也可直接导入「已取消并保留检定」验证。",
          "「两项未通过」的两枚骰均为 9。灵感须严格大于 9，调查须不超过 8。结果可记入历史，不改变数值。",
          "「成长中快照」不带规则，先安装 1.2.0。其余角色均含规则。",
          "先导入「完成对照-V2」，再安装 1.3.0 或 1.4.0 预览新版规则。前者保留当时的实际提升，后者检测到骰式已改，停止迁移。",
          "",
          "作者可导入工程、进入试跑、导入成卡案例并带入试跑，点「试算成长」，开启「指定试算骰面」。",
          "输入 76 6 8，依次检定灵感和调查，再给记录增加 1 点。输入 9 9 可验证两次未通过。重置试算不会改动案例和正式角色。",
        ].join("\r\n"),
    ),
  };
  const zip = zipSync(files, { level: 6 });
  const data = unzipSync(zip);
  const fromFile = await compile(
    unpackProject(data["作者/观星手记.trpgproject"]),
  );
  assert.deepEqual(fromFile.mod.lock, mod.lock);
  const cases = unpackCases(data["作者/成卡案例.trpgtests"], mod.lock.id);
  assert.equal(cases.length, 1);
  const replay = await playCase(mod, cases[0], new AbortController().signal);
  assert.ok(!replay.issue, replay.issue);
  assert.deepEqual(replay.trial.draft.snapshot, role.snapshot);
  const rules = await loadMod(data["规则/观星手记-1.2.0.trpgmod"]);
  assert.deepEqual(rules.lock, mod.lock);
  const upgraded = await loadMod(data["规则/提高上限-1.3.0.trpgmod"]);
  const incompatible = await loadMod(data["规则/更换骰式-1.4.0.trpgmod"]);
  for (const [name, binary] of Object.entries(data)) {
    if (!name.endsWith(".trpgchar")) continue;
    const archive = unpackCharacter(binary);
    await verifyBackup(archive, archive.bytes ?? bytes);
    const draft = archive.draft;
    if (archive.reserved) {
      assert.deepEqual(archive.reserved, pending.growthDraft.checks);
      const resumed = beginGrowth(mod, draft, archive.reserved);
      assert.equal(previewGrowth(mod, resumed).draft.snapshot.values.note, 35);
    }
    if (draft.growthDraft) {
      const next = previewGrowth(mod, draft);
      assert.deepEqual(next.issues, []);
      assert.deepEqual(
        next.draft.snapshot.values,
        name.includes("未通过")
          ? role.snapshot.values
          : complete.snapshot.values,
      );
    } else {
      const good = previewMigration(mod, draft, upgraded, archive.reserved);
      assert.equal(good.status, "ready");
      assert.deepEqual(good.draft.snapshot.values, draft.snapshot.values);
      const bad = previewMigration(mod, draft, incompatible, archive.reserved);
      assert.equal(
        bad.status,
        draft.advances || archive.reserved ? "blocked" : "ready",
      );
    }
    console.log(name, "OK");
  }
  const file = "output/studio/成长检定对照-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(file, zip);
  console.log(file, zip.length, "bytes");
} finally {
  await server.close();
}
