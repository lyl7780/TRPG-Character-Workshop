import { checkCanvas, removeFromCanvas, type CanvasMeta } from "./canvasMeta";
import { compileModifier } from "../formula";
import {
  modifierPlan,
  ModifierProblem,
  referencesAllowed,
} from "../derivation";
import {
  selectionIssue,
  dataProblem,
  allowsExtensions,
  readerAllowed,
} from "../data";
import { encodePart, expandRules } from "../wire";
import {
  budgetsAllowed,
  diceRange,
  poolProblem,
  poolRules,
  rollRules,
} from "../mechanics";
import {
  projectArchive,
  validCurrentDraft,
  validDraft,
  type DraftFixes,
} from "./projectArchive";
import { strToU8, zipSync } from "fflate";
import {
  type Definition,
  type Page,
  fieldLimitIssue,
  parse,
  schemas,
  usesTables,
  supports,
  appendixIssue,
} from "../contracts";
import { loadMod, readArchive, validate } from "../loader";
import { pricingAllowed } from "../pricing";
import {
  cardFeaturesAllowed,
  minimumCardSpec,
  requirementIssues,
} from "../characterTests";
import { sheetIssues } from "../characterSheet";
import { canvasIssue } from "../cardCanvas";
import { hasCardStyles, styleIssue } from "../cardStyles";
import { profileIssue } from "../cardProfiles";
import { gridIssue, hasGrid } from "../cardGrid";
import { branchIssues, forward } from "../routes";
import { kind } from "../flowLabels";
import { checksAllowed } from "../growthChecks";
import { growthProblem } from "../growth";
import { subflowIssues, subflowsAllowed, callingPages } from "../subflows";
import { lookupProblem } from "../lookup";
import { groupProblem, groupsAllowed } from "../choiceGroups";
import { exclusiveProblem, exclusionsAllowed } from "../exclusions";
import { prerequisitesAllowed } from "../prerequisites";
import { prerequisiteProblem } from "../prerequisiteChecks";
import { thresholdsAllowed } from "../thresholds";
import { thresholdProblem } from "../thresholdChecks";
import { pairProblem, pairsAllowed } from "../dicePair";
import { generationIssue, generatorsAllowed } from "../generation";
import { deckIssue, decksAllowed, minimumDeckSpec } from "../deck";

export type Node = Definition["flows"]["nodes"][number];
export type Point = { x: number; y: number };
export type Project = {
  def: Definition;
  template: Uint8Array;
  layout: Record<string, Point>;
  canvas?: CanvasMeta;
};
export type Change = (apply: (project: Project) => void) => void;
export function requireSpec(
  d: Definition,
  version: Definition["manifest"]["specVersion"],
) {
  if (!supports(d.manifest.specVersion, version))
    d.manifest.specVersion = version;
}
export { kind } from "../flowLabels";
export const ports: Record<string, string> = {
  confirm: "确认",
  back: "返回",
  edit: "修改",
  pass: "通过",
  yes: "满足",
  no: "不满足",
  fail: "未通过",
  done: "复查",
  cancel: "返回调整",
};
export function outlets(node: Node) {
  if (node.type === "end") return [];
  const keys = Object.keys(node.out);
  if (
    (node.type === "page" || node.type === "notice") &&
    !node.out.back &&
    !node.out.edit
  )
    keys.push("back");
  return keys;
}
export function acceptsLink(port: string, type: Node["type"]) {
  if (["back", "edit", "cancel"].includes(port))
    return type === "page" || type === "notice";
  if (port === "fail") return type === "repair" || type === "page";
  if (port === "done") return type === "validate";
  return type !== "repair";
}
export const title = (def: Definition, n: Node) =>
  n.type === "page"
    ? def.pages.find((p) => p.id === n.page)?.title || n.id
    : n.type === "notice" || n.type === "branch"
      ? n.title || n.id
      : kind[n.type];
export const uid = (prefix: string) =>
  prefix + "." + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
