import { readFileSync } from "node:fs";
import { crossing, makeExercise } from "./mechanisms";
import { compile, type Project } from "../../src/studio/project";
import { playCase } from "../../src/studio/trialCases";
import { verifyCharacter } from "../../src/backup";
import { selection } from "../../src/data";

// Keep the original exercise byte-identical so players of the previous
// build may try the new packages against characters they already created.
export async function migrationExamples() {
  const { project, items } = await makeExercise(crossing);
  const { mod } = await compile(project);
  const { trial, issue } = await playCase(
    mod,
    items[1],
    new AbortController().signal,
  );
  if (issue) throw Error(issue);
  const character = trial.draft;
  verifyCharacter(mod, character, true);

  function variant(version: string, description: string) {
    const p: Project = structuredClone(project);
    p.def.manifest.version = version;
    p.def.manifest.description = description;
    return p;
  }
  const repair = variant(
    "1.1.0",
    "登记时新增必填的目的港。原有投入、代号和语言沿用。",
  );
  repair.template = new Uint8Array(
    readFileSync("examples/cases/crossing-port.pdf"),
  );
  repair.def.pdf.bindings.push({ field: "port", source: "port", type: "text" });
  repair.def.model.fields.push({
    id: "port",
    label: "目的港",
    type: "text",
    limit: 50,
    required: true,
  });
  repair.def.pages[0].components.splice(1, 0, { type: "input", bind: "port" });
  repair.def.model.sheet!.sections[1].items.push({
    kind: "field",
    source: "port",
  });

  const blocked = variant(
    "1.2.0",
    "新版只允许选择两门通行语言。保留已选的三门，停止迁移。",
  );
  const field = selection(blocked.def, "languages")!;
  field.minSelections = field.maxSelections = 2;
  const ready = variant(
    "1.3.0",
    "传译基础改为 8，每 5 点传译为向导增加 1 点。每点研习改为消耗 1 工时。",
  );
  ready.template = new Uint8Array(
    readFileSync("examples/cases/crossing-rates.pdf"),
  );
  const records = ready.def.tables.collections!.find(
    (t) => t.id === "skills",
  )!.rows;
  const interpret = records.find((r) => r.id === "interpret")!;
  interpret.base = 8;
  interpret.description = "每提升 1 点需要 1 研习点和 1 工时。";
  ready.def.rules.pool.jointCosts![0].cost = 1;
  ready.def.rules.modifiers = [
    {
      id: "help",
      label: "沿途问路",
      sourceRecord: "interpret",
      target: "guide",
      when: "1 == 1",
      amount: "floor(source / 5)",
    },
  ];
  return { original: project, character, ready, repair, blocked };
}
