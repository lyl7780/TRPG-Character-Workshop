import type { Mod, Lock } from "../contracts";
import app from "../../package.json" with { type: "json" };
import { caseCoverage } from "./caseCoverage";
import {
  recordTrial,
  replaySteps,
  type Recording,
  type Trial,
  type Replay,
} from "./trial";

export type CaseData = {
  name: string;
  lock: Lock;
  saved: number;
  recording: Recording;
};
export type TrialCase = CaseData & { id: string };
export type CaseBookData = { revision: number; items: TrialCase[] };
export type Verdict = Pick<Replay, "differences" | "issue" | "trace"> & {
  node: string;
  reached: number;
  tested: number;
};
export const maxCases = 100;
export const maxSteps = 2048;
export const maxCaseBytes = 8_000_000;
export const nameLimit = 64;
export function nameIssue(name: string, items: TrialCase[], except?: string) {
  const value = name.trim();
  if (!value || value.length > nameLimit)
    return "请填写 1 至 " + nameLimit + " 字的案例名称";
  if (items.some((c) => c.id !== except && c.name === value))
    return "已有同名案例，请换个名称。";
  return "";
}

export function capture(mod: Mod, trial: Trial, name: string): TrialCase {
  if (!trial.steps.length) throw Error("先在试跑中完成一次操作。");
  if (trial.steps.length > maxSteps)
    throw Error("单个案例最多记录 " + maxSteps + " 步，请缩短试跑路线。");
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    lock: mod.lock,
    saved: Date.now(),
    recording: recordTrial(mod, trial),
  };
}
export function updateExpected(
  mod: Mod,
  item: TrialCase,
  result: Replay,
): TrialCase {
  if (result.issue || !result.differences.length)
    throw Error("仅能为顺利重放且结果有变化的案例更新预期。");
  return {
    ...item,
    lock: mod.lock,
    saved: Date.now(),
    recording: recordTrial(mod, result.trial),
  };
}
export function checkBook(items: TrialCase[]) {
  if (items.length > maxCases)
    throw Error(
      "每个工程最多保存 " + maxCases + " 个案例。请先导出并整理案例。",
    );
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const item of items) {
    if (
      nameIssue(item.name, []) ||
      names.has(item.name.trim()) ||
      ids.has(item.id)
    )
      throw Error("请检查案例名称是否为空或重复。");
    ids.add(item.id);
    names.add(item.name.trim());
  }
  if (new TextEncoder().encode(JSON.stringify(items)).length > maxCaseBytes)
    throw Error("案例总量超过 8 MB。请先导出并整理，已有内容未更改。");
}

// Imports append to the selected project. Ignore an identical saved case;
// preserve different inputs under a new name instead of replacing a baseline.
export function mergeCases(local: TrialCase[], incoming: CaseData[]) {
  const items = local.slice();
  const signature = (c: CaseData) => JSON.stringify([c.lock, c.recording]);
  const existing = new Map(local.map((c) => [c.name, signature(c)]));
  let renamed = 0,
    skipped = 0;
  append: for (const c of incoming) {
    const content = signature(c);
    const original = c.name.trim();
    let name = original;
    for (let number = 2; existing.has(name); number++) {
      if (existing.get(name) === content) {
        skipped++;
        continue append;
      }
      const suffix = " (" + number + ")";
      name =
        original
          .slice(0, nameLimit - suffix.length)
          .replace(/[\ud800-\udbff]$/, "")
          .trimEnd() + suffix;
    }
    if (name !== original) renamed++;
    existing.set(name, content);
    items.push({ ...c, id: crypto.randomUUID(), name });
  }
  checkBook(items);
  return { items, renamed, skipped, added: items.length - local.length };
}

export function blockSteps(c: CaseData) {
  return c.recording.steps.flatMap((step, i) =>
    step.action.action === "trial.block"
      ? [{ number: i + 1, node: step.node, check: step.action.payload }]
      : [],
  );
}
export const classify = (result: Verdict) =>
  result.issue ? "中断" : result.differences.length ? "变化" : "一致";
export function verdict({ trial, differences, issue, trace }: Replay): Verdict {
  return {
    node: trial.draft.node,
    reached: trial.steps.length,
    trace,
    differences,
    issue,
    tested: Date.now(),
  };
}
// Keep this review artifact separate from the downloadable replay inputs.
export function caseReport(
  mod: Mod,
  items: TrialCase[],
  results: Map<string, Verdict>,
) {
  const cases = items.map((c) => {
    const result = results.get(c.id);
    const blocks = blockSteps(c);
    return {
      name: c.name,
      source: c.lock,
      steps: c.recording.steps.length,
      ...(blocks.length
        ? {
            blocks: blocks.map(({ number, node, check }) => ({
              step: number,
              node,
              ...check,
              passed:
                !result || result.reached + 1 < number
                  ? null
                  : result.reached >= number,
            })),
          }
        : {}),
      status: result ? classify(result) : "未复测",
      ...(result && {
        testedAt: new Date(result.tested).toISOString(),
        reached: result.reached,
        node: result.node,
        issue: result.issue,
        differences: result.differences.map((d) => ({
          label: d.label,
          before: d.before ?? null,
          after: d.after ?? null,
        })),
      }),
    };
  });
  return new TextEncoder().encode(
    JSON.stringify(
      {
        format: "tcw.test-report/1",
        workshop: app.version,
        mod: mod.lock,
        exportedAt: new Date().toISOString(),
        cases,
        coverage: caseCoverage(mod, items, results),
      },
      null,
      2,
    ),
  );
}
// Yield between slices of work, including within one long case. A cancelled
// run has no persistence side effects and never falls through to live dice.
export async function playCase(mod: Mod, item: TrialCase, signal: AbortSignal) {
  const sequence = replaySteps(mod, item.recording);
  let start = performance.now();
  for (;;) {
    signal.throwIfAborted();
    const cursor = sequence.next();
    if (cursor.done) return cursor.value;
    if (performance.now() - start >= 16) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
}
export async function playSuite(
  mod: Mod,
  items: TrialCase[],
  signal: AbortSignal,
  onResult: (item: TrialCase, result: Verdict) => void,
) {
  for (const item of items) {
    signal.throwIfAborted();
    const result = await playCase(mod, item, signal);
    signal.throwIfAborted();
    onResult(item, verdict(result));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}
