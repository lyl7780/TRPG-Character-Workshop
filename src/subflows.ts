import {
  maxCallDepth,
  supports,
  type Definition,
  type Page,
  type Subflow,
  type SubflowStep,
  type SubflowInstance,
} from "./contracts";
import { poolRules } from "./mechanics";

export const templateById = (d: Definition, id: string) =>
  d.flows.subflows?.find((f) => f.id === id);
export const instanceById = (d: Definition, id: string) =>
  d.flows.instances?.find((f) => f.id === id);
export function bindSubflow(d: Definition, instance: SubflowInstance): Subflow {
  const source = templateById(d, instance.template);
  const map = new Map(
    instance.bindings.map((b) => [
      controlKey({ type: b.type, bind: b.from }),
      b.to,
    ]),
  );
  return {
    id: instance.id,
    title: instance.title,
    ...(source?.free ? { free: true as const } : {}),
    steps: (source?.steps ?? []).map((s) => ({
      type: s.type,
      bind: map.get(controlKey(s)) ?? s.bind,
    })),
  };
}
export function subflowById(d: Definition, id: string) {
  const direct = templateById(d, id);
  if (direct) return direct;
  const bound = instanceById(d, id);
  return bound && bindSubflow(d, bound);
}
export function allSubflows(d: Definition) {
  return [
    ...(d.flows.subflows ?? []),
    ...(d.flows.instances ?? []).map((i) => bindSubflow(d, i)),
  ];
}
export const usesParameter = (d: Definition, id: string) =>
  d.flows.instances?.some((f) =>
    f.bindings.some(
      (s) =>
        (s.type === "input" || s.type === "choice") &&
        (s.from === id || s.to === id),
    ),
  );
export function instanceProblem(d: Definition, i: SubflowInstance) {
  const template = templateById(d, i.template);
  if (!template) return "找不到来源子流程，不能以其他关联入口为模板";
  if (!i.bindings.length) return "请至少为一个步骤选择不同的内容";
  const seen = new Set<string>();
  for (const { type, from, to } of i.bindings) {
    const source = { type, bind: from },
      key = controlKey(source);
    if (!template.steps.some((s) => controlKey(s) === key))
      return (
        "来源子流程不再包含「" +
        stepLabel(d, source) +
        "」，请先调整此入口的绑定"
      );
    if (seen.has(key)) return "同一步骤只能设置一次绑定";
    seen.add(key);
    if (from === to) return "与原步骤相同时请移除此项绑定";
    if (type === "call") {
      const original = instanceById(d, from)?.template ?? from;
      const target = instanceById(d, to)?.template ?? to;
      if (original !== target) return "嵌套入口须使用同一个来源子流程";
    }
    const reason = stepProblem(d, { type, bind: to });
    if (reason) return "「" + stepLabel(d, { type, bind: to }) + "」" + reason;
  }
  return "";
}
export const controlKey = (c: { type: string; bind?: string }) =>
  c.type + ":" + (c.bind ?? "");
export type DirectStep = SubflowStep & { type: "input" | "choice" | "pool" };
export function stepLabel(d: Definition, step: SubflowStep) {
  const id = step.bind;
  if (step.type === "call") return subflowById(d, id)?.title || id;
  if (step.type === "pool")
    return poolRules(d.rules).find((p) => p.id === id)?.label || id;
  return d.model.fields.find((f) => f.id === id)?.label || id;
}
export const manualCall = (d: Definition, id: string) =>
  allSubflows(d).find((f) =>
    f.steps.some((s) => s.type === "choice" && s.bind === id),
  );
export function stepProblem(d: Definition, c: SubflowStep) {
  if (c.type === "call")
    return subflowById(d, c.bind) ? "" : "找不到要调用的子流程";
  if (c.type === "pool")
    return poolRules(d.rules).some((p) => p.id === c.bind)
      ? ""
      : "找不到点数池";
  const f = d.model.fields.find((f) => f.id === c.bind);
  if (c.type === "input") return f?.type === "text" ? "" : "需要文本字段";
  if (f?.type !== "choice") return "需要选项列表";
  return f.lookup || f.deck ? "查表和抽牌需要在主页面完成" : "";
}

// Enumerate controls once. Stop on a repeated child, even for a broken
// draft, so that inspecting an imported call graph cannot expand it exponentially.
export function expandSubflow(d: Definition, root: Subflow) {
  const entered = new Set<string>(),
    controls: DirectStep[] = [],
    used = new Set<string>();
  let problem = "";
  function visit(current: Subflow, path: string[]) {
    if (path.includes(current.id))
      return "不能循环调用「" + current.title + "」";
    if (entered.has(current.id))
      return "同一子流程内不能重复调用「" + current.title + "」";
    if (path.length >= maxCallDepth)
      return "子流程嵌套最多 " + maxCallDepth + " 层";
    const instance = instanceById(d, current.id);
    if (instance) {
      const issue = instanceProblem(d, instance);
      if (issue) return issue;
    }
    entered.add(current.id);
    for (const c of current.steps) {
      if (c.type === "call") {
        const child = subflowById(d, c.bind);
        if (!child) return "找不到子流程「" + c.bind + "」";
        const issue: string = visit(child, [...path, current.id]);
        if (issue) return issue;
      } else {
        const key = controlKey(c);
        if (used.has(key))
          return "重复使用「" + stepLabel(d, c) + "」，请只保留一个步骤";
        if (controls.length >= 120) return "展开的组件合计不能超过 120 个";
        used.add(key);
        controls.push({ type: c.type, bind: c.bind });
        const issue = stepProblem(d, c);
        if (issue) return "「" + stepLabel(d, c) + "」" + issue;
      }
    }
    return "";
  }
  problem = visit(root, []);
  return { controls, entered, problem };
}