export function nextVersion(s: string) {
  const match = /^(\d+\.\d+\.)(\d+)$/.exec(s);
  return match ? match[1] + (BigInt(match[2]) + 1n) : "1.0.0";
}
export function mainPath(def: Definition) {
  const path: Node[] = [];
  let id = def.flows.start;
  const visited = new Set<string>();
  while (!visited.has(id)) {
    visited.add(id);
    const n = def.flows.nodes.find((n) => n.id === id);
    if (!n) break;
    path.push(n);
    if (n.type === "page" || n.type === "notice") id = n.out.confirm;
    else if (n.type === "validate") id = n.out.pass;
    else if (n.type === "branch") id = n.out.yes;
    else break;
  }
  return path;
}

// Put both arms beside one another and delay each join until its longest
// incoming path is placed. The compact grid remains available for partial
// cycles and very large drafts outside the coordinate range.
function arrangeBranches(def: Definition) {
  const nodes = new Map(def.flows.nodes.map((n) => [n.id, n]));
  const incoming = new Map(def.flows.nodes.map((n) => [n.id, 0]));
  for (const node of nodes.values())
    for (const id of forward(node)) {
      if (nodes.has(id)) incoming.set(id, incoming.get(id)! + 1);
    }
  const pending = [def.flows.start],
    depth = new Map<string, number>([[def.flows.start, 0]]);
  const columns: Node[][] = [];
  for (const id of pending) {
    const node = nodes.get(id);
    if (!node || incoming.get(id)) return;
    const rank = depth.get(id)!;
    (columns[rank] ??= []).push(node);
    for (const dest of forward(node)) {
      if (!nodes.has(dest)) continue;
      depth.set(dest, Math.max(depth.get(dest) ?? 0, rank + 1));
      incoming.set(dest, incoming.get(dest)! - 1);
      if (!incoming.get(dest)) pending.push(dest);
    }
  }
  const extra = def.flows.nodes.filter((n) => !pending.includes(n.id));
  if (extra.length) columns.push(extra);
  const lanes = Math.max(2, ...columns.map((c) => c.length));
  if (columns.length > 47 || lanes > 65) return;
  const points: Record<string, Point> = {};
  columns.forEach((col, i) =>
    col.forEach((n, j) => {
      points[n.id] = {
        x: 42 + i * 254,
        y: 98 + (j + (lanes - col.length) / 2) * 176,
      };
    }),
  );
  return points;
}
export function arrange(def: Definition) {
  if (def.flows.nodes.some((n) => n.type === "branch")) {
    const points = arrangeBranches(def);
    if (points) return points;
  }
  const path = mainPath(def);
  const nodes = [...path, ...def.flows.nodes.filter((n) => !path.includes(n))];
  return Object.fromEntries(
    nodes.map((n, i) => {
      const row = Math.floor(i / 3);
      const reverse =
        row % 2 === 1 ||
        (i === path.length &&
          i % 3 === 0 &&
          n.type === "repair" &&
          nodes.length === i + 1);
      const col = reverse ? 2 - (i % 3) : i % 3;
      return [n.id, { x: 54 + col * 272, y: 102 + row * 192 }];
    }),
  );
}
export function connect(
  def: Definition,
  id: string,
  port: string,
  target: string,
) {
  const node = def.flows.nodes.find((n) => n.id === id);
  if (!node || node.type === "end") return;
  const out = node.out as Record<string, string>;
  if (port === "back" || port === "edit") {
    if (node.type !== "page" && node.type !== "notice") return;
    delete out.back;
    delete out.edit;
    if (!target) return;
  } else if (!Object.hasOwn(out, port)) return;
  out[port] = target;
  sortPages(def);
}
export function sortPages(def: Definition) {
  const order = mainPath(def).flatMap((n) =>
    n.type === "page" ? [n.page] : [],
  );
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : Infinity;
  def.pages.sort((a, b) => rank(a.id) - rank(b.id));
}

