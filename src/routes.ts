import type { ActiveRoute, CharacterTest, Definition } from "./contracts";
import type { Picks } from "./data";
import { lookupFields } from "./lookup";
import { groupedFields } from "./choiceGroups";
import { gatedFields } from "./prerequisites";
import { thresholdFields, numberInputs } from "./thresholds";
import { budgetLinks, incoming, hasSharedLedger } from "./settlement";
import { matchesTest, testProblem } from "./characterTests";
import { allocationInputs } from "./numberInputs";
import { poolPauses } from "./poolActivation";
import {
  type Accounts,
  type RollRecord,
  poolRules,
  rollRules,
} from "./mechanics";

export type InputState = Picks &
  Accounts & {
    rolls: RollRecord[];
    advances?: import("./contracts").Advancement[];
  };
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
  const gated = new Map(gatedFields(d).map((f) => [f.id, f]));
  const thresholds = new Map(thresholdFields(d).map((f) => [f.id, f]));
  const groups = new Map(
    groupedFields(d)
      .filter((f) => f.groupBy.source)
      .map((f) => [f.id, f]),
  );
  if (
    !lookups.size &&
    !gated.size &&
    !thresholds.size &&
    !groups.size &&
    !hasSharedLedger(d.rules) &&
    !d.flows.nodes.some((n) => n.type === "branch")
  )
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
  const pools = poolRules(d.rules);
  const commonFields = new Set(d.model.fields.map((f) => f.id));
  const gatedPools = poolPauses(d.rules);
  const commonPools = new Set(
    pools.filter((p) => !gatedPools.has(p.id)).map((p) => p.id),
  );
  // Linked balances may span several pages. Every completed route that uses
  // one of the two accounts must also include the other, in either order.
  // Otherwise the charge could disappear and reappear when switching arms.
  const future = new Map<string, Set<string>>();
  if (pools.some((p) => p.jointCosts))
    for (const node of order) {
      const paths = forward(node).map(
        (child) => future.get(child) ?? new Set<string>(),
      );
      const ids = new Set(
        [...(paths[0] ?? [])].filter((id) => paths.every((set) => set.has(id))),
      );
      if (node.type === "page")
        for (const c of d.pages.find((p) => p.id === node.page)?.components ??
          [])
          if (c.type === "pool") ids.add(c.bind);
      future.set(node.id, ids);
    }
  for (const node of order.reverse()) {
    const seen = guaranteed.get(node.id) ?? new Set<string>();
    if (node.type === "end") {
      for (const field of commonFields)
        if (!seen.has("field:" + field)) commonFields.delete(field);
      for (const pool of commonPools)
        if (!seen.has("pool:" + pool)) commonPools.delete(pool);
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
          const threshold = thresholds.get(c.bind);
          if (threshold) {
            const inputs = numberInputs(d, threshold);
            const missing = [
              ...[...inputs.fields]
                .filter((id) => !seen.has("field:" + id))
                .map(
                  (id) => d.model.fields.find((f) => f.id === id)?.label ?? id,
                ),
              ...[...inputs.pools]
                .filter((id) => !seen.has("pool:" + id))
                .map(
                  (id) =>
                    poolRules(d.rules).find((p) => p.id === id)?.label ?? id,
                ),
            ];
            if (missing.length)
              note(
                node,
                "的「" +
                  threshold.label +
                  "」缺少数值门槛来源，请在每条路径的同页或更早放置「" +
                  missing.join("」、「") +
                  "」",
              );
          }
          const target = gated.get(c.bind);
          if (target)
            for (const id of new Set(
              target.prerequisites.map((r) => r.source),
            )) {
              if (!seen.has("field:" + id)) {
                const source = d.model.fields.find((f) => f.id === id);
                note(
                  node,
                  "的「" +
                    target.label +
                    "」缺少前置来源，请在每条路径的同页或更早放置「" +
                    (source?.label ?? "来源选项") +
                    "」",
                );
              }
            }
          const group = groups.get(c.bind);
          if (group && !seen.has("field:" + group.groupBy.source)) {
            const label = d.model.fields.find(
              (f) => f.id === group.groupBy.source,
            )?.label;
            note(
              node,
              "的「" +
                group.label +
                "」缺少联动来源，请在每条路径的同页或更早放置「" +
                (label || "来源选项") +
                "」",
            );
          }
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
        if (!pool) continue;
        if (budgetLinks(pool).some((link) => !seen.has("field:" + link.target)))
          note(
            node,
            "的「" +
              pool.label +
              "」缺少预算来源，请在每条路径的同页或更早放置骰点",
          );
        for (const source of [
          pool,
          ...pools.filter((p) => pool.jointCosts?.some((l) => l.pool === p.id)),
        ]) {
          if (
            !source.budgetRecords &&
            !source.limits?.length &&
            !gatedPools.has(source.id)
          )
            continue;
          const deps = allocationInputs(d, source, source.id === pool.id);
          const missing = [
            ...[...deps.fields]
              .filter((id) => !seen.has("field:" + id))
              .map(
                (id) => d.model.fields.find((f) => f.id === id)?.label ?? id,
              ),
            ...[...deps.pools]
              .filter((id) => !seen.has("pool:" + id))
              .map((id) => pools.find((p) => p.id === id)?.label ?? id),
          ];
          if (missing.length)
            note(
              node,
              "的「" +
                pool.label +
                (gatedPools.has(source.id)
                  ? "」缺少启用条件或分配规则的来源，请在每条路径的同页或更早放置「"
                  : "」缺少预算或分配范围的来源，请在每条路径的同页或更早放置「") +
                missing.join("」、「") +
                "」",
            );
        }
        if (future.size) {
          const payers = (pool.jointCosts ?? []).map((link) =>
            pools.find((v) => v.id === link.pool),
          );
          for (const other of [
            ...payers,
            ...incoming(d.rules, pool.id).map((v) => v.buyer),
          ]) {
            if (
              other &&
              !seen.has("pool:" + other.id) &&
              !future.get(node.id)?.has(other.id)
            )
              note(
                node,
                "的联合扣费需要「" +
                  pool.label +
                  "」和「" +
                  other.label +
                  "」在相同的完成路线上出现",
              );
          }
          for (const other of payers)
            if (
              other &&
              budgetLinks(other).some(
                (link) => !seen.has("field:" + link.target),
              )
            )
              note(
                node,
                "的「" +
                  pool.label +
                  "」还需先掷出「" +
                  other.label +
                  "」的预算来源，请移到同页或更早的页面",
              );
        }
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
  return { issues, commonFields, commonPools };
}
export function branchIssues(d: Definition) {
  return analyzeBranches(d).issues;
}
// A required PDF control cannot be cleared just because a route skipped the
// question. Check the same guaranteed inputs at every possible completion.
export function mandatorySources(d: Definition) {
  const result = analyzeBranches(d);
  if (result.issues.length || !result.commonFields) return;
  return { fields: result.commonFields, pools: result.commonPools };
}
export function fieldsOnEveryRoute(d: Definition) {
  return mandatorySources(d)?.fields;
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
    ...(raw.advances ? { advances: raw.advances } : {}),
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
