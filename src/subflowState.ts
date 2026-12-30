import {
  maxCallDepth,
  type CallFrame,
  type Mod,
  type Page,
  type Subflow,
  type SubflowStep,
} from "./contracts";
import type { Draft } from "./engine";
import { expandSubflow, subflowById } from "./subflows";

export type CallPort = "back" | "next" | "confirm" | "cancel";
export type CallAction =
  | { action: "subflow.open"; payload: { target: string } }
  | {
      action: "subflow.jump";
      payload: { flow: string; from: number; to: number };
    }
  | {
      action: "subflow.move";
      payload: { flow: string; index: number; port: CallPort } & SubflowStep;
    };

function invalid(): never {
  throw Error("子流程停点已失效，请检查草稿和规则版本");
}

export function currentCall(m: Mod, d: Draft) {
  const frame = d.subflow?.frames.at(-1);
  if (!frame) return;
  const flow = subflowById(m, frame.flow);
  const step = flow?.steps[frame.index];
  if (!flow || !step) invalid();
  return { flow, frame, step };
}
export type CurrentCall = NonNullable<ReturnType<typeof currentCall>>;
export function callMove(c: CurrentCall, port: CallPort): CallAction {
  return {
    action: "subflow.move",
    payload: {
      flow: c.flow.id,
      index: c.frame.index,
      port,
      type: c.step.type,
      bind: c.step.bind,
    },
  };
}
export function expectMove(
  c: CurrentCall | undefined,
  a: Extract<CallAction, { action: "subflow.move" }>,
) {
  const { flow, index, type, bind } = a.payload;
  if (
    !c ||
    c.flow.id !== flow ||
    c.frame.index !== index ||
    c.step.type !== type ||
    c.step.bind !== bind
  )
    throw Error("子流程步骤已改变，请核对调用位置");
  return c;
}

function scope(m: Mod, f: Subflow) {
  const fields = new Set<string>(),
    pools = new Set<string>();
  const { controls, problem } = expandSubflow(m, f);
  if (problem) invalid();
  for (const c of controls) (c.type === "pool" ? pools : fields).add(c.bind);
  return { fields, pools };
}
function take<T>(source: Record<string, T>, allowed: Set<string>) {
  return structuredClone(
    Object.fromEntries(
      Object.entries(source).filter(([id]) => allowed.has(id)),
    ),
  );
}

// Capture writable controls and the paths of their editable suggestions.
// Restricted rolls, card draws and unrelated inputs never enter a checkpoint.
export function openCall(
  m: Mod,
  d: Draft,
  page: Page | undefined,
  target: string,
) {
  const parent = currentCall(m, d);
  const flow = subflowById(m, target);
  if (
    !flow ||
    !page ||
    (parent
      ? parent.step.type !== "call" || parent.step.bind !== target
      : !page.subflows?.includes(target))
  )
    throw Error("当前页面不能打开这个子流程");
  if ((d.subflow?.frames.length ?? 0) >= maxCallDepth) invalid();
  const { fields, pools } = scope(m, flow);
  const priorGenerated = d.generated?.filter((g) => fields.has(g.field));
  const frame: CallFrame = {
    ...(priorGenerated?.length ? { generated: priorGenerated } : {}),
    flow: target,
    index: 0,
    opened: d.revision + 1,
    inputs: take(d.inputs, fields),
    ...(d.picks ? { picks: take(d.picks, fields) } : {}),
    ...(pools.has(m.rules.pool.id) ? { ledger: { ...d.ledger } } : {}),
    ...(d.allocations ? { allocations: take(d.allocations, pools) } : {}),
  };
  (d.subflow ??= { caller: d.node, frames: [] }).frames.push(frame);
}

function restore<T>(
  data: Record<string, T>,
  saved: Record<string, T>,
  keys: Set<string>,
) {
  for (const key of keys) {
    if (Object.hasOwn(saved, key)) data[key] = saved[key];
    else delete data[key];
  }
}

// Confirm keeps the provisional values and their original purchase revisions.
// Cancel restores the entry values and drops just the provisional history.
// Receipts survive both outcomes so a delayed retry cannot reapply an edit.
export function closeCall(m: Mod, d: Draft, cancel: boolean) {
  const c = currentCall(m, d);
  if (!c || !d.subflow) invalid();
  if (cancel) {
    const { fields, pools } = scope(m, c.flow),
      f = c.frame;
    restore(d.inputs, f.inputs, fields);
    if (d.generated || f.generated) {
      const rows = [
        ...(d.generated ?? []).filter((g) => !fields.has(g.field)),
        ...(f.generated ?? []),
      ].sort((a, b) => a.revision - b.revision);
      if (rows.length) d.generated = rows;
      else delete d.generated;
    }
    if (f.picks) restore((d.picks ??= {}), f.picks, fields);
    else if (d.picks) {
      restore(d.picks, {}, fields);
      if (!Object.keys(d.picks).length) delete d.picks;
    }
    if (f.ledger) d.ledger = f.ledger;
    if (f.allocations) restore((d.allocations ??= {}), f.allocations, pools);
    else if (d.allocations) {
      restore(d.allocations, {}, pools);
      if (!Object.keys(d.allocations).length) delete d.allocations;
    }
    if (d.purchases) {
      d.purchases = d.purchases.filter((p) => p.revision < f.opened);
      if (!d.purchases.length) delete d.purchases;
    }
    if (d.choiceChanges) {
      d.choiceChanges = d.choiceChanges.filter((p) => p.revision < f.opened);
      if (!d.choiceChanges.length) delete d.choiceChanges;
    }
  }
  d.subflow.frames.pop();
  if (!d.subflow.frames.length) delete d.subflow;
}

// Validate the stack top against the caller before reconstructing its parent.
// The engine also verifies every restored parent as a normal draft, including
// the exact purchase quotes, data rows, rule lock and route.
export function verifyCallPoint(m: Mod, d: Draft, page: Page | undefined) {
  const s = d.subflow,
    c = currentCall(m, d);
  if (!s || !c || !page || s.caller !== d.node || c.frame.opened > d.revision)
    invalid();
  const parent = s.frames.at(-2);
  if (parent) {
    const step = subflowById(m, parent.flow)?.steps[parent.index];
    if (
      step?.type !== "call" ||
      step.bind !== c.flow.id ||
      parent.opened >= c.frame.opened
    )
      invalid();
  } else if (!page.subflows?.includes(c.flow.id)) invalid();
  const { pools, fields } = scope(m, c.flow),
    f = c.frame;
  if (
    f.generated?.some((g) => !fields.has(g.field) || g.revision >= f.opened) ||
    d.generated?.some(
      (g) =>
        g.revision >= f.opened &&
        (g.revision === f.opened || !fields.has(g.field)),
    ) ||
    Object.keys(f.inputs).some((k) => !fields.has(k)) ||
    Object.keys(f.picks ?? {}).some((k) => !fields.has(k)) ||
    !!f.ledger !== pools.has(m.rules.pool.id) ||
    Object.keys(f.allocations ?? {}).some(
      (k) => !pools.has(k) || k === m.rules.pool.id,
    ) ||
    d.rolls.some((r) => (r.revision ?? 0) >= f.opened) ||
    d.draws?.some((r) => r.revision >= f.opened) ||
    d.purchases?.some(
      (r) =>
        r.revision >= f.opened &&
        (r.revision === f.opened || !pools.has(r.pool)),
    ) ||
    d.choiceChanges?.some(
      (r) =>
        r.revision >= f.opened &&
        (r.revision === f.opened || !fields.has(r.field)),
    )
  )
    invalid();
}
