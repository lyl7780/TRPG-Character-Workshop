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
  const { growthExamples } = await load("examples/cases/growth.ts");
  const { crossing, journal, makeExercise } = await load(
    "examples/cases/mechanisms.ts",
  );
  const { compile, packProject, unpackProject } = await load(
    "src/studio/project.ts",
  );
  const { packCases, unpackCases } = await load("src/studio/caseArchive.ts");
  const { capture, playCase } = await load("src/studio/trialCases.ts");
  const { beginGrowth } = await load("src/growth.ts");
  const { dispatch, previewGrowth } = await load("src/engine.ts");
  const { packCharacter, unpackCharacter, verifyBackup, verifyCharacter } =
    await load("src/backup.ts");
  const { previewMigration } = await load("src/migration.ts");
  const { loadMod } = await load("src/loader.ts");
  const { crossing: harbor, journal: sky } = await growthExamples();
  const required = structuredClone(sky.project);
  required.def.rules.validation.spendAll = true;
  required.def.manifest.version = "1.1.1";
  required.def.manifest.description =
    "灵感提升后，必须分完新增研习点，成长和补分一起保存。";
  const strict = await compile(required);
  const routes = {
    crossing: (await makeExercise(crossing)).items[1],
    journal: (await makeExercise(journal)).items[1],
  };
  const sets = [
    ["渡口行记", harbor, routes.crossing, "interpret", 5, "海湾夜航"],
    ["观星手记", sky, routes.journal, "insight", 1, "雨后观星"],
    [
      "观星手记-需用完",
      {
        ...strict,
        project: required,
        old: sky.old,
        role: { ...sky.role, lock: strict.mod.lock },
      },
      routes.journal,
      "insight",
      1,
      "研习记录",
    ],
  ];
  const files = {};
  for (const [
    folder,
    { mod, project, bytes, role, old },
    route,
    target,
    amount,
    session,
  ] of sets) {
    const prefix = folder + "/";
    files[prefix + "成长规则.trpgmod"] = bytes;
    files[prefix + "作者工程.trpgproject"] = packProject(project);
    files[prefix + "从这里开始-V1.trpgchar"] = packCharacter(role, true, bytes);
    if (mod !== strict.mod)
      files[prefix + "迁移用-旧版角色.trpgchar"] = packCharacter(
        old.role,
        true,
        old.bytes,
      );
    const { trial, issue } = await playCase(
      mod,
      route,
      new AbortController().signal,
    );
    assert.ok(!issue, issue);
    assert.deepEqual(trial.draft.snapshot, role.snapshot);
    const item = capture(mod, trial, "成长前 · " + session);
    files[prefix + "成卡案例.trpgtests"] = packCases([item], mod.lock.id);
    let draft = beginGrowth(mod, role);
    const act = (action, payload) => {
      draft = dispatch(
        mod,
        draft,
        {
          action,
          payload,
          draftId: draft.draftId,
          expectedRevision: draft.revision,
          actionId: crypto.randomUUID(),
        },
        () => {
          throw Error("unexpected roll");
        },
        true,
      ).draft;
    };
    act("growth.session", { value: session });
    act("growth.set", { target, amount });
    if (mod === strict.mod) {
      assert.match(
        previewGrowth(mod, draft).issues.join(),
        /剩余的 4 点研习点/,
      );
      act("growth.allocate", { pool: "training", target: "note", amount: 38 });
      files[prefix + "待确认补分.trpgchar"] = packCharacter(
        draft,
        false,
        bytes,
        { ancestors: [{ at: Date.now(), draft: role }] },
      );
    }
    act("growth.commit", {});
    verifyCharacter(mod, draft, true);
    files[prefix + "完成对照-V2.trpgchar"] = packCharacter(draft, true, bytes, {
      ancestors: [{ at: Date.now(), draft: role }],
      stamp: { at: Date.now() },
    });
  }
  files["先看这里.txt"] = strToU8(
    "\uFEFF" +
      [
        "TRPG 车卡工坊 " + version + " · 角色成长对照 · 原创示例 · Apache-2.0",
        "",
        "解压后选择任一目录。在「角色仓库 → 导入角色」选择「从这里开始-V1.trpgchar」，确认导入副本。已包含规则，打开角色就能点「角色成长」。",
        "1. 渡口行记 · 花 5 阅历把传译提升 5 点。传译从 10 到 15，向导从 7 到 8，工时仍剩 3。试试取消，再次提升并确认，查看版本历史。",
        "2. 观星手记 · 花 2 见闻把灵感提高 1 点。采用的骰点仍是 9，灵感变成 10，研习点从 36 增至 40。可以留下 4 点，或把记录从 34 补到 38。",
        "3. 观星手记-需用完 · 按上一步提升灵感，必须把 4 点补给记录才能确认。这次补分可以撤回，取消成长会保留原版。也可以直接导入「待确认补分.trpgchar」继续。",
        "「完成对照-V2.trpgchar」内有两版数据。查看成长记录、导出 PDF，或把 V1 恢复为 V3，比较差异。",
        "",
        "作者试跑 · 在 Studio 导入「作者工程.trpgproject」。点「试跑 → 试跑案例 → 导入案例」，选择同一目录的「成卡案例.trpgtests」，点「带入试跑 → 试算成长」。试算不会改写案例。",
        "规则迁移 · 可选用前两个目录的「迁移用-旧版角色.trpgchar」，在规则库导入同目录「成长规则.trpgmod」，从旧版角色预览并创建新版副本。",
        "示例不含商业规则数据。改动工程时请先递增版本。个人存档未加密，注意妥善保管。",
      ].join("\r\n"),
  );
  const zip = zipSync(files);
  const reopened = unzipSync(zip);
  for (const [folder, { mod, role }] of sets) {
    const read = (name) => reopened[folder + "/" + name];
    const m = await loadMod(read("成长规则.trpgmod"));
    const recompiled = await compile(
      unpackProject(read("作者工程.trpgproject")),
    );
    assert.deepEqual(recompiled.mod.lock, m.lock);
    const [item] = unpackCases(read("成卡案例.trpgtests"), m.lock.id);
    const replay = await playCase(m, item, new AbortController().signal);
    assert.ok(!replay.issue, replay.issue);
    assert.equal(replay.differences.length, 0);
    assert.deepEqual(replay.trial.draft.snapshot, role.snapshot);
    const check = async (name) => {
      const data = unpackCharacter(read(name + ".trpgchar"));
      const rules = await verifyBackup(data, data.bytes);
      return { data, rules };
    };
    const start = await check("从这里开始-V1");
    const final = await check("完成对照-V2");
    assert.deepEqual(start.rules.lock, m.lock);
    assert.deepEqual(final.rules.lock, m.lock);
    assert.deepEqual(
      final.data.history.ancestors.map((r) => r.draft.snapshot),
      [start.data.draft.snapshot],
    );
    const after = final.data.draft;
    assert.deepEqual(after.rolls, role.rolls);
    assert.deepEqual(
      after.purchases.slice(0, role.purchases.length),
      role.purchases,
    );
    assert.equal(after.advances.length, 1);
    if (mod === harbor.mod) {
      assert.equal(after.snapshot.values.interpret, 15);
      assert.equal(after.snapshot.values.guide, 8);
    } else {
      assert.equal(after.snapshot.values.insight, 10);
      assert.equal(after.snapshot.remaining, mod === strict.mod ? 0 : 4);
    }
    if (mod === strict.mod) {
      const wait = await check("待确认补分");
      assert.deepEqual(
        previewGrowth(m, wait.data.draft).draft.snapshot,
        after.snapshot,
      );
      assert.equal(after.purchases.at(-1).budgetAtPurchase, 40);
    } else {
      const prev = await check("迁移用-旧版角色");
      const upgrade = previewMigration(prev.rules, prev.data.draft, m);
      assert.equal(upgrade.status, "ready");
      assert.deepEqual(upgrade.draft.snapshot, role.snapshot);
    }
    console.log(
      folder,
      m.lock.version,
      "工程、规则、成卡案例、角色档与成长结果均已核对",
    );
  }
  fs.mkdirSync("output/studio", { recursive: true });
  const file = "output/studio/角色成长对照-" + version + ".zip";
  fs.writeFileSync(file, zip);
  console.log(file, zip.length, "bytes");
} finally {
  await server.close();
}
