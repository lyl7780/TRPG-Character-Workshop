// Replay only local, versioned practice ZIPs built by scripts/cases-kit.mjs.
// Their original recordings and revised outcomes are the comparison baseline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { createServer } from "vite";
import { previewVersion } from "./versions.mjs";

const current = JSON.parse(readFileSync("package.json", "utf8")).version;
const versions = new Set([...process.argv.slice(2), current]);
for (const version of versions) previewVersion(version);
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { compile, unpackProject } = await load("src/studio/project.ts");
  const { unpackCases } = await load("src/studio/caseArchive.ts");
  const { mergeCases } = await load("src/studio/trialCases.ts");
  const { checkExercise } = await load("examples/cases/mechanisms.ts");
  const { loadMod } = await load("src/loader.ts");
  let history = 0;
  for (const version of versions) {
    const archive = unzipSync(
      readFileSync("output/studio/Studio-机制复测-" + version + ".zip"),
    );
    const files = Object.keys(archive);
    const notes = strFromU8(archive["先看这里.txt"])
      .replaceAll("\r\n", "\n")
      .split("\n");
    const dirs = files
      .filter((name) => name.endsWith("/路线.trpgtests"))
      .map((name) => name.split("/")[0]);
    assert.ok(
      dirs.length > 0 &&
        notes[0].includes("共 " + dirs.length + " 组") &&
        notes[1].startsWith("工坊 " + version + " ·"),
      version,
    );
    let count = 0,
      sheets = 0;
    const totals = { 一致: 0, 变化: 0, 中断: 0 };
    const rows = notes.filter((line) => /^  .+　(一致|变化|中断)　/.test(line));
    for (const dir of dirs) {
      const path = dir + "/";
      const read = (name) => {
        assert.ok(archive[path + name], version + " " + path + name);
        return archive[path + name];
      };
      const open = async (name) =>
        (await compile(unpackProject(read(name + ".trpgproject")))).mod;
      const source = await open("原工程"),
        revision = await open("修改后");
      assert.equal(source.lock.id, revision.lock.id);
      const cases = unpackCases(read("路线.trpgtests"), source.lock.id);
      const { items } = mergeCases([], cases);
      assert.ok(items.length > 0 && items.length === cases.length);
      const expected = items.map((item) => {
        const row = rows[count++];
        const label = "  " + item.name + "　";
        assert.ok(
          row?.startsWith(label),
          version + " " + dir + " · " + item.name,
        );
        const outcome = row.slice(label.length).split("　")[0];
        assert.ok(Object.hasOwn(totals, outcome));
        totals[outcome]++;
        return outcome;
      });
      const original = items.map(() => "一致");
      await checkExercise(source, items, original);
      const revised = await checkExercise(revision, items, expected);
      for (const [i, result] of revised.entries()) {
        if (result.issue) {
          const step =
            rows[count - items.length + i].match(/复测停在第 (\d+) 步/);
          if (step)
            assert.equal(
              result.reached + 1,
              Number(step[1]),
              version + " " + dir + " · " + items[i].name,
            );
        }
      }
      if (source.pdf.mode === "editable") {
        const published = await loadMod(
          read(source.manifest.name + ".trpgmod"),
        );
        assert.deepEqual(
          published.template,
          read(source.manifest.name + ".pdf"),
        );
        await checkExercise(published, items, original);
        sheets++;
      }
    }
    assert.equal(count, rows.length);
    if (version !== current) history += count;
    console.log(
      version,
      dirs.length + " 组",
      count + " 条原路线一致",
      sheets + " 份带表单 MOD",
      "改版",
      totals,
    );
  }
  console.log(current + " 工坊通过各版练习，历史原路线合计", history);
} finally {
  await server.close();
}
