import { fieldRoom, type Definition, type Page } from "../contracts";
import { optionKey, selection, titleField } from "../data";
import type { TemplateField, TemplateInfo } from "../pdf";
import { reviewBindings } from "../pdfPlan";
import { bindField, bindingLimit, inputLimit } from "./mappingData";
import { insertFormPage, type Project } from "./project";
import { addRecord, newTable } from "./records";
import { createControl, createRollSet, nextLabel } from "./components";
import { rollRange } from "./rollSet";

export type FormItem = {
  field: string;
  label: string;
  kind: "input" | "roll" | "option" | "name";
};
export type FormSettings = {
  page: string;
  after: string;
  title: string;
  pageSize: number;
  expression: string;
  rerolls: number;
  highest: boolean;
  group: string;
  mode: "free" | "single" | "limit";
  max: number;
  required: boolean;
};
export function formSettings(d: Definition, page: string): FormSettings {
  const current = d.pages.find((pg) => pg.id === page) ?? d.pages[0];
  const nodes = insertionPoints(d);
  return {
    page: current?.id ?? "",
    after:
      nodes.find((n) => n.type === "page" && n.page === current?.id)?.id ??
      nodes[0]?.id ??
      "",
    title: "角色资料",
    pageSize: 24,
    expression: "3d6",
    rerolls: 1,
    highest: false,
    group: "自选项目",
    mode: "free",
    max: 1,
    required: false,
  };
}
export const insertionPoints = (d: Definition) =>
  d.flows.nodes.filter((n) => n.type === "page" || n.type === "notice");
export function itemFor(field: TemplateField): FormItem {
  return {
    field: field.name,
    label: field.name.trim(),
    kind: field.checkbox ? "option" : "input",
  };
}
export function availableName(d: Definition) {
  const role = titleField(d);
  if (
    role?.type === "text" &&
    !d.pdf.bindings.some((b) => b.source === role.id)
  )
    return role;
}
type Row = FormItem & { pdf: TemplateField };
type Control =
  { kind: "input" | "roll"; row: Row } | { kind: "group"; rows: Row[] };

