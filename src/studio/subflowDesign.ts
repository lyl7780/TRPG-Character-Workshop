import type { Definition, Page, Subflow, SubflowStep } from "../contracts";
import {
  callingPages,
  controlKey,
  expandSubflow,
  stepProblem,
  stepLabel,
  subflowById,
  subflowIssues,
} from "../subflows";
import { definitions } from "./components";
import { selection } from "../data";
import { poolRules } from "../mechanics";
import { allocationInputs } from "../numberInputs";
import { controlSources } from "../prerequisites";
import { requireSpec } from "./project";

// A later source is not necessarily an error. A different page may already
// have provided the value. Surface a precise reorder suggestion to the author.
export function orderAdvice(d: Definition, flow: Subflow) {
  const steps = flow.steps.flatMap((s, index) => {
    const child = s.type === "call" && subflowById(d, s.bind);
    const fields = child ? expandSubflow(d, child).controls : [s];
    return fields.map((step) => ({ step, index }));
  });
  const pools = poolRules(d.rules);
  for (const { step, index } of steps) {
    const field = step.type === "choice" && selection(d, step.bind);
    const pool = step.type === "pool" && pools.find((p) => p.id === step.bind);
    const inputs = field
      ? controlSources(d, field)
      : pool
        ? allocationInputs(d, pool)
        : undefined;
    if (!inputs) continue;
    const later = steps.find(
      ({ step: s, index: i }) =>
        i > index &&
        (s.type === "pool" ? inputs.pools : inputs.fields).has(s.bind),
    );
    if (later)
      return {
        from: later.index,
        to: index,
        message:
          "第 " +
          (index + 1) +
          " 步的「" +
          stepLabel(d, step) +
          "」用到第 " +
          (later.index + 1) +
          " 步的「" +
          stepLabel(d, later.step) +
          "」。如果此前未填写，建议把来源提前" +
          (flow.free ? "。" : "或允许自由跳转。"),
      };
  }
}

export function choicesForCall(d: Definition, page: Page, id: string) {
  const choices = new Map<
    string,
    { step: SubflowStep; group: string; reason: string }
  >();
  const add = (
    step: SubflowStep,
    group: string,
    reason = stepProblem(d, step),
  ) => {
    const key = controlKey(step);
    if (!choices.has(key)) choices.set(key, { step, group, reason });
  };
  for (const c of [...page.components, ...definitions(d)]) {
    if (c.type === "roll" || c.type === "summary") continue;
    add(
      { type: c.type, bind: c.bind },
      page.components.some((v) => controlKey(v) === controlKey(c))
        ? "本页组件"
        : "工程组件",
    );
  }
  for (const f of d.flows.subflows ?? []) {
    if (f.id === id) continue;
    const info = expandSubflow(d, f);
    add(
      { type: "call", bind: f.id },
      "已有子流程",
      info.entered.has(id) ? "会循环调用" : info.problem,
    );
  }
  return [...choices.values()];
}

export function callUsers(d: Definition, id: string) {
  const pages = d.pages.filter((p) => p.subflows?.includes(id));
  const parents = (d.flows.subflows ?? []).filter((f) =>
    f.steps.some((s) => s.type === "call" && s.bind === id),
  );
  return { parents, pages };
}

export function unlinkCall(d: Definition, page: string, id: string) {
  const pg = d.pages.find((p) => p.id === page);
  if (!pg?.subflows) return;
  pg.subflows = pg.subflows.filter((v) => v !== id);
  if (!pg.subflows.length) delete pg.subflows;
}

export function removeCall(d: Definition, id: string) {
  const { pages, parents } = callUsers(d, id);
  if (pages.length || parents.length)
    throw Error("请先解除页面和其他子流程的调用");
  const left = d.flows.subflows?.filter((f) => f.id !== id);
  if (left?.length) d.flows.subflows = left;
  else delete d.flows.subflows;
}

