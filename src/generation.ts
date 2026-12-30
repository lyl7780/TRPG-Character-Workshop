import {
  supports,
  maxGenerationDepth,
  maxGenerationRetries,
  type Definition,
  type GeneratedChoice,
  type GenerationProof,
  type Mod,
} from "./contracts";
import {
  selectedIds,
  selection,
  sourceTable,
  type Selection,
  type Table,
} from "./data";
import { choiceStatus } from "./choiceGroups";
import { deckPool, totalWeight, cardIndex, type DeckCard } from "./deckPool";
import type { Roller } from "./dice";
import type { Draft } from "./engine";

export function generatorsAllowed(m: Definition) {
  return (
    supports(m.manifest.specVersion, "0.2.29") ||
    !m.model.fields.some((f) => f.type === "choice" && f.generator)
  );
}
type Layer = { table: Table; via?: string; cards: DeckCard[] };
type Problem = { message: string; table?: string; row?: string };
type Plan = { layers: Layer[]; retries: number };

function plan(m: Definition, field: Selection): Plan | Problem {
  const config = field.generator;
  const base = sourceTable(m, field.id);
  if (!config || !base) return { message: "需要有效的来源数据表" };
  if (
    field.deck ||
    field.lookup ||
    (field.maxSelections ?? 1) !== 1 ||
    field.exclusive
  )
    return { message: "只适用于手动单选，请先解除查表、抽牌或多选设置" };
  const retries = config.retries ?? 0;
  const parents = config.parents ?? [];
  if (parents.length >= maxGenerationDepth)
    return { message: "最多串联 " + maxGenerationDepth + " 张表" };
  if (
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > maxGenerationRetries ||
    (!parents.length && retries)
  )
    return {
      message: "重试需要上级表，每次最多 " + maxGenerationRetries + " 次",
    };
  const layers: Layer[] = [];
  let table = base;
  for (let i = 0; i <= parents.length; i++) {
    const columns = i ? parents[i - 1] : config;
    const pool = deckPool(table, columns);
    if (pool.issue)
      return {
        message: "「" + table.name + "」" + pool.issue.message,
        table: table.id,
        row: pool.issue.row,
      };
    const parent = parents[i];
    layers.push({ table, cards: pool.cards, via: parent?.via });
    if (!parent) break;
    const column = table.columns.find(
      (c) => c.id === parent.via && c.type === "reference",
    );
    const target = m.tables.collections?.find((t) => t.id === parent.table);
    if (!target || column?.table !== parent.table)
      return {
        message: "请在「" + table.name + "」选择指向上级表的有效关联列",
      };
    if (layers.some((l) => l.table.id === parent.table))
      return { message: "不能重复进入「" + target.name + "」，请移除循环关联" };
    table = target;
  }
  return { layers: layers.reverse(), retries };
}
export function generationIssue(m: Definition, f: Selection) {
  if (!f.generator) return;
  const p = plan(m, f);
  if ("message" in p)
    return { ...p, message: "随机填写「" + f.label + "」" + p.message };
}
function requirePlan(m: Definition, f: Selection) {
  const p = plan(m, f);
  if ("message" in p) throw Error(p.message);
  return p;
}

// Normalise the actual tables, not their labels or unrelated columns. A new
// edition may rename a place, but cannot reinterpret a saved random ticket.
export function generationSource(m: Definition, f: Selection) {
  const { layers, retries } = requirePlan(m, f);
  return JSON.stringify([
    retries,
    layers.map((l) => [
      l.table.id,
      l.via,
      l.cards.map(({ row, weight }) => [
        row.id,
        weight,
        l.via ? row.values?.[l.via] : null,
      ]),
    ]),
  ]);
}
export function generatorColumnUsers(
  m: Definition,
  table: string,
  column: string,
) {
  return m.model.fields.flatMap((f) => {
    if (f.type !== "choice" || !f.generator) return [];
    let t = f.table;
    const matches = (x: { includeColumn?: string; weightColumn?: string }) =>
      t === table && (x.includeColumn === column || x.weightColumn === column);
    if (matches(f.generator)) return [f.label];
    for (const parent of f.generator.parents ?? []) {
      if (t === table && parent.via === column) return [f.label];
      t = parent.table;
      if (matches(parent)) return [f.label];
    }
    return [];
  });
}