// Free checks can all be selected independently, so use a separate group per
// PDF page and split long runs. A single-choice or capped list stays together.
function controlsFor(rows: Row[], mode: FormSettings["mode"]) {
  const controls: Control[] = [];
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    if (row.kind === "name") continue;
    if (row.kind !== "option") {
      controls.push({ kind: row.kind, row });
      continue;
    }
    const page = mode === "free" ? row.pdf.pages[0] : 0;
    let group = groups.get(page);
    if (!group || (mode === "free" && group.length >= 120)) {
      group = [];
      groups.set(page, group);
      controls.push({ kind: "group", rows: group });
    }
    group.push(row);
  }
  return controls;
}
export function formControlCount(
  items: FormItem[],
  fields: Map<string, TemplateField>,
  mode: FormSettings["mode"],
) {
  return controlsFor(
    items.map((item) => ({ ...item, pdf: fields.get(item.field)! })),
    mode,
  ).length;
}
function numberIn(value: number, max: number, min = 1) {
  return Number.isInteger(value) && value >= min && value <= max;
}
function checkTitle(name: string, description: string) {
  if (!name.trim() || name.trim().length > 100)
    throw Error("请填写 1 至 100 字的" + description);
}
// Generate into a private draft. Nothing in the live editor is modified until
// the author has reviewed the exact new pages, components and bindings.
export function prepareFormBatch(
  base: Project,
  info: TemplateInfo,
  items: FormItem[],
  cfg: FormSettings,
) {
  const d = base.def;
  if (!d.tables.collections) throw Error("请先将工程转换为自定义数据表");
  if (d.pdf.mode !== "editable" || !base.template.length)
    throw Error("请先添加可填 PDF");
  if (!items.length) throw Error("请先选择未绑定的 PDF 字段");
  if (d.pdf.bindings.length + items.length > 1024)
    throw Error("每份 PDF 最多绑定 1024 项，请减少本次选择");
  const existing = new Set(d.pdf.bindings.map((b) => b.field));
  const fields = new Map(info.fields.map((f) => [f.name, f]));
  const rows = items.map((item, i) => {
    const pdf = fields.get(item.field);
    if (!pdf) throw Error("找不到 PDF 字段「" + item.field + "」");
    if (existing.has(item.field))
      throw Error("「" + item.field + "」已有绑定或重复选择");
    existing.add(item.field);
    const issue = bindingLimit(d, pdf);
    if (issue) throw Error(issue);
    if (pdf.checkbox !== (item.kind === "option"))
      throw Error("「" + item.field + "」的字段类型不匹配");
    if (
      item.kind !== "name" &&
      (!item.label.trim() || item.label.trim().length > 500)
    )
      throw Error(
        "第 " + (i + 1) + " 项「" + item.field + "」需填写 1 至 500 字的名称",
      );
    return { ...item, pdf, label: item.label.trim() };
  });
  const names = rows.filter((r) => r.kind === "name");
  const role = availableName(d);
  if (names.length > 1 || (names.length && !role))
    throw Error("仅可复用一次未绑定的角色名");
  const controls = controlsFor(rows, cfg.mode);
  const checks = rows.filter((r) => r.kind === "option");
  const groups = controls.filter((c) => c.kind === "group");
  const rolls = controls.filter((c) => c.kind === "roll").length;
  if (controls.length > fieldRoom(d, "input"))
    throw Error(
      "角色字段合计最多 500 个，还可新增 " + fieldRoom(d, "input") + " 个",
    );
  if (groups.length + rolls > fieldRoom(d, "choice"))
    throw Error(
      "掷骰与选项列表合计最多 120 个，还可新增 " +
        fieldRoom(d, "choice") +
        " 个",
    );
  if (rolls) {
    const range = rollRange(cfg.expression.trim());
    if (range.error || cfg.expression.length > 64)
      throw Error(
        "请检查骰点公式" + (range.error ? " · " + range.error : "长度"),
      );
    if (!numberIn(cfg.rerolls, 20, 0))
      throw Error("重掷次数应为 0 至 20 的整数");
  }
  if (checks.length) {
    checkTitle(cfg.group, "选项列表名称");
    if (d.tables.collections.length + groups.length > 120)
      throw Error("创建选项后数据表将超过 120 张");
    if (
      d.tables.collections.reduce((total, t) => total + t.rows.length, 0) +
        checks.length >
      5000
    )
      throw Error("创建选项后记录将超过 5000 条");
    if (groups.some((g) => g.rows.length > 500))
      throw Error("一张表最多 500 项，请分批选择或改为独立勾选");
    if (
      cfg.mode === "limit" &&
      !numberIn(cfg.max, Math.min(checks.length, 120))
    )
      throw Error(
        "最多选择的数量应为 1 至 " + Math.min(checks.length, 120) + " 的整数",
      );
    for (const group of groups) {
      const seen = new Set<string>();
      for (const r of group.rows) {
        if (seen.has(r.label))
          throw Error("同一列表中选项「" + r.label + "」重名，请修改其中一项");
        seen.add(r.label);
      }
    }
  }
  const createPages = !cfg.page && controls.length > 0;
  if (createPages) {
    checkTitle(cfg.title, "页面标题");
    if (!numberIn(cfg.pageSize, 120))
      throw Error("每页组件数应为 1 至 120 的整数");
    const count = Math.ceil(controls.length / cfg.pageSize);
    const nodes = d.flows.nodes;
    if (
      d.pages.length + count > 120 ||
      nodes.length + count + Number(!nodes.length) > 120
    )
      throw Error(
        "新增页面会超过 120 个流程节点，请增加每页组件数或使用已有页面",
      );
    const needsPosition =
      nodes.length > 1 || (nodes.length === 1 && nodes[0].type !== "end");
    if (needsPosition && !insertionPoints(d).some((n) => n.id === cfg.after))
      throw Error("请选择插入位置，或先在流程中添加页面");
  }
  const next: Project = {
    ...structuredClone({
      def: d,
      layout: base.layout,
      ...(base.canvas ? { canvas: base.canvas } : {}),
    }),
    template: base.template,
  };
  const def = next.def;
  const pages: { page: Page; added: number }[] = [];
  if (cfg.page && controls.length) {
    const page = def.pages.find((pg) => pg.id === cfg.page);
    if (!page) throw Error("放置页面已失效");
    if (page.components.length + controls.length > 120)
      throw Error(
        "本页还可放置 " +
          Math.max(0, 120 - page.components.length) +
          " 个组件，请改用新建页面或减少选择",
      );
    pages.push({ page, added: 0 });
  }
  let after = cfg.after,
    nextGroup = 0;
  const created = new Map<string, { label: string; page?: string }>();
  if (names.length && role) {
    bindField(def, names[0].pdf, role.id);
    created.set(names[0].field, { label: role.label });
  }
  for (const control of controls) {
    if (createPages && (!pages.length || pages.at(-1)!.added >= cfg.pageSize)) {
      const suffix =
        controls.length > cfg.pageSize ? " · " + (pages.length + 1) : "";
      const page = insertFormPage(next, cfg.title.trim() + suffix, after);
      after = def.flows.nodes.find(
        (n) => n.type === "page" && n.page === page.id,
      )!.id;
      pages.push({ page, added: 0 });
    }
    const target = pages.at(-1)!;
    target.added++;
    const pg = target.page;
    if (control.kind === "group") {
      const label = nextLabel(
        def,
        cfg.group.trim() + (groups.length > 1 ? " · " + ++nextGroup : ""),
      );
      const table = newTable(def, label);
      const component = createControl(def, "choice");
      if (component.type !== "choice") throw Error("选项列表创建失败");
      const choice = selection(def, component.bind)!;
      choice.label = label;
      choice.table = table.id;
      choice.required =
        cfg.required || control.rows.some((r) => r.pdf.required);
      const max =
        cfg.mode === "single"
          ? 1
          : cfg.mode === "limit"
            ? cfg.max
            : control.rows.length;
      if (max > 1) choice.maxSelections = max;
      pg.components.push(component);
      for (const row of control.rows) {
        const record = addRecord(table, row.label);
        bindField(def, row.pdf, optionKey(choice.id, record.id));
        created.set(row.field, {
          label: label + " · " + record.name,
          page: pg.title,
        });
      }
      continue;
    }
    const row = control.row;
    let id: string;
    if (control.kind === "roll") {
      createRollSet(
        def,
        pg.id,
        [{ name: row.label }],
        cfg.expression.trim(),
        cfg.rerolls,
        cfg.highest,
      );
      const component = pg.components.at(-1)!;
      if (component.type !== "roll") throw Error("掷骰组件创建失败");
      id = component.bind;
    } else {
      const label = nextLabel(def, row.label);
      const component = createControl(def, "input");
      if (component.type !== "input") throw Error("输入组件创建失败");
      pg.components.push(component);
      id = component.bind;
      const model = def.model.fields.find((f) => f.id === id)!;
      if (model.type !== "text") throw Error("字段类型不匹配");
      model.label = label;
      model.limit = inputLimit(row.pdf);
      model.required = !!(row.pdf.required || def.model.nameField === id);
      if (row.pdf.multiline) component.wide = true;
    }
    const label = def.model.fields.find((f) => f.id === id)!.label;
    if (label.length > 500)
      throw Error(
        "重名字段自动编号后超过 500 字，请缩短「" + row.field + "」的名称",
      );
    bindField(def, row.pdf, id);
    created.set(row.field, { label, page: pg.title });
  }
  if (rows.some((r) => r.pdf.required)) {
    const review = reviewBindings(info.fields, def.pdf.bindings, def);
    const invalid = review.conflicts.find((f) => created.has(f.name));
    if (invalid)
      throw Error(
        "必填字段「" + invalid.name + "」需要放在所有路线都会经过的页面",
      );
  }
  return {
    next,
    created,
    pages,
    controls: controls.length,
    groups: groups.length,
    rolls,
    inputs: controls.length - groups.length - rolls,
    options: checks.length,
    newPages: createPages ? pages.length : 0,
    name: !d.model.fields.some((f) => f.type === "text")
      ? titleField(def)?.label
      : undefined,
    versionChanged: d.manifest.specVersion !== def.manifest.specVersion,
  };
}
export type FormPlan = ReturnType<typeof prepareFormBatch>;
