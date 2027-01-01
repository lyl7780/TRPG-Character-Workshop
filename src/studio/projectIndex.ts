import type { CharacterTest } from "../contracts";
import { poolLabels } from "../pdfPlan";
import type { TemplateField } from "../pdf";
import { budgetLinks } from "../settlement";
import { usesPool } from "../formula";
import { conditionText } from "../limits";
import { poolRules, rollRules } from "../mechanics";
import { results, rollTargets } from "../dicePair";
import { controlNames } from "./components";
import {
  allSubflows,
  instanceById,
  subflowById,
  callingPages,
  stepLabel,
} from "../subflows";
import {
  kind,
  ports,
  title,
  type Project,
  type Destination,
  type Panel,
} from "./project";

// Keys are only used while the finder is open. Table-local row and column
// IDs must be qualified, even on an unfinished draft with repeated titles.
export const tableKey = (id: string) => "table:" + id;
export const rowKey = (table: string, id: string) => "row:" + table + ":" + id;
// Effects have no persistent ID. Keep their endpoints in the key so a
// different effect moving into a deleted slot cannot inherit a saved jump.
export const effectKey = (
  effect: Project["def"]["rules"]["effects"][number],
  i: number,
) => ["effect", i, effect.field, effect.source, effect.target].join(":");
export const colKey = (table: string, id: string) =>
  "column:" + table + ":" + id;
const fieldKey = (id: string) => "field:" + id;
const poolKey = (id: string) => "pool:" + id;
const fold = (s: string) => s.normalize("NFKC").toLowerCase().trim();
const words = (s: string) => fold(s).split(/\s+/).filter(Boolean);

