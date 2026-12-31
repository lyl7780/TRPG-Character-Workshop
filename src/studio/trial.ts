import {
  verifyBlock,
  inspectProbe,
  isCheck,
  type BlockCheck,
  type Probe,
} from "./blockChecks";
import { sameGeneration } from "../generation";
import type { GenerationProof } from "../contracts";
import type { Definition, Mod } from "../contracts";
import { encodePart } from "../wire";
import { subflowById } from "../subflows";
import { numericLabel, selection } from "../data";
import { randomFace, type Roller } from "../dice";
import {
  create,
  dispatch,
  type Action,
  type Draft,
  type FlowHop,
} from "../engine";
import { startTrace, addTraversal, type TestTrace } from "./caseCoverage";
import {
  rollRules,
  poolRules,
  account,
  fundedBudget,
  unavailableBudget,
} from "../mechanics";
import { incoming, paidFrom } from "../settlement";

export type TestMode = "random" | "fixed" | "low" | "high";
type Step = {
  node: string;
  table?: string;
  hand?: { round: number; rows: string[]; weighted?: true };
  generated?: GenerationProof[];
  action: Action | BlockCheck;
  path: string[];
  callPath?: string[];
  draws: { sides: number; face: number }[];
  groups: {
    id: string;
    target: string;
    record?: string;
    pair?: (string | undefined | null)[];
    count: number;
  }[];
  mode: TestMode;
};
export type Trial = {
  draft: Draft;
  steps: Step[];
  mode: TestMode;
  pending: string;
};
export type Sample = {
  trial: Trial;
  cardData?: string;
  recording: Recording;
};
type Reading = { key: string; label: string; value: string | number };
export type Recording = Pick<Trial, "steps" | "mode" | "pending"> & {
  node: string;
  finished: boolean;
  expected: Reading[];
};
export type Difference = {
  label: string;
  before?: string | number;
  after?: string | number;
};

export function newTrial(mod: Mod): Trial {
  return {
    draft: create(mod, crypto.randomUUID()),
    steps: [],
    mode: "random",
    pending: "",
  };
}
const splitFaces = (raw: string) =>
  raw
    .trim()
    .split(/[\s,，、;；]+/u)
    .filter(Boolean);
export function fixedFaces(steps: Step[]) {
  return steps.flatMap((s) =>
    s.mode === "fixed" ? s.draws.map((d) => d.face) : [],
  );
}
function rewind(steps: Step[], pending: string) {
  return [...fixedFaces(steps), pending.trim()].join(" ").trim();
}
export function restartTrial(mod: Mod, t: Trial): Trial {
  return {
    ...newTrial(mod),
    mode: t.mode,
    pending: rewind(t.steps, t.pending),
  };
}
export function trialError(e: unknown) {
  const message = e instanceof Error ? e.message : "";
  const known = new Map([
    ["FIELD_INVALID", "字段已更换、移走或长度超限"],
    ["CHOICE_INVALID", "选项已移除、归档或来源表已更换"],
    ["CHOICE_LIMIT", "已达到新的选择上限"],
    ["ROLL_LOCKED", "掷骰项或可重掷次数已变化"],
    ["ALLOCATION_INVALID", "点数池或可分配项目已变化"],
    ["POOL_INSUFFICIENT", "当前点数池余额不足"],
    ["ALLOCATION_LIMIT", "投入超过当前单项上限"],
    ["FLOW_EXIT", "此流程出口已更换"],
  ]);
  return known.get(message) ?? (message || "试跑失败，请检查当前规则");
}