export type PageImpact = {
  title: string;
  added: number;
  folded: string[];
  released: number;
};
export type CallPlan = { flow: Subflow; place?: string };
export function planCall(d: Definition, { flow, place }: CallPlan) {
  const impacts: PageImpact[] = [];
  const fail = (error: string) => ({ error, impacts, result: undefined });
  if (!flow.title.trim()) return fail("请填写子流程名称");
  if (!flow.steps.length) return fail("请至少添加一个步骤");
  const known = d.flows.subflows ?? [];
  if (known.length >= 120 && !subflowById(d, flow.id))
    return fail("工程最多包含 120 个子流程");
  if (
    known.some((f) => f.id !== flow.id && f.title.trim() === flow.title.trim())
  )
    return fail("已有同名子流程，请换一个名称");
  if (flow.steps.length > 120) return fail("每个子流程最多包含 120 步");
  const edited = { ...structuredClone(flow), title: flow.title.trim() };
  const flows = [...known],
    at = flows.findIndex((v) => v.id === flow.id);
  if (at < 0) flows.push(edited);
  else flows[at] = edited;
  const result: Definition = {
    ...d,
    manifest: { ...d.manifest },
    flows: { ...d.flows, subflows: flows },
    pages: structuredClone(d.pages),
  };
  requireSpec(result, "0.2.23");
  const expanded = expandSubflow(result, edited);
  if (expanded.problem) return fail(expanded.problem);
  if (place) {
    const pg = result.pages.find((p) => p.id === place);
    if (!pg) return fail("调用页已被移除");
    if (pg.subflows?.includes(flow.id)) return fail("本页已有这个入口");
    (pg.subflows ??= []).push(flow.id);
  }
  // Expand just the affected invocation sites. Existing controls keep
  // their position and settings. Removed steps return to inline display.
  const affected = callingPages(result, flow.id);
  for (const pg of affected) {
    const before = d.pages.find((p) => p.id === pg.id)!;
    const current = pg.subflows!;
    const roots = current
      .map((key) => subflowById(result, key))
      .filter((v): v is Subflow => !!v);
    const children = new Set<string>();
    const members = new Map<string, ReturnType<typeof expandSubflow>>();
    for (const f of roots) {
      const info = expandSubflow(result, f);
      if (info.problem) return fail("「" + f.title + "」" + info.problem);
      members.set(f.id, info);
      for (const k of info.entered) if (k !== f.id) children.add(k);
    }
    if (place === pg.id && children.has(edited.id))
      return fail("本页已有其他入口调用这个子流程");
    const folded = roots.filter((f) => children.has(f.id));
    pg.subflows = current.filter((k) => !children.has(k));
    const initial = pg.components.length;
    const ids = new Set(pg.components.map(controlKey));
    const now = new Set<string>();
    for (const key of pg.subflows) {
      const info = members.get(key);
      if (!info) continue;
      for (const c of info.controls) {
        const slot = controlKey(c);
        now.add(slot);
        if (!ids.has(slot)) {
          pg.components.push({ ...c });
          ids.add(slot);
        }
      }
    }
    if (pg.components.length > 120)
      return fail("「" + pg.title + "」的组件会超过 120 个");
    const prior = (before.subflows ?? []).flatMap((id) => {
      const f = subflowById(d, id);
      return f ? expandSubflow(d, f).controls : [];
    });
    impacts.push({
      title: pg.title || pg.id,
      added: pg.components.length - initial,
      folded: folded.map((f) => f.title),
      released: prior.filter((c) => !now.has(controlKey(c))).length,
    });
  }
  const problem = subflowIssues(result).find(
    (i) =>
      i.flow === flow.id ||
      affected.some((p) => i.page === p.id) ||
      (!!i.flow &&
        expandSubflow(
          result,
          subflowById(result, i.flow) ?? edited,
        ).entered.has(flow.id)),
  );
  if (problem) return fail(problem.message);
  return { error: "", result, impacts };
}
export function applyCall(d: Definition, plan: CallPlan) {
  const { result, error } = planCall(d, plan);
  if (!result) throw Error(error);
  d.pages = result.pages;
  d.flows = result.flows;
  requireSpec(d, "0.2.23");
}