export type Item = {
  key: string;
  label: string;
  type: string;
  context: string;
  code: string;
  where: Destination;
  head: string;
  extra: string;
  text: string;
  owner?: string;
  archived?: boolean;
};
type Relation = { reason: string; where?: Destination; whole?: boolean };
type Edges = Map<string, Map<string, Relation>>;
export type Catalog = { items: Map<string, Item>; uses: Edges; reads: Edges };
export type Related = { item: Item; reason: string; where: Destination };
export type PdfSpot = Pick<TemplateField, "name" | "pages" | "checkbox">;
export function projectIndex(
  p: Project,
  paper: readonly PdfSpot[] = [],
): Catalog {
  const d = p.def;
  const tables = d.tables.collections ?? [];
  const fields = new Map(d.model.fields.map((f) => [f.id, f]));
  const sources = new Map(
    d.model.fields.flatMap((f) =>
      f.type === "choice" && f.table ? [[f.id, f.table] as const] : [],
    ),
  );
  const numeric = new Map<string, string>();
  const tab = new Map(tables.map((t) => [t.id, t]));
  const items = new Map<string, Item>(),
    uses: Edges = new Map(),
    reads: Edges = new Map();
  function add(
    key: string,
    type: string,
    name: string,
    code: string,
    where: Destination,
    context = "",
    extra = "",
    owner?: string,
    archived?: boolean,
  ) {
    const label = name || "未命名" + type;
    const head = fold(label + " " + code);
    const text = fold(
      [label, code, type, where.panel, where.table, context, extra].join(" "),
    );
    items.set(key, {
      key,
      type,
      label,
      code,
      where,
      head,
      extra,
      text,
      context,
      owner,
      archived,
    });
  }
  function edge(edges: Edges, from: string, to: string, relation: Relation) {
    let map = edges.get(from);
    if (!map) edges.set(from, (map = new Map()));
    const old = map.get(to);
    if (!old) map.set(to, relation);
    else if (
      !old.reason.split("、").includes(relation.reason) &&
      old.reason.length < 90
    )
      old.reason += "、" + relation.reason;
  }
  // The same source might be used multiple ways in the same rule. Keep one
  // destination with all reasons. "whole" means the entire table supplies data.
  function link(
    from: string,
    to: string | undefined,
    reason: string,
    whole = false,
    where?: Destination,
  ) {
    if (!to || from === to) return;
    edge(reads, from, to, { reason, whole });
    edge(uses, to, from, { reason, whole, where });
  }
  const num = (id?: string) => (id ? numeric.get(id) : undefined);
  const record = (field: string, id: string) =>
    sources.has(field) ? rowKey(sources.get(field)!, id) : undefined;
  const test = (key: string, rule?: CharacterTest, reason = "条件") => {
    if (!rule) return;
    const source = rule.source;
    link(
      key,
      rule.type === "record"
        ? num(source)
        : rule.type === "remaining"
          ? poolKey(source)
          : fieldKey(source),
      reason,
    );
    if (rule.type === "option")
      link(key, rowKey(rule.table, rule.row), reason + "选项");
  };

  const referenceNames = new Map<string, string>();
  for (const t of tables)
    for (const r of t.rows) {
      const k = rowKey(t.id, r.id);
      referenceNames.set(k, r.name);
      if (t.kind === "numbers") numeric.set(r.id, k);
    }
  for (const t of tables) {
    const table = tableKey(t.id);
    const where = { panel: "规则数据" as const, table: t.id };
    const name = t.name || "未命名表";
    add(
      table,
      t.kind === "numbers" ? "数值表" : "资料表",
      t.name,
      t.id,
      where,
      t.rows.length + " 条记录 · " + t.columns.length + " 个自定义列",
    );
    for (const c of t.columns) {
      const key = colKey(t.id, c.id);
      const type = {
        text: "文本列",
        integer: "整数列",
        boolean: "开关列",
        reference: "引用列",
      }[c.type];
      add(
        key,
        type,
        c.label,
        c.id,
        { ...where, column: c.id },
        name,
        c.table ?? "",
        table,
      );
      if (c.table) link(key, tableKey(c.table), "引用来源表");
    }
    for (const r of t.rows) {
      const key = rowKey(t.id, r.id);
      const details = [r.description];
      if (r.base !== undefined) details.push("基础值 " + r.base);
      for (const c of t.columns) {
        const value = r.values?.[c.id];
        if (value === undefined || value === "") continue;
        if (c.type === "reference" && c.table && typeof value === "string") {
          const target = rowKey(c.table, value);
          link(key, target, "引用列 · " + c.label);
          details.push(referenceNames.get(target) ?? value);
        } else
          details.push(
            typeof value === "boolean" ? (value ? "是" : "否") : String(value),
          );
      }
      add(
        key,
        t.kind === "numbers" ? "数值项" : "记录",
        r.name,
        r.id,
        { ...where, row: r.id },
        name + (r.archived ? " · 已归档" : ""),
        details.join(" "),
        table,
        !!r.archived,
      );
    }
  }
  for (const flow of allSubflows(d)) {
    const instance = instanceById(d, flow.id);
    const key = "subflow:" + flow.id;
    const callers = callingPages(d, flow.id);
    add(
      key,
      "子流程",
      flow.title,
      flow.id,
      {
        panel: "页面布局",
        page: callers[0]?.id ?? d.pages[0]?.id,
        anchor: "subflows",
      },
      flow.steps.length + " 步 · " + callers.length + " 页调用",
      flow.steps.map((s) => stepLabel(d, s)).join(" ") +
        (instance
          ? " 关联入口 " +
            (subflowById(d, instance.template)?.title ?? instance.template)
          : ""),
    );
    if (instance) link(key, "subflow:" + instance.template, "复用步骤顺序");
    flow.steps.forEach((s, i) =>
      link(
        key,
        s.type === "call"
          ? "subflow:" + s.bind
          : s.type === "pool"
            ? poolKey(s.bind)
            : fieldKey(s.bind),
        "子流程第 " + (i + 1) + " 步",
      ),
    );
  }
  const pages = new Map<string, string[]>();
  const pageNames = new Map(
    d.pages.map((page) => [page.id, page.title || page.id]),
  );
  for (const page of d.pages) {
    const key = "page:" + page.id;
    const nav = page.navigation;
    for (const id of page.subflows ?? [])
      link(key, "subflow:" + id, "子流程入口", false, {
        panel: "页面布局",
        page: page.id,
        anchor: "subflows",
      });
    add(
      key,
      "页面",
      page.title,
      page.id,
      { panel: "页面布局", page: page.id },
      page.components.length + " 个组件",
      [
        nav?.back,
        nav?.next,
        ...page.components.map((c) => controlNames[c.type]),
      ].join(" "),
    );
    for (const c of page.components) {
      if (c.type === "summary") continue;
      const source = c.type === "pool" ? poolKey(c.bind) : fieldKey(c.bind);
      let list = pages.get(source);
      if (!list) pages.set(source, (list = []));
      list.push(page.id);
      link(key, source, "页面组件", false, {
        panel: "页面布局",
        page: page.id,
        anchor: source,
      });
    }
  }
  for (const f of d.model.fields) {
    const key = fieldKey(f.id);
    const placed = pages.get(key) ?? [];
    const type = f.type === "text" ? "input" : f.type;
    const anchor = key;
    const features: string[] = [];
    const context =
      placed.map((id) => pageNames.get(id)).join("、") || "尚未放置";
    if (f.type === "choice" && f.table) {
      const table = f.table;
      const column = (id: string) => colKey(table, id);
      const option = (id: string) => rowKey(table, id);
      link(key, tableKey(table), "选项来源", true);
      features.push(tab.get(table)?.name ?? "");
      if (f.lookup) {
        features.push("掷骰查表");
        const map = f.lookup;
        link(key, fieldKey(map.roll), "掷骰查表");
        if (map.mode === "compare")
          for (const k of results) link(key, option(map[k]), "双骰比较");
        if (map.mode === "exact") link(key, column(map.column), "查表数值");
        if (map.mode === "range") {
          link(key, column(map.from), "区间起点");
          link(key, column(map.to), "区间终点");
        }
      }
      if (f.generator) {
        features.push("随机填写 嵌套随机表");
        let source = table;
        const filters = (columns: {
          includeColumn?: string;
          weightColumn?: string;
        }) => {
          if (columns.includeColumn)
            link(key, colKey(source, columns.includeColumn), "随机筛选");
          if (columns.weightColumn)
            link(key, colKey(source, columns.weightColumn), "随机权重");
        };
        filters(f.generator);
        for (const parent of f.generator.parents ?? []) {
          link(key, colKey(source, parent.via), "随机表关联");
          source = parent.table;
          link(key, tableKey(source), "上级随机表");
          filters(parent);
        }
      }
      if (f.deck) {
        features.push("无放回抽取 抽牌");
        if (f.deck.includeColumn)
          link(key, column(f.deck.includeColumn), "抽牌筛选");
        if (f.deck.weightColumn)
          link(key, column(f.deck.weightColumn), "抽牌权重");
      }
      if (f.groupBy) {
        const group = f.groupBy;
        features.push("联动与名额");
        link(key, column(group.column), "分类名额");
        if (group.source) link(key, fieldKey(group.source), "联动选择");
        const category = tab
          .get(table)
          ?.columns.find((c) => c.id === group.column)?.table;
        if (category)
          for (const limit of group.limits ?? [])
            link(key, rowKey(category, limit.category), "分类名额");
      }
      for (const set of f.exclusive ?? []) {
        features.push("互斥组 " + set.label);
        for (const id of set.rows) link(key, option(id), "互斥组");
      }
      for (const r of f.prerequisites ?? []) {
        features.push("前置条件 " + (r.hint ?? ""));
        link(key, fieldKey(r.source), "前置条件");
        for (const id of r.rows) link(key, option(id), "受前置条件限制");
        for (const id of r.options) link(key, rowKey(r.table, id), "前置选项");
      }
      for (const r of f.thresholds ?? []) {
        features.push("数值门槛 " + (r.hint ?? ""));
        test(key, r.test, "数值门槛");
        for (const id of r.rows) link(key, option(id), "受数值门槛限制");
      }
    }
    add(
      key,
      controlNames[type],
      f.label,
      f.id,
      { panel: "页面布局", page: placed[0] ?? d.pages[0]?.id, anchor },
      context,
      features.join(" "),
    );
  }
  for (const n of d.flows.nodes) {
    const key = "node:" + n.id;
    const group = p.canvas?.groups.find((g) => g.nodes.includes(n.id));
    const note = p.canvas?.notes.find((note) => note.node === n.id)?.text;
    const text = [n.type === "notice" ? n.body : "", group?.note, note];
    if (n.type !== "end")
      for (const [port, target] of Object.entries(n.out)) {
        if (target) link(key, "node:" + target, "出口 · " + ports[port]);
        text.push(ports[port]);
      }
    if (n.type === "page") link(key, "page:" + n.page, "展示页面");
    if (n.type === "branch") test(key, n.when, "分支");
    if (n.type === "validate")
      for (const check of d.rules.validation.checks ?? [])
        link(key, "requirement:" + check.id, "执行校验");
    add(
      key,
      kind[n.type],
      title(d, n),
      n.id,
      { panel: "车卡流程", node: n.id },
      [
        n.id === d.flows.start ? "入口" : "",
        group?.label,
        note ? "有作者备注" : "",
      ]
        .filter(Boolean)
        .join(" · "),
      text.join(" "),
    );
  }
  const ruleWhere = (anchor: string): Destination => ({
    panel: "计算与条件",
    anchor,
  });
  for (const r of rollRules(d.rules)) {
    const key = "roll:" + r.target;
    add(
      key,
      "掷骰设置",
      fields.get(r.target)?.label ?? r.target,
      r.id,
      ruleWhere(key),
      r.expression,
      [r.target, r.pair?.first.label, r.pair?.second.label].join(" "),
    );
    link(key, fieldKey(r.target), "掷骰字段");
    for (const id of rollTargets(r)) link(key, num(id), "写入数值");
  }
  for (const pool of poolRules(d.rules)) {
    const key = poolKey(pool.id);
    add(
      key,
      "点数池",
      pool.label,
      pool.id,
      ruleWhere(key),
      (pool.budgetRecords ? "最终值预算 · 固定 " : "预算 ") +
        pool.budget +
        (pool.spendAll ? " · 需分完" : ""),
      [
        pool.pricing ? "分段购点" : "",
        pool.activeWhen ? "启用条件 " + conditionText(d, pool.activeWhen) : "",
        pool.limits || pool.targets?.some((t) => t.min !== undefined)
          ? "分配范围 上下限"
          : "",
        ...(pool.budgetRecords ?? []).map(
          (l) =>
            "最终值来源 " +
            (items.get(num(l.record) ?? "")?.label ?? l.record) +
            " × " +
            l.multiplier,
        ),
      ].join(" "),
    );
    if (pool.table) link(key, tableKey(pool.table), "分配来源", !pool.targets);
    else if (!pool.targets)
      for (const t of tables)
        if (t.kind === "numbers" && !t.noAllocation)
          link(key, tableKey(t.id), "全部可分配数值", true);
    for (const t of pool.targets ?? []) link(key, num(t.skill), "可分配项目");
    for (const l of budgetLinks(pool))
      link(key, fieldKey(l.target), "预算来源");
    for (const l of pool.budgetRecords ?? [])
      link(key, num(l.record), "最终值预算");
    if (pool.activeWhen) {
      link(key, fieldKey(pool.activeWhen.source), "点数池启用条件");
      link(
        key,
        rowKey(pool.activeWhen.table, pool.activeWhen.row),
        "点数池启用条件",
      );
    }
    for (const l of pool.limits ?? []) {
      if (l.record) link(key, num(l.record), "单项范围");
      if (l.table) link(key, tableKey(l.table), "整表范围", true);
      if (l.when) {
        link(key, fieldKey(l.when.source), "上下限条件");
        link(key, rowKey(l.when.table, l.when.row), "上下限条件");
      }
    }
    for (const c of pool.jointCosts ?? [])
      link(key, poolKey(c.pool), "联合扣费");
  }
  if (d.rules.growth) {
    const plan = d.rules.growth;
    add(
      "growth",
      "角色成长",
      plan.label,
      "growth",
      ruleWhere("growth"),
      "每次可用 " + plan.budget + " 点",
      "项目 单价 累计上限 角色成长",
    );
    for (const t of plan.targets) link("growth", num(t.record), "成长项目");
  }
  for (const [index, e] of d.rules.effects.entries()) {
    const key = effectKey(e, index);
    const source = record(e.field ?? d.rules.choice, e.source);
    const target = num(e.target);
    add(
      key,
      "选项加值",
      (items.get(source ?? "")?.label ?? e.source) +
        " → " +
        (items.get(target ?? "")?.label ?? e.target),
      "第 " + (index + 1) + " 条",
      ruleWhere(key),
      "加值 " + e.add,
    );
    link(key, fieldKey(e.field ?? d.rules.choice), "选择字段");
    link(key, source, "触发选项");
    link(key, target, "写入数值");
  }
  for (const m of d.rules.modifiers ?? []) {
    const key = "formula:" + m.id;
    const expr = m.when + " " + m.amount;
    add(
      key,
      "条件加值",
      m.label,
      m.id,
      ruleWhere(key),
      m.when + " → " + m.amount,
    );
    link(key, num(m.target), "写入数值");
    link(key, num(m.sourceRecord), "引用数值");
    if (m.selected) {
      link(key, fieldKey(m.selected.field), "选择字段");
      link(key, record(m.selected.field, m.selected.row), "触发选项");
    }
    if (m.rollTarget || /\broll\b/.test(expr))
      link(key, fieldKey(m.rollTarget ?? d.rules.roll.target), "掷骰来源");
    if (m.pool || usesPool(m))
      link(key, poolKey(m.pool ?? d.rules.pool.id), "点数来源");
  }
  for (const [i, r] of (d.rules.validation.checks ?? []).entries()) {
    const key = "requirement:" + r.id;
    add(
      key,
      "成卡校验",
      r.message || "校验 " + (i + 1),
      r.id,
      ruleWhere(key),
      "第 " + (i + 1) + " 条",
    );
    test(key, r.when, "触发");
    test(key, r.test, "校验");
  }
  for (const s of d.model.sheet?.sections ?? []) {
    const key = "sheet:" + s.id;
    const labels = [];
    test(key, s.when, "显示条件");
    for (const v of s.items) {
      const source =
        v.kind === "table"
          ? tableKey(v.source)
          : v.kind === "field"
            ? fieldKey(v.source)
            : v.kind === "pool"
              ? poolKey(v.source)
              : num(v.source);
      link(key, source, "成卡内容", v.kind === "table");
      labels.push(
        v.kind !== "table" && v.label
          ? v.label
          : (items.get(source ?? "")?.label ?? v.source),
      );
    }
    add(
      key,
      s.layout === "spotlight" ? "单项特写" : "成卡分组",
      s.title || (s.layout === "spotlight" ? labels[0] : "") || "未命名分组",
      s.id,
      { panel: "成卡展示", anchor: key },
      labels.join("、"),
      s.note,
    );
  }
  const pdf = new Map(d.pdf.bindings.map((b) => [b.field, b]));
  const widgets = new Map(paper.map((f) => [f.name, f]));
  for (const name of new Set([...widgets.keys(), ...pdf.keys()])) {
    const key = "pdf:" + name;
    const widget = widgets.get(name),
      b = pdf.get(name);
    const type =
      widget?.checkbox || b?.type === "checkbox" ? "复选框" : "文本框";
    const pages = widget?.pages.length
      ? "第 " + widget.pages.join("、") + " 页 · "
      : "";
    const metric = b?.type === "integer" ? b.poolValue : undefined;
    const source = b
      ? metric
        ? poolKey(b.source)
        : fields.has(b.source)
          ? fieldKey(b.source)
          : num(b.source)
      : undefined;
    const label = b ? (items.get(source ?? "")?.label ?? b.source) : "未绑定";
    add(
      key,
      type,
      name,
      "",
      { panel: "PDF 映射", pdfField: name },
      pages +
        label +
        (metric ? " · " + poolLabels[metric] : "") +
        (b?.type === "text" && b.overflow ? " · 长文附页" : ""),
      b ? "已绑定" : "",
    );
    if (!b) continue;
    link(key, source, "PDF 来源");
    if (b.type === "checkbox")
      link(key, record(b.source, b.equals), "勾选条件");
    else if (b.column && sources.has(b.source))
      link(key, colKey(sources.get(b.source)!, b.column), "输出列");
  }
  const m = d.manifest;
  const info = {
    name: "规则包名称",
    id: "包标识",
    version: "版本号",
    description: "规则包简介",
    license: "许可",
    author: "作者",
  };
  for (const id of Object.keys(info) as (keyof typeof info)[]) {
    add(
      "info:" + id,
      "工程信息",
      info[id],
      "",
      { panel: "工程信息", anchor: "info:" + id },
      m[id] ?? "",
    );
  }
  for (const [key, name, id] of [
    ["nameField", "角色名称来源", d.model.nameField],
    ["subtitleField", "副标题来源", d.model.subtitleField],
  ] as const) {
    const k = "info:" + key;
    add(
      k,
      "角色显示",
      name,
      "",
      { panel: "工程信息", anchor: k },
      id ? (fields.get(id)?.label ?? id) : "未指定",
    );
    if (id) link(k, fieldKey(id), name);
  }
  return { items, uses, reads };
}

