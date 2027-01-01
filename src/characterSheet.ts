import type {
  CardItem,
  CardLayout,
  CardSection,
  Definition,
} from "./contracts";
import type { Draft } from "./engine";
import { canvasIssue } from "./cardCanvas";
import { styleIssue } from "./cardStyles";
import { profileIssue } from "./cardProfiles";
import { buildGrid, gridIssue, type GridView } from "./cardGrid";
import { matchesTest, testProblem } from "./characterTests";
import { optionsFor, selectedIds } from "./data";
import { visibleChoices } from "./choiceGroups";
import { visibleDraft } from "./sourceReport";
import {
  balance,
  fundedBudget,
  budgetRange,
  poolRules,
  type Pool,
} from "./mechanics";

export const itemKey = (item: CardItem) => item.kind + ":" + item.source;
export type CardSource = {
  item: CardItem;
  name: string;
  group: string;
  table?: string;
  info?: string;
  base?: number;
  pool?: Pool;
};
export function cardSources(d: Definition) {
  const sources = new Map<string, CardSource>();
  const add = (v: CardSource) => sources.set(itemKey(v.item), v);
  for (const f of d.model.fields) {
    add({
      item: { kind: "field", source: f.id },
      name: f.label,
      group:
        f.type === "text"
          ? "文本字段"
          : f.type === "choice"
            ? "选项列表"
            : "骰点",
    });
  }
  for (const pool of poolRules(d.rules))
    add({
      item: { kind: "pool", source: pool.id },
      name: pool.label,
      group: "点数池",
      pool,
    });
  const members = new Map<string, CardSource[]>();
  for (const table of d.tables.collections ?? []) {
    if (table.kind !== "numbers") continue;
    const rows: CardSource[] = [];
    for (const row of table.rows) {
      if (row.archived) continue;
      const source: CardSource = {
        item: { kind: "record", source: row.id },
        name: row.name,
        group: table.name,
        table: table.id,
        base: row.base,
        info: row.description,
      };
      rows.push(source);
    }
    members.set(table.id, rows);
    if (!rows.length) continue;
    add({
      item: { kind: "table", source: table.id },
      name: table.name,
      group: "整张数值表",
    });
    for (const row of rows) add(row);
  }
  return { sources, members };
}
export type SourceIndex = ReturnType<typeof cardSources>;
export function expandedKeys(idx: SourceIndex, item: CardItem) {
  if (item.kind === "table")
    return (idx.members.get(item.source) ?? []).map((row) => itemKey(row.item));
  return [itemKey(item)];
}
export const maxCardItems = 1200;
export function sectionName(s: CardSection, idx: SourceIndex) {
  if (s.layout === "spotlight") {
    const item = s.items[0];
    return (item && idx.sources.get(itemKey(item))?.name) || "单项特写";
  }
  return s.title?.trim() || "未命名分组";
}
export function sheetIssues(d: Definition) {
  const sheet = d.model.sheet;
  if (!sheet) return [];
  const canvasProblem =
    canvasIssue(sheet) ??
    styleIssue(sheet) ??
    profileIssue(sheet) ??
    gridIssue(d);
  if (canvasProblem) return [canvasProblem];
  const idx = cardSources(d),
    ids = new Set<string>();
  let total = 0;
  return sheet.sections.flatMap((part, index) => {
    const single = part.layout === "spotlight";
    const label = single
      ? sectionName(part, idx)
      : part.title?.trim() || "分组 " + (index + 1);
    const error = (reason: string) => [
      { index, id: part.id, message: "成卡展示「" + label + "」 · " + reason },
    ];
    if (ids.has(part.id)) return error("存在重复的分组标识");
    ids.add(part.id);
    if (single) {
      if (part.items.length !== 1 || part.items[0].kind === "table")
        return error("单项特写需要选择一项内容，可以使用数值表中的单项");
    } else if (!part.title?.trim()) return error("请填写分组标题");
    if (!part.items.length && !part.note?.trim())
      return error("请添加展示内容或说明");
    if (part.when) {
      const issue = testProblem(d, part.when);
      if (issue) return error(issue);
    }
    const seen = new Set<string>();
    for (const [i, item] of part.items.entries()) {
      const source = idx.sources.get(itemKey(item));
      if (!source)
        return error(
          "第 " + (i + 1) + " 项的来源已失效、已归档或表中没有可用记录",
        );
      if ("label" in item && item.label !== undefined && !item.label.trim())
        return error("第 " + (i + 1) + " 项的显示名称为空");
      for (const key of expandedKeys(idx, item)) {
        if (seen.has(key))
          return error(
            "重复展示「" + (idx.sources.get(key)?.name ?? source.name) + "」",
          );
        seen.add(key);
      }
    }
    total += seen.size;
    return total > maxCardItems
      ? error("合计超过 " + maxCardItems + " 项，请精简分组")
      : [];
  });
}

