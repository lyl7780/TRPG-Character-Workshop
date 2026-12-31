import type { Mod } from "../contracts";
import { current, dispatch, type Draft, type Action } from "../engine";
import { currentCall, callMove } from "../subflowState";
import { controlKey, pageCalls } from "../subflows";
import {
  selection,
  selectedIds,
  optionsFor,
  numericRows,
  numericLabel,
} from "../data";
import { poolRules, rollRules } from "../mechanics";

export type Probe =
  | { kind: "advance" }
  | { kind: "choice"; target: string; row: string; table?: string }
  | {
      kind: "rank";
      target: string;
      row: string;
      amount: number;
      table?: string;
    }
  | { kind: "reroll"; target: string }
  | { kind: "redraw"; target: string; table: string }
  | { kind: "swap"; target: string; table: string; row: string };

export type BlockCheck = {
  action: "trial.block";
  payload: { probe: Probe; reason: string };
};
export const isCheck = (a: Action | BlockCheck): a is BlockCheck =>
  a.action === "trial.block";
type Option = { id: string; label: string; table?: string };
export type ProbeGroup = {
  label: string;
  kind: Probe["kind"];
  target: string;
  table?: string;
  options?: Option[];
};
export type Inspection = {
  state: "missing" | "allowed" | "blocked";
  message: string;
  reason?: string;
};

function allocationOptions(
  m: Mod,
  pool: ReturnType<typeof poolRules>[number],
): Option[] {
  const tables =
    m.tables.collections?.filter((t) => t.kind === "numbers") ?? [];
  const eligible = pool.targets && new Set(pool.targets.map((t) => t.skill));
  const source = new Map(
    tables.flatMap((t) => t.rows.map((r) => [r.id, t] as const)),
  );
  return numericRows(m, pool.table, "allocation")
    .filter((r) => !eligible || eligible.has(r.id))
    .map((r) => {
      const table = source.get(r.id);
      return {
        id: r.id,
        label: (table && tables.length > 1 ? table.name + " · " : "") + r.name,
        ...optional(table?.id),
      };
    });
}
function optional(table?: string) {
  return table ? { table } : {};
}

