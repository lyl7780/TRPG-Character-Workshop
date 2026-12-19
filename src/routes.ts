import type { ActiveRoute, CharacterTest, Definition } from "./contracts";
import type { Picks } from "./data";
import { lookupFields } from "./lookup";
import { matchesTest, testProblem } from "./characterTests";
import {
  type Accounts,
  type RollRecord,
  poolRules,
  rollRules,
} from "./mechanics";

export type InputState = Picks & Accounts & { rolls: RollRecord[] };
type Node = Definition["flows"]["nodes"][number];

export function forward(node: Node): string[] {
  if (node.type === "page" || node.type === "notice") return [node.out.confirm];
  if (node.type === "branch") return [node.out.yes, node.out.no];
  if (node.type === "validate") return [node.out.pass];
  return [];
}

// Follow only forward edges. Explicit back/repair links are not routes to
// completion. At a join, keep just the inputs guaranteed by every incoming path.
function analyzeBranches(d: Definition) {
  const nodes = new Map(d.flows.nodes.map((n) => [n.id, n]));
  const issues: { node: string; message: string }[] = [];
  const lookups = new Map(lookupFields(d).map((f) => [f.id, f]));
  if (!lookups.size && !d.flows.nodes.some((n) => n.type === "branch"))
    return { issues };
  const stack = new Set<string>(),
    done = new Set<string>();
  const order: Node[] = [];
  function note(n: Node, what: string) {
    const name =
      n.type === "branch" || n.type === "notice"
        ? n.title
        : n.type === "page"
          ? d.pages.find((p) => p.id === n.page)?.title
          : "流程";
    issues.push({ node: n.id, message: "「" + (name || n.id) + "」" + what });
  }
  function visit(id: string) {
    const node = nodes.get(id);
    if (!node || done.has(id)) return;
    if (stack.has(id)) {
      note(node, "存在前进循环，请让每条分支都能到达完成节点");
      return;
    }
    stack.add(id);
    if (node.type === "repair") note(node, "只能从校验失败出口进入");
    for (const child of forward(node)) visit(child);
    order.push(node);
    stack.delete(id);
    done.add(id);
  }
  visit(d.flows.start);
  if (issues.length) return { issues };
  const guaranteed = new Map<string, Set<string>>();
  const commonFields = new Set(d.model.fields.map((f) => f.id));
  const pools = poolRules(d.rules);
  for (const node of order.reverse()) {
    const seen = guaranteed.get(node.id) ?? new Set<string>();
    if (node.type === "end") {
      for (const field of commonFields)
        if (!seen.has("field:" + field)) commonFields.delete(field);
    }
    if (node.type === "branch") {
      if (!node.title.trim()) note(node, "请填写分支名称");
      if (node.out.yes && node.out.yes === node.out.no)
        note(node, "的满足与不满足出口需要不同的目标");
      if (!node.when) note(node, "请选择分支条件");
      else {
        const test = node.when,
          issue = testProblem(d, test);
        if (issue) note(node, "的" + issue);
        else if (
          test.type !== "record" &&
          !seen.has(
            (test.type === "remaining" ? "pool:" : "field:") + test.source,
          )
        )
          note(node, "的判断来源需要放在到达分支前的每条路径上");
      }
    }
    if (node.type === "page") {
      const items = d.pages.find((p) => p.id === node.page)?.components ?? [];
      for (const c of items)
        if (c.type !== "summary")
          seen.add((c.type === "pool" ? "pool:" : "field:") + c.bind);
      for (const c of items) {
        if (c.type === "choice") {
          const f = lookups.get(c.bind);
          if (f && !seen.has("field:" + f.lookup.roll))
            note(
              node,
              "的「" +
                f.label +
                "」缺少查表来源，请在每条路径的同页或更早放置骰点",
            );
        }
        if (c.type !== "pool") continue;
        const pool = pools.find((p) => p.id === c.bind);
        if (pool?.budgetRoll && !seen.has("field:" + pool.budgetRoll.target))
          note(
            node,
            "的「" +
              pool.label +
              "」缺少预算来源，请在每条路径的同页或更早放置骰点",
          );
      }
    }
    for (const next of forward(node)) {
      const prior = guaranteed.get(next);
      guaranteed.set(
        next,
        new Set(prior ? [...prior].filter((key) => seen.has(key)) : seen),
      );
    }
  }
  for (const n of nodes.values()) {
    if (n.type !== "repair" && !done.has(n.id))
      note(n, "不在任何前进路径中，请连接后再试");
  }
  return { issues, commonFields };
}
export function branchIssues(d: Definition) {
  return analyzeBranches(d).issues;
}
// A required PDF control cannot be cleared just because a route skipped the
// question. Check the same guaranteed inputs at every possible completion.
export function fieldsOnEveryRoute(d: Definition) {
  const analysis = analyzeBranches(d);
  return analysis.issues.length ? undefined : analysis.commonFields;
}

export function filterInputs(
  d: Definition,
  raw: InputState,
  route: ActiveRoute,
): InputState {
  const fields = new Set(route.fields),
    pools = new Set(route.pools);
  const active = new Set(
    rollRules(d.rules)
      .filter((r) => fields.has(r.target))
      .map((r) => r.id),
  );
  return {
    inputs: Object.fromEntries(
      Object.entries(raw.inputs).filter(([id]) => fields.has(id)),
    ),
    picks:
      raw.picks &&
      Object.fromEntries(
        Object.entries(raw.picks).filter(([id]) => fields.has(id)),
      ),
    rolls: raw.rolls.filter((r) => active.has(r.id)),
    ledger: pools.has(d.rules.pool.id) ? raw.ledger : {},
    allocations:
      raw.allocations &&
      Object.fromEntries(
        Object.entries(raw.allocations).filter(([id]) => pools.has(id)),
      ),
  };
}

// Only data from the prefix may decide a branch. A later bonus or a stored
// choice from a temporarily inactive page must not change its own eligibility.
export function resolveRoute(
  d: Definition,
  raw: InputState,
  values: (
    state: InputState,
    route: ActiveRoute,
    test: CharacterTest,
  ) => Record<string, string | number>,
) {
  if (!d.flows.nodes.some((n) => n.type === "branch")) return;
  const route: ActiveRoute = { nodes: [], fields: [], pools: [] };
  const nodes = new Map(d.flows.nodes.map((n) => [n.id, n]));
  let id = d.flows.start;
  while (!route.nodes.includes(id)) {
    const n = nodes.get(id);
    if (!n || n.type === "repair") break;
    route.nodes.push(id);
    if (n.type === "end") return route;
    if (n.type === "page") {
      for (const item of d.pages.find((p) => p.id === n.page)?.components ??
        []) {
        if (item.type === "summary") continue;
        const list = item.type === "pool" ? route.pools : route.fields;
        if (!list.includes(item.bind)) list.push(item.bind);
      }
    }
    if (n.type === "branch") {
      if (!n.when) throw Error("分支缺少条件");
      const state = filterInputs(d, raw, route);
      const fact = {
        ...state,
        snapshot: { route, values: values(state, route, n.when) },
      };
      id = matchesTest(d, fact, n.when) ? n.out.yes : n.out.no;
    } else id = n.type === "validate" ? n.out.pass : n.out.confirm;
  }
  throw Error("分支流程未能到达完成节点");
}
