import Ajv from "ajv";
import { Type as T, type Static } from "@sinclair/typebox";
import type { Project, Point } from "./project";

export const tones = {
  blue: "天蓝",
  green: "松绿",
  gold: "琥珀",
  purple: "藤紫",
  red: "珊瑚",
};
export const noteLimit = 600;
export const labelLimit = 48;
const strict = { additionalProperties: false };
const id = T.String({ pattern: "^[A-Za-z][a-zA-Z0-9_.-]*$", maxLength: 80 });
const text = T.String({ maxLength: noteLimit });
const schema = T.Object(
  {
    format: T.Literal("tcw.canvas/1"),
    groups: T.Array(
      T.Object(
        {
          id,
          label: T.String({ minLength: 1, maxLength: labelLimit }),
          color: T.Union([
            T.Literal("blue"),
            T.Literal("green"),
            T.Literal("gold"),
            T.Literal("purple"),
            T.Literal("red"),
          ]),
          note: text,
          nodes: T.Array(id, { minItems: 1, maxItems: 120, uniqueItems: true }),
        },
        strict,
      ),
      { maxItems: 120 },
    ),
    notes: T.Array(T.Object({ node: id, text }, strict), { maxItems: 120 }),
  },
  strict,
);
export type CanvasMeta = Static<typeof schema>;
export type FlowGroup = CanvasMeta["groups"][number];
const valid = new Ajv({ ownProperties: true }).compile<CanvasMeta>(schema);
const normalized = (s: string) => s.trim().normalize("NFKC").toLowerCase();

export function checkCanvas(
  value: unknown,
  nodes: readonly { id: string }[],
): CanvasMeta {
  if (!valid(value)) throw Error("分组或备注的格式无效");
  const available = new Set(nodes.map((n) => n.id));
  const notes = new Set<string>(),
    members = new Set<string>(),
    labels = new Set<string>(),
    groups = new Set<string>();
  for (const note of value.notes) {
    if (note.text.length > noteLimit) throw Error("节点备注超过字数限制");
    if (!available.has(note.node) || notes.has(note.node))
      throw Error("备注引用的节点不存在或重复");
    notes.add(note.node);
  }
  for (const group of value.groups) {
    if (group.label.length > labelLimit || group.note.length > noteLimit)
      throw Error("分组内容超过字数限制");
    const key = normalized(group.label);
    if (!key || labels.has(key) || groups.has(group.id))
      throw Error("分组名称为空或分组重复");
    groups.add(group.id);
    labels.add(key);
    for (const node of group.nodes) {
      if (!available.has(node) || members.has(node))
        throw Error("分组中的节点不存在或被重复分组");
      members.add(node);
    }
  }
  return value;
}
function ensure(p: Project): CanvasMeta {
  return (p.canvas ??= { format: "tcw.canvas/1", groups: [], notes: [] });
}
function prune(p: Project) {
  if (!p.canvas?.groups.length && !p.canvas?.notes.length) delete p.canvas;
}
export function setNote(p: Project, id: string, text: string) {
  if (!p.def.flows.nodes.some((n) => n.id === id) || text.length > noteLimit)
    throw Error("请检查备注和所属节点");
  const data = ensure(p);
  const current = data.notes.find((n) => n.node === id);
  if (!text) data.notes = data.notes.filter((n) => n.node !== id);
  else if (current) current.text = text;
  else data.notes.push({ node: id, text });
  prune(p);
}
export function removeFromCanvas(p: Project, id: string) {
  const data = p.canvas;
  if (!data) return;
  data.notes = data.notes.filter((note) => note.node !== id);
  for (const group of data.groups)
    group.nodes = group.nodes.filter((n) => n !== id);
  data.groups = data.groups.filter((group) => group.nodes.length);
  prune(p);
}
export function disband(p: Project, group: string) {
  if (!p.canvas) return;
  p.canvas.groups = p.canvas.groups.filter((g) => g.id !== group);
  prune(p);
}
export function groupIssue(p: Project, item: FlowGroup) {
  const label = normalized(item.label);
  const groups = p.canvas?.groups ?? [];
  const existing = groups.find((g) => g.id === item.id);
  if (!label || item.label.length > labelLimit)
    return "请填写 1 至 " + labelLimit + " 字的分组名称";
  if (groups.some((g) => g.id !== item.id && normalized(g.label) === label))
    return "已有同名分组，请换一个名称";
  if (!item.nodes.length || (!existing && item.nodes.length < 2))
    return existing ? "请至少保留一个节点，或解散分组" : "请至少选择两个节点";
  if (
    groups.some(
      (g) => g.id !== item.id && g.nodes.some((id) => item.nodes.includes(id)),
    )
  )
    return "所选节点已在其他分组中";
  return "";
}
export function saveGroup(p: Project, item: FlowGroup) {
  const issue = groupIssue(p, item);
  if (issue) throw Error(issue);
  const next = { ...item, label: item.label.trim(), nodes: [...item.nodes] };
  const data = p.canvas ?? {
    format: "tcw.canvas/1" as const,
    groups: [],
    notes: [],
  };
  const index = data.groups.findIndex((g) => g.id === item.id);
  const groups = data.groups.slice();
  if (index === -1) groups.push(next);
  else groups[index] = next;
  p.canvas = checkCanvas({ ...data, groups }, p.def.flows.nodes);
}
export function findGroup(p: Project, id: string) {
  return p.canvas?.groups.find((g) => g.nodes.includes(id));
}
export function freeMembers(p: Project) {
  return (
    p.def.flows.nodes.length -
    (p.canvas?.groups.reduce((n, g) => n + g.nodes.length, 0) ?? 0)
  );
}

