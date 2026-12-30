import { sameLock } from "./packageLocks";
import {
  type Field,
  minimumPicks,
  numericRows,
  optionsFor,
  selection,
  selectedIds,
  selectedValue,
  type Picks,
} from "./data";
import { planTopUp, replayTopUps } from "./growthFunding";
import {
  type GrowthAction,
  applyGrowth,
  stageGrowth,
  stageCheck,
  verifyGrowth,
} from "./growth";
import type {
  Advancement,
  GrowthDraft,
  Mod,
  Lock,
  Purchase,
  CardDraw,
  ChoiceChange,
  CallStack,
  Subflow,
  SubflowStep,
} from "./contracts";
import { controlKey, expandSubflow, pageCalls, subflowById } from "./subflows";
import {
  type CallAction,
  currentCall,
  expectMove,
  openCall,
  closeCall,
  verifyCallPoint,
} from "./subflowState";
import {
  clearGenerated,
  generateChoice,
  verifyGenerations,
} from "./generation";
import type { GeneratedChoice } from "./contracts";
import { deckStatus, drawHand, verifyDraws, type DeckAction } from "./deck";
import { filterInputs, resolveRoute, type InputState } from "./routes";
import { costTo } from "./pricing";
import {
  hasSharedLedger,
  hasLiveRules,
  usesLiveRules,
  paidFrom,
} from "./settlement";
import { fundingDependencies } from "./numberInputs";
import { poolIssues } from "./sourceReport";
import {
  quotePurchase,
  quoteRelease,
  setRanks,
  verifySharedPurchases,
} from "./purchases";
import { failedChecks } from "./characterTests";
import { exclusiveStatus, invalidExclusive } from "./exclusions";
import { controlSources } from "./prerequisites";
import {
  activeChoices,
  choiceStatus,
  dependentChoices,
  groupedFields,
  invalidGroupLimit,
} from "./choiceGroups";
import { lookupMatch, lookupFields, applyLookups } from "./lookup";
import { calculate } from "./projection";
import { checkRequest, checkSave } from "./contracts";
import type { Roller } from "./dice";
import {
  account,
  balance,
  budgetFor,
  budgetRange,
  budgetSource,
  drawRoll,
  effectiveRoll,
  eligible,
  limitFor,
  pageRolls,
  poolRules,
  replayRoll,
  rerollProblem,
  rollRules,
  type Pool,
  type Accounts,
  type RollRecord,
} from "./mechanics";
export type Action =
  | {
      action: "input.set" | "choice.set";
      payload: { target: string; value: string };
    }
  | { action: "choice.generate"; payload: { target: string; onward?: true } }
  | { action: "choice.clear"; payload: { target: string; pausedOnly?: true } }
  | { action: "roll" | "reroll"; payload: { target: string } }
  | { action: "roll.page"; payload: { table?: string } }
  | GrowthAction
  | DeckAction
  | CallAction
  | { action: "edit.jump"; payload: { target: string } }
  | { action: "check.return"; payload: { target: string } }
  | {
      action: "allocation.set";
      payload: { pool: string; target: string; amount: number };
    }
  | { action: "allocation.release"; payload: { pool: string } }
  | { action: "exit"; payload: { port: string } };
export type Request = Action & {
  draftId: string;
  actionId: string;
  expectedRevision: number;
};
type Receipt = { revision: number; node: string };
export type Draft = Accounts &
  Picks & {
    draftId: string;
    revision: number;
    lock: Lock;
    node: string;
    path: string[];
    rolls: RollRecord[];
    advances?: Advancement[];
    growthDraft?: GrowthDraft;
    purchases?: Purchase[];
    choiceChanges?: ChoiceChange[];
    subflow?: CallStack;
    draws?: CardDraw[];
    generated?: GeneratedChoice[];
    receipts: Record<string, { signature: string; result: Receipt }>;
    snapshot: ReturnType<typeof project>;
  };
export function project(m: Mod, input: InputState) {
  const raw = activeChoices(m, input);
  const route = resolveRoute(m, raw, (state, prefix, test) => {
    if (
      test.type === "record" ||
      (test.type === "remaining" && usesLiveRules(m.rules))
    )
      return calculate(m, state, prefix).values;
    const field = m.model.fields.find((f) => f.id === test.source);
    const roll =
      field?.type === "roll"
        ? rollRules(m.rules).find((r) => r.target === field.id)
        : undefined;
    const value = roll
      ? effectiveRoll(roll, state.rolls)?.total
      : field?.type === "choice"
        ? selectedValue(m, state, test.source)
        : state.inputs[test.source];
    const values: Record<string, string | number> = {};
    if (value !== undefined) values[test.source] = value;
    return values;
  });
  return calculate(m, route ? filterInputs(m, raw, route) : raw, route);
}

