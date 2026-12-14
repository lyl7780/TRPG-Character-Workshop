import type { Mod, Lock } from "./contracts";
import { compileModifier } from "./formula";
import { checkRequest, checkSave } from "./contracts";
import { evaluateDice, type Roller } from "./dice";
export type Action =
  | {
      action: "input.set" | "choice.set";
      payload: { target: string; value: string };
    }
  | { action: "roll"; payload: { target: string } }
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
export type Draft = {
  draftId: string;
  revision: number;
  lock: Lock;
  node: string;
  path: string[];
  inputs: Record<string, string>;
  ledger: Record<string, number>;
  rolls: { id: string; faces: number[]; total: number }[];
  receipts: Record<string, { signature: string; result: Receipt }>;
  snapshot: ReturnType<typeof project>;
};
export function project(m: Mod, d: Pick<Draft, "inputs" | "ledger" | "rolls">) {
  const { pool, choice, effects, roll } = m.rules;
  const values: Record<string, string | number> = { ...d.inputs };
  if (d.rolls.length) values[roll.target] = d.rolls[0].total;
  const remaining =
    pool.budget -
    m.tables.skills.reduce((sum, s) => sum + (d.ledger[s.id] ?? 0), 0);
  const skills = m.tables.skills.map((s) => {
    const spent = d.ledger[s.id] ?? 0;
    const sources = effects.filter(
      (e) => e.target === s.id && e.source === d.inputs[choice],
    );
    // Every modifier reads the same initial state, regardless of authoring order.
    const context = {
      base: s.base,
      spent,
      remaining,
      roll: d.rolls[0]?.total ?? 0,
      bonus: sources.reduce((n, e) => n + e.add, 0),
    };
    for (const rule of m.rules.modifiers ?? []) {
      if (rule.target !== s.id) continue;
      const add = compileModifier(rule)(context, d.inputs[choice]);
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
  if (m.rules.validation.spendAll && d.snapshot.remaining !== 0)
    errors.push(
      "请分配剩余的 " + d.snapshot.remaining + " 点" + m.rules.pool.label,
    );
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
  if (JSON.stringify(d.snapshot) !== JSON.stringify(project(m, d)))
    throw Error("SAVE_SNAPSHOT_INVALID");
  const [count, sides] = m.rules.roll.expression.split("d").map(Number);
  for (const roll of d.rolls)
    if (
      roll.id !== m.rules.roll.id ||
      roll.faces.length !== count ||
      roll.faces.some((v) => v > sides) ||
      roll.total !== roll.faces.reduce((a, b) => a + b, 0)
    )
      throw Error("SAVE_ROLL_INVALID");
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
        !m.tables.choices.some((v) => v.id === value)
      )
        throw Error("CHOICE_INVALID");
      d.inputs[target] = value;
      break;
    }
    case "roll": {
      const r = m.rules.roll;
      if (!allows("roll", req.payload.target) || d.rolls.length)
        throw Error("ROLL_LOCKED");
      const faces = evaluateDice(r.expression, roll).groups[0].dice.map(
        (x) => x.face,
      );
      d.rolls.push({
        id: r.id,
        faces,
        total: faces.reduce((a, b) => a + b, 0),
      });
      break;
    }
    case "allocation.set": {
      const { pool, target, amount } = req.payload;
      if (
        !allows("pool", pool) ||
        !m.tables.skills.some((s) => s.id === target) ||
        !Number.isSafeInteger(amount) ||
        amount < 0
      )
        throw Error("ALLOCATION_INVALID");
      d.ledger[target] = amount;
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