function freePosition(layout: Project["layout"], near?: Point) {
  const existing = Object.values(layout);
  const free = (x: number, y: number) =>
    !existing.some(
      (pt) => Math.abs(pt.x - x) < 210 && Math.abs(pt.y - y) < 120,
    );
  if (near) {
    // Try the outgoing side first, then adjacent lanes. Imported positions
    // may already be at the edge, so fall back to the normal grid.
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [0, -1],
      [1, -1],
      [-1, 0],
      [-1, 1],
      [-1, -1],
    ]) {
      const x = near.x + dx * 272,
        y = near.y + dy * 192;
      if (x >= 20 && y >= 52 && x <= 11980 && y <= 11980 && free(x, y))
        return { x, y };
    }
  }
  for (let i = 0; ; i++) {
    // After the first 40 rows, try another block to the right. Manually
    // offset cards can obstruct four grid slots each.
    const x = 54 + ((i % 3) + 3 * Math.floor(i / 120)) * 272,
      y = 102 + Math.floor((i % 120) / 3) * 192;
    if (free(x, y)) return { x, y };
  }
}
// Detached nodes are valid in a project draft. Required ports stay empty until
// the author connects them. The published schema always requires real IDs.
export function addNode(p: Project, type: Node["type"], id = uid("step")) {
  const d = p.def;
  const nodes = d.flows.nodes;
  if (nodes.length >= 120) throw Error("流程最多 120 个节点");
  switch (type) {
    case "page": {
      const page = uid("page");
      let number = d.pages.length + 1;
      while (d.pages.some((pg) => pg.title === "页面 " + number)) number++;
      d.pages.push({ id: page, title: "页面 " + number, components: [] });
      if (!nodes.some((n) => n.type === "page")) d.flows.start = id;
      nodes.push({ type, id, page, out: { confirm: "" } });
      break;
    }
    case "notice":
      requireSpec(d, "0.2.0");
      nodes.push({
        type,
        id,
        title: "流程说明",
        body: "",
        out: { confirm: "" },
      });
      break;
    case "branch":
      requireSpec(d, "0.2.8");
      nodes.push({ id, type, title: "条件分支", out: { yes: "", no: "" } });
      break;
    case "validate":
      nodes.push({
        type,
        id,
        rule: d.rules.validation.id,
        out: { pass: "", fail: "" },
      });
      break;
    case "repair":
      nodes.push({ type, id, out: { done: "", cancel: "" } });
      break;
    case "end":
      nodes.push({ type, id, result: "created" });
      break;
  }
  p.layout[id] = freePosition(p.layout);
  return id;
}
// Insert in the confirm path without moving existing cards on the canvas.
// In an entirely blank project the new page and end are enough to start a trial.
export function insertFormPage(
  p: Project,
  title: string,
  after?: string,
): Page {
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

export function detachNode(p: Project, id: string) {
  const d = p.def;
  const removed = d.flows.nodes.find((n) => n.id === id);
  d.flows.nodes = d.flows.nodes.filter((n) => n.id !== id);
  for (const n of d.flows.nodes) {
    if (n.type === "end") continue;
    const out = n.out as Record<string, string>;
    for (const port of Object.keys(out)) {
      if (out[port] !== id) continue;
      if (port === "back" || port === "edit") delete out[port];
      else out[port] = "";
    }
  }
  if (
    removed?.type === "page" &&
    !d.flows.nodes.some((n) => n.type === "page" && n.page === removed.page)
  )
    d.pages = d.pages.filter((pg) => pg.id !== removed.page);
  if (d.flows.start === id)
    d.flows.start =
      d.flows.nodes.find((n) => n.type === "page")?.id ?? "unassigned";
  delete p.layout[id];
  removeFromCanvas(p, id);
}

export function addPage(
  p: Project,
  after: string,
  id: string,
  kind: "page" | "notice" = "page",
) {
  const { def: d } = p;
  const before = d.flows.nodes.find((n) => n.id === after);
  if (d.flows.nodes.length >= 120) throw Error("流程最多 120 个节点");
  if (before?.type !== "page" && before?.type !== "notice")
    throw Error("请先选择页面或说明节点");
  const target = before.out.confirm;
  const dest = d.flows.nodes.find((n) => n.id === target);
  const out = { back: after, confirm: target };
  if (kind === "notice") {
    requireSpec(d, "0.2.0");
    d.flows.nodes.push({
      id,
      type: "notice",
      title: "流程说明",
      body: "请在此填写下一步的规则说明。",
      out,
    });
  } else {
    const page = uid("page");
    d.pages.push({
      id: page,
      title: "新页面",
      components: [{ type: "summary" }],
    });
    d.flows.nodes.push({ id, type: "page", page, out });
  }
  connect(d, after, "confirm", id);
  if (
    (dest?.type === "page" || dest?.type === "notice") &&
    dest.out.back === after
  )
    dest.out.back = id;
  p.layout[id] = freePosition(p.layout, p.layout[after]);
}
export function removePage(p: Project, id: string) {
  const { def: d } = p;
  const n = d.flows.nodes.find((n) => n.id === id);
  if (!n || (n.type !== "page" && n.type !== "notice") || id === d.flows.start)
    return;
  const target = n.out.confirm;
  const previous = n.out.back || n.out.edit || d.flows.start;
  d.flows.nodes = d.flows.nodes.filter((node) => node.id !== id);
  for (const node of d.flows.nodes) {
    if (node.type === "end") continue;
    for (const [key, dest] of Object.entries(node.out))
      if (dest === id)
        (node.out as Record<string, string>)[key] = [
          "edit",
          "back",
          "cancel",
        ].includes(key)
          ? previous
          : target;
  }
  if (
    n.type === "page" &&
    !d.flows.nodes.some((x) => x.type === "page" && x.page === n.page)
  )
    d.pages = d.pages.filter((x) => x.id !== n.page);
  delete p.layout[id];
  removeFromCanvas(p, id);
}

function checkFiles(def: Definition) {
  const files = [
    "manifest.json",
    ...Object.values(def.manifest.files),
    ...(def.pdf.mode === "none" ? [] : [def.pdf.template]),
  ];
  if (new Set(files).size !== files.length) throw Error("工程文件路径重复");
  return files;
}
export type Panel =
  | "工程信息"
  | "车卡流程"
  | "页面布局"
  | "计算与条件"
  | "规则数据"
  | "成卡展示"
  | "PDF 映射";
export type Destination = {
  panel: Panel;
  pdfField?: string;
  pdfWidget?: number;
  node?: string;
  page?: string;
  table?: string;
  row?: string;
  column?: string;
  anchor?: string;
};
export type ProjectIssue = Destination & { message: string };

// Keep the labels and locations together. A renamed page, a translated
// error message or two records with the same name must not redirect a fix.
export function inspectProject(d: Definition): ProjectIssue[] {
  const issues: ProjectIssue[] = [];
  function note(
    message: string,
    panel: Panel,
    where: Omit<Destination, "panel"> = {},
  ) {
    issues.push({ message, panel, ...where });
  }
  const info = (message: string, key: string) =>
    note(message, "工程信息", { anchor: "info:" + key });
  const placement = (id: string, pool = false) => {
    const page = d.pages.find((pg) =>
      pg.components.some(
        (c) =>
          c.type !== "summary" && (c.type === "pool") === pool && c.bind === id,
      ),
    );
    return {
      page: page?.id ?? d.pages[0]?.id,
      anchor: (pool ? "pool:" : "field:") + id,
    };
  };
  const { manifest: m, flows: f } = d;
  if (!m.name.trim()) info("请填写规则包名称", "name");
  if (!m.description.trim() || !m.license.trim())
    info(
      "请在工程信息中填写简介与许可",
      m.description.trim() ? "license" : "description",
    );
  if (!/^[a-zA-Z][\w.-]{0,79}$/.test(m.id))
    info("包标识应以字母开头，只使用英文、数字、点、横线或下划线", "id");
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(m.version))
    info("请填写三段版本号，例如 1.0.0", "version");
  for (const r of rollRules(d.rules)) {
    try {
      diceRange(r.expression);
      const issue = pairProblem(d, r);
      if (issue)
        note("标签双骰 · " + issue, "计算与条件", {
          anchor: "roll:" + r.target,
        });
    } catch (e) {
      const label = d.model.fields.find(
        (field) => field.id === r.target,
      )?.label;
      note(
        (label ? "「" + label + "」" : "") +
          "骰点公式有误 · " +
          (e as Error).message,
        "计算与条件",
        { anchor: "roll:" + r.target },
      );
    }
  }
  if (!d.pages.length)
    note("在车卡流程中添加展示页面，作为车卡入口", "车卡流程");
  else if (!d.model.fields.length)
    note("请先在页面布局添加字段，例如用“文本输入”创建角色名", "页面布局", {
      page: d.pages[0].id,
    });
  for (const field of d.model.fields) {
    if (field.type !== "choice") continue;
    const generator = generationIssue(d, field);
    if (generator?.row) {
      note(generator.message, "规则数据", {
        table: generator.table,
        row: generator.row,
      });
      continue;
    }
    const deck = deckIssue(d, field);
    if (deck?.row) {
      note(deck.message, "规则数据", { table: field.table, row: deck.row });
      continue;
    }
    const issue =
      generator?.message ||
      deck?.message ||
      selectionIssue(d, field) ||
      lookupProblem(d, field) ||
      groupProblem(d, field) ||
      exclusiveProblem(d, field) ||
      prerequisiteProblem(d, field) ||
      thresholdProblem(d, field);
    if (issue) note(issue, "页面布局", placement(field.id));
  }
  for (const pool of poolRules(d.rules)) {
    const issue = poolProblem(d, pool);
    if (!issue) continue;
    const placed = d.pages.some((pg) =>
      pg.components.some((c) => c.type === "pool" && c.bind === pool.id),
    );
    if (placed) note(issue, "计算与条件", { anchor: "pool:" + pool.id });
    else note(issue, "页面布局", placement(pool.id, true));
  }
  if (d.pdf.mode === "editable" && !d.pdf.bindings.length)
    note("请至少绑定一个 PDF 字段", "PDF 映射");
  for (const issue of sheetIssues(d))
    note(issue.message, "成卡展示", { anchor: "sheet:" + issue.id });
  for (const issue of requirementIssues(d))
    note(issue.message, "计算与条件", { anchor: "requirement:" + issue.id });

  const nodes = new Map(f.nodes.map((n) => [n.id, n]));
  const branching = f.nodes.some((n) => n.type === "branch");
  const growthIssue = growthProblem(d);
  if (growthIssue) note(growthIssue, "计算与条件", { anchor: "growth" });
  for (const item of subflowIssues(d)) {
    const page =
      item.page ??
      (item.flow && callingPages(d, item.flow)[0]?.id) ??
      d.pages[0]?.id;
    note(item.message, "页面布局", { page, anchor: "subflows" });
  }
  for (const issue of branchIssues(d))
    note(issue.message, "车卡流程", { node: issue.node });
  const path = mainPath(d);
  const main = new Set(path);
  const reachable = new Set([f.start]);
  for (const id of reachable) {
    const n = nodes.get(id);
    if (n && n.type !== "end")
      for (const to of Object.values(n.out)) if (to) reachable.add(to);
  }
  function flow(n: Node, message: string) {
    note("「" + title(d, n) + "」" + message, "车卡流程", { node: n.id });
  }
  for (const n of f.nodes) {
    if (n.type === "end") continue;
    for (const [port, to] of Object.entries(n.out)) {
      if (!to) flow(n, "的" + ports[port] + "出口未连接");
      else if (to === n.id) flow(n, "不能连接到自身");
      else {
        const target = nodes.get(to);
        if (!target) flow(n, "的" + ports[port] + "出口已失效");
        else if (!acceptsLink(port, target.type)) {
          if (port === "fail")
            flow(n, "未通过校验时，请连接到修复节点或可调整的页面");
          else if (port === "done") flow(n, "的复查出口应指向校验节点");
          else if (["back", "edit", "cancel"].includes(port))
            flow(n, "的返回出口应指向页面或说明");
          else flow(n, "的" + ports[port] + "出口不能连接到修复节点");
        }
      }
    }
    if ((n.type === "page" || n.type === "notice") && n.out.back && n.out.edit)
      flow(n, "同时包含两个回退出口，请只保留一个");
    if (n.type === "notice" && (!n.title.trim() || !n.body.trim()))
      flow(n, "需要填写流程说明的标题和正文");
  }
  if (d.pages.length && nodes.get(f.start)?.type !== "page")
    note("请选择展示页面作为车卡入口", "车卡流程", {
      node: f.nodes.find((n) => n.type === "page")?.id,
    });
  else if (
    path.length &&
    path.at(-1)?.type !== "end" &&
    !issues.some((i) => i.panel === "车卡流程" && i.node === path.at(-1)?.id)
  )
    note("主流程未到达结束节点，请检查确认和通过连线", "车卡流程", {
      node: path.at(-1)?.id,
    });
  // A missing main exit already explains why the rest of the route cannot be
  // reached. Show detached branches once the author has connected that exit.
  for (const n of path.at(-1)?.type === "end" ? f.nodes : []) {
    if (
      !branching &&
      (n.type === "page" || n.type === "notice") &&
      !main.has(n)
    )
      note("主流程缺少页面「" + title(d, n) + "」", "车卡流程", { node: n.id });
    else if (!reachable.has(n.id))
      flow(n, "没有连接到入口，请接入流程或删除该节点");
  }
  for (const p of d.pages) {
    if (!p.title.trim() || !p.components.length)
      note("页面「" + (p.title || p.id) + "」需要标题和组件", "页面布局", {
        page: p.id,
      });
    if (!f.nodes.some((n) => n.type === "page" && n.page === p.id))
      note("页面「" + p.title + "」未连接到主流程", "车卡流程");
  }
  const fields = new Set(
    d.pages.flatMap((p) =>
      p.components.flatMap((c) =>
        c.type === "summary" || c.type === "pool" ? [] : [c.bind],
      ),
    ),
  );
  for (const field of d.model.fields) {
    if (!field.label.trim())
      note("请填写字段名称 · " + field.id, "页面布局", placement(field.id));
    if (!fields.has(field.id))
      note(
        "请在页面布局中放置「" + field.label + "」",
        "页面布局",
        placement(field.id),
      );
  }
  const data = dataProblem(d);
  if (data) issues.push({ ...data, panel: "规则数据" });
  for (const s of [...d.tables.skills, ...d.tables.choices]) {
    if (!s.name.trim() || !s.description.trim())
      note("请补全「" + (s.name || s.id) + "」的名称和说明", "规则数据");
  }
  for (const [i, rule] of (d.rules.modifiers ?? []).entries()) {
    const target = { anchor: "formula:" + rule.id };
    if (!rule.label.trim())
      note("请填写第 " + (i + 1) + " 条条件加值的名称", "计算与条件", target);
    try {
      compileModifier(rule);
    } catch (e) {
      note(
        "条件加值「" + (rule.label || i + 1) + "」 · " + (e as Error).message,
        "计算与条件",
        target,
      );
    }
  }
  if (!issues.some((i) => i.anchor?.startsWith("formula:"))) {
    try {
      modifierPlan(d);
    } catch (e) {
      if (e instanceof ModifierProblem)
        note(e.message, "计算与条件", { anchor: "formula:" + e.id });
    }
  }
  // Only submit structurally complete projects to the strict package loader.
  // Its first low-level error should not hide other actionable draft issues.
  if (!issues.length) {
    const panels: Record<keyof Definition, Panel> = {
      manifest: "工程信息",
      model: "页面布局",
      pages: "页面布局",
      tables: "规则数据",
      rules: "计算与条件",
      flows: "车卡流程",
      pdf: "PDF 映射",
    };
    let target: Panel = "工程信息";
    try {
      for (const k of Object.keys(schemas) as (keyof Definition)[]) {
        target = panels[k];
        parse(k, k, d[k]);
      }
      target = "工程信息";
      checkFiles(d);
      validate(d);
    } catch (e) {
      const message = (e as Error).message;
      const key = (
        Object.keys(d.manifest.files) as (keyof typeof d.manifest.files)[]
      ).find((k) => message.includes(d.manifest.files[k] + "#"));
      note("定义或引用有误 · " + message, key ? panels[key] : target);
    }
  }
  return issues;
}