// The same route identity is required for a read-only check as for a write.
function pathInCall(mod: Mod, next: Draft) {
  return next.subflow?.frames.map(({ flow, index }) => {
    const step = subflowById(mod, flow)!.steps[index];
    return [flow, index, step.type, step.bind].join(":");
  });
}
export function addBlockCheck(mod: Mod, t: Trial, probe: Probe): Trial {
  const result = inspectProbe(mod, t.draft, probe);
  if (result.state !== "blocked" || !result.reason) throw Error(result.message);
  if (result.reason.length > 4000)
    throw Error("本次拦截信息过长，请先检查规则。");
  const callPath = pathInCall(mod, t.draft);
  const step: Step = {
    node: t.draft.node,
    mode: t.mode,
    draws: [],
    groups: [],
    path: [],
    ...(callPath ? { callPath } : {}),
    action: {
      action: "trial.block",
      payload: { probe: structuredClone(probe), reason: result.reason },
    },
  };
  return { ...t, steps: [...t.steps, step] };
}
// Work on a local cursor. A failed roll, retry or batch never advances the
// queue, changes the previous draft or falls back to live random values.
function apply(
  mod: Mod,
  t: Trial,
  action: Action,
  random: Roller,
  repeat?: Step,
  trace?: TestTrace,
): Trial {
  const { draft, steps, mode } = t;
  const generating = action.action === "choice.generate";
  const dealing =
    action.action === "deck.draw" ||
    action.action === "deck.redraw" ||
    action.action === "deck.swap";
  const weighted =
    dealing && !!selection(mod, action.payload.target)?.deck?.weightColumn;
  const draws: Step["draws"] = [];
  const queue =
    !repeat &&
    mode === "fixed" &&
    (generating ||
      dealing ||
      action.action === "roll" ||
      action.action === "reroll" ||
      action.action === "roll.page")
      ? splitFaces(t.pending)
      : undefined;
  if (repeat && draft.node !== repeat.node) throw Error("当前节点与记录不符");
  const table =
    generating ||
    dealing ||
    action.action === "choice.set" ||
    (action.action === "choice.clear" && action.payload.pausedOnly)
      ? selection(mod, action.payload.target)?.table
      : undefined;
  // Option IDs are scoped to a table. A new table may reuse a local row ID
  // for a completely different item.
  if (repeat && table !== repeat.table)
    throw Error("选项的来源表已更换，请重新选择");
  function draw(sides: number) {
    let face: number;
    if (repeat) {
      const old = repeat.draws[draws.length];
      if (generating && (!old || old.sides !== sides))
        throw Error("随机填写的候选、权重总和或抽取次数已变化");
      if (dealing && (!old || old.sides !== sides))
        throw Error(
          weighted
            ? "牌堆余量、权重总和或抽取数量已变化"
            : "牌堆余量或抽取数量已变化",
        );
      if (!old || old.sides !== sides)
        throw Error("第 " + (draws.length + 1) + " 颗骰子的面数或数量已变化");
      face = old.face;
    } else if (mode === "fixed") {
      const raw = queue?.[draws.length];
      const at = generating
        ? "随机填写第 " +
          (draws.length + 1) +
          " 次需要 1 至 " +
          sides +
          " 的位置"
        : dealing
          ? "本次第 " +
            (draws.length + 1) +
            " 张需要 1 至 " +
            sides +
            (weighted ? " 的权重位置" : " 的位置")
          : "本次第 " +
            (draws.length + 1) +
            " 颗需要 1 至 " +
            sides +
            " 的整数";
      if (!raw) throw Error("固定序列不足。" + at + "，请补充后重试。");
      face = Number(raw);
      if (!/^\d+$/.test(raw) || face < 1 || face > sides)
        throw Error(
          at +
            (generating
              ? "，请修改待用位置后重试。"
              : dealing
                ? "，请修改待用抽牌位置后重试。"
                : "，请修改待用骰面后重试。"),
        );
    } else face = mode === "high" ? sides : mode === "low" ? 1 : random(sides);
    draws.push({ sides, face });
    return face;
  }
  const hops: FlowHop[] | undefined = trace ? [] : undefined;
  const next = dispatch(
    mod,
    draft,
    {
      ...action,
      draftId: draft.draftId,
      actionId: crypto.randomUUID(),
      expectedRevision: draft.revision,
    },
    draw,
    false,
    hops,
  ).draft;
  const rules = rollRules(mod.rules);
  const groups = next.rolls.slice(draft.rolls.length).map((r) => {
    const rule = rules.find((item) => item.id === r.id)!;
    return {
      id: r.id,
      target: rule.target,
      record: rule.skill,
      ...(rule.pair
        ? { pair: [rule.pair.first.record, rule.pair.second.record] }
        : {}),
      count: r.faces.length,
    };
  });
  const path = next.path.slice(draft.path.length);
  // IDs and positions, never the player's answers or the cancel checkpoints.
  const callPath = pathInCall(mod, next);
  if (repeat && JSON.stringify(callPath) !== JSON.stringify(repeat.callPath))
    throw Error("子流程的调用位置或步骤已改变");
  const generated = generating
    ? next.generated
        ?.filter((g) => g.revision > draft.revision)
        .map(({ field, eligible, steps, result }) => ({
          field,
          eligible,
          steps,
          result,
        }))
    : undefined;
  if (
    repeat &&
    (repeat.generated?.length !== generated?.length ||
      generated?.some((v, i) => !sameGeneration(v, repeat.generated![i])))
  )
    throw Error("随机填写的条件、路径或对应记录已变化，请重新填写");
  const drawRecord = dealing ? next.draws?.at(-1) : undefined;
  const hand = drawRecord && {
    round: drawRecord.round,
    rows: drawRecord.rows,
    ...(weighted ? { weighted: true as const } : {}),
  };
  if (repeat) {
    if (
      repeat.hand?.weighted !== hand?.weighted ||
      repeat.hand?.round !== hand?.round ||
      JSON.stringify(repeat.hand?.rows) !== JSON.stringify(hand?.rows)
    )
      throw Error("抽牌轮次或对应记录已变化，请重新抽取");
    if (
      repeat.draws.length !== draws.length ||
      groups.length !== repeat.groups.length ||
      groups.some((g, i) => {
        const old = repeat.groups[i];
        return (
          g.id !== old.id ||
          g.target !== old.target ||
          g.record !== old.record ||
          g.count !== old.count ||
          JSON.stringify(g.pair) !== JSON.stringify(old.pair)
        );
      })
    )
      throw Error("掷骰项、顺序或骰子数量已变化");
    if (JSON.stringify(path) !== JSON.stringify(repeat.path))
      throw Error("流程出口或校验结果已变化");
  }
  // Replay can reject an otherwise valid move after dispatch. Never count
  // speculative destinations, nor read them from the imported recording.
  if (trace && hops) addTraversal(trace, hops, next.node);
  const item: Step = {
    node: draft.node,
    table,
    action,
    hand,
    ...(generated ? { generated } : {}),
    draws,
    path,
    ...(callPath ? { callPath } : {}),
    mode: repeat?.mode ?? mode,
    groups,
  };
  const last = steps.at(-1);
  // Replay the final value of a continuous text edit, not each keystroke.
  const merge =
    action.action === "input.set" &&
    last?.action.action === "input.set" &&
    last.action.payload.target === action.payload.target &&
    last.node === draft.node;
  return {
    ...t,
    draft: next,
    steps: [...(merge ? steps.slice(0, -1) : steps), item],
    pending: queue ? queue.slice(draws.length).join(" ") : t.pending,
  };
}
export function act(
  mod: Mod,
  t: Trial,
  action: Action,
  random: Roller = randomFace,
) {
  return apply(mod, t, action, random);
}
function labels(mod: Mod, t: Trial) {
  return new Map([
    ...mod.model.fields.map((f) => [f.id, f.label] as const),
    ...t.draft.snapshot.skills.map(
      (row) => [row.id, numericLabel(mod, row.id)] as const,
    ),
  ]);
}
function costs(mod: Mod, trial: Trial) {
  const costs = new Map<string, { label: string; value: number | string }>();
  const paused = new Set(trial.draft.snapshot.suspended);
  for (const pool of poolRules(mod.rules)) {
    const view = trial.draft.snapshot;
    if (view.route && !view.route.pools.includes(pool.id)) continue;
    if (view.suspended?.includes(pool.id)) {
      const ledger = account(mod.rules, trial.draft, pool.id);
      const held = Object.values(ledger).some(Boolean);
      costs.set(pool.id, {
        label: pool.label + " · 状态",
        value: held ? "暂停，待退回" : "暂停",
      });
      for (const [id, n] of Object.entries(ledger))
        if (n)
          costs.set(pool.id + ":paused:" + id, {
            label: pool.label + " · " + numericLabel(mod, id) + "暂停投入",
            value: n,
          });
      continue;
    }
    // Preserve legacy case readings. For a live budget, distinguish missing
    // dice and invalid totals from a real, spendable budget of zero.
    const budget = fundedBudget(
      mod.rules,
      pool,
      trial.draft.rolls,
      trial.draft.snapshot.values,
    );
    const unavailable =
      pool.budgetRecords && budget === undefined
        ? unavailableBudget(mod.rules, pool, trial.draft.rolls)
        : undefined;
    if (pool.budgetRoll || pool.budgetRecords)
      costs.set(pool.id + ":budget:", {
        label: pool.label + " · 预算",
        value: budget ?? unavailable ?? 0,
      });
    costs.set(pool.id, {
      label: pool.label + " · 余额",
      value:
        unavailable ?? (budget ?? 0) - paidFrom(mod.rules, trial.draft, pool),
    });
    const links = incoming(mod.rules, pool.id);
    const grouped = links
      .filter(({ link, buyer }) => link.unit && !paused.has(buyer.id))
      .map(({ buyer }) => account(mod.rules, trial.draft, buyer.id));
    const targets = new Set(
      [pool, ...links.map((v) => v.buyer)].flatMap((p) =>
        Object.keys(account(mod.rules, trial.draft, p.id)),
      ),
    );
    for (const id of targets) {
      const value = paidFrom(mod.rules, trial.draft, pool, id, paused);
      if (paused.size) {
        const held = paidFrom(mod.rules, trial.draft, pool, id) - value;
        if (held)
          costs.set(pool.id + ":hold:" + id, {
            label: pool.label + " · " + numericLabel(mod, id) + "暂留",
            value: held,
          });
      }
      // A purchased rank below the first charge threshold has a measured
      // cost of zero. Keep that distinct from an absent field or payer.
      if (value || grouped.some((ledger) => (ledger[id] ?? 0) > 0))
        costs.set(pool.id + ":" + id, {
          label: pool.label + " · " + numericLabel(mod, id) + "花费",
          value,
        });
    }
  }
  return costs;
}
// Layout edits can reuse an accepted final trial without running any actions.
// Invalidate its preview on data, rule or path edits. Use the canonical public
// array format for comparison with Studio's editable primary account.
function cardData(d: Definition) {
  return JSON.stringify([
    d.model.fields,
    encodePart(d, "tables"),
    encodePart(d, "rules"),
    d.pages,
    d.flows,
  ]);
}
export function previewDraft(d: Definition, sample?: Sample) {
  return sample?.cardData && cardData(d) === sample.cardData
    ? sample.trial.draft
    : undefined;
}
export function remember(mod: Mod, trial: Trial): Sample {
  const recording = recordTrial(mod, trial);
  return {
    trial,
    recording,
    ...(recording.finished ? { cardData: cardData(mod) } : {}),
  };
}
// A saved case is a recipe plus observations. It never contains a reusable
// draft, the test character's action receipts, MOD files or a PDF.
function readings(mod: Mod, trial: Trial) {
  const items: Reading[] = [];
  const { values } = trial.draft.snapshot;
  for (const [id, label] of labels(mod, trial)) {
    if (Object.hasOwn(values, id))
      items.push({ key: "value:" + id, label, value: values[id] });
  }
  for (const [id, amount] of costs(mod, trial))
    items.push({ key: "pool:" + id, ...amount });
  return items;
}
const finished = (mod: Mod, node: string) =>
  mod.flows.nodes.some((n) => n.id === node && n.type === "end");
