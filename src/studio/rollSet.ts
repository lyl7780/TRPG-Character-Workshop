import type { Definition, Page } from "../contracts";
import { numericRows } from "../data";
import { rollTargets } from "../dicePair";
import { diceRange, rollRules } from "../mechanics";
import { addNode, connect, type Project } from "./project";

export function rollChoices(d: Definition, table?: string) {
  const rows = numericRows(d, table);
  const rules = rollRules(d.rules);
  const taken = new Set(rules.flatMap(rollTargets));
  const bound = rows.flatMap((row) =>
    rules
      .filter((r) => rollTargets(r).includes(row.id))
      .map((rule) => ({
        row,
        rule,
        page: d.pages.find((p) =>
          p.components.some((c) => c.type === "roll" && c.bind === rule.target),
        ),
        label:
          d.model.fields.find((f) => f.id === rule.target)?.label ??
          rule.target,
      })),
  );
  return {
    available: rows.filter((row) => !taken.has(row.id)),
    bound,
    size: rows.length,
  };
}

export function rollRange(expression: string) {
  try {
    const { min, max } = diceRange(expression);
    return { min, max, error: "" };
  } catch (e) {
    return { min: 0, max: 0, error: (e as Error).message };
  }
}

// Insert in the confirm path without moving existing cards on the canvas.
// In an entirely blank project the new page and end are enough to start a trial.
export function newRollPage(p: Project, title: string, after?: string): Page {
  const d = p.def;
  const nodes = d.flows.nodes;
  const empty = nodes.length === 0;
  const previous = nodes.find((n) => n.id === after);
  if (after && previous?.type !== "page" && previous?.type !== "notice")
    throw Error("插入位置已失效");
  const id = addNode(p, "page");
  const page = d.pages.at(-1)!;
  page.title = title.trim();
  if (previous && (previous.type === "page" || previous.type === "notice")) {
    const target = previous.out.confirm;
    const dest = nodes.find((n) => n.id === target);
    connect(d, id, "back", previous.id);
    connect(d, id, "confirm", target);
    connect(d, previous.id, "confirm", id);
    if (
      (dest?.type === "page" || dest?.type === "notice") &&
      dest.out.back === previous.id
    )
      connect(d, dest.id, "back", id);
  } else if (empty) {
    connect(d, id, "confirm", addNode(p, "end"));
  } else if (nodes.length === 2 && nodes[0].type === "end") {
    connect(d, id, "confirm", nodes[0].id);
  }
  return page;
}
