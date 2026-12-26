import type { Definition, Mod } from "../contracts";
import { encodePart } from "../wire";
import { numericLabel, selection } from "../data";
import { randomFace, type Roller } from "../dice";
import { create, dispatch, type Action, type Draft } from "../engine";
import {
  rollRules,
  poolRules,
  balance,
  account,
  budgetFor,
} from "../mechanics";
import { incoming, paidFrom } from "../settlement";

export type TestMode = "random" | "fixed" | "low" | "high";
type Step = {
  node: string;
  table?: string;
  hand?: { round: number; rows: string[]; weighted?: true };
  action: Action;
  path: string[];
  draws: { sides: number; face: number }[];
  groups: {
    id: string;
    target: string;
    record?: string;
    pair?: (string | undefined)[];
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
  labels: Map<string, string>;
  costs: ReturnType<typeof costs>;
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

// Work on a local cursor. A failed roll, retry or batch never advances the
// queue, changes the previous draft or falls back to live random values.
function apply(
  mod: Mod,
  t: Trial,
  action: Action,
  random: Roller,
  repeat?: Step,
): Trial {
  const { draft, steps, mode } = t;
  const dealing =
    action.action === "deck.draw" || action.action === "deck.redraw";
  const weighted =
    dealing && !!selection(mod, action.payload.target)?.deck?.weightColumn;
  const draws: Step["draws"] = [];
  const queue =
    !repeat &&
    mode === "fixed" &&
    (dealing ||
      action.action === "roll" ||
      action.action === "reroll" ||
      action.action === "roll.page")
      ? splitFaces(t.pending)
      : undefined;
  if (repeat && draft.node !== repeat.node) throw Error("当前节点与记录不符");
  const table =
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
      const at = dealing
        ? "本次第 " +
          (draws.length + 1) +
          " 张需要 1 至 " +
          sides +
          (weighted ? " 的权重位置" : " 的位置")
        : "本次第 " + (draws.length + 1) + " 颗需要 1 至 " + sides + " 的整数";
      if (!raw) throw Error("固定序列不足。" + at + "，请补充后重试。");
      face = Number(raw);
      if (!/^\d+$/.test(raw) || face < 1 || face > sides)
        throw Error(
          at +
            (dealing
              ? "，请修改待用抽牌位置后重试。"
              : "，请修改待用骰面后重试。"),
        );
    } else face = mode === "high" ? sides : mode === "low" ? 1 : random(sides);
    draws.push({ sides, face });
    return face;
  }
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
  const drawRecord = dealing ? next.draws?.at(-1) : undefined;
  const hand = drawRecord && {
    round: drawRecord.round,
    rows: drawRecord.rows,
    ...(weighted ? { weighted: true as const } : {}),
  };
  if (repeat) {
    if (JSON.stringify(repeat.hand) !== JSON.stringify(hand))
      throw Error("抽牌轮次或对应记录已变化，请重新抽取");
    if (
      repeat.draws.length !== draws.length ||
      JSON.stringify(groups) !== JSON.stringify(repeat.groups)
    )
      throw Error("掷骰项、顺序或骰子数量已变化");
    if (JSON.stringify(path) !== JSON.stringify(repeat.path))
      throw Error("流程出口或校验结果已变化");
  }
  const item: Step = {
    node: draft.node,
    table,
    action,
    hand,
    draws,
    path,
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
  const costs = new Map<string, { label: string; value: number }>();
  for (const pool of poolRules(mod.rules)) {
    const route = trial.draft.snapshot.route;
    if (route && !route.pools.includes(pool.id)) continue;
    if (pool.budgetRoll)
      costs.set(pool.id + ":budget:", {
        label: pool.label + " · 预算",
        value: budgetFor(mod.rules, pool, trial.draft.rolls),
      });
    costs.set(pool.id, {
      label: pool.label + " · 余额",
      value: balance(mod.rules, trial.draft, pool),
    });
    const targets = new Set(
      [pool, ...incoming(mod.rules, pool.id).map((v) => v.buyer)].flatMap((p) =>
        Object.keys(account(mod.rules, trial.draft, p.id)),
      ),
    );
    for (const id of targets) {
      const value = paidFrom(mod.rules, trial.draft, pool, id);
      if (value)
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
  const complete = mod.flows.nodes.some(
    (n) => n.type === "end" && n.id === trial.draft.node,
  );
  return {
    trial,
    labels: labels(mod, trial),
    costs: costs(mod, trial),
    ...(complete ? { cardData: cardData(mod) } : {}),
  };
}
function compare(mod: Mod, sample: Sample, trial: Trial) {
  const current = labels(mod, trial);
  const before = sample.trial.draft.snapshot.values;
  const after = trial.draft.snapshot.values;
  const differences: Difference[] = [];
  for (const id of new Set([...sample.labels.keys(), ...current.keys()])) {
    const a = Object.hasOwn(before, id) ? before[id] : undefined;
    const b = Object.hasOwn(after, id) ? after[id] : undefined;
    if (a !== b)
      differences.push({
        label: current.get(id) ?? sample.labels.get(id)!,
        before: a,
        after: b,
      });
  }
  const amounts = costs(mod, trial);
  for (const key of new Set([...sample.costs.keys(), ...amounts.keys()])) {
    const a = sample.costs.get(key),
      b = amounts.get(key);
    if (a?.value !== b?.value)
      differences.push({
        label: b?.label ?? a!.label,
        before: a?.value,
        after: b?.value,
      });
  }
  return differences;
}
export type Replay = { trial: Trial; issue: string; differences: Difference[] };

// Rebuild under the edited rules. Never copy a character snapshot or inject
// the recorded total. Use each real die again and recalculate every effect.
export function replay(mod: Mod, sample: Sample): Replay {
  const { steps, mode, pending } = sample.trial;
  let trial: Trial = { ...newTrial(mod), mode, pending };
  for (const [i, step] of steps.entries()) {
    try {
      trial = apply(
        mod,
        trial,
        step.action,
        () => {
          throw Error("复测缺少原始骰面");
        },
        step,
      );
    } catch (e) {
      return {
        trial: { ...trial, pending: rewind(steps.slice(i), pending) },
        issue: "复测停在第 " + (i + 1) + " 步。" + trialError(e),
        differences: [],
      };
    }
  }
  return { trial, issue: "", differences: compare(mod, sample, trial) };
}
