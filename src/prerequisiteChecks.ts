import type { Definition } from "./contracts";
import {
  selection,
  minimumPicks,
  optionsFor,
  sourceTable,
  type Selection,
} from "./data";
import {
  choiceSources,
  requirementModes,
  unmetPrerequisites,
  wouldCycle,
  type Prerequisite,
} from "./prerequisites";
import { groupCatalog } from "./choiceGroups";
import { exclusiveSlots, quotaPlan } from "./exclusions";
import { lookupPlan } from "./lookup";
import { possibleTotals } from "./dice";
import { results } from "./dicePair";
import { rollRules } from "./mechanics";
import { linearHandSizes } from "./deck";
import { deckPool } from "./deckPool";

// Reject contradictions local to a row. When the source itself has a
// dynamic filter, remaining capacity is checked against the live selection.
function compatible(
  source: Selection,
  available: string[],
  rules: Prerequisite[],
  category?: string,
) {
  const must = new Set<string>(category ? [category] : []);
  const forbidden = new Set<string>();
  const any: string[][] = [];
  for (const r of rules) {
    if (r.match === "any" && r.options.length > 1) any.push(r.options);
    else
      for (const id of r.options)
        (r.match === "none" ? forbidden : must).add(id);
  }
  const max = source.maxSelections ?? 1;
  if (must.size > max) return false;
  const occupied = new Set<string>();
  const slot = new Map<string, string>();
  for (const g of source.exclusive ?? [])
    for (const key of g.rows) slot.set(key, g.rows[0]);
  for (const key of must) {
    const position = slot.get(key) ?? key;
    if (forbidden.has(key) || occupied.has(position)) return false;
    occupied.add(position);
  }
  const allowed = (key: string) =>
    !forbidden.has(key) &&
    (must.has(key) || (!occupied.has(slot.get(key) ?? key) && must.size < max));
  if (
    !source.deck &&
    minimumPicks(source) > 0 &&
    new Set(available.filter(allowed).map((k) => slot.get(k) ?? k)).size <
      minimumPicks(source)
  )
    return false;
  if (!any.length) return true;
  if (max === 1) {
    let candidates = new Set(any[0].filter(allowed));
    for (const list of any.slice(1))
      candidates = new Set(list.filter((k) => candidates.has(k)));
    return candidates.size > 0;
  }
  return any.every((list) => list.some(allowed));
}

export function prerequisiteProblem(d: Definition, field: Selection) {
  const rules = field.prerequisites;
  if (!rules) return "";
  const label = "「" + field.label + "」";
  if (field.lookup) return label + "掷骰查表不能同时设置前置条件";
  if (!rules.length || rules.length > 120)
    return label + "请保留 1 至 120 条前置条件或解除设置";
  const targets = new Map(optionsFor(d, field.id).map((r) => [r.id, r]));
  const sources = new Map<
    string,
    { field: Selection; keys: string[]; byRow: Map<string, Prerequisite[]> }
  >();
  const unique = new Set<string>();
  for (const [i, rule] of rules.entries()) {
    const prefix = label + "第 " + (i + 1) + " 条前置条件 · ";
    if (!rule.rows.length) return prefix + "请选择受限选项";
    if (!rule.options.length) return prefix + "请选择前置选项";
    if (!Object.hasOwn(requirementModes, rule.match))
      return prefix + "请选择有效的匹配方式";
    if (
      rule.hint !== undefined &&
      (!rule.hint.trim() || rule.hint.length > 100)
    )
      return prefix + "提示须为 1 至 100 字";
    if (rule.rows.some((r) => !targets.has(r)))
      return prefix + "受限选项已失效或已归档";
    const origin = selection(d, rule.source);
    if (!origin || !origin.table || origin.table !== rule.table)
      return prefix + "来源字段或来源表已变更，请重新选择";
    if (!sources.has(origin.id)) {
      if (wouldCycle(d, field.id, origin.id))
        return prefix + "选项依赖形成循环，请更换来源";
      sources.set(origin.id, {
        field: origin,
        keys: optionsFor(d, origin.id).map((r) => r.id),
        byRow: new Map(),
      });
    }
    const group = sources.get(origin.id)!;
    const keys = new Set(group.keys);
    if (rule.options.some((k) => !keys.has(k)))
      return prefix + "前置选项已失效或已归档";
    if (
      new Set(rule.rows).size !== rule.rows.length ||
      new Set(rule.options).size !== rule.options.length
    )
      return prefix + "同一条规则内不能重复引用记录";
    const key = JSON.stringify([
      rule.source,
      rule.match,
      [...rule.options].sort(),
      [...rule.rows].sort(),
    ]);
    if (unique.has(key)) return prefix + "与前面的条件重复";
    unique.add(key);
    for (const id of rule.rows) {
      if (!group.byRow.has(id)) group.byRow.set(id, []);
      group.byRow.get(id)!.push(rule);
    }
  }
  for (const { field: source, keys, byRow } of sources.values()) {
    const valid = new Set<string>();
    for (const [id, conditions] of byRow) {
      const target = targets.get(id)!;
      const category =
        field.groupBy?.source === source.id
          ? String(target.values?.[field.groupBy.column] ?? "")
          : undefined;
      const key = JSON.stringify([
        category,
        ...conditions.map((c) => rules.indexOf(c)),
      ]);
      if (valid.has(key)) continue;
      if (!compatible(source, keys, conditions, category))
        return (
          label +
          "的「" +
          target.name +
          "」前置条件与「" +
          source.label +
          "」的选项或名额冲突，请调整条件"
        );
      valid.add(key);
    }
  }

  return singleSourceProblem(d, field);
}

