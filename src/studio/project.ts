import { selectionIssue, dataIssue } from "../data";
import { encodePart, expandRules } from "../wire";
import { diceRange, poolProblem, poolRules, rollRules } from "../mechanics";
import Ajv from "ajv";
import { strFromU8, strToU8, zipSync } from "fflate";
import {
  type Definition,
  parse,
  schemas,
  tableSchema,
  rulesSchema,
} from "../contracts";
import { loadMod, readArchive, validate } from "../loader";

export type Node = Definition["flows"]["nodes"][number];
export type Point = { x: number; y: number };
export type Project = {
  def: Definition;
  template: Uint8Array;
  layout: Record<string, Point>;
};
export type Change = (apply: (project: Project) => void) => void;
export function requireSpec(
  d: Definition,
  version: Definition["manifest"]["specVersion"],
) {
  const versions = ["0.1.0", "0.2.0", "0.2.1", "0.2.2", "0.2.3", "0.2.4"];
  if (versions.indexOf(d.manifest.specVersion) < versions.indexOf(version))
    d.manifest.specVersion = version;
}
export const kind = {
  page: "展示页面",
  notice: "流程说明",
  validate: "完成校验",
  repair: "修复问题",
  end: "创建完成",
};
export const ports: Record<string, string> = {
  confirm: "确认",
  back: "返回",
  edit: "修改",
  pass: "通过",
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
    : n.type === "notice"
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
    else break;
  }
  return path;
}

export function arrange(def: Definition) {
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
  for (let i = 0; ; i++) {
    const x = 54 + (i % 3) * 272,
      y = 102 + Math.floor(i / 3) * 192;
    if (
      !Object.values(p.layout).some(
        (pt) => Math.abs(pt.x - x) < 210 && Math.abs(pt.y - y) < 120,
      )
    ) {
      p.layout[id] = { x, y };
      break;
    }
  }
  return id;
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
}

