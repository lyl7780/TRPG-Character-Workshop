// Run from the repository root with node scripts/point-sources.mjs.
// Intentionally keep these six inputs separate from the blind author exercise.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";
import { strToU8, unzipSync, zipSync } from "fflate";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path + ".ts");
  const { pointSources } = await load("examples/author/pointSources");
  const { addPage, packProject, unpackProject, compile } =
    await load("src/studio/project");
  const { targets, previewBatch, applyBatch } = await load(
    "src/studio/batchPlan",
  );
  const { newTrial, act, replay } = await load("src/studio/trial");
  const { capture } = await load("src/studio/trialCases");
  const { packCases, unpackCases } = await load("src/studio/caseArchive");
  const { problems, verifyDraft } = await load("src/engine");
  const { loadMod } = await load("src/loader");
  const { balance, fundedBudget } = await load("src/mechanics");

  const baseline = pointSources();
  const original = packProject(baseline);
  const { mod, bytes } = await compile(unpackProject(original));
  const revised = unpackProject(original);
  const d = revised.def;
  const t = d.tables.collections.find((x) => x.id === "stats");
  const target = targets(t).find((x) => x.key === "base");
  const plan = previewBatch(d, t, t.rows, target, {
    method: "paste",
    match: "id",
    value: "edu\t5",
    allowBlank: false,
    referenceIds: false,
    find: "",
  });
  assert.equal(plan.entries.length, 1);
  applyBatch(t, target, plan.entries);
  d.manifest.version = "1.0.1";

  const pick = (value) => ({
    action: "choice.set",
    payload: { target: "check", value },
  });
  const spend = (amount) => ({
    action: "allocation.set",
    payload: { pool: "training", target: "reading", amount },
  });
  const finish = { action: "exit", payload: { port: "confirm" } };
  const boost = pick("raise"),
    keep = pick("keep"),
    three = spend(3),
    two = spend(2);
  // Two deliberate stops show that a constraint on the final total is
  // checked separately from the maximum spend of the current pool.
  const examples = [
    { name: "维持 · 采用 60", steps: [keep, finish], edu: 60, rank: 0 },
    {
      name: "提升 · 检查下限",
      steps: [boost],
      edu: 65,
      rank: 0,
      issue: "至少为 11",
    },
    {
      name: "提升 · 检查上限",
      steps: [boost, three],
      edu: 65,
      rank: 3,
      issue: "最多为 12",
    },
    {
      name: "提升 · 退回 1 点",
      steps: [boost, three, two, finish],
      edu: 65,
      rank: 2,
    },
    {
      name: "改选维持 · 保留 3 点投入",
      steps: [boost, three, keep, finish],
      edu: 60,
      rank: 3,
    },
    {
      name: "重掷为 55 · 保留提升",
      steps: [
        boost,
        two,
        { action: "reroll", payload: { target: "raw" } },
        finish,
      ],
      edu: 60,
      rank: 2,
      reroll: true,
    },
  ];
  const start = [
    { action: "input.set", payload: { target: "name", value: "松川" } },
    { action: "roll", payload: { target: "raw" } },
  ];
  const unexpected = () => {
    throw Error("固定输入不完整");
  };
  const cases = examples.map(({ name, steps, reroll }) => {
    let trial = {
      ...newTrial(mod),
      mode: "fixed",
      pending: reroll ? "60 55" : "60",
    };
    for (const action of [...start, ...steps])
      trial = act(mod, trial, action, unexpected);
    assert.equal(trial.pending, "");
    return capture(mod, trial, name);
  });
  // Change an earlier selection after spending on a later page. Round-trip
  // each state through JSON to expose any dependency on in-memory objects.
  const staged = unpackProject(original);
  const stages = staged.def;
  stages.manifest.name = "跨页对照";
  stages.manifest.id = "example.point-sources-stages";
  addPage(staged, stages.flows.start, "improve");
  addPage(staged, "improve", "allocate");
  const [first, second, third] = stages.pages;
  first.title = "初始骰点";
  second.title = "研修变化";
  third.title = "分配和核对";
  const controls = first.components;
  for (const [page, type] of [
    [second, "choice"],
    [third, "pool"],
  ])
    page.components = [
      controls.find((c) => c.type === type),
      { type: "summary" },
    ];
  first.components = controls.filter(
    (c) => !["choice", "pool"].includes(c.type),
  );
  const stagedBytes = packProject(staged);
  const { mod: multi } = await compile(unpackProject(stagedBytes));
  let state = { ...newTrial(multi), mode: "fixed", pending: "60 55" };
  const go = finish,
    back = { action: "exit", payload: { port: "back" } };
  const snapshots = [];
  function checkpoint(name, actions, expected) {
    for (const action of actions) {
      const next = act(multi, state, action, unexpected);
      state = JSON.parse(JSON.stringify(next));
      verifyDraft(multi, state.draft);
    }
    const { draft } = state,
      { values } = draft.snapshot;
    const { rules } = multi;
    assert.deepEqual(
      [
        draft.node,
        values.edu,
        values.calculated,
        fundedBudget(rules, rules.pool, draft.rolls),
        balance(rules, draft, rules.pool),
        values.reading,
        problems(multi, draft).length,
      ],
      expected,
    );
    snapshots.push(capture(multi, state, name));
  }
  checkpoint(
    "先投入 3 点",
    [...start, go, keep, go, three],
    ["allocate", 60, 240, 240, 237, 13, 0],
  );
  checkpoint(
    "返回改选提升 · 待退回 1 点",
    [back, boost, go],
    ["allocate", 65, 260, 240, 237, 13, 1],
  );
  assert.match(problems(multi, state.draft)[0], /最多为 12/);
  checkpoint(
    "退回 1 点再重掷 · 完成",
    [
      two,
      back,
      back,
      { action: "reroll", payload: { target: "raw" } },
      go,
      go,
      go,
    ],
    ["finish", 60, 240, 220, 218, 12, 0],
  );
  // Both comparisons start from their own unchanged 1.0.0 source. Reuse
  // the same test recordings, including the deliberate mid-flow stops.
  function enhanced(source, conditional) {
    const project = unpackProject(source);
    const { manifest, rules } = project.def;
    manifest.specVersion = "0.2.21";
    manifest.version = "1.1.0";
    const pool = rules.pool;
    pool.budgetRecords = [
      { record: "edu", multiplier: pool.budgetRoll.multiplier },
    ];
    delete pool.budgetRoll;
    if (conditional) {
      pool.limits = [
        {
          table: "targets",
          min: 1,
          max: 2,
          when: {
            source: "check",
            table: "steps",
            row: "raise",
            expected: true,
          },
        },
      ];
      // This version enforces the range during allocation instead of
      // duplicating the same warning as a final total check.
      delete rules.validation.checks;
      project.def.tables.collections.find(
        (t) => t.id === "targets",
      ).rows[0].description =
        "维持时可投入 0 至 3 点，提升时应投入 1 至 2 点。";
    }
    return project;
  }
  const live = enhanced(original, false);
  const crossPage = enhanced(stagedBytes, true);
  const guide = [
    "车卡工坊 · 数值来源对照   " + version + "   Apache-2.0",
    "",
    "这是用原创数据演示计算来源的练习。请先解压。正式角色使用随机骰面，试跑案例使用固定骰面。",
    "1. 在 Studio 的工程列表导入「原工程.trpgproject」。",
    "2. 打开「试跑 → 试跑案例」，点「导入案例」选择「路线.trpgtests」，点「全部复测」。",
    "3. 原工程应有 6 条一致。第 2、3 条有意停在校验前，选它们并点「带入试跑」能看到下限、上限提示。「一致」表示复现了原结果。",
    "4. 回到工程列表另行导入「修改后.trpgproject」，对它重复第 2 步，应有 6 条变化。请先保留原案例的预期结果。",
    "5. 如需实际车卡，可从规则库安装「数值来源对照.trpgmod」，内容对应原工程。对照试用不要求安装。",
    "",
    "另有「跨页」文件夹。导入其中的工程和案例，复测三条路线，应全部一致。可将第 2 条带入试跑，核对改选后为何需要退回 1 点。",
    "先投入 3 点，返回前一页改选提升。推算点数从 240 增至 260，预算仍为 240，原投入保留。退回 1 点，再回第一页重掷为 55。推算点数变为 240，预算变为 220，剩余 218。",
    "",
    "原工程里学识的基础值是 0，新版是 5。两版使用同一骰面与选择，学识相差 5，推算点数相差 20，预算与余额保持相同。",
    "研读的基础值为 10，本池允许投入 0 到 3 点。选择提升时，完成角色要求研读最终值介于 11 和 12。可以先投入 3 点，再退回 1 点。",
    "",
    "M3 对照 · 「最终值」文件夹需要工坊 0.3.0-alpha.1 或更新版。前面的两项练习仍可在 M2 使用。",
    "导入「改用最终值.trpgproject」，复用根目录的「路线.trpgtests」。6 条中有 4 条变化、2 条一致。选「提升 · 退回 1 点」，采用 60，学识 65，预算 260，剩余 258。旧版同一次投入剩 238。",
    "再导入「跨页动态范围.trpgproject」，复用「跨页/跨页路线.trpgtests」。第 1 条一致，后 2 条变化。第 2 条的提升使预算增加 20 点，原有 3 点投入超过新上限 1 点。带入试跑并点「退至上限」即可调整。",
    "这两份工程分别从各自的原版复制，并使用独立的 1.1.0 版本。可直接安装同名 MOD，不会改写原角色。",
    "",
    "以下各项依次为原工程的学识、推算点数、预算、剩余和研读最终值。",
  ];
  for (const e of examples) {
    const budget = (e.reroll ? 55 : 60) * 4;
    guide.push(
      e.name +
        "　" +
        [e.edu, e.edu * 4, budget, budget - e.rank, 10 + e.rank].join(" / "),
    );
  }
  const zip = zipSync({
    "使用说明.txt": strToU8(guide.join("\r\n")),
    "原工程.trpgproject": original,
    "修改后.trpgproject": packProject(revised),
    "路线.trpgtests": packCases(cases, d.manifest.id),
    "数值来源对照.trpgmod": bytes,
    "跨页/跨页对照.trpgproject": stagedBytes,
    "跨页/跨页路线.trpgtests": packCases(snapshots, stages.manifest.id),
    "最终值/改用最终值.trpgproject": packProject(live),
    "最终值/改用最终值.trpgmod": (await compile(live)).bytes,
    "最终值/跨页动态范围.trpgproject": packProject(crossPage),
    "最终值/跨页动态范围.trpgmod": (await compile(crossPage)).bytes,
  });
  const files = unzipSync(zip),
    items = unpackCases(files["路线.trpgtests"], d.manifest.id);
  assert.equal(items.length, examples.length);
  const { mod: loaded } = await compile(
    unpackProject(files["跨页/跨页对照.trpgproject"]),
  );
  const routes = unpackCases(files["跨页/跨页路线.trpgtests"], loaded.lock.id);
  assert.equal(routes.length, 3);
  for (const route of routes) {
    const { trial, issue, differences } = replay(loaded, route);
    assert.equal(issue, "");
    assert.deepEqual(differences, []);
    verifyDraft(loaded, trial.draft);
  }
  console.log("跨页对照 3 条通过，改选、退点、重掷与读档一致");
  assert.deepEqual(
    (await loadMod(files["数值来源对照.trpgmod"])).lock,
    mod.lock,
  );
  for (const [file, delta] of [
    ["原工程", 0],
    ["修改后", 5],
  ]) {
    const { mod: m } = await compile(
      unpackProject(files[file + ".trpgproject"]),
    );
    for (const [i, item] of items.entries()) {
      const e = examples[i];
      const { trial, issue, differences } = replay(m, item);
      assert.equal(issue, "");
      const { draft } = trial,
        { values } = draft.snapshot,
        edu = e.edu + delta,
        raw = e.reroll ? 55 : 60;
      assert.equal(values.raw, raw);
      assert.equal(values.edu, edu);
      assert.equal(values.calculated, edu * 4);
      assert.equal(values.reading, 10 + e.rank);
      assert.equal(fundedBudget(m.rules, m.rules.pool, draft.rolls), raw * 4);
      assert.equal(balance(m.rules, draft, m.rules.pool), raw * 4 - e.rank);
      assert.equal(differences.length, delta ? 2 : 0);
      assert.equal(problems(m, draft).length, e.issue ? 1 : 0);
      if (e.issue) assert.ok(problems(m, draft)[0].includes(e.issue));
      assert.equal(draft.node === "finish", !e.issue);
      verifyDraft(m, draft);
    }
    console.log(
      file,
      examples.length + " 条通过",
      delta ? "学识 +5，推算 +20，预算不变" : "预期一致",
    );
  }
  for (const [name, recipes, expected] of [
    [
      "改用最终值",
      items,
      [
        [240, 240],
        [260, 260],
        [260, 257],
        [260, 258],
        [240, 237],
        [240, 238],
      ],
    ],
    [
      "跨页动态范围",
      routes,
      [
        [240, 237],
        [260, 257],
        [240, 238],
      ],
    ],
  ]) {
    const stem = "最终值/" + name;
    const { mod: m } = await compile(
      unpackProject(files[stem + ".trpgproject"]),
    );
    assert.deepEqual((await loadMod(files[stem + ".trpgmod"])).lock, m.lock);
    assert.equal(expected.length, recipes.length);
    for (const [i, recipe] of recipes.entries()) {
      const { trial, issue, differences } = replay(m, recipe);
      assert.equal(issue, "");
      const { draft } = trial;
      verifyDraft(m, draft);
      const actual = fundedBudget(
        m.rules,
        m.rules.pool,
        draft.rolls,
        draft.snapshot.values,
      );
      assert.equal(actual, draft.snapshot.values.calculated);
      assert.deepEqual(
        [actual, balance(m.rules, draft, m.rules.pool)],
        expected[i],
      );
      const changed = recipes === items ? ![0, 4].includes(i) : i > 0;
      assert.equal(differences.length, changed ? 2 : 0);
      if (recipes === routes && i === 1)
        assert.match(problems(m, draft).join(" "), /超出上限 1 点/);
    }
    console.log(
      name,
      recipes.length + " 条通过",
      "预算、余额、投入和历史记录一致",
    );
  }
  mkdirSync("output/studio", { recursive: true });
  const path = "output/studio/数值来源对照-" + version + ".zip";
  writeFileSync(path, zip);
  console.log(path, zip.length, "bytes");
} finally {
  await server.close();
}