// For a single supplying field, validate capacity over actual reachable
// lookup results. A player can revise a manual choice, but cannot force
// another outcome after the last permitted roll. Branches are checked
// dynamically because some results may never visit the dependent list.
function singleSourceProblem(d: Definition, f: Selection) {
  if (!f.required || !f.prerequisites) return "";
  const sources = [...choiceSources(f)];
  if (sources.length !== 1) return "";
  const source = selection(d, sources[0]);
  if (!source) return "";
  const table = sourceTable(d, source.id);
  if (!table) return "";
  const rows = optionsFor(d, f.id);
  const max = f.maxSelections ?? 1,
    min = minimumPicks(f);
  const slots = exclusiveSlots(f);
  const groups = f.groupBy
    ? groupCatalog(d, f, f.groupBy).groups
    : [{ id: "", name: f.label, min: 0, max, rows }];
  const sourceId = source.id;
  function possible(options: string[]) {
    const state = { inputs: {}, picks: { [sourceId]: options } };
    const blocked = unmetPrerequisites(f, state);
    const categories = groups
      .filter((g) => !f.groupBy?.source || options.includes(g.id))
      .map((g) => ({ ...g, rows: g.rows.filter((r) => !blocked.has(r.id)) }));
    return quotaPlan(categories, slots, min, max)([]);
  }
  if (source.deck) {
    const sizes = linearHandSizes(d, source);
    if (!sizes) return "";
    const choices = deckPool(table, source.deck).cards.map((c) => c.row);
    // Membership constraints ignore the order of records in a hand.
    // Limit the work on large tables without rejecting untested hands.
    let budget = 512;
    const hand: typeof choices = [];
    function inspect(start: number, count: number): string {
      if (!count) {
        budget--;
        if (possible(hand.map((r) => r.id))) return "";
        const result = hand.length
          ? "抽到「" +
            hand
              .slice(0, 3)
              .map((r) => r.name)
              .join("、") +
            (hand.length > 3 ? "等 " + hand.length + " 张" : "") +
            "」"
          : "牌堆已空";
        return (
          "「" +
          f.label +
          "」在「" +
          source!.label +
          "」" +
          result +
          "时无法选满，请提供不受限的选项或设置分支"
        );
      }
      for (let i = start; budget > 0 && i <= choices.length - count; i++) {
        hand.push(choices[i]);
        const issue = inspect(i + 1, count - 1);
        hand.pop();
        if (issue) return issue;
      }
      return "";
    }
    for (const count of sizes) {
      const issue = inspect(0, count);
      if (issue) return issue;
      if (!budget) break;
    }
    return "";
  }
  if (!source.lookup) {
    return couldSupply(d, source, possible)
      ? ""
      : "「" +
          f.label +
          "」的前置条件和名额无法同时满足，请调整「" +
          source.label +
          "」对应的条件";
  }
  if (d.flows.nodes.some((n) => n.type === "branch")) return "";
  const roll = rollRules(d.rules).find((r) => r.target === source.lookup!.roll);
  if (!roll) return "";
  const plan = lookupPlan(table, source.lookup, roll.expression, roll.pair);
  if (plan.error) return "";
  if (source.lookup.mode === "compare") {
    const link = source.lookup;
    for (const key of results) {
      const id = link[key];
      if (!possible([id]))
        return (
          "「" +
          f.label +
          "」在「" +
          source.label +
          "」比较结果为「" +
          (table.rows.find((r) => r.id === id)?.name ?? id) +
          "」时无法选满，请检查前置条件和名额"
        );
    }
    return "";
  }
  let outcomes: number[];
  try {
    outcomes = possibleTotals(roll.expression);
  } catch {
    return "";
  }
  let index = 0;
  for (const span of plan.spans) {
    while (index < outcomes.length && outcomes[index] < span.min) index++;
    if (
      index < outcomes.length &&
      outcomes[index] <= span.max &&
      !possible([span.row.id])
    )
      return (
        "「" +
        f.label +
        "」在「" +
        source.label +
        "」查到「" +
        span.row.name +
        "」时无法选满，请检查前置条件和名额"
      );
  }
  return "";
}

// A source may have hundreds of records. Bound this author-time check and
// leave large searches to the live path. Only reject a proven contradiction.
function couldSupply(
  d: Definition,
  source: Selection,
  possible: (ids: string[]) => boolean,
) {
  const ids = optionsFor(d, source.id).map((r) => r.id);
  const high = Math.min(source.maxSelections ?? 1, ids.length);
  const slots = exclusiveSlots(source);
  const groups =
    source.groupBy && !source.groupBy.source
      ? groupCatalog(d, source, source.groupBy).groups
      : undefined;
  const planned =
    groups && quotaPlan(groups, slots, minimumPicks(source), high);
  const chosen: string[] = [];
  let remaining = 512;
  function visit(first: number, left: number): boolean {
    if (!left) {
      if (remaining-- <= 0) return true;
      const valid = planned
        ? planned(chosen)
        : new Set(chosen.map((id) => slots.get(id) ?? id)).size ===
          chosen.length;
      return valid && possible(chosen);
    }
    for (let j = first; j <= ids.length - left; j++) {
      chosen.push(ids[j]);
      if (visit(j + 1, left - 1)) return true;
      chosen.pop();
    }
    return false;
  }
  for (let count = minimumPicks(source); count <= high; count++)
    if (visit(0, count)) return true;
  return false;
}
