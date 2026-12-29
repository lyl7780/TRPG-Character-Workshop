import { compile, type Project } from "../../src/studio/project";
import { previewMigration } from "../../src/migration";
import { verifyCharacter } from "../../src/backup";
import { playCase } from "../../src/studio/trialCases";
import { migrationExamples } from "./migration";
import { journal, makeExercise } from "./mechanisms";
import type { GrowthRules } from "../../src/contracts";

function configure(
  source: Project,
  version: string,
  description: string,
  plan: GrowthRules,
) {
  const next = structuredClone(source);
  Object.assign(next.def.manifest, {
    version,
    description,
    specVersion: "0.2.24",
  });
  next.def.rules.growth = plan;
  return next;
}
export async function growthExamples() {
  const harbor = await migrationExamples();
  const crossing = configure(
    harbor.ready,
    "1.4.0",
    "每次成长可用 5 点，传译每点消耗 1，向导每点消耗 2。每满 5 点传译使向导增加 1 点。",
    {
      label: "阅历",
      budget: 5,
      targets: [
        { record: "interpret", cost: 1, limit: 6 },
        { record: "guide", cost: 2, limit: 3 },
      ],
    },
  );
  const skills = crossing.def.tables.collections!.find(
    (t) => t.id === "skills",
  )!.rows;
  skills.find((r) => r.id === "interpret")!.description =
    "车卡时每点消耗 1 研习点和 1 工时。成长单独使用阅历。";
  skills.find((r) => r.id === "guide")!.description =
    "车卡时与传译共用研习点和工时。成长单独使用阅历。";
  const observations = await makeExercise(journal);
  const sky = configure(
    observations.project,
    "1.1.0",
    "提升灵感后，按最终值重算研习点。已支付的历史记录按当时的数值核对。",
    {
      label: "见闻",
      budget: 2,
      targets: [
        { record: "insight", cost: 2, limit: 4 },
        { record: "investigate", cost: 1 },
      ],
    },
  );
  sky.def.tables
    .collections!.flatMap((t) => t.rows)
    .find((r) => r.id === "insight")!.description =
    "采用的骰点，加上职务修正与已确认的成长。";
  const example = async (
    project: Project,
    from: Project,
    role: typeof harbor.character,
  ) => {
    const original = await compile(from);
    const result = await compile(project);
    const plan = previewMigration(original.mod, role, result.mod);
    if (plan.status !== "ready") throw Error(plan.issues.join("，"));
    verifyCharacter(result.mod, plan.draft, true);
    return { ...result, project, role: plan.draft, old: { ...original, role } };
  };
  const { trial, issue } = await playCase(
    (await compile(observations.project)).mod,
    observations.items[1],
    new AbortController().signal,
  );
  if (issue) throw Error(issue);
  return {
    crossing: await example(crossing, harbor.original, harbor.character),
    journal: await example(sky, observations.project, trial.draft),
  };
}
