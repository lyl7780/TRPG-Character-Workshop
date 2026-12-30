import { usesParameter } from "../subflows";
import { bindTable } from "./records";
import { cardUses } from "./cardDesign";
import { dieKeys } from "../dicePair";
import {
  fieldRoom,
  remainingRuleFields,
  maxRuleFields,
  type Definition,
  type Page,
} from "../contracts";
import { poolRules, rollRules } from "../mechanics";
import { budgetLinks } from "../settlement";
import { requireSpec, uid } from "./project";

export type Component = Page["components"][number];
export const controlNames = {
  input: "文本输入",
  choice: "选项列表",
  pool: "点数分配",
  summary: "角色摘要",
  roll: "掷骰",
};
export const binding = (c: Component) =>
  c.type === "summary" ? "summary" : c.bind;
export function label(d: Definition, c: Component) {
  if (c.type === "summary") return controlNames.summary;
  if (c.type === "pool")
    return poolRules(d.rules).find((v) => v.id === c.bind)?.label ?? c.bind;
  return d.model.fields.find((f) => f.id === c.bind)?.label ?? c.bind;
}
export const contains = (page: Page, c: Component) =>
  page.components.some(
    (other) => other.type === c.type && binding(other) === binding(c),
  );
export const placed = (d: Definition, c: Component) =>
  d.pages.some((pg) => contains(pg, c));
const emptyPool = (d: Definition) =>
  d.rules.inactivePool ||
  (!d.tables.collections &&
    !d.rules.extraPools?.length &&
    !d.rules.pool.targets &&
    !d.rules.pool.budget &&
    !placed(d, { type: "pool", bind: d.rules.pool.id }));
export function definitions(d: Definition): Component[] {
  const fields = d.model.fields.map((f) => ({
    type: f.type === "text" ? ("input" as const) : f.type,
    bind: f.id,
  }));
  const pools = poolRules(d.rules).map((p) => ({
    type: "pool" as const,
    bind: p.id,
  }));
  return [...fields, ...pools.filter((p) => !emptyPool(d) || placed(d, p))];
}
export function choiceRow(d: Definition, group: string, name: string) {
  return {
    id: uid("choice"),
    name: name.trim() || "新选项 " + (d.tables.choices.length + 1),
    description: "选项说明",
    ...(group === d.rules.choice ? {} : { group }),
  };
}

export function nextLabel(d: Definition, base: string) {
  const labels = new Set([
    ...d.model.fields.map((f) => f.label),
    ...poolRules(d.rules).map((p) => p.label),
  ]);
  let i = 2;
  while (labels.has(base + " " + i)) i++;
  return labels.has(base) ? base + " " + i : base;
}

// A library item creates data. Reusing an existing binding is a separate action.
export function createControl(
  d: Definition,
  type: Component["type"],
): Component {
  const { model, rules } = d;
  if (type === "summary") return { type };
  if (type === "pool") {
    const primary = { type, bind: rules.pool.id } as const;
    if (!placed(d, primary) && !rules.extraPools?.length) {
      if (emptyPool(d)) {
        rules.pool.budget = 10;
        delete rules.inactivePool;
      }
      return primary;
    }
    requireSpec(d, "0.2.3");
    const pool = {
      id: uid("pool"),
      label: nextLabel(d, "点数池"),
      budget: 10,
      spendAll: true,
    };
    (rules.extraPools ??= []).push(pool);
    return { type, bind: pool.id };
  }
  if (!fieldRoom(d, type)) throw Error("字段已达上限，请复用已有组件");
  if (model.fields.length >= maxRuleFields) requireSpec(d, "0.2.17");
  if (type === "input") {
    const first = !model.fields.some((f) => f.type === "text"),
      id = uid("field");
    if (first && d.tables.collections) model.nameField = id;
    model.fields.splice(
      first && !d.tables.collections ? 0 : model.fields.length,
      0,
      {
        id,
        type: "text",
        label: first ? "角色名" : nextLabel(d, "新字段"),
        required: first,
        limit: 50,
      },
    );
    return { type, bind: id };
  }
  const first = !model.fields.some((f) => f.type === type);
  const id = d.tables.collections
    ? uid("field")
    : first
      ? type === "roll"
        ? rules.roll.target
        : rules.choice
      : uid("field");
  if (!first || type === "roll") requireSpec(d, "0.2.3");
  if (type === "roll") {
    if (first) {
      delete rules.inactiveRoll;
      rules.roll.target = id;
      rules.roll.rerolls ??= 1;
    } else
      (rules.extraRolls ??= []).push({
        id: uid("roll"),
        target: id,
        expression: "1d6",
        rerolls: 1,
      });
  }
  model.fields.push({
    id,
    type,
    required: true,
    label: nextLabel(d, type === "roll" ? "掷骰结果" : "选项"),
  });
  return { type, bind: id };
}

