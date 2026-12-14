import type { Mod, Lock } from "./contracts";
import { compileModifier } from "./formula";
import { checkRequest, checkSave } from "./contracts";
import type { Roller } from "./dice";
import {
  account,
  balance,
  choiceGroup,
  drawRoll,
  effectiveRoll,
  eligible,
  limitFor,
  poolRules,
  replayRoll,
  rollRules,
  type Accounts,
  type RollRecord,
} from "./mechanics";
export type Action =
  | {
      action: "input.set" | "choice.set";
      payload: { target: string; value: string };
    }
  | { action: "roll" | "reroll"; payload: { target: string } }
  | { action: "roll.page"; payload: Record<string, never> }
  | { action: "edit.jump"; payload: { target: string } }
  | {
      action: "allocation.set";
      payload: { pool: string; target: string; amount: number };
    }
  | { action: "exit"; payload: { port: string } };
export type Request = Action & {
  draftId: string;
  actionId: string;
  expectedRevision: number;
};
type Receipt = { revision: number; node: string };
export type Draft = Accounts & {
  draftId: string;
  revision: number;
  lock: Lock;
  node: string;
  path: string[];
  inputs: Record<string, string>;
  rolls: RollRecord[];
  receipts: Record<string, { signature: string; result: Receipt }>;
  snapshot: ReturnType<typeof project>;
};
export function project(
  m: Mod,
  d: Pick<Draft, "inputs" | "ledger" | "allocations" | "rolls">,
) {
  const rules = m.rules,
    rolls = rollRules(rules),
    pools = poolRules(rules);
  const values: Record<string, string | number> = { ...d.inputs };
  const results = new Map<string, number>();
  for (const rule of rolls) {
    const chosen = effectiveRoll(rule, d.rolls);
    if (chosen) {
      values[rule.target] = chosen.total;
      results.set(rule.target, chosen.total);
    }
  }
  const selected = new Set(
    m.tables.choices
      .filter((c) => d.inputs[c.group ?? rules.choice] === c.id)
      .map((c) => c.id),
  );
  const balances = pools.map((p) => ({
    id: p.id,
    label: p.label,
    remaining: balance(rules, d, p),
  }));
  const remaining = balances[0].remaining;
  const skills = m.tables.skills.map((s) => {
    const spent = pools.reduce(
      (sum, p) => sum + (account(rules, d, p.id)[s.id] ?? 0),
      0,
    );
    const sources = rules.effects.filter(
      (e) => e.target === s.id && selected.has(e.source),
    );
    const bonus = sources.reduce((n, e) => n + e.add, 0);
    for (const rule of rolls) {
      const rolled = results.get(rule.target);
      if (rule.skill === s.id && typeof rolled === "number")
        sources.push({ source: rule.id, target: s.id, add: rolled });
    }
    // Each modifier reads its selected pool and roll independently of all other modifiers.
    for (const rule of rules.modifiers ?? []) {
      if (rule.target !== s.id) continue;
      const poolId = rule.pool ?? rules.pool.id;
      const context = {
        base: s.base,
        bonus,
        spent: account(rules, d, poolId)[s.id] ?? 0,
        remaining: balances.find((p) => p.id === poolId)!.remaining,
        roll: results.get(rule.rollTarget ?? rules.roll.target) ?? 0,
      };
      const add = compileModifier(rule)(
        context,
        rule.identity && selected.has(rule.identity)
          ? rule.identity
          : undefined,
      );
      if (add !== undefined)
        sources.push({ source: rule.id, target: s.id, add });
    }
    const total = s.base + spent + sources.reduce((n, e) => n + e.add, 0);
    values[s.id] = total;
    return { ...s, spent, sources, total };
  });
  return {
    values,
    skills,
    remaining,
    ...(balances.length > 1 ? { pools: balances } : {}),
    fields: m.model.fields.map((f) => ({
      label: f.label,
      value:
        f.type === "choice"
          ? m.tables.choices.find((c) => c.id === d.inputs[f.id])?.name
          : values[f.id],
    })),
  };
}
export function create(m: Mod, draftId: string): Draft {
  const base = { inputs: {}, ledger: {}, rolls: [] };
  return {
    ...base,
    draftId,
    revision: 0,
    lock: { ...m.lock },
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
export function problems(m: Mod, d: Draft) {
  const errors: string[] = [];
  for (const f of m.model.fields) {
    if (f.required && !String(d.snapshot.values[f.id] ?? "").trim())
      errors.push("请完成「" + f.label + "」");
  }
  for (const pool of poolRules(m.rules)) {
    const left = balance(m.rules, d, pool);
    if (pool.spendAll && left !== 0)
      errors.push("请分配剩余的 " + left + " 点" + pool.label);
  }
  return errors;
}
function move(m: Mod, d: Draft, port: string) {
  const { node, page } = current(m, d);
  if (node.type !== "page" && node.type !== "notice" && node.type !== "repair")
    throw Error("FLOW_EXIT");
  if (!Object.hasOwn(node.out, port)) throw Error("FLOW_EXIT");
  if (page && port === "confirm") {
    for (const c of page.components) {
      if (c.type === "summary" || c.type === "pool") continue;
      const f = m.model.fields.find((v) => v.id === c.bind)!;
      if (f.required && !String(d.snapshot.values[f.id] ?? "").trim())
        throw Error("请完成「" + f.label + "」");
    }
  }
  const issues = problems(m, d);
  let next = (node.out as Record<string, string>)[port];
  for (let step = 0; step <= m.flows.nodes.length; step++) {
    d.node = next;
    d.path.push(next);
    const n = current(m, d).node;
    if (n.type === "end" && issues.length) throw Error(issues.join("，"));
    if (n.type !== "validate") return;
    next = issues.length ? n.out.fail : n.out.pass;
  }
  throw Error("EVENT_LIMIT");
}
export function verifyDraft(m: Mod, d: Draft) {
  if (
    !checkSave(d) ||
    d.lock.digest !== m.lock.digest ||
    d.lock.id !== m.lock.id ||
    d.lock.version !== m.lock.version
  )
    throw Error("SAVE_INVALID");
  if (
    d.path.at(-1) !== d.node ||
    d.path[0] !== m.flows.start ||
    current(m, d).node.type === "validate"
  )
    throw Error("FLOW_WAIT_STALE");
  const pools = poolRules(m.rules);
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
    if (
      balance(m.rules, d, pool) < 0 ||
      Object.entries(entries).some(
        ([key, amount]) =>
          !m.tables.skills.some((s) => s.id === key) ||
          !eligible(pool, key) ||
          amount > limitFor(pool, key),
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
  if (JSON.stringify(d.snapshot) !== JSON.stringify(project(m, d)))
    throw Error("SAVE_SNAPSHOT_INVALID");
}
// A jump selects a valid prefix of the current route, without replaying actions.
export function editRoute(m: Mod) {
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
    else break;
  }
  return steps;
}
export function dispatch(
  m: Mod,
  old: Draft,
  req: Request,
  roll: Roller,
  editing = false,
) {
  if (!checkRequest(req)) throw Error("ACTION_INVALID");
  if (
    m.lock.digest !== old.lock.digest ||
    m.lock.id !== old.lock.id ||
    m.lock.version !== old.lock.version
  )
    throw Error("MOD_LOCK");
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
  if (req.expectedRevision !== old.revision) throw Error("SAVE_REV_CONFLICT");
  const d = structuredClone(old),
    { page } = current(m, d);
  const allows = (type: string, key: string) =>
    page?.components.some(
      (c) => c.type !== "summary" && c.type === type && c.bind === key,
    );
  switch (req.action) {
    case "edit.jump": {
      if (!editing || current(m, old).node.type === "end")
        throw Error("仅编辑已完成角色时可以跳转");
      const step = editRoute(m).find((s) => s.id === req.payload.target);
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
    case "choice.set": {
      const { target, value } = req.payload;
      if (
        !allows("choice", target) ||
        !m.tables.choices.some((v) => v.id === value) ||
        choiceGroup(m, value) !== target
      )
        throw Error("CHOICE_INVALID");
      d.inputs[target] = value;
      break;
    }
    case "roll.page": {
      const pending = rollRules(m.rules).filter(
        (r) => allows("roll", r.target) && !d.rolls.some((v) => v.id === r.id),
      );
      if (!pending.length) throw Error("ROLL_LOCKED");
      for (const rule of pending) d.rolls.push(drawRoll(rule, roll));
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
      d.rolls.push(drawRoll(r, roll));
      break;
    }
    case "allocation.set": {
      const { pool, target, amount } = req.payload;
      const rule = poolRules(m.rules).find((p) => p.id === pool);
      if (
        !rule ||
        !allows("pool", pool) ||
        !m.tables.skills.some((s) => s.id === target) ||
        !eligible(rule, target) ||
        !Number.isSafeInteger(amount) ||
        amount < 0
      )
        throw Error("ALLOCATION_INVALID");
      const ledger =
        pool === m.rules.pool.id
          ? d.ledger
          : ((d.allocations ??= {})[pool] ??= {});
      if (amount > (ledger[target] ?? 0) + balance(m.rules, d, rule))
        throw Error("POOL_INSUFFICIENT");
      if (amount > limitFor(rule, target)) throw Error("ALLOCATION_LIMIT");
      ledger[target] = amount;
      break;
    }
    case "exit":
      move(m, d, req.payload.port);
      break;
    default:
      throw Error("ACTION_UNKNOWN");
  }
  d.snapshot = project(m, d);
  if (d.snapshot.remaining < 0) throw Error("POOL_INSUFFICIENT");
  const result = { revision: ++d.revision, node: d.node };
  d.receipts[req.actionId] = { signature, result };
  return { draft: d, result };
}
