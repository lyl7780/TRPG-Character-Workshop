import type { Definition } from "../contracts";
import { expandSubflow, subflowById, instanceById } from "../subflows";
import type { CanvasMeta } from "./canvasMeta";
import { testLabel } from "../characterTests";
import { poolRules, rollRules } from "../mechanics";
import { rollTargets } from "../dicePair";
import { binding, controlNames, label } from "./components";
import { kind, ports, title, type Node, type ProjectIssue } from "./project";

export type NodeEntry = {
  id: string;
  name: string;
  type: Node["type"];
  start: boolean;
  notes: string[];
  links: string[];
  details: string[];
};
export type NodeFilter = "all" | "issues" | "missing" | Node["type"];

export function flowIndex(
  def: Definition,
  issues: ProjectIssue[],
  canvas?: CanvasMeta,
): NodeEntry[] {
  const nodes = new Map(def.flows.nodes.map((n) => [n.id, n]));
  const pages = new Map(def.pages.map((p) => [p.id, p]));
  const tables = new Map(def.tables.collections?.map((t) => [t.id, t.name]));
  const fields = new Map(def.model.fields.map((f) => [f.id, f]));
  const pools = new Map(poolRules(def.rules).map((p) => [p.id, p]));
  const rolls = new Map(rollRules(def.rules).map((r) => [r.target, r]));
  const numeric =
    def.tables.collections?.filter((t) => t.kind === "numbers") ?? [];
  const rowTables = new Map(
    numeric.flatMap((t) => t.rows.map((r) => [r.id, t.id] as const)),
  );
  const seen = new Set([def.flows.start]);
  for (const id of seen) {
    const n = nodes.get(id);
    if (n && n.type !== "end")
      for (const to of Object.values(n.out)) if (to) seen.add(to);
  }
  return def.flows.nodes.map((n) => {
    const start = n.id === def.flows.start;
    const name = title(def, n) || n.id;
    const links: string[] = [],
      details: string[] = [];
    const owner = canvas?.groups.find((g) => g.nodes.includes(n.id));
    const note = canvas?.notes.find((item) => item.node === n.id);
    if (owner) {
      details.push("分组 · " + owner.label);
      if (owner.note) details.push("分组备注 · " + owner.note);
    }
    if (note) details.push("作者备注 · " + note.text);
    if (!seen.has(n.id)) links.push("未接入入口");
    // Optional return handles are drawn even when the author has not added a
    // back link. Only real ports on the node can be incomplete.
    if (n.type !== "end") {
      for (const [port, target] of Object.entries(n.out))
        if (!nodes.has(target)) links.push(ports[port] + "出口未连接");
    }
    const notes = issues
      .filter(
        (i) => i.node === n.id || (n.type === "page" && i.page === n.page),
      )
      .map((i) => i.message);
    if (n.type === "page") {
      const page = pages.get(n.page);
      details.push("页面 · " + n.page);
      for (const id of page?.subflows ?? []) {
        const root = subflowById(def, id);
        if (root)
          for (const key of expandSubflow(def, root).entered) {
            const template = instanceById(def, key)?.template;
            if (template)
              details.push(
                "来源子流程 · " +
                  (subflowById(def, template)?.title ?? template),
              );
            details.push(
              "子流程 · " + (subflowById(def, key)?.title ?? key) + " · " + key,
            );
          }
      }
      const sources = new Set<string>();
      for (const c of page?.components ?? []) {
        const id = binding(c);
        const f = c.type === "choice" ? fields.get(id) : undefined;
        if (f?.type === "choice" && f.table) sources.add(f.table);
        const roll = c.type === "roll" && rolls.get(id);
        if (roll)
          for (const row of rollTargets(roll)) {
            const table = rowTables.get(row);
            if (table) sources.add(table);
          }
        const pool = c.type === "pool" && pools.get(id);
        if (pool) {
          if (pool.table) sources.add(pool.table);
          else if (pool.targets)
            for (const item of pool.targets) {
              const table = rowTables.get(item.skill);
              if (table) sources.add(table);
            }
          else
            for (const table of numeric)
              if (!table.noAllocation) sources.add(table.id);
        }
        for (const i of issues)
          if (i.anchor === c.type + ":" + id && !notes.includes(i.message))
            notes.push(i.message);
        const type =
          f?.type === "choice" && f.deck ? "无放回抽取" : controlNames[c.type];
        details.push(
          c.type === "summary"
            ? type
            : type + " · " + label(def, c) + " · " + id,
        );
      }
      for (const source of sources)
        details.push(
          "数据表 · " + (tables.get(source) ?? source) + " · " + source,
        );
    }
    if (n.type === "notice" && n.body) details.push("说明 · " + n.body);
    if (n.type === "branch" && n.when)
      details.push("分支条件 · " + testLabel(def, n.when));
    if (start) details.push("入口");
    return { id: n.id, type: n.type, name, start, notes, links, details };
  });
}

const normalize = (value: string) =>
  value.normalize("NFKC").toLowerCase().trim();
export function findNodes(
  entries: NodeEntry[],
  term: string,
  filter: NodeFilter,
) {
  const keywords = normalize(term).split(/\s+/).filter(Boolean);
  return entries.flatMap((entry) => {
    const { name, id, type, links, notes, details } = entry;
    if (filter === "issues" && !links.length && !notes.length) return [];
    if (filter === "missing" && !links.length) return [];
    if (
      filter !== "all" &&
      filter !== "issues" &&
      filter !== "missing" &&
      filter !== type
    )
      return [];
    const head = normalize([name, id, kind[type]].join(" "));
    const extra = [...details, ...links, ...notes].map((text) => ({
      text,
      key: normalize(text),
    }));
    let match = "";
    for (const key of keywords) {
      if (head.includes(key)) continue;
      const found = extra.find((d) => d.key.includes(key));
      if (!found) return [];
      if (!match) match = found.text;
    }
    return [{ entry, match }];
  });
}