export function create(m: Mod, draftId: string): Draft {
  const base = { inputs: {}, ledger: {}, rolls: [] };
  return {
    ...base,
    draftId,
    revision: 0,
    lock: structuredClone(m.lock),
    node: m.flows.start,
    path: [m.flows.start],
    receipts: {},
    snapshot: project(m, base),
  };
}
export function current(m: Mod, d: Draft) {
  const node = m.flows.nodes.find((n) => n.id === d.node);
  if (!node) throw Error("FLOW_WAIT_STALE");
  const page =
    node.type === "page" ? m.pages.find((p) => p.id === node.page) : undefined;
  return { node, page };
}
function fieldProblem(m: Mod, f: Field, d: Draft, active?: Picks) {
  if (d.snapshot.route && !d.snapshot.route.fields.includes(f.id)) return "";
  if (f.type === "choice" && f.deck) {
    if (!f.required || d.draws?.some((a) => a.field === f.id)) return "";
    return deckStatus(m, f, d).next.size
      ? "请完成「" + f.label + "」抽牌"
      : "请确认「" + f.label + "」牌堆已空";
  }
  if (
    f.type === "choice" &&
    (f.groupBy || f.exclusive || f.prerequisites || f.thresholds)
  ) {
    const groups = choiceStatus(m, d, f, active);
    const issue = groups?.pending || exclusiveStatus(m, d, f, groups)?.pending;
    if (issue) return issue;
  }
  if (!f.required) return "";
  if (
    f.type === "choice" &&
    minimumPicks(f) > 1 &&
    selectedIds(d, f.id).length < minimumPicks(f)
  )
    return "「" + f.label + "」至少选择 " + minimumPicks(f) + " 项";
  return String(d.snapshot.values[f.id] ?? "").trim()
    ? ""
    : "请完成「" + f.label + "」";
}
function requiredPoolProblems(m: Mod, d: Draft, pool: Pool, active: Picks) {
  if (d.snapshot.route && !d.snapshot.route.pools.includes(pool.id)) return [];
  const suspended = d.snapshot.suspended?.includes(pool.id);
  const errors =
    hasLiveRules(pool) || suspended ? poolIssues(m, d, pool, active) : [];
  if (!suspended && pool.spendAll) {
    const left = balance(m.rules, d, pool);
    if (left > 0) errors.push("请分配剩余的 " + left + " 点" + pool.label);
  }
  return errors;
}
// Use the same completeness rules as a normal page. A pool may receive
// joint charges from a later page, so its problems are advisory until the
// main review. Keep the outer step index even if an inner field is missing.
export function callReview(m: Mod, d: Draft, part: Subflow | SubflowStep) {
  const groups = "steps" in part ? part.steps : [part];
  const active = activeChoices(m, d);
  const required: { index: number; message: string }[] = [],
    later: typeof required = [];
  const pools = poolRules(m.rules);
  groups.forEach((group, index) => {
    const fields =
      group.type === "call"
        ? expandSubflow(m, subflowById(m, group.bind)!).controls
        : [group];
    for (const step of fields) {
      if (step.type === "pool") {
        const pool = pools.find((p) => p.id === step.bind)!;
        for (const message of requiredPoolProblems(m, d, pool, active))
          later.push({ index, message });
      } else {
        const f = m.model.fields.find((v) => v.id === step.bind);
        const message = f ? fieldProblem(m, f, d, active) : "找不到步骤字段";
        if (message) required.push({ index, message });
      }
    }
  });
  return { required, later };
}
function requireCall(m: Mod, d: Draft, part: Subflow | SubflowStep) {
  const { required } = callReview(m, d, part);
  if (required.length) throw Error(required.map((p) => p.message).join("，"));
}
function requiredProblems(m: Mod, d: Draft) {
  const errors: string[] = [];
  const active = activeChoices(m, d);
  for (const f of m.model.fields) {
    const issue = fieldProblem(m, f, d, active);
    if (issue) errors.push(issue);
  }
  for (const pool of poolRules(m.rules))
    errors.push(...requiredPoolProblems(m, d, pool, active));
  return errors;
}
export function problems(m: Mod, d: Draft) {
  return [
    ...requiredProblems(m, d),
    ...failedChecks(m, d).map((check) => check.message),
  ];
}
// A failed end-of-flow check can otherwise strand a player on a one-way
// confirmation page. Only allow a return to a page actually visited.
export function checkReview(m: Mod, d: Draft) {
  const { node } = current(m, d);
  if (d.subflow || node.type === "end") return;
  if (
    !m.flows.subflows?.length &&
    !m.rules.validation.checks?.length &&
    !usesLiveRules(m.rules) &&
    !d.snapshot.route &&
    !m.model.sheet &&
    !groupedFields(m).length &&
    !m.model.fields.some(
      (f) =>
        f.type === "choice" &&
        (f.exclusive || f.prerequisites || f.thresholds || f.deck),
    )
  )
    return;
  const next = confirmTarget(m, d)?.id;
  const previous = d.path.at(-2);
  if (
    node.type !== "repair" &&
    !m.flows.nodes.some(
      (n) =>
        (n.id === next && (n.type === "validate" || n.type === "end")) ||
        (n.id === previous && n.type === "validate" && n.out.fail === node.id),
    )
  )
    return;
  const failed = failedChecks(m, d);
  const pending = requiredProblems(m, d);
  const steps =
    failed.length || pending.length
      ? editRoute(m, d).filter(
          (s) =>
            s.id !== node.id &&
            d.path.includes(s.id) &&
            m.flows.nodes.some((n) => n.id === s.id && n.type === "page"),
        )
      : [];
  return { failed, pending, steps };
}
export function confirmTarget(m: Mod, d: Draft) {
  const { node } = current(m, d);
  if (node.type !== "page" && node.type !== "notice") return;
  let next = m.flows.nodes.find((n) => n.id === node.out.confirm);
  const route = d.snapshot.route?.nodes;
  while (route && next?.type === "branch") {
    const index = route.indexOf(next.id);
    if (index < 0) return;
    const id = route[index + 1];
    next = m.flows.nodes.find((n) => n.id === id);
  }
  return next;
}
// With nested sources, a valid set of items may leave too few child options.
// Warn while the player can still change the parent. Never infer a future
// branch from fields that have not yet been visited.
export function downstreamChoiceIssue(
  m: Mod,
  d: Draft,
  source: string,
  pool = false,
) {
  const origin = pool ? undefined : m.model.fields.find((f) => f.id === source);
  if (!pool && !origin) return "";
  const children = dependentChoices(m).flatMap((f) => {
    const inputs = controlSources(m, f);
    return (pool ? inputs.pools : inputs.fields).has(source)
      ? [{ child: f, inputs }]
      : [];
  });
  if (!children.length || (origin && fieldProblem(m, origin, d))) return "";
  const next = d.snapshot.route && confirmTarget(m, d);
  const dest =
    next?.type === "page" ? m.pages.find((p) => p.id === next.page) : undefined;
  const active = activeChoices(m, d);
  // Later controls can still change availability. Wait until every source
  // of this list has actually been presented along the current path.
  const seen = new Set<string>(),
    paid = new Set<string>();
  for (const node of m.flows.nodes) {
    if (node.type !== "page" || !d.path.includes(node.id)) continue;
    for (const c of m.pages.find((p) => p.id === node.page)?.components ?? [])
      if (c.type !== "summary") (c.type === "pool" ? paid : seen).add(c.bind);
  }
  for (const { child, inputs } of children) {
    if (
      [...inputs.fields].some((id) => !seen.has(id)) ||
      [...inputs.pools].some((id) => !paid.has(id))
    )
      continue;
    if (
      d.snapshot.route &&
      !dest?.components.some((c) => c.type === "choice" && c.bind === child.id)
    )
      continue;
    const status = choiceStatus(m, d, child, active);
    const error =
      status?.conflict || exclusiveStatus(m, d, child, status)?.conflict;
    if (error) {
      const row =
        child.thresholds &&
        status?.groups
          .flatMap((g) => g.rows)
          .find((r) => status.blocked.has(r.id));
      return (
        error +
        (row ? "。「" + row.name + "」需要 " + status!.blocked.get(row.id) : "")
      );
    }
  }
  return "";
}
// The route in a snapshot is a projection. A traversal records only exits
// actually followed, including automatic decisions and redirected returns.
export type FlowHop = { node: string; port: string; target: string };
function move(m: Mod, d: Draft, port: string, hops?: FlowHop[]) {
  const { node, page } = current(m, d);
  if (node.type !== "page" && node.type !== "notice" && node.type !== "repair")
    throw Error("FLOW_EXIT");
  if (!Object.hasOwn(node.out, port)) throw Error("FLOW_EXIT");
  if (page && port === "confirm") {
    const active = activeChoices(m, d);
    for (const c of page.components) {
      if (c.type === "summary") continue;
      if (c.type === "pool") {
        const downstream = downstreamChoiceIssue(m, d, c.bind, true);
        if (downstream) throw Error(downstream);
        continue;
      }
      const f = m.model.fields.find((v) => v.id === c.bind)!;
      const issue = fieldProblem(m, f, d, active);
      if (issue) throw Error(issue);
      if (f.type === "choice" || f.type === "roll") {
        const downstream = downstreamChoiceIssue(m, d, f.id);
        if (downstream) throw Error(downstream);
      }
    }
  }
  const issues = problems(m, d);
  let next = (node.out as Record<string, string>)[port];
  const route = d.snapshot.route?.nodes;
  // At a join the explicit back edge may point into the opposite arm.
  // Restore a valid prefix of the arm actually used, without a synthetic edge.
  if (
    route &&
    ["back", "edit", "cancel"].includes(port) &&
    !route.includes(next)
  ) {
    const prior = editRoute(m, d)
      .filter(
        (s) =>
          d.path.includes(s.id) &&
          s.id !== node.id &&
          s.path.length <=
            (route.indexOf(node.id) < 0
              ? route.length
              : route.indexOf(node.id)),
      )
      .at(-1);
    if (!prior) throw Error("当前路径没有可返回的页面");
    hops?.push({ node: node.id, port, target: prior.id });
    d.path = prior.path;
    d.node = prior.id;
    return;
  }
  hops?.push({ node: node.id, port, target: next });
  for (let step = 0; step <= m.flows.nodes.length; step++) {
    d.node = next;
    d.path.push(next);
    const n = current(m, d).node;
    if (n.type === "branch") {
      const index = route?.indexOf(n.id) ?? -1;
      if (index < 0 || !route) throw Error("分支不在当前路径上");
      next = route[index + 1];
      hops?.push({
        node: n.id,
        port: next === n.out.yes ? "yes" : "no",
        target: next,
      });
      continue;
    }
    if (n.type === "end" && issues.length) throw Error(issues.join("，"));
    if (route && n.type !== "repair" && !route.includes(n.id))
      throw Error(issues.join("，") || "请返回当前分支中的页面");
    if (n.type !== "validate") return;
    next = issues.length ? n.out.fail : n.out.pass;
    hops?.push({
      node: n.id,
      port: issues.length ? "fail" : "pass",
      target: next,
    });
  }
  throw Error("EVENT_LIMIT");
}
// Recheck each priced change against the locked MOD, including intermediate
// balances. Retry receipts are deliberately absent from portable backups.
function verifyPurchases(m: Mod, d: Draft, numericIds: Set<string>) {
  if (hasSharedLedger(m.rules)) return verifySharedPurchases(m, d, numericIds);
  if (
    d.rolls.some((v) => v.revision !== undefined) ||
    d.choiceChanges ||
    d.purchases?.some(
      (e) => e.release || e.charges || e.budgetAtPurchase !== undefined,
    )
  )
    throw Error("SAVE_PURCHASE_INVALID");
  const priced = new Map(
    poolRules(m.rules)
      .filter((p) => p.pricing)
      .map((pool) => {
        const rule = budgetSource(m.rules, pool);
        const rolls = rule ? d.rolls.filter((v) => v.id === rule.id) : [];
        const state = {
          pool,
          amounts: new Map<string, number>(),
          paid: 0,
          attempt: 0,
          safe:
            rule?.keep === "highest"
              ? Infinity
              : budgetRange(m.rules, pool).min,
          budgets: rolls.map((_, i) =>
            budgetFor(m.rules, pool, rolls.slice(0, i + 1)),
          ),
        };
        return [pool.id, state] as const;
      }),
  );
  const seen = new Set<string>();
  const attempts = new Map<string, number>();
  let revision = 0;
  for (const entry of d.purchases ?? []) {
    const { target, from, to, delta, actionId } = entry;
    const state = priced.get(entry.pool);
    if (!state) throw Error("SAVE_PURCHASE_INVALID");
    const source = state.pool.budgetRoll?.target;
    let budget = state.pool.budget;
    if (source) {
      const attempt = entry.sourceAttempt;
      if (
        !attempt ||
        attempt > state.budgets.length ||
        attempt >= entry.revision ||
        attempt < (attempts.get(source) ?? 0) ||
        (attempt !== state.attempt && state.paid > state.safe)
      )
        throw Error("SAVE_PURCHASE_INVALID");
      budget = state.budgets[attempt - 1];
      state.attempt = attempt;
      attempts.set(source, attempt);
    } else if (entry.sourceAttempt !== undefined)
      throw Error("SAVE_PURCHASE_INVALID");
    if (
      actionId === "__proto__" ||
      seen.has(actionId) ||
      entry.revision <= revision ||
      entry.revision > d.revision ||
      !numericIds.has(target) ||
      !eligible(m, state.pool, target) ||
      from !== (state.amounts.get(target) ?? 0) ||
      from === to ||
      to > limitFor(state.pool, target, budget) ||
      delta !== costTo(state.pool, to) - costTo(state.pool, from) ||
      state.paid + delta > budget
    )
      throw Error("SAVE_PURCHASE_INVALID");
    revision = entry.revision;
    seen.add(actionId);
    state.paid += delta;
    state.amounts.set(target, to);
  }
  for (const {
    pool,
    amounts,
    paid,
    attempt,
    budgets,
    safe,
  } of priced.values()) {
    const ledger = account(m.rules, d, pool.id);
    if (
      (attempt < budgets.length && paid > safe) ||
      paid !== budgetFor(m.rules, pool, d.rolls) - balance(m.rules, d, pool) ||
      [...amounts].some(([id, n]) => (ledger[id] ?? 0) !== n)
    )
      throw Error("SAVE_PURCHASE_INVALID");
  }
}
export function verifyDraft(m: Mod, d: Draft) {
  if (!checkSave(d) || !sameLock(d.lock, m.lock)) throw Error("SAVE_INVALID");
  if (
    d.path.at(-1) !== d.node ||
    d.path[0] !== m.flows.start ||
    ["validate", "branch"].includes(current(m, d).node.type)
  )
    throw Error("FLOW_WAIT_STALE");
  const valid = (key: string, id: string) =>
    optionsFor(m, key).some((r) => r.id === id);
  for (const [key, value] of Object.entries(d.inputs)) {
    const f = m.model.fields.find((x) => x.id === key);
    if (
      f?.type === "text"
        ? value.length > f.limit
        : f?.type !== "choice" ||
          (f.maxSelections ?? 1) > 1 ||
          !valid(key, value)
    )
      throw Error("SAVE_INPUT_INVALID");
  }
  if (d.picks && !m.tables.collections) throw Error("SAVE_INPUT_INVALID");
  for (const [key, values] of Object.entries(d.picks ?? {})) {
    const field = selection(m, key);
    const max = field?.maxSelections ?? 1;
    if (
      max <= 1 ||
      !values.length ||
      values.length > max ||
      (field?.exclusive && invalidExclusive(field, d)) ||
      new Set(values).size !== values.length ||
      values.some((id) => !valid(key, id))
    )
      throw Error("SAVE_INPUT_INVALID");
  }
  const pools = poolRules(m.rules);
  const numericIds = new Set(numericRows(m).map((r) => r.id));
  if (m.rules.inactivePool && Object.keys(d.ledger).length)
    throw Error("SAVE_ALLOCATION_INVALID");
  if (
    d.allocations &&
    (!m.rules.extraPools?.length ||
      Object.keys(d.allocations).some(
        (key) => !m.rules.extraPools!.some((p) => p.id === key),
      ))
  )
    throw Error("SAVE_ALLOCATION_INVALID");
  for (const pool of pools) {
    const entries = account(m.rules, d, pool.id);
    const budget = pool.budgetRecords
      ? 10000
      : budgetFor(m.rules, pool, d.rolls);
    if (
      (pool.budgetRecords
        ? paidFrom(m.rules, d, pool) > 10000
        : balance(m.rules, d, pool) < 0) ||
      Object.entries(entries).some(
        ([key, amount]) =>
          !numericIds.has(key) ||
          !eligible(m, pool, key) ||
          amount >
            (pool.limits?.some((l) => l.when)
              ? budget
              : limitFor(pool, key, budget)),
      )
    )
      throw Error("SAVE_ALLOCATION_INVALID");
  }
  const rules = rollRules(m.rules);
  const counts = new Map<string, number>();
  for (const item of d.rolls) {
    const rule = rules.find((r) => r.id === item.id);
    const attempts = counts.get(item.id) ?? 0;
    if (
      !rule ||
      attempts > (rule.rerolls ?? 0) ||
      !m.model.fields.some((f) => f.type === "roll" && f.id === rule.target)
    )
      throw Error("SAVE_ROLL_INVALID");
    try {
      replayRoll(rule, item);
    } catch {
      throw Error("SAVE_ROLL_INVALID");
    }
    counts.set(item.id, attempts + 1);
  }
  verifyGenerations(m, d);
  verifyGrowth(m, d);
  if (d.growthDraft?.topUps) projectGrowth(m, d);
  verifyPurchases(m, d, numericIds);
  verifyDraws(
    m,
    d,
    d.draws &&
      new Set([
        ...(d.purchases ?? []).map((item) => item.revision),
        ...d.rolls.flatMap((item) =>
          item.revision === undefined ? [] : [item.revision],
        ),
      ]),
  );
  for (const field of lookupFields(m)) {
    if (d.inputs[field.id] !== lookupMatch(m, field, d.rolls)?.row.id)
      throw Error("SAVE_LOOKUP_INVALID");
  }
  if (JSON.stringify(d.snapshot) !== JSON.stringify(project(m, d)))
    throw Error("SAVE_SNAPSHOT_INVALID");
  const choices = activeChoices(m, d);
  if (
    usesLiveRules(m.rules) &&
    current(m, d).node.type === "end" &&
    problems(m, d).length
  )
    throw Error("SAVE_ALLOCATION_INVALID");
  if (
    current(m, d).node.type === "end" &&
    m.model.fields.some(
      (f) =>
        f.type === "choice" &&
        (f.exclusive || f.prerequisites || f.thresholds || f.deck) &&
        !f.groupBy &&
        fieldProblem(m, f, d, choices),
    )
  )
    throw Error("SAVE_INPUT_INVALID");
  for (const f of groupedFields(m)) {
    if (
      invalidGroupLimit(m, d, f) ||
      (current(m, d).node.type === "end" && fieldProblem(m, f, d, choices))
    )
      throw Error("SAVE_INPUT_INVALID");
  }
  if (d.subflow) {
    // Provisional choices can change an earlier branch. Only the outer
    // caller must belong to the original route. Recheck every entry state.
    verifyCallPoint(m, d, current(m, d).page);
    const prior = structuredClone(d);
    prior.revision = prior.subflow!.frames.at(-1)!.opened - 1;
    closeCall(m, prior, true);
    prior.snapshot = project(m, prior);
    verifyDraft(m, prior);
    return;
  }
  const active = d.snapshot.route?.nodes;
  if (active) {
    if (current(m, d).node.type !== "repair" && !active.includes(d.node))
      throw Error("FLOW_WAIT_STALE");
    if (
      current(m, d).node.type === "end" &&
      active.some((id, i) => {
        if (m.flows.nodes.find((n) => n.id === id)?.type !== "branch")
          return false;
        const at = d.path.lastIndexOf(id);
        return at < 0 || d.path[at + 1] !== active[i + 1];
      })
    )
      throw Error("FLOW_WAIT_STALE");
  }
}
// A jump selects a valid prefix of the current route, without replaying actions.
export function editRoute(m: Mod, draft?: Draft) {
  const path: string[] = [];
  const steps: { id: string; title: string; path: string[] }[] = [];
  let id = m.flows.start;
  while (!path.includes(id)) {
    const n = m.flows.nodes.find((n) => n.id === id);
    if (!n) break;
    path.push(id);
    if (n.type === "page" || n.type === "notice") {
      steps.push({
        id,
        title:
          n.type === "notice"
            ? n.title
            : m.pages.find((p) => p.id === n.page)!.title,
        path: path.slice(),
      });
      id = n.out.confirm;
    } else if (n.type === "validate") id = n.out.pass;
    else if (n.type === "branch") {
      const route = draft?.snapshot.route?.nodes;
      id = route ? route[route.indexOf(n.id) + 1] : n.out.yes;
    } else break;
  }
  return steps;
}
// Preview and commit use the same projection. The player can try a
// change that temporarily invalidates a final check without replacing
// the original roll, purchase ledger, choices or recorded route.
function projectGrowth(m: Mod, source: Draft) {
  const draft = structuredClone(source);
  applyGrowth(m, draft);
  draft.revision++;
  draft.snapshot = project(m, draft);
  replayTopUps(m, source, draft, project);
  return draft;
}
export function previewGrowth(m: Mod, source: Draft) {
  const draft = projectGrowth(m, source);
  const issues = problems(m, draft);
  if (
    JSON.stringify(draft.snapshot.route?.nodes) !==
    JSON.stringify(source.snapshot.route?.nodes)
  )
    issues.unshift("这次提升会切换车卡路线，请调整分配后再保存。");
  if (!issues.length) verifyDraft(m, draft);
  return { draft, issues };
}
export function dispatch(
  m: Mod,
  old: Draft,
  req: Request,
  roll: Roller,
  editing = false,
  traversed?: FlowHop[],
) {
  if (!checkRequest(req)) throw Error("ACTION_INVALID");
  if (!sameLock(m.lock, old.lock)) throw Error("MOD_LOCK");
  if (
    req.draftId !== old.draftId ||
    !req.actionId ||
    req.actionId === "__proto__"
  )
    throw Error("ACTION_ID");
  const signature = JSON.stringify([
    req.action,
    Object.entries(req.payload).sort(([a], [b]) => a.localeCompare(b)),
  ]);
  if (Object.hasOwn(old.receipts, req.actionId)) {
    const cached = old.receipts[req.actionId];
    if (cached.signature !== signature) throw Error("ACTION_CONFLICT");
    return { draft: old, result: cached.result };
  }
  if (old.purchases?.some((entry) => entry.actionId === req.actionId))
    throw Error("ACTION_CONFLICT");
  if (req.expectedRevision !== old.revision) throw Error("SAVE_REV_CONFLICT");
  if (old.growthDraft || req.action.startsWith("growth.")) {
    if (!editing || !old.growthDraft || current(m, old).node.type !== "end")
      throw Error("请先从正式角色开始成长。");
    let draft: Draft;
    if (req.action === "growth.commit") {
      const next = previewGrowth(m, old);
      if (next.issues.length) throw Error(next.issues.join("，"));
      draft = next.draft;
    } else if (
      req.action === "growth.allocate" ||
      req.action === "growth.reset"
    ) {
      draft = structuredClone(old);
      if (req.action === "growth.allocate") planTopUp(m, draft, req);
      else delete draft.growthDraft!.topUps;
      draft.revision++;
      if (draft.growthDraft!.topUps) projectGrowth(m, draft);
    } else if (
      req.action === "growth.check" ||
      req.action === "growth.decline"
    ) {
      draft = structuredClone(old);
      stageCheck(m, draft, req, roll);
      draft.revision++;
    } else if (req.action === "growth.session" || req.action === "growth.set") {
      draft = structuredClone(old);
      stageGrowth(m, draft, req);
      draft.revision++;
    } else throw Error("成长期间只能调整本次提升。");
    const result = { revision: draft.revision, node: draft.node };
    draft.receipts[req.actionId] = { signature, result };
    return { draft, result };
  }
  const d = structuredClone(old),
    { page } = current(m, d);
  const hops =
    traversed && req.action === "exit" ? ([] as FlowHop[]) : undefined;
  const shared = hasSharedLedger(m.rules);
  const recordRoll = (rule: Mod["rules"]["roll"]) => {
    const record = drawRoll(rule, roll);
    if (shared) record.revision = d.revision + 1;
    d.rolls.push(record);
  };
  const call = currentCall(m, d);
  let before = old.snapshot.route?.nodes;
  if (
    call &&
    ![
      "subflow.open",
      "subflow.jump",
      "subflow.move",
      "input.set",
      "choice.set",
      "choice.clear",
      "choice.generate",
      "allocation.set",
      "allocation.release",
    ].includes(req.action)
  )
    throw Error("请先确认或取消当前子流程");
  const grouped = page?.subflows && pageCalls(m, page);
  const allows = (type: string, key: string) =>
    call
      ? call.step.type === type &&
        call.step.bind === key &&
        (!d.snapshot.route ||
          (type === "pool"
            ? d.snapshot.route.pools
            : d.snapshot.route.fields
          ).includes(key))
      : !grouped?.has(controlKey({ type, bind: key })) &&
        page?.components.some(
          (c) => c.type !== "summary" && c.type === type && c.bind === key,
        );
  function recordSelection(field: string) {
    if (!usesLiveRules(m.rules) || !fundingDependencies(m).fields.has(field))
      return;
    (d.choiceChanges ??= []).push({
      revision: d.revision + 1,
      field,
      rows: [...selectedIds(d, field)],
    });
  }
  switch (req.action) {
    case "subflow.open":
      openCall(m, d, page, req.payload.target);
      break;
    case "subflow.jump": {
      const { flow, from, to } = req.payload;
      if (
        !call?.flow.free ||
        call.flow.id !== flow ||
        call.frame.index !== from ||
        from === to ||
        !call.flow.steps[to]
      )
        throw Error("当前子流程不能跳到这个步骤");
      call.frame.index = to;
      break;
    }
    case "subflow.move": {
      const c = expectMove(call, req);
      const { port } = req.payload;
      const last = c.frame.index === c.flow.steps.length - 1;
      if (port === "back") {
        if (!c.frame.index) throw Error("已在子流程第一步");
        c.frame.index--;
      } else if (port === "next") {
        if (last) throw Error("已在子流程最后一步");
        if (!c.flow.free) requireCall(m, d, c.step);
        c.frame.index++;
      } else {
        if (port === "confirm") {
          if (!last) throw Error("请先完成其余步骤");
          requireCall(m, d, c.flow);
          if (d.subflow!.frames.length === 1 && before) {
            const entry = structuredClone(old);
            closeCall(m, entry, true);
            before = project(m, entry).route?.nodes;
          }
        } else before = undefined;
        closeCall(m, d, port === "cancel");
      }
      break;
    }
    case "check.return": {
      const id = req.payload.target;
      if (!checkReview(m, d)?.steps.some((step) => step.id === id))
        throw Error("只能在校验未通过时返回已访问的页面");
      d.path = d.path.slice(0, d.path.lastIndexOf(id) + 1);
      d.node = id;
      break;
    }
    case "edit.jump": {
      if (!editing || current(m, old).node.type === "end")
        throw Error("仅编辑已完成角色时可以跳转");
      const step = editRoute(m, d).find((s) => s.id === req.payload.target);
      if (!step) throw Error("该步骤不在当前流程中");
      d.path = step.path;
      d.node = step.id;
      break;
    }
    case "input.set": {
      const { target, value } = req.payload;
      const f = m.model.fields.find((v) => v.id === target);
      if (
        !allows("input", target) ||
        f?.type !== "text" ||
        typeof value !== "string" ||
        value.length > f.limit
      )
        throw Error("FIELD_INVALID");
      d.inputs[target] = value;
      break;
    }
    case "choice.generate": {
      const { target, onward } = req.payload;
      if (!allows("choice", target) || (onward && !call))
        throw Error("CHOICE_INVALID");
      let f = selection(m, target);
      if (!f?.generator) throw Error("此处未设置随机填写，请手动选择");
      // One atomic action may fill consecutive steps in this call only.
      // Each accepted selection owns a distinct revision for live budgets.
      for (;;) {
        if (!generateChoice(m, d, f, roll)) break;
        recordSelection(f.id);
        if (!onward || !call || call.frame.index === call.flow.steps.length - 1)
          break;
        d.snapshot = project(m, d);
        const step = call.flow.steps[call.frame.index];
        if (callReview(m, d, step).required.length) break;
        const next = call.flow.steps[++call.frame.index];
        if (
          next.type !== "choice" ||
          selectedIds(d, next.bind).length ||
          (d.snapshot.route && !d.snapshot.route.fields.includes(next.bind))
        )
          break;
        const following = selection(m, next.bind);
        if (!following?.generator) break;
        f = following;
        d.revision++;
      }
      break;
    }
    case "choice.clear": {
      const { target, pausedOnly } = req.payload;
      const field = selection(m, target);
      if (!allows("choice", target) || !field || field.lookup || field.deck)
        throw Error("CHOICE_INVALID");
      if (pausedOnly) {
        const status = choiceStatus(m, d, field);
        if (!status?.paused.length) throw Error("没有可移除的暂停项");
        if (status.active.size) {
          (d.picks ??= {})[target] = [...status.active];
          break;
        }
      }
      delete d.inputs[target];
      if (d.picks) delete d.picks[target];
      break;
    }
    case "choice.set": {
      const { target, value } = req.payload;
      const f = selection(m, target);
      if (
        !allows("choice", target) ||
        !f ||
        f.lookup ||
        f.deck ||
        !optionsFor(m, target).some((row) => row.id === value)
      )
        throw Error("CHOICE_INVALID");
      if (
        (f.groupBy || f.exclusive || f.prerequisites || f.thresholds) &&
        (!selectedIds(d, target).includes(value) ||
          ((f.maxSelections ?? 1) === 1 && (f.prerequisites || f.thresholds)))
      ) {
        const group = choiceStatus(m, d, f);
        const reason =
          group?.blocked.get(value) ||
          exclusiveStatus(m, d, f, group)?.reason(value) ||
          group?.reason(value);
        if (reason) throw Error(reason);
      }
      const max = f.maxSelections ?? 1;
      if (max === 1) d.inputs[target] = value;
      else {
        const ids = selectedIds(d, target);
        const next = ids.includes(value)
          ? ids.filter((id) => id !== value)
          : [...ids, value];
        if (next.length > max) throw Error("CHOICE_LIMIT");
        if (next.length) (d.picks ??= {})[target] = next;
        else if (d.picks) delete d.picks[target];
      }
      break;
    }
    case "deck.draw":
    case "deck.swap":
    case "deck.redraw": {
      const { target } = req.payload;
      if (!allows("choice", target)) throw Error("CHOICE_INVALID");
      drawHand(m, d, req, roll, editing);
      break;
    }
    case "roll.page": {
      const plan = pageRolls(m, page, d.rolls);
      const pending =
        req.payload.table === undefined
          ? plan.pending
          : plan.tables.find((t) => t.id === req.payload.table)?.pending;
      if (!pending?.length) throw Error("ROLL_LOCKED");
      for (const rule of pending) recordRoll(rule);
      break;
    }
    case "roll":
    case "reroll": {
      const target = req.payload.target;
      const r = rollRules(m.rules).find((v) => v.target === target);
      if (!r || !allows("roll", target)) throw Error("ROLL_LOCKED");
      const count = d.rolls.filter((v) => v.id === r.id).length;
      if (
        req.action === "roll"
          ? count > 0
          : editing || !count || count > (r.rerolls ?? 0)
      )
        throw Error("ROLL_LOCKED");
      if (req.action === "reroll") {
        const problem = rerollProblem(m.rules, d, r);
        if (problem) throw Error(problem);
      }
      recordRoll(r);
      break;
    }
    case "allocation.release": {
      const { pool } = req.payload;
      const rule = poolRules(m.rules).find((p) => p.id === pool);
      if (
        !rule ||
        !allows("pool", pool) ||
        !d.snapshot.suspended?.includes(pool)
      )
        throw Error("只能在分配页面退回已暂停的点数池");
      for (const row of quoteRelease(m, d, rule)) {
        (d.purchases ??= []).push({
          ...row,
          actionId: req.actionId,
          revision: d.revision + 1,
        });
        setRanks(m.rules, d, pool, row.target, 0);
      }
      break;
    }
    case "allocation.set": {
      const { pool, target, amount } = req.payload;
      const rule = poolRules(m.rules).find((p) => p.id === pool);
      if (
        !rule ||
        !allows("pool", pool) ||
        !numericRows(m).some((s) => s.id === target) ||
        !eligible(m, rule, target) ||
        !Number.isSafeInteger(amount) ||
        amount < 0
      )
        throw Error("ALLOCATION_INVALID");
      const quote = quotePurchase(m, d, rule, target, amount);
      if ((shared || rule.pricing) && quote.from !== amount) {
        const source = !shared && budgetSource(m.rules, rule);
        const sourceAttempt =
          source && d.rolls.filter((r) => r.id === source.id).length;
        (d.purchases ??= []).push({
          actionId: req.actionId,
          revision: d.revision + 1,
          pool,
          target,
          to: amount,
          ...quote,
          ...(sourceAttempt ? { sourceAttempt } : {}),
        });
      }
      setRanks(m.rules, d, pool, target, amount);
      break;
    }
    case "exit":
      move(m, d, req.payload.port, hops);
      break;
    default:
      throw Error("ACTION_UNKNOWN");
  }
  if (
    req.action === "roll" ||
    req.action === "roll.page" ||
    req.action === "reroll"
  )
    applyLookups(m, d);
  if (req.action === "choice.set" || req.action === "choice.clear") {
    const field = req.payload.target;
    clearGenerated(d, field);
    recordSelection(field);
  }
  d.snapshot = project(m, d);
  const after = d.snapshot.route?.nodes;
  if (!d.subflow && after && before) {
    const diverged = after.findIndex((id, i) => id !== before[i]);
    // A reused control later in the flow can also change an earlier decision.
    // Re-enter at the last common page so the new arm cannot be skipped.
    if (diverged >= 0 && before.indexOf(old.node) >= diverged) {
      const entry = editRoute(m, d)
        .filter((s) => s.path.length <= diverged)
        .at(-1);
      if (!entry) throw Error("分支找不到入口页面");
      d.path = entry.path;
      d.node = entry.id;
    }
  }
  if (
    (d.snapshot.remaining < 0 && !m.rules.pool.budgetRecords) ||
    d.snapshot.pools?.some(
      (p) =>
        p.remaining < 0 &&
        !poolRules(m.rules).find((v) => v.id === p.id)?.budgetRecords,
    )
  )
    throw Error("POOL_INSUFFICIENT");
  const result = { revision: ++d.revision, node: d.node };
  d.receipts[req.actionId] = { signature, result };
  if (hops) traversed?.push(...hops);
  return { draft: d, result };
}