export function matchingExcerpt(item: Item, query: string) {
  if (!item.extra || !query.trim()) return;
  const visible = fold(
    item.head + " " + item.context + " " + item.type + " " + item.where.panel,
  );
  const term = words(query).find((t) => !visible.includes(t));
  if (!term) return;
  const text = item.extra.normalize("NFKC").replace(/\s+/g, " ").trim();
  const start = fold(text).indexOf(term);
  if (start < 0) return;
  const before = Array.from(text.slice(0, start)),
    after = Array.from(text.slice(start + term.length));
  return {
    before: (before.length > 12 ? "…" : "") + before.slice(-12).join(""),
    match: text.slice(start, start + term.length),
    after: after.slice(0, 44).join("") + (after.length > 44 ? "…" : ""),
  };
}

export function searchProject(index: Catalog, query: string, panel?: Panel) {
  const terms = words(query);
  const direct: Item[] = [],
    indirect: Item[] = [];
  for (const item of index.items.values()) {
    if (panel && item.where.panel !== panel) continue;
    if (!terms.every((term) => item.text.includes(term))) continue;
    if (terms.every((term) => item.head.includes(term))) direct.push(item);
    else indirect.push(item);
  }
  return direct.concat(indirect);
}

export function relations(index: Catalog, item: Item) {
  function resolve(edges?: Map<string, Relation>, whole = false): Related[] {
    const result: Related[] = [];
    if (edges)
      for (const [key, rel] of edges) {
        const value = index.items.get(key);
        if (!value || (whole && !rel.whole)) continue;
        result.push({
          item: value,
          reason: rel.reason,
          where: rel.where ?? value.where,
        });
      }
    return result;
  }
  const owner = item.owner ? index.items.get(item.owner) : undefined;
  const uses = resolve(index.uses.get(item.key));
  const reads = resolve(index.reads.get(item.key));
  const inherited =
    owner && item.where.row && !item.archived
      ? resolve(index.uses.get(owner.key), true)
      : [];
  return { owner, uses, reads, inherited };
}