export function addPage(
  p: Project,
  after: string,
  id: string,
  kind: "page" | "notice" = "page",
) {
  const { def: d } = p;
  const before = d.flows.nodes.find((n) => n.id === after);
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
  p.layout = arrange(d);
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
export function checkProject(d: Definition) {
  if (!d.manifest.name.trim()) return "请填写规则包名称";
  if (!d.manifest.description.trim() || !d.manifest.license.trim())
    return "请在工程信息中填写简介与许可";
  if (!d.rules.pool.label.trim()) return "请在计算与条件中填写点数池名称";
  if (!/^[a-zA-Z][\w.-]{0,79}$/.test(d.manifest.id))
    return "包标识应以字母开头，只使用英文、数字、点、横线或下划线";
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(d.manifest.version))
    return "请填写三段版本号，例如 1.0.0";
  for (const r of rollRules(d.rules)) {
    try {
      diceRange(r.expression);
    } catch (e) {
      const label = d.model.fields.find((f) => f.id === r.target)?.label;
      return (
        (label ? "「" + label + "」" : "") +
        "骰点公式有误 · " +
        (e as Error).message
      );
    }
  }
  if (!d.pages.length) return "在车卡流程中添加展示页面，作为车卡入口";
  if (!d.model.fields.length)
    return "请先在页面布局添加字段，例如用“文本输入”创建角色名";
  for (const field of d.model.fields)
    if (field.type === "choice") {
      const issue = selectionIssue(d, field);
      if (issue) return issue;
    }
  for (const pool of poolRules(d.rules)) {
    const issue = poolProblem(d, pool);
    if (issue) return issue;
  }
  if (d.pdf.mode === "editable" && !d.pdf.bindings.length)
    return "请至少绑定一个 PDF 字段";
  for (const n of d.flows.nodes) {
    if (n.type === "end") continue;
    const open = Object.entries(n.out).find(([, value]) => !value);
    if (open)
      return "「" + title(d, n) + "」的" + ports[open[0]] + "出口未连接";
  }
  const path = mainPath(d);
  if (path.at(-1)?.type !== "end")
    return "主流程未到达结束节点，请检查确认和通过连线";
  for (const n of d.flows.nodes) {
    if (n.type === "notice" && (!n.title.trim() || !n.body.trim()))
      return "请填写流程说明的标题和正文";
    if ((n.type === "page" || n.type === "notice") && !path.includes(n))
      return "主流程缺少页面「" + title(d, n) + "」";
    if (n.type === "end") continue;
    if ((n.type === "page" || n.type === "notice") && n.out.back && n.out.edit)
      return "「" + title(d, n) + "」同时包含两个回退出口，请只保留一个";
    for (const [key, to] of Object.entries(n.out)) {
      if (to === n.id) return "「" + title(d, n) + "」不能连接到自身";
      if (!to) return "「" + title(d, n) + "」的" + ports[key] + "出口未连接";
      const target = d.flows.nodes.find((v) => v.id === to);
      if (!target) return "「" + title(d, n) + "」有失效的出口";
      if (
        ["back", "edit", "cancel"].includes(key) &&
        target.type !== "page" &&
        target.type !== "notice"
      )
        return "「" + title(d, n) + "」的返回出口应指向页面或说明";
      if (key === "fail" && target.type !== "page" && target.type !== "repair")
        return "未通过校验时，请连接到修复节点或可调整的页面";
      if (key === "done" && target.type !== "validate")
        return "修复后的复查出口应指向校验节点";
    }
  }
  for (const p of d.pages) {
    if (!p.title.trim() || !p.components.length)
      return "页面「" + (p.title || p.id) + "」需要标题和组件";
    if (!path.some((n) => n.type === "page" && n.page === p.id))
      return "页面「" + p.title + "」未连接到主流程";
  }
  const components = d.pages.flatMap((p) => p.components);
  for (const f of d.model.fields) {
    if (!f.label.trim()) return "请填写字段名称 · " + f.id;
    if (!components.some((c) => c.type !== "summary" && c.bind === f.id))
      return "请在页面布局中放置「" + f.label + "」";
  }

  const problem = dataIssue(d);
  if (problem) return problem;
  for (const s of [...d.tables.skills, ...d.tables.choices]) {
    if (!s.name.trim() || !s.description.trim())
      return "请补全「" + (s.name || s.id) + "」的名称和说明";
  }
  try {
    for (const k of Object.keys(schemas) as (keyof Definition)[])
      parse(k, k, d[k]);
    checkFiles(d);
    validate(d);
  } catch (e) {
    return "定义或引用有误 · " + (e as Error).message;
  }
  return "";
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

// An unfinished project may have empty labels and temporarily invalid formulas.
// Keep structural checks, typed node/port definitions and archive paths intact.
const shape = JSON.parse(JSON.stringify(schemas));
shape.manifest.properties.id = { type: "string", maxLength: 100 };
shape.manifest.properties.version = { type: "string", maxLength: 64 };
shape.rules.properties.roll.properties.expression = {
  type: "string",
  maxLength: 64,
};
shape.rules.properties.extraRolls.items.properties.expression =
  shape.rules.properties.roll.properties.expression;
shape.pages.items.properties.components.minItems = 0;
shape.pages.minItems = 0;
shape.model.properties.fields.minItems = 0;
shape.flows.properties.nodes.minItems = 0;
for (const branch of shape.flows.properties.nodes.items.anyOf) {
  const out = branch.properties.out;
  if (out)
    for (const [key, value] of Object.entries(out.properties))
      if (out.required?.includes(key))
        out.properties[key] = { anyOf: [value, { const: "" }] };
}
shape.pdf.properties.bindings.minItems = 0;
const draftValidator = (parts: typeof shape) =>
  new Ajv({ ownProperties: true }).compile(
    JSON.parse(
      JSON.stringify(
        {
          type: "object",
          properties: parts,
          required: Object.keys(parts),
          additionalProperties: false,
        },
        (key, v) => (key === "minLength" ? undefined : v),
      ),
    ),
  );
const validDraft = draftValidator(shape);
const validCurrentDraft = draftValidator({
  ...shape,
  tables: tableSchema,
  rules: rulesSchema,
});
export function packProject(p: Project) {
  const { def, layout, template } = p;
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
    (current &&
      (!validCurrentDraft(saved) ||
        def.manifest.specVersion !== "0.2.4" ||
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
    ...(def.pdf.mode === "none" ? {} : { "template.pdf": template }),
  });
  readArchive(bytes);
  return bytes;
}
export function unpackProject(data: Uint8Array): Project {
  const files = readArchive(data);
  const input = JSON.parse(strFromU8(files["project.json"]));
  const current = input?.format === "tcw.project/2";
  const noPdf = input?.def?.pdf?.mode === "none";
  const template = noPdf ? new Uint8Array() : files["template.pdf"];
  if (
    (current
      ? input.def?.manifest?.specVersion !== "0.2.4" ||
        !validCurrentDraft(input.def)
      : input?.format !== "tcw.project/1" ||
        !validDraft(input.def) ||
        input.def.manifest.specVersion === "0.2.4" ||
        input.def.tables.collections) ||
    !template ||
    (!noPdf && strFromU8(template.slice(0, 5)) !== "%PDF-") ||
    Object.keys(files).length !== (noPdf ? 1 : 2)
  )
    throw Error("工程不完整或格式不支持");
  const def: Definition = current
    ? {
        ...input.def,
        rules: expandRules(input.def.rules),
        tables: { ...input.def.tables, skills: [], choices: [] },
      }
    : input.def;
  const layout = arrange(def);
  for (const n of def.flows.nodes) {
    const pos = input.layout?.[n.id];
    if (
      pos &&
      [pos.x, pos.y].every((a) => Number.isFinite(a) && a >= 0 && a <= 12000)
    )
      layout[n.id] = { x: pos.x, y: pos.y };
  }
  return { def, layout, template };
}
