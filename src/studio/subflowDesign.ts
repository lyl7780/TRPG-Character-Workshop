import type {
  Definition,
  Page,
  Subflow,
  SubflowStep,
  SubflowInstance,
} from "../contracts";
import {
  allSubflows,
  bindSubflow,
  instanceById,
  templateById,
  instanceProblem,
  affectedCalls,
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
  for (const f of allSubflows(d)) {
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
  const parents = allSubflows(d).filter((f) =>
    f.steps.some((s) => s.type === "call" && s.bind === id),
  );
  const instances = (d.flows.instances ?? []).filter((i) => i.template === id);
  return { parents, pages, instances };
}

export function unlinkCall(d: Definition, page: string, id: string) {
  const pg = d.pages.find((p) => p.id === page);
  if (!pg?.subflows) return;
  pg.subflows = pg.subflows.filter((v) => v !== id);
  if (!pg.subflows.length) delete pg.subflows;
}

export function removeCall(d: Definition, id: string) {
  const { pages, parents, instances } = callUsers(d, id);
  if (instances.length) throw Error("请先解除其他入口与来源子流程的关联");
  if (pages.length || parents.length)
    throw Error("请先解除页面和其他子流程的调用");
  if (instanceById(d, id)) {
    const left = d.flows.instances!.filter((i) => i.id !== id);
    if (left.length) d.flows.instances = left;
    else delete d.flows.instances;
    return;
  }
  const left = d.flows.subflows?.filter((f) => f.id !== id);
  if (left?.length) d.flows.subflows = left;
  else delete d.flows.subflows;
}

// Preserve the identifier and effective step list so callers, recordings and
// existing page positions stay valid after detaching a linked entry.
export function independentFlow(d: Definition, id: string) {
  const instance = instanceById(d, id);
  if (!instance || !templateById(d, instance.template))
    return { error: "找不到来源子流程。", flows: undefined };
  const parent = d.flows.instances?.find((f) =>
    f.bindings.some((b) => b.type === "call" && (b.to === id || b.from === id)),
  );
  if (parent)
    return {
      error:
        "请先调整「" +
        parent.title +
        "」的嵌套绑定，或将该入口转为独立子流程。",
      flows: undefined,
    };
  const individual = bindSubflow(d, instance);
  const flows = {
    ...d.flows,
    subflows: [...(d.flows.subflows ?? []), individual],
  };
  const rest = d.flows.instances!.filter((v) => v.id !== id);
  if (rest.length) flows.instances = rest;
  else delete flows.instances;
  const issue = subflowIssues({ ...d, flows })[0];
  return issue
    ? { error: issue.message, flows: undefined }
    : { error: "", flows };
}

export type PageImpact = {
  title: string;
  added: number;
  folded: string[];
  released: number;
};
type BindingList = SubflowInstance["bindings"];
export type Rebindings = ReadonlyMap<string, BindingList>;
export function changeTarget(
  bindings: BindingList,
  source: SubflowStep,
  target: string,
) {
  const result = bindings.filter(
    (b) => b.type !== source.type || b.from !== source.bind,
  );
  if (target !== source.bind)
    result.push({ type: source.type, from: source.bind, to: target });
  return result;
}

// Model the impact of adding/removing source steps in one undoable operation.
// Surviving bindings keep their typed identifier even if the order also changes.
export function sourceEdits(d: Definition, flow: Subflow, edits: Rebindings) {
  const current = templateById(d, flow.id);
  if (!current) return [];
  const previous = new Set(current.steps.map(controlKey));
  const retained = new Set(flow.steps.map(controlKey));
  const added = flow.steps.filter((s) => !previous.has(controlKey(s)));
  const removed = current.steps.filter((s) => !retained.has(controlKey(s)));
  const discarded = new Set(removed.map(controlKey));
  if (!added.length && !removed.length) return [];
  return (d.flows.instances ?? [])
    .filter((v) => v.template === flow.id)
    .map((entry) => {
      const targets = new Map(
        entry.bindings.map((b) => [
          controlKey({ type: b.type, bind: b.from }),
          b.to,
        ]),
      );
      const bindings = (edits.get(entry.id) ?? entry.bindings).filter(
        (b) => !discarded.has(controlKey({ type: b.type, bind: b.from })),
      );
      return {
        entry,
        added,
        removed: removed.map((s) => ({
          ...s,
          bind: targets.get(controlKey(s)) ?? s.bind,
        })),
        bindings,
      };
    });
}
export type CallPlan = {
  flow: Subflow;
  place?: string;
  instance?: SubflowInstance;
  related?: Rebindings;
};
export function planCall(
  d: Definition,
  { flow, place, instance, related }: CallPlan,
) {
  const impacts: PageImpact[] = [];
  const fail = (error: string) => ({ error, impacts, result: undefined });
  if (instance && instance.id !== flow.id) return fail("关联入口编号不一致");
  const linked = instance ?? instanceById(d, flow.id);
  if (linked) {
    if (templateById(d, linked.id)) return fail("关联入口与来源子流程编号重复");
    const problem = instanceProblem(d, linked);
    if (problem) return fail(problem);
    flow = bindSubflow(d, linked);
  }
  if (!flow.title.trim()) return fail("请填写子流程名称");
  if (!flow.steps.length) return fail("请至少添加一个步骤");
  const known = allSubflows(d);
  if (known.length >= 120 && !subflowById(d, flow.id))
    return fail("工程最多包含 120 个子流程");
  if (
    known.some((f) => f.id !== flow.id && f.title.trim() === flow.title.trim())
  )
    return fail("已有同名子流程，请换一个名称");
  if (flow.steps.length > 120) return fail("每个子流程最多包含 120 步");
  const edited = { ...structuredClone(flow), title: flow.title.trim() };
  function replace<T extends { id: string }>(list: T[] | undefined, row: T) {
    const result = [...(list ?? [])],
      i = result.findIndex((v) => v.id === row.id);
    if (i < 0) result.push(row);
    else result[i] = row;
    return result;
  }
  const flows = linked
    ? {
        ...d.flows,
        instances: replace(d.flows.instances, {
          ...structuredClone(linked),
          title: edited.title,
        }),
      }
    : { ...d.flows, subflows: replace(d.flows.subflows, edited) };
  if (related?.size) {
    for (const key of related.keys()) {
      const original = instanceById(d, key);
      if (linked || original?.template !== flow.id)
        return fail("只能同步修改当前子流程的关联入口");
      if (!related.get(key)!.length)
        return fail(
          "请为「" +
            original.title +
            "」至少保留一个不同的步骤，或先将它转为独立子流程。",
        );
    }
    flows.instances = flows.instances?.map((i) => {
      const updates = related.get(i.id);
      return updates ? { ...i, bindings: structuredClone(updates) } : i;
    });
  }
  const result: Definition = {
    ...d,
    manifest: { ...d.manifest },
    flows,
    pages: structuredClone(d.pages),
  };
  requireSpec(result, flows.instances ? "0.2.25" : "0.2.23");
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
  const owners = affectedCalls(result, flow.id);
  const affected = result.pages.filter((pg) =>
    pg.subflows?.some((key) => owners.has(key)),
  );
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
      (!!i.flow && owners.has(i.flow)) || affected.some((p) => i.page === p.id),
  );
  if (problem) return fail(problem.message);
  return { error: "", result, impacts };
}
export function applyCall(d: Definition, plan: CallPlan) {
  const { result, error } = planCall(d, plan);
  if (!result) throw Error(error);
  d.pages = result.pages;
  d.flows = result.flows;
  requireSpec(d, result.flows.instances ? "0.2.25" : "0.2.23");
}