// The first bound control marks the launch button's position. All controls
// remain in page.components for static analysis and for lossless detaching.
export function pageCalls(d: Definition, page?: Page) {
  const calls = new Map<string, Subflow>();
  for (const id of page?.subflows ?? []) {
    const f = subflowById(d, id);
    if (f)
      for (const c of expandSubflow(d, f).controls) calls.set(controlKey(c), f);
  }
  return calls;
}
export function visibleCalls(d: Definition, page?: Page) {
  const owners = pageCalls(d, page),
    seen = new Set<string>();
  return (
    page?.components.map((c) => {
      const f = owners.get(controlKey(c));
      if (!f) return undefined;
      if (seen.has(f.id)) return null;
      seen.add(f.id);
      return f;
    }) ?? []
  );
}
// Look up callers even if an incomplete draft cannot be fully expanded.
// An instance inherits the template's structure, not the calls it replaced.
export function affectedCalls(d: Definition, id: string) {
  const dependents = new Map<string, Set<string>>();
  const include = (key: string, owner: string) => {
    const uses = dependents.get(key) ?? new Set<string>();
    uses.add(owner);
    dependents.set(key, uses);
  };
  for (const f of allSubflows(d))
    for (const step of f.steps)
      if (step.type === "call") include(step.bind, f.id);
  const result = new Set([
    id,
    ...(d.flows.instances ?? [])
      .filter((i) => i.template === id)
      .map((i) => i.id),
  ]);
  for (const key of result)
    for (const owner of dependents.get(key) ?? []) result.add(owner);
  return result;
}
export function callingPages(d: Definition, id: string) {
  const affected = affectedCalls(d, id);
  return d.pages.filter((p) => p.subflows?.some((key) => affected.has(key)));
}
export const subflowsAllowed = (d: Definition) =>
  d.flows.instances
    ? supports(d.manifest.specVersion, "0.2.25")
    : supports(d.manifest.specVersion, "0.2.23") ||
      (!d.flows.subflows && !d.pages.some((p) => p.subflows));
export function subflowIssues(d: Definition) {
  const issues: { message: string; page?: string; flow?: string }[] = [];
  if (
    !d.flows.instances &&
    !d.flows.subflows &&
    !d.pages.some((p) => p.subflows)
  )
    return issues;
  if (!subflowsAllowed(d))
    issues.push({
      message: d.flows.instances
        ? "为子流程绑定不同内容需要规约 0.2.25"
        : "子流程需要规约 0.2.23",
    });
  const flows = allSubflows(d);
  if (flows.length > 120)
    issues.push({ message: "子流程与关联入口合计最多 120 个" });
  const definitions = new Map<string, ReturnType<typeof expandSubflow>>();
  for (const f of flows) {
    const { id, title } = f;
    const report = (message: string) =>
      issues.push({
        flow: id,
        message: "子流程「" + (title || id) + "」" + message,
      });
    if (!title.trim() || !f.steps.length) report("需要名称和至少一个步骤");
    if (definitions.has(id)) report("编号重复");
    const info = expandSubflow(d, f);
    if (info.problem) report(info.problem);
    definitions.set(id, info);
  }
  for (const p of d.pages) {
    if (!p.subflows) continue;
    const used = new Map<string, string>(),
      declarations = new Set<string>();
    const count = new Map<string, number>();
    for (const c of p.components)
      count.set(controlKey(c), (count.get(controlKey(c)) ?? 0) + 1);
    for (const id of p.subflows) {
      const entry = definitions.get(id),
        name = subflowById(d, id)?.title || id;
      const report = (message: string) =>
        issues.push({
          page: p.id,
          flow: id,
          message: "页面「" + p.title + "」的子流程「" + name + "」" + message,
        });
      if (!entry) {
        report("不存在，请解除调用或重新选择");
        continue;
      }
      if (declarations.has(id)) {
        report("已在本页调用");
        continue;
      }
      declarations.add(id);
      if (entry.problem) continue;
      for (const c of entry.controls) {
        const key = controlKey(c);
        const other = used.get(key);
        if (other) {
          report(
            "与「" +
              other +
              "」共用「" +
              stepLabel(d, c) +
              "」，同页只可交给一个入口",
          );
          break;
        }
        used.set(key, name);
        if (count.get(key) !== 1) {
          report(
            (count.has(key) ? "重复放置" : "缺少") +
              "组件「" +
              stepLabel(d, c) +
              "」",
          );
          break;
        }
      }
    }
  }
  return issues;
}
