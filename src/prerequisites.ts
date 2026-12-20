import { supports, type Definition } from "./contracts";
import { numberInputs } from "./thresholds";
import {
  optionsFor,
  selectedIds,
  selection,
  type Picks,
  type Selection,
} from "./data";

export type Prerequisite = NonNullable<Selection["prerequisites"]>[number];
export type GatedField = Selection & { prerequisites: Prerequisite[] };
export const gatedFields = (d: Definition) =>
  d.model.fields.filter(
    (f): f is GatedField => f.type === "choice" && !!f.prerequisites,
  );
export const prerequisitesAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, "0.2.13") || !gatedFields(d).length;

// Category links and prerequisites form one dependency graph. A cycle can
// span either kind of edge, even if each feature alone appears acyclic.
export function choiceSources(f: Selection) {
  const sources = new Set(f.prerequisites?.map((p) => p.source));
  if (f.groupBy?.source) sources.add(f.groupBy.source);
  return sources;
}
export function controlSources(d: Definition, f: Selection) {
  const links = numberInputs(d, f);
  for (const key of choiceSources(f)) links.fields.add(key);
  return links;
}
export function wouldCycle(d: Definition, id: string, source: string) {
  const seen = new Set<string>();
  const pending = [source];
  while (pending.length) {
    const key = pending.pop()!;
    if (key === id) return true;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = selection(d, key);
    if (f) pending.push(...controlSources(d, f).fields);
  }
  return false;
}

export const requirementModes = {
  any: "满足任一项",
  all: "满足全部",
  none: "均未选择",
};
export function describeRequirement(
  d: Definition,
  r: Prerequisite,
  options = r.options,
) {
  const names = new Map(optionsFor(d, r.source).map((o) => [o.id, o.name]));
  const label = selection(d, r.source)?.label ?? "来源已失效";
  const list =
    options
      .slice(0, 4)
      .map((key) => "「" + (names.get(key) ?? "已失效") + "」")
      .join("、") + (options.length > 4 ? "等 " + options.length + " 项" : "");
  if (r.match === "none") return "「" + label + "」不能包含" + list;
  if (options.length === 1) return "「" + label + "」需选" + list;
  return (
    "「" +
    label +
    "」" +
    (r.match === "all" ? "需同时选择" : "需至少选一项 · ") +
    list
  );
}

// Read only the already resolved, active sources. Each row may have several
// requirements, all of which must hold. Track failures by rule, not by cell.
export function unmetPrerequisites(f: Selection, state: Picks) {
  const unmet = new Map<string, Prerequisite[]>();
  const sets = new Map<string, Set<string>>();
  for (const rule of f.prerequisites ?? []) {
    if (!sets.has(rule.source))
      sets.set(rule.source, new Set(selectedIds(state, rule.source)));
    const ids = sets.get(rule.source)!;
    const found = (key: string) => ids.has(key);
    const ok =
      rule.match === "all"
        ? rule.options.every(found)
        : rule.match === "none"
          ? !rule.options.some(found)
          : rule.options.some(found);
    if (ok) continue;
    for (const id of rule.rows) {
      if (!unmet.has(id)) unmet.set(id, []);
      unmet.get(id)!.push(rule);
    }
  }
  return unmet;
}
export function requirementReasons(d: Definition, f: Selection, state: Picks) {
  const labels = new Map<Prerequisite, string>();
  const blocked = new Map<string, string>();
  for (const [id, unmet] of unmetPrerequisites(f, state)) {
    const first = unmet[0];
    if (!labels.has(first)) {
      const selected = new Set(selectedIds(state, first.source));
      const options =
        first.match === "any"
          ? first.options
          : first.options.filter(
              (key) => selected.has(key) === (first.match === "none"),
            );
      labels.set(
        first,
        (first.hint ? first.hint + " · " : "") +
          describeRequirement(d, first, options),
      );
    }
    blocked.set(
      id,
      labels.get(first)! +
        (unmet.length > 1
          ? "（另有 " + (unmet.length - 1) + " 条未满足）"
          : ""),
    );
  }
  return blocked;
}