export function checkProject(d: Definition) {
  return inspectProject(d)[0]?.message ?? "";
}

export async function compile(p: Project) {
  const d = p.def;
  const issue = checkProject(d);
  if (issue) throw Error(issue);
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(JSON.stringify(d.manifest, null, 2)),
  };
  for (const [k, file] of Object.entries(d.manifest.files))
    files[file] = strToU8(
      JSON.stringify(encodePart(d, k as keyof Definition), null, 2),
    );
  if (d.pdf.mode === "editable") files[d.pdf.template] = p.template;
  const bytes = zipSync(files, { mtime: new Date(2026, 0, 1), level: 6 });
  const mod = await loadMod(bytes);
  return { mod, bytes };
}

export async function fromMod(
  data: Uint8Array,
  asStarter = false,
): Promise<Project> {
  const { lock, template, ...def } = await loadMod(data);
  if (lock.recipe)
    throw Error("组合包保留所有来源，不能直接改作工程。请导入其中的基础包。");
  const names = checkFiles(def);
  if (Object.keys(readArchive(data)).some((k) => !names.includes(k)))
    throw Error("此包有当前编辑器无法保存的额外文件，已停止导入。");
  if (asStarter) {
    def.manifest.id = uid("local.mod");
    def.manifest.name = "我的规则";
    def.manifest.version = "1.0.0";
  } else def.manifest.version = nextVersion(lock.version);
  return { def, template, layout: arrange(def) };
}