export function placesForPool(d: Definition, id: string) {
  return d.pages.filter((page) =>
    page.components.some((c) => c.type === "pool" && c.bind === id),
  );
}
// A fee-only account must be available on the same routes as its buyer.
// Mirror its placements and create all references in a single undoable edit.
export function addChargePool(
  d: Definition,
  id: string,
  label: string,
  budget: number,
) {
  const pages = placesForPool(d, id);
  const buyer =
    d.rules.pool.id === id
      ? d.rules.pool
      : d.rules.extraPools?.find((p) => p.id === id);
  if (
    !buyer ||
    !pages.length ||
    pages.some((page) => page.components.length >= 120) ||
    poolRules(d.rules).length >= 120
  )
    return;
  const input = createControl(d, "pool");
  if (input.type !== "pool") return;
  const extra = d.rules.extraPools!.find((p) => p.id === input.bind)!;
  extra.label = label.trim();
  extra.budget = budget;
  extra.spendAll = false;
  extra.targets = [];
  for (const page of pages) {
    const i = page.components.findIndex(
      (c) => c.type === "pool" && c.bind === id,
    );
    page.components.splice(i + 1, 0, { ...input });
  }
  (buyer.jointCosts ??= []).push({ pool: input.bind, cost: 1, basis: "rank" });
  requireSpec(d, "0.2.10");
}