// A line in the folded view can represent several distinct exits. List the
// real endpoints independently so that each one can still be inspected.
export function groupConnections(p: Project) {
  type Edge = { source: string; port: string; target: string };
  const owners = new Map<string, string>();
  const edges = new Map<string, Edge[]>();
  for (const g of p.canvas?.groups ?? []) {
    edges.set(g.id, []);
    for (const node of g.nodes) owners.set(node, g.id);
  }
  for (const n of p.def.flows.nodes) {
    if (n.type === "end") continue;
    const a = owners.get(n.id);
    for (const [port, target] of Object.entries(n.out)) {
      if (!target || !Object.hasOwn(p.layout, target)) continue;
      const b = owners.get(target);
      if (a === b) continue;
      const edge = { source: n.id, port, target };
      if (a) edges.get(a)!.push(edge);
      if (b) edges.get(b)!.push(edge);
    }
  }
  return edges;
}

// The folded graph uses virtual keys that cannot appear in an authored ID.
// Visible nodes retain their editor coordinates. No runtime nodes are added.
export function foldedGraph(p: Project, closed: ReadonlySet<string>) {
  const aliases = new Map<string, string>();
  const groups = new Map<string, FlowGroup>();
  const layout: Record<string, Point> = {};
  for (const g of p.canvas?.groups ?? []) {
    if (!closed.has(g.id)) continue;
    const key = "#" + g.id;
    groups.set(key, g);
    for (const id of g.nodes) {
      aliases.set(id, key);
      const a = p.layout[id],
        b = layout[key];
      if (!b || a.y < b.y || (a.y === b.y && a.x < b.x)) layout[key] = a;
    }
  }
  type Line = { from: string; to: string; ports: string[] };
  const lines = new Map<string, Line>();
  const internal = new Map<string, number>();
  for (const n of p.def.flows.nodes) {
    const from = aliases.get(n.id) ?? n.id;
    if (!aliases.has(n.id)) layout[from] = p.layout[n.id];
    if (n.type === "end") continue;
    for (const [port, target] of Object.entries(n.out)) {
      if (!target || !Object.hasOwn(p.layout, target)) continue;
      const to = aliases.get(target) ?? target;
      if (from === to) {
        internal.set(from, (internal.get(from) ?? 0) + 1);
        continue;
      }
      const returning = ["back", "edit", "cancel"].includes(port);
      const key = [
        from,
        to,
        groups.has(from) || groups.has(to) ? returning : port,
      ].join(":");
      const line: Line = lines.get(key) ?? { from, to, ports: [] };
      line.ports.push(port);
      lines.set(key, line);
    }
  }
  return { layout, groups, aliases, internal, lines: [...lines.values()] };
}