// Build candidates for one visible control at a time. Stable references are
// rechecked on replay before asking the engine to try anything.
export function probeGroups(m: Mod, d: Draft): ProbeGroup[] {
  const { page, node } = current(m, d);
  const call = currentCall(m, d);
  const owners = pageCalls(m, page);
  const groups: ProbeGroup[] = [];
  const include = (group: ProbeGroup) => {
    if (!groups.some((g) => g.kind === group.kind && g.target === group.target))
      groups.push(group);
  };
  if (
    call ||
    ((node.type === "page" || node.type === "notice") && node.out.confirm)
  ) {
    const last = call && call.frame.index === call.flow.steps.length - 1;
    include({
      label: last ? "确认并返回" : call ? "进入下一步" : "确认当前页面",
      kind: "advance",
      target: "",
    });
  }
  for (const item of call ? [call.step] : (page?.components ?? [])) {
    if (
      item.type === "summary" ||
      item.type === "call" ||
      item.type === "input" ||
      (!call && owners.has(controlKey(item)))
    )
      continue;
    const target = item.bind;
    const route = d.snapshot.route;
    if (
      route &&
      !(item.type === "pool" ? route.pools : route.fields).includes(target)
    )
      continue;
    if (item.type === "pool") {
      const pool = poolRules(m.rules).find((p) => p.id === target);
      if (!pool || pool.targets?.length === 0) continue;
      // Rows originate from numeric tables, including when a pool spans several.
      include({
        label: "调整投入 · " + pool.label,
        kind: "rank",
        target,
        get options() {
          return allocationOptions(m, pool);
        },
      });
      continue;
    }
    if (item.type === "roll") {
      const r = rollRules(m.rules).find((v) => v.target === target);
      if (r && d.rolls.some((v) => v.id === r.id))
        include({
          label:
            "重掷 · " +
            (m.model.fields.find((f) => f.id === target)?.label ?? target),
          kind: "reroll",
          target,
        });
      continue;
    }
    const f = selection(m, target);
    if (!f || f.lookup) continue;
    const selected = new Set(selectedIds(d, target));
    if (f.deck) {
      if (!d.draws?.some((draw) => draw.field === target)) continue;
      include({
        label: "整手重抽 · " + f.label,
        kind: "redraw",
        target,
        table: f.table,
      });
      include({
        label: "单张换牌 · " + f.label,
        kind: "swap",
        target,
        table: f.table,
        get options() {
          return optionsFor(m, target)
            .filter((r) => selected.has(r.id))
            .map((r) => ({ id: r.id, label: r.name }));
        },
      });
    } else {
      include({
        label: "尝试选择 · " + f.label,
        kind: "choice",
        target,
        table: f.table,
        get options() {
          return optionsFor(m, target)
            .filter((r) => !selected.has(r.id))
            .map((r) => ({ id: r.id, label: r.name }));
        },
      });
    }
  }
  return groups;
}
export function proposal(
  g: ProbeGroup,
  row?: string,
  amount?: number,
): Probe | undefined {
  const { kind, target, table } = g;
  if (kind === "advance") return { kind };
  if (kind === "reroll") return { kind, target };
  if (kind === "redraw") return table ? { kind, target, table } : undefined;
  const item = g.options?.find((o) => o.id === row);
  if (!item) return;
  if (kind === "choice")
    return { kind, target, row: item.id, ...optional(table) };
  if (kind === "swap")
    return table ? { kind, target, table, row: item.id } : undefined;
  if (
    amount === undefined ||
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    amount > 10000
  )
    return;
  return { kind, target, row: item.id, amount, ...optional(item.table) };
}
export function probeLabel(mod: Mod, probe: Probe) {
  if (probe.kind === "advance") return "继续当前步骤";
  const field = mod.model.fields.find((f) => f.id === probe.target);
  const label = field?.label ?? probe.target;
  if (probe.kind === "rank")
    return (
      (poolRules(mod.rules).find((p) => p.id === probe.target)?.label ??
        probe.target) +
      " · " +
      numericLabel(mod, probe.row) +
      " 投入至 " +
      probe.amount
    );
  if (probe.kind === "reroll") return "重掷 · " + label;
  if (probe.kind === "redraw") return "整手重抽 · " + label;
  const row =
    selection(mod, probe.target)?.table === probe.table
      ? optionsFor(mod, probe.target).find((r) => r.id === probe.row)?.name
      : undefined;
  return (
    label +
    " · " +
    (probe.kind === "swap" ? "换掉" : "选择") +
    (row ?? probe.row)
  );
}
function request(m: Mod, d: Draft, probe: Probe): Action {
  switch (probe.kind) {
    case "advance": {
      const call = currentCall(m, d);
      return call
        ? callMove(
            call,
            call.frame.index === call.flow.steps.length - 1
              ? "confirm"
              : "next",
          )
        : { action: "exit", payload: { port: "confirm" } };
    }
    case "choice":
      return {
        action: "choice.set",
        payload: { target: probe.target, value: probe.row },
      };
    case "rank":
      return {
        action: "allocation.set",
        payload: {
          pool: probe.target,
          target: probe.row,
          amount: probe.amount,
        },
      };
    case "reroll":
      return { action: "reroll", payload: { target: probe.target } };
    case "redraw":
      return { action: "deck.redraw", payload: { target: probe.target } };
    case "swap":
      return {
        action: "deck.swap",
        payload: { target: probe.target, row: probe.row },
      };
  }
}
const reasons: Record<string, string> = {
  ROLL_LOCKED: "已用尽允许的重掷次数",
  POOL_INSUFFICIENT: "剩余点数不足",
  CHOICE_LIMIT: "已达到选择上限",
  ALLOCATION_LIMIT: "投入超过单项上限",
};
export function explainBlock(reason: string) {
  return Object.hasOwn(reasons, reason) ? reasons[reason] : reason;
}
export function inspectProbe(m: Mod, d: Draft, probe: Probe): Inspection {
  const target = probe.kind === "advance" ? "" : probe.target;
  const group = probeGroups(m, d).find(
    (g) => g.kind === probe.kind && g.target === target,
  );
  const chosen =
    group &&
    proposal(
      group,
      "row" in probe ? probe.row : undefined,
      probe.kind === "rank" ? probe.amount : undefined,
    );
  if (
    !chosen ||
    ("table" in chosen ? chosen.table : undefined) !==
      ("table" in probe ? probe.table : undefined)
  )
    return {
      state: "missing",
      message: "原操作、来源表或目标记录在当前步骤已不可用",
    };
  // The dispatch API clones its input. Intercept the first request for a
  // random value: an eligible reroll is not a rejection. No dice are consumed.
  const wouldDraw = Symbol();
  try {
    dispatch(
      m,
      d,
      {
        ...request(m, d, probe),
        draftId: d.draftId,
        actionId: crypto.randomUUID(),
        expectedRevision: d.revision,
      },
      () => {
        throw wouldDraw;
      },
    );
  } catch (error) {
    if (error === wouldDraw)
      return {
        state: "allowed",
        message: "当前可以开始抽取或掷骰，未消耗随机序列",
      };
    if (
      !(error instanceof Error) ||
      error.name !== "Error" ||
      !error.message ||
      (/^[A-Z_]+$/.test(error.message) &&
        !Object.hasOwn(reasons, error.message))
    )
      return {
        state: "missing",
        message: "无法核对该操作，请检查当前步骤和目标",
      };
    return {
      state: "blocked",
      reason: error.message,
      message: explainBlock(error.message),
    };
  }
  return { state: "allowed", message: "当前规则允许此操作，试跑进度未改变" };
}
export function verifyBlock(m: Mod, d: Draft, check: BlockCheck) {
  const { probe, reason } = check.payload;
  const result = inspectProbe(m, d, probe);
  const label = probeLabel(m, probe);
  if (result.state === "missing")
    throw Error("无法复查「" + label + "」。" + result.message + "。");
  const before = explainBlock(reason).replace(/。$/, "");
  if (result.state === "allowed")
    throw Error(
      "预期拦截「" +
        label +
        "」，当前规则已允许此操作。原拦截原因是" +
        before +
        "。",
    );
  if (reason !== result.reason)
    throw Error(
      "「" +
        label +
        "」的拦截原因改变。之前是" +
        before +
        "，现在是" +
        result.message.replace(/。$/, "") +
        "。",
    );
}