export function createRollSet(
  d: Definition,
  pageId: string,
  rows: { name: string; skill?: string; expression?: string }[],
  expression: string,
  rerolls: number,
  highest: boolean,
) {
  const page = d.pages.find((v) => v.id === pageId)!;
  for (const row of rows) {
    const fieldLabel = nextLabel(d, row.name);
    const c = createControl(d, "roll");
    if (c.type !== "roll") throw Error("掷骰组件类型有误");
    page.components.push(c);
    d.model.fields.find((f) => f.id === c.bind)!.label = fieldLabel;
    const rule = rollRules(d.rules).find((v) => v.target === c.bind)!;
    rule.expression = row.expression ?? expression;
    rule.rerolls = rerolls;
    if (row.skill) rule.skill = row.skill;
    else delete rule.skill;
    if (highest && rerolls) rule.keep = "highest";
    else delete rule.keep;
  }
}
export function removeSkillReferences(d: Definition, id: string) {
  for (const r of rollRules(d.rules)) {
    if (r.skill === id) delete r.skill;
    if (r.pair)
      for (const side of dieKeys)
        if (r.pair[side].record === id) delete r.pair[side].record;
  }
  for (const p of [d.rules.pool, ...(d.rules.extraPools ?? [])])
    if (p.targets) p.targets = p.targets.filter((t) => t.skill !== id);
}
export function removeDefinition(d: Definition, c: Component) {
  if (c.type === "summary" || placed(d, c)) return;
  const { rules, tables } = d;
  const id = c.bind;
  if (cardUses(d, { kind: c.type === "pool" ? "pool" : "field", id }).length)
    return;
  if (
    c.type === "roll" &&
    poolRules(rules).some((p) =>
      budgetLinks(p).some((link) => link.target === id),
    )
  )
    return;
  if (c.type === "pool") {
    const first = rules.pool.id === id;
    if (first) {
      const replacement = rules.extraPools?.shift();
      if (replacement) {
        const { spendAll, ...pool } = replacement;
        rules.pool = pool;
        rules.validation.spendAll = spendAll;
      } else {
        rules.pool = { id, label: "点数池", budget: 0 };
        if (d.tables.collections) rules.inactivePool = true;
        rules.validation.spendAll = true;
      }
    } else if (rules.extraPools)
      rules.extraPools = rules.extraPools.filter((p) => p.id !== id);
    if (!rules.extraPools?.length) delete rules.extraPools;
    for (const m of rules.modifiers ?? []) if (m.pool === id) delete m.pool;
    return;
  }
  if (c.type !== "input") requireSpec(d, "0.2.2");
  if (d.model.nameField === id) delete d.model.nameField;
  if (d.model.subtitleField === id) delete d.model.subtitleField;
  if (d.tables.collections && c.type === "choice") bindTable(d, id, "");
  d.model.fields = d.model.fields.filter((f) => f.id !== id);
  d.pdf.bindings = d.pdf.bindings.filter(
    (b) => b.source !== id || (b.type === "integer" && b.poolValue),
  );
  if (c.type === "roll") {
    if (rules.roll.target === id)
      rules.roll = rules.extraRolls?.shift() ?? {
        id: rules.roll.id,
        target: id,
        expression: "1d6",
      };
    else if (rules.extraRolls)
      rules.extraRolls = rules.extraRolls.filter((r) => r.target !== id);
    if (!rules.extraRolls?.length) delete rules.extraRolls;
    if (d.tables.collections && !d.model.fields.some((f) => f.type === "roll"))
      rules.inactiveRoll = true;
    for (const item of rules.modifiers ?? [])
      if (item.rollTarget === id) delete item.rollTarget;
  }
  if (c.type === "choice" && !d.tables.collections) {
    const removed = new Set(
      tables.choices
        .filter((v) => (v.group ?? rules.choice) === id)
        .map((v) => v.id),
    );
    tables.choices = tables.choices.filter((v) => !removed.has(v.id));
    rules.effects = rules.effects.filter((e) => !removed.has(e.source));
    if (rules.modifiers)
      rules.modifiers = rules.modifiers.filter(
        (m) => !m.identity || !removed.has(m.identity),
      );
    if (rules.choice === id) {
      rules.choice = d.model.fields.find((f) => f.type === "choice")?.id ?? id;
      for (const option of tables.choices)
        if (option.group === rules.choice) delete option.group;
    }
  }
}
// A field may appear on several pages. Keep its stable ID (including plain
// text PDF bindings), and update every component in the same undo step.
export function changeFieldType(
  d: Definition,
  id: string,
  type: "text" | "choice",
) {
  const index = d.model.fields.findIndex((f) => f.id === id);
  const f = d.model.fields[index];
  if (!d.tables.collections || !f || f.type === "roll" || f.type === type)
    return;
  if (usesParameter(d, id)) return;
  if (type === "choice" && remainingRuleFields(d) <= 0) return;
  if (f.type === "choice") {
    if (cardUses(d, { kind: "choice", id }).length) return;
    bindTable(d, id, "");
  }
  if (d.model.nameField === id) delete d.model.nameField;
  const common = { id, label: f.label, required: f.required };
  d.model.fields[index] =
    type === "choice" ? { ...common, type } : { ...common, type, limit: 50 };
  for (const flow of d.flows.subflows ?? [])
    for (const s of flow.steps)
      if ((s.type === "input" || s.type === "choice") && s.bind === id)
        s.type = type === "text" ? "input" : "choice";
  for (const page of d.pages)
    page.components = page.components.map((c) =>
      (c.type === "input" || c.type === "choice") && c.bind === id
        ? { type: type === "text" ? "input" : "choice", bind: id }
        : c,
    );
}