export type CardValue = {
  key: string;
  label: string;
  value: string;
  detail?: string;
  record?: string;
  pool?: string;
  meter?: { remaining: number; budget: number };
  empty: boolean;
};
export type VisibleSection = {
  section: CardSection;
  values: CardValue[];
  table?: GridView;
};
// A layout preview without a trial shows base values and placeholders only.
// Real views use the already accepted snapshot; no modifier, roll or event runs.
export function visibleSections(
  d: Definition,
  sheet: CardLayout,
  draft?: Draft,
): VisibleSection[] {
  const index = cardSources(d);
  const snapshot = draft?.snapshot;
  const current = draft && visibleDraft(d, draft);
  const values = snapshot?.values;
  const read = (key: string) =>
    values && Object.hasOwn(values, key) ? values[key] : undefined;
  const choiceDetails = new Map<string, string>();
  const active = draft && visibleChoices(d, draft);
  function detailFor(id: string) {
    if (!active) return;
    if (!choiceDetails.has(id)) {
      const rows = optionsFor(d, id);
      const ids = selectedIds(active, id);
      const descriptions = ids.flatMap((key) => {
        const row = rows.find((r) => r.id === key);
        return row?.description
          ? [(ids.length > 1 ? row.name + " · " : "") + row.description]
          : [];
      });
      choiceDetails.set(id, descriptions.join("\n"));
    }
    return choiceDetails.get(id);
  }
  // Imported projects may be unfinished. Bound the author preview before
  // expanding whole tables, even when validation already blocks publication.
  let remainingItems = maxCardItems;
  return sheet.sections.flatMap((section) => {
    if (draft && !matchesTest(d, draft, section.when)) return [];
    const single = section.layout === "spotlight";
    const items: CardValue[] = [];
    const used = new Set<string>();
    const tables = section.items.filter((v) => v.kind === "table").length;
    for (const item of section.items) {
      if (single && (item.kind === "table" || items.length)) break;
      if (items.length >= remainingItems) break;
      if (item.kind === "pool" && snapshot?.suspended?.includes(item.source))
        continue;
      const route = snapshot?.route;
      if (
        route &&
        ((item.kind === "field" && !route.fields.includes(item.source)) ||
          (item.kind === "pool" && !route.pools.includes(item.source)))
      )
        continue;
      const src = index.sources.get(itemKey(item));
      if (!src) continue;
      const name = ("label" in item && item.label?.trim()) || src.name;
      const key = itemKey(item);
      if (used.has(key)) continue;
      used.add(key);
      if (item.kind === "pool" && src.pool) {
        const p = src.pool;
        if (!current) {
          const range = budgetRange(d.rules, p);
          const value = p.budgetRecords
            ? "随最终值计算"
            : range.error
              ? "—"
              : range.min === range.max
                ? range.max
                : String(range.min) + " – " + range.max;
          items.push({
            key,
            label: name,
            value: single ? String(value) : "预算 " + value,
            empty: false,
          });
        } else {
          const budget = fundedBudget(
            d.rules,
            p,
            current.rolls,
            current.snapshot.values,
          );
          if (budget === undefined) {
            items.push({
              key,
              pool: p.id,
              label: name,
              value: "—",
              empty: true,
            });
            continue;
          }
          const remaining = balance(d.rules, current, p);
          items.push({
            key,
            pool: p.id,
            label: name,
            value: single
              ? String(remaining)
              : "剩余 " + remaining + " / " + budget,
            empty: false,
            ...(!single ? { meter: { remaining, budget } } : {}),
          });
        }
      } else if (item.kind === "field") {
        const value = read(item.source);
        const empty = !String(value ?? "").trim();
        items.push({
          key,
          label: name,
          value: empty ? "—" : String(value),
          empty,
          detail:
            !single && section.details ? detailFor(item.source) : undefined,
        });
      } else if (item.kind === "table" || item.kind === "record") {
        const records =
          item.kind === "table"
            ? (index.members.get(item.source) ?? [])
            : [src];
        for (const row of records) {
          if (items.length >= remainingItems) break;
          if (item.kind === "table") {
            if (used.has(itemKey(row.item))) continue;
            used.add(itemKey(row.item));
          }
          const record = row.item.source;
          const value = draft ? read(record) : row.base;
          const label =
            item.kind === "record"
              ? name
              : tables > 1
                ? row.group + " · " + row.name
                : row.name;
          items.push({
            key: itemKey(row.item),
            label,
            record,
            value:
              typeof value !== "number"
                ? "—"
                : (item.signed && value > 0 ? "+" : "") + value,
            empty: value === undefined,
            detail: !single && section.details ? row.info : undefined,
          });
        }
      }
    }
    remainingItems -= items.length;
    const shown =
      draft && section.hideEmpty ? items.filter((v) => !v.empty) : items;
    return shown.length || (!single && section.note?.trim()) || !draft
      ? [
          {
            section,
            values: shown,
            ...(section.grid
              ? { table: buildGrid(d, section, shown, draft) }
              : {}),
          },
        ]
      : [];
  });
}