export function recordTrial(mod: Mod, trial: Trial): Recording {
  const {
    steps,
    mode,
    pending,
    draft: { node },
  } = trial;
  return {
    steps,
    mode,
    pending,
    node,
    finished: finished(mod, node),
    expected: readings(mod, trial),
  };
}
function compare(mod: Mod, recording: Recording, trial: Trial) {
  const before = new Map(recording.expected.map((r) => [r.key, r]));
  const after = new Map(readings(mod, trial).map((r) => [r.key, r]));
  const differences: Difference[] = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key),
      b = after.get(key);
    if (a?.value !== b?.value)
      differences.push({
        label: b?.label ?? a!.label,
        before: a?.value,
        after: b?.value,
      });
  }
  return differences;
}
export type Replay = {
  trial: Trial;
  issue: string;
  differences: Difference[];
  trace: TestTrace;
};

// Rebuild under the edited rules. Never copy a character snapshot or inject
// the recorded total. Use each real die again and recalculate every effect.
export function* replaySteps(
  mod: Mod,
  recording: Recording,
): Generator<void, Replay> {
  const { steps, mode, pending } = recording;
  let trial: Trial = { ...newTrial(mod), mode, pending };
  const trace = startTrace(trial.draft.node);
  for (const [i, step] of steps.entries()) {
    try {
      if (isCheck(step.action)) {
        if (
          trial.draft.node !== step.node ||
          JSON.stringify(pathInCall(mod, trial.draft)) !==
            JSON.stringify(step.callPath)
        )
          throw Error("拦截检查的页面或子流程位置已改变");
        verifyBlock(mod, trial.draft, step.action);
        // No traversal, resource change or test input is recorded for a probe.
        trial = { ...trial, steps: [...trial.steps, structuredClone(step)] };
        yield;
        continue;
      }
      trial = apply(
        mod,
        trial,
        step.action,
        () => {
          throw Error("复测缺少原始骰面");
        },
        step,
        trace,
      );
      yield;
    } catch (e) {
      return {
        trial: { ...trial, pending: rewind(steps.slice(i), pending) },
        trace,
        issue: "复测停在第 " + (i + 1) + " 步。" + trialError(e),
        differences: [],
      };
    }
  }
  if (
    trial.draft.node !== recording.node ||
    finished(mod, trial.draft.node) !== recording.finished
  )
    return {
      trial,
      issue: "复测终点已变化，请核对流程。",
      differences: [],
      trace,
    };
  return {
    trial,
    issue: "",
    differences: compare(mod, recording, trial),
    trace,
  };
}
export function replay(mod: Mod, sample: Sample): Replay {
  const sequence = replaySteps(mod, sample.recording);
  let cursor = sequence.next();
  while (!cursor.done) cursor = sequence.next();
  return cursor.value;
}