function drawPath(
  p: Plan,
  field: string,
  eligible: string,
  roll: Roller,
): GenerationProof {
  const steps: GenerationProof["steps"] = [];
  let remaining = p.retries;
  // Depth-first weighted selection, without replacement among siblings for
  // this click. An empty child costs one retry only if an alternative exists.
  function visit(depth: number, parent?: string): GenerationProof["result"] {
    const { table, via, cards } = p.layers[depth];
    const last = depth === p.layers.length - 1;
    const candidates = cards.filter(
      ({ row }, i) =>
        (!via || row.values?.[via] === parent) &&
        (!last || eligible[i] === "1"),
    );
    if (!candidates.length) {
      steps.push({ table: table.id, total: 0 });
      return "empty";
    }
    while (candidates.length) {
      const total = totalWeight(candidates);
      const ticket = candidates.length === 1 ? undefined : roll(total);
      const index = cardIndex(candidates, ticket ?? 1);
      if (index < 0)
        throw Error("随机填写「" + table.name + "」的位置应为 1 至 " + total);
      const [{ row }] = candidates.splice(index, 1);
      steps.push({
        table: table.id,
        row: row.id,
        total,
        ...(ticket === undefined ? {} : { ticket }),
      });
      if (last) return "picked";
      const result = visit(depth + 1, row.id);
      if (result !== "empty") return result;
      if (!candidates.length) return "empty";
      if (remaining === 0) return "limit";
      remaining--;
    }
    return "empty";
  }
  const result = visit(0);
  return { field, eligible, steps, result };
}
export const pickedRow = (r: GenerationProof) =>
  r.result === "picked" ? r.steps.at(-1)?.row : undefined;
export function sameGeneration(a: GenerationProof, b: GenerationProof) {
  return (
    a.field === b.field &&
    a.eligible === b.eligible &&
    a.result === b.result &&
    a.steps.length === b.steps.length &&
    a.steps.every((s, i) => {
      const v = b.steps[i];
      return (
        s.table === v.table &&
        s.row === v.row &&
        s.total === v.total &&
        s.ticket === v.ticket
      );
    })
  );
}

export function clearGenerated(d: Draft, target: string) {
  if (!d.generated) return;
  d.generated = d.generated.filter((g) => g.field !== target);
  if (!d.generated.length) delete d.generated;
}
export function generateChoice(m: Mod, d: Draft, f: Selection, roll: Roller) {
  if (selectedIds(d, f.id).length) throw Error("已有选择，请先清空再随机填写");
  const p = requirePlan(m, f);
  const status = choiceStatus(m, d, f);
  const eligible = p.layers
    .at(-1)!
    .cards.map(({ row }) => (status?.reason(row.id) ? "0" : "1"))
    .join("");
  const generated: GeneratedChoice = {
    ...drawPath(p, f.id, eligible, roll),
    revision: d.revision + 1,
  };
  clearGenerated(d, f.id);
  (d.generated ??= []).push(generated);
  const selected = pickedRow(generated);
  if (selected) d.inputs[f.id] = selected;
  return selected;
}

// This is a manual choice aid. Eligibility describes the original draw.
// Current prerequisites are independently checked on the active choice;
// applying new conditions to an old path would make paused drafts unreadable.
export function verifyGenerations(m: Mod, d: Draft) {
  if (!d.generated) return;
  const occupied = new Set([
    ...(d.purchases ?? []).map((r) => r.revision),
    ...d.rolls.map((r) => r.revision),
    ...(d.draws ?? []).map((r) => r.revision),
    ...(d.advances ?? []).map((r) => r.revision),
  ]);
  const seen = new Set<string>();
  let prior = 0;
  for (const item of d.generated) {
    const fail = (): never => {
      throw Error("SAVE_GENERATION_INVALID");
    };
    const f = selection(m, item.field);
    if (
      !f?.generator ||
      seen.has(item.field) ||
      item.revision <= prior ||
      item.revision > d.revision ||
      occupied.has(item.revision)
    )
      return fail();
    seen.add(item.field);
    prior = item.revision;
    const p = requirePlan(m, f);
    if (
      item.eligible.length !== p.layers.at(-1)!.cards.length ||
      (!f.prerequisites &&
        !f.thresholds &&
        !f.groupBy &&
        item.eligible.includes("0"))
    )
      return fail();
    const tickets = item.steps.flatMap((s) =>
      s.ticket === undefined ? [] : [s.ticket],
    );
    let expected: GenerationProof;
    try {
      expected = drawPath(
        p,
        item.field,
        item.eligible,
        () => tickets.shift() ?? 0,
      );
    } catch {
      return fail();
    }
    if (
      tickets.length ||
      !sameGeneration(item, expected) ||
      pickedRow(expected) !== d.inputs[item.field]
    )
      return fail();
    const match = d.choiceChanges?.find((c) => c.revision === item.revision);
    if (
      match &&
      (match.field !== item.field ||
        match.rows.length !== 1 ||
        match.rows[0] !== pickedRow(expected))
    )
      return fail();
  }
}