function checkExportFeatures(def: Definition) {
  const appendix = appendixIssue(def);
  if (appendix) throw Error(appendix.message);
  if (hasGrid(def.model.sheet)) {
    if (!supports(def.manifest.specVersion, "0.2.33"))
      throw Error("成卡数值表格需要规约 0.2.33");
    const issue = gridIssue(def);
    if (issue) throw Error(issue.message);
  }
  if (def.model.sheet?.responsive) {
    if (!supports(def.manifest.specVersion, "0.2.32"))
      throw Error("窄屏排版需要规约 0.2.32");
    const issue = profileIssue(def.model.sheet);
    if (issue) throw Error(issue.message);
  }
  if (def.model.sheet && hasCardStyles(def.model.sheet)) {
    if (!supports(def.manifest.specVersion, "0.2.31"))
      throw Error("成卡样式模板需要规约 0.2.31");
    const problem = styleIssue(def.model.sheet);
    if (problem) throw Error(problem.message);
  }
  if (def.model.sheet?.canvas) {
    if (!supports(def.manifest.specVersion, "0.2.30"))
      throw Error("成卡自由画布需要规约 0.2.30");
    const issue = canvasIssue(def.model.sheet);
    if (issue) throw Error(issue.message);
  }
}
export function packProject(p: Project) {
  const { def, layout, template } = p;
  if (def.flows.instances && !supports(def.manifest.specVersion, "0.2.25"))
    throw Error("为子流程绑定不同内容需要规约 0.2.25");
  if (!allowsExtensions(def)) throw Error("开放数据表扩展需要规约 0.2.26");
  if (!checksAllowed(def)) throw Error("成长检定需要规约 0.2.27");
  if (!generatorsAllowed(def)) throw Error("随机填写需要规约 0.2.29");
  checkExportFeatures(def);
  if (!readerAllowed(def)) throw Error("资料目录设置需要规约 0.2.28");
  if (def.rules.growth && !supports(def.manifest.specVersion, "0.2.24"))
    throw Error("成长需要规约 0.2.24");
  const current = !!def.tables.collections;
  const saved = current
    ? {
        ...def,
        tables: encodePart(def, "tables"),
        rules: encodePart(def, "rules"),
      }
    : def;
  if (
    !validDraft(def) ||
    fieldLimitIssue(def) ||
    !pricingAllowed(def) ||
    !budgetsAllowed(def) ||
    !cardFeaturesAllowed(def) ||
    !subflowsAllowed(def) ||
    !groupsAllowed(def) ||
    !exclusionsAllowed(def) ||
    !prerequisitesAllowed(def) ||
    !thresholdsAllowed(def) ||
    !pairsAllowed(def) ||
    !decksAllowed(def) ||
    (def.rules.inactiveRoll && !!def.rules.roll.pair) ||
    !referencesAllowed(def) ||
    usesTables(def.manifest.specVersion) !== current ||
    (def.rules.inactivePool &&
      !!(
        def.rules.pool.pricing ||
        def.rules.pool.activeWhen ||
        def.rules.pool.budgetRecords ||
        def.rules.pool.limits ||
        def.rules.pool.budgetRoll ||
        def.rules.pool.extraBudgetRolls ||
        def.rules.pool.jointCosts
      )) ||
    (current &&
      (!validCurrentDraft(saved) ||
        def.tables.skills.length ||
        def.tables.choices.length))
  )
    throw Error("工程内容超出编辑器可读取的范围。请撤销最近修改后再备份。");
  const bytes = zipSync({
    "project.json": strToU8(
      JSON.stringify({
        format: current ? "tcw.project/2" : "tcw.project/1",
        def: saved,
        layout,
      }),
    ),
    ...(p.canvas
      ? {
          "canvas.json": strToU8(
            JSON.stringify(checkCanvas(p.canvas, def.flows.nodes)),
          ),
        }
      : {}),
    ...(def.pdf.mode === "none" ? {} : { "template.pdf": template }),
  });
  readArchive(bytes);
  return bytes;
}
export function unpackProject(data: Uint8Array) {
  return openBackup(data);
}
export function previewProject(data: Uint8Array) {
  const fixes: DraftFixes = [];
  const project = openBackup(data, fixes);
  return { project, fixes };
}
function openBackup(data: Uint8Array, fixes?: DraftFixes): Project {
  const { input, template, current, canvas } = projectArchive(data, fixes);
  const def: Definition = current
    ? {
        ...input.def,
        rules: expandRules(input.def.rules),
        tables: { ...input.def.tables, skills: [], choices: [] },
      }
    : input.def;
  if (!subflowsAllowed(def))
    throw Error(
      def.flows.instances
        ? "为子流程绑定不同内容需要规约 0.2.25"
        : "子流程需要规约 0.2.23",
    );
  if (!allowsExtensions(def)) throw Error("开放数据表扩展需要规约 0.2.26");
  if (!checksAllowed(def)) throw Error("成长检定需要规约 0.2.27");
  if (!generatorsAllowed(def)) throw Error("随机填写需要规约 0.2.29");
  checkExportFeatures(def);
  if (!readerAllowed(def)) throw Error("资料目录设置需要规约 0.2.28");
  if (def.rules.growth && !supports(def.manifest.specVersion, "0.2.24"))
    throw Error("成长需要规约 0.2.24");
  if (!pricingAllowed(def)) throw Error("分段购点需要规约 0.2.5");
  if (!groupsAllowed(def)) throw Error("联动选择与分类名额需要规约 0.2.11");
  if (!exclusionsAllowed(def)) throw Error("多选互斥组需要规约 0.2.12");
  if (!prerequisitesAllowed(def)) throw Error("选择前置条件需要规约 0.2.13");
  if (!thresholdsAllowed(def)) throw Error("数值门槛需要规约 0.2.14");
  if (!pairsAllowed(def)) throw Error("标签双骰需要规约 0.2.15");
  if (!decksAllowed(def))
    throw Error("无放回抽取需要规约 " + minimumDeckSpec(def));
  const sizeIssue = fieldLimitIssue(def);
  if (sizeIssue) throw Error(sizeIssue);
  if (def.rules.inactiveRoll && def.rules.roll.pair)
    throw Error("已停用的掷骰不能保留标签双骰");
  if (!referencesAllowed(def))
    throw Error("跨项引用和表分配设置需要规约 0.2.6");
  if (!budgetsAllowed(def))
    throw Error(
      "单项骰点预算需要规约 0.2.7，多来源预算与联合扣费需要规约 0.2.10，按组换算需要规约 0.2.19，最终值预算、分配范围与 PDF 点数池绑定需要规约 0.2.21，点数池启用条件需要规约 0.2.22",
    );
  if (!cardFeaturesAllowed(def))
    throw Error(
      "当前成卡展示、查表、校验或条件分支需要规约 " + minimumCardSpec(def),
    );
  const layout = arrange(def);
  for (const n of def.flows.nodes) {
    const pos = input.layout?.[n.id];
    if (
      pos &&
      [pos.x, pos.y].every((a) => Number.isFinite(a) && a >= 0 && a <= 12000)
    )
      layout[n.id] = { x: pos.x, y: pos.y };
  }
  return { def, layout, template, ...(canvas ? { canvas } : {}) };
}
