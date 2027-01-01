import type { Mod } from "./contracts";
import { poolRules, rollRules } from "./mechanics";
import { kind } from "./flowLabels";

type Part = { id: string; label: string; value: unknown };
type ChangeType = "新增" | "调整" | "移除";
export type ReleaseChange = {
  group: string;
  type: ChangeType;
  label: string;
  detail: string;
};

// JSON object property order is immaterial. The order of records, components,
// price tiers and rule arrays can affect play and must remain significant.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
const fields: Record<string, string> = {
  name: "名称",
  title: "标题",
  label: "名称",
  description: "说明",
  kind: "表类型",
  note: "分组说明",
  group: "所属字段",
  base: "基础值",
  archived: "归档",
  values: "列内容",
  type: "类型",
  required: "必填",
  limit: "长度",
  minSelections: "最少选择",
  maxSelections: "最多可选",
  groupBy: "联动与名额",
  exclusive: "互斥组",
  prerequisites: "前置条件",
  thresholds: "数值门槛",
  lookup: "掷骰查表",
  deck: "无放回抽取",
  table: "来源表",
  columns: "列设置",
  noAllocation: "分配范围",
  expression: "骰点公式",
  pair: "标签双骰",
  rerolls: "重掷次数",
  keep: "重掷取值",
  target: "目标",
  sourceRecord: "来源记录",
  selected: "选项前提",
  rollTarget: "骰点来源",
  pool: "关联点数池",
  skill: "数值项",
  budget: "固定点数",
  budgetRoll: "预算来源",
  activeWhen: "点数池启用条件",
  budgetRecords: "最终值预算",
  limits: "分配范围与条件",
  extraBudgetRolls: "额外预算来源",
  pricing: "分段价格",
  spendAll: "必须用完",
  targets: "可分配项",
  jointCosts: "联合扣费",
  when: "条件",
  amount: "计算公式",
  components: "页面组件",
  subflows: "子流程入口",
  template: "来源子流程",
  instances: "关联入口",
  bindings: "绑定内容",
  steps: "子流程步骤",
  free: "子流程自由跳转",
  navigation: "按钮设置",
  page: "关联页面",
  rule: "校验规则",
  out: "出口",
  body: "说明",
  test: "检查条件",
  message: "提示",
  layout: "样式",
  appearance: "分组样式",
  grid: "数值表格",
  settings: "模板设置",
  width: "画布宽度",
  height: "画布高度",
  flow: "自动分栏",
  frames: "图层位置与次序",
  maxWidth: "最大宽度",
  groups: "分组顺序与设置",
  items: "展示项",
  wide: "宽度",
  details: "说明展示",
  hideEmpty: "空值展示",
  source: "来源",
  column: "来源列",
  equals: "勾选条件",
  readOnly: "只读",
  overflow: "长文附页",
  poolValue: "输出的点数池数值",
};
const showValues = new Set([
  "base",
  "width",
  "height",
  "maxWidth",
  "flow",
  "budget",
  "expression",
  "rerolls",
  "required",
  "limit",
  "minSelections",
  "maxSelections",
  "spendAll",
  "readOnly",
  "archived",
  "amount",
  "description",
  "body",
  "note",
  "message",
]);
function changesIn(before: unknown, after: unknown) {
  const show = (v: unknown) =>
    typeof v === "boolean"
      ? v
        ? "是"
        : "否"
      : v == null
        ? "未设置"
        : v === ""
          ? "空白"
          : String(v);
  if (
    typeof before !== "object" ||
    typeof after !== "object" ||
    !before ||
    !after
  )
    return show(before) + " → " + show(after);
  if (Array.isArray(before) && Array.isArray(after))
    return before.length === after.length
      ? "内容或顺序已调整"
      : before.length + " 项 → " + after.length + " 项";
  const a = before as Record<string, unknown>,
    b = after as Record<string, unknown>;
  return (
    Object.entries(fields)
      .flatMap(([key, label]) => {
        if (canonical(a[key]) === canonical(b[key])) return [];
        if (key === "overflow")
          return [b[key] === "appendix" ? "开启长文附页" : "关闭长文附页"];
        if (
          showValues.has(key) ||
          (key === "when" &&
            [a[key], b[key]].every((v) => typeof v === "string"))
        )
          return [label + " " + show(a[key]) + " → " + show(b[key])];
        return [label + "已调整"];
      })
      .join("，") || "设置已调整"
  );
}
function definitionParts(m: Mod) {
  const groups = new Map<string, Part[]>();
  const group = (title: string, items: Part[]) => groups.set(title, items);
  const item = (id: string, label: string, value: unknown): Part => ({
    id,
    label,
    value,
  });
  const { manifest, model, rules, pdf, tables, flows } = m;
  group("工程信息", [
    item("name", "规则包名称", manifest.name),
    item("description", "规则包简介", manifest.description),
    item("author", "作者", manifest.author),
    item("license", "许可", manifest.license),
    item("locale", "默认语言", manifest.defaultLocale),
    item("spec", "数据规约", manifest.specVersion),
    item("nameField", "角色名称来源", model.nameField),
    item("subtitleField", "角色副标题来源", model.subtitleField),
  ]);
  group(
    "字段",
    model.fields.map((f) => item(f.id, f.label, f)),
  );
  const collections = tables.collections ?? [
    { id: "legacy.choices", name: "选项", rows: tables.choices },
    { id: "legacy.numbers", name: "数值", rows: tables.skills },
  ];
  group(
    "数据表",
    collections.map(({ rows: _, ...table }) =>
      item(table.id, table.name, table),
    ),
  );
  group(
    "数据记录",
    // Table order has its own entry. Compare row order within tables only.
    [...collections]
      .sort((a, b) => a.id.localeCompare(b.id, "en"))
      .flatMap((table) =>
        table.rows.map((row) =>
          item(
            JSON.stringify([table.id, row.id]),
            table.name + " · " + row.name,
            row,
          ),
        ),
      ),
  );
  group(
    "页面",
    m.pages.map((p) => item(p.id, p.title, p)),
  );
  group(
    "子流程",
    [...(flows.subflows ?? []), ...(flows.instances ?? [])].map((f) =>
      item(f.id, f.title, f),
    ),
  );
  group("车卡流程", [
    item("flow", "流程标识", flows.id),
    item("root", "流程入口", flows.start),
    ...flows.nodes.map((n) =>
      item(
        "node:" + n.id,
        n.type === "page"
          ? (m.pages.find((p) => p.id === n.page)?.title ?? n.id)
          : n.type === "notice" || n.type === "branch"
            ? n.title
            : kind[n.type],
        n,
      ),
    ),
  ]);
  group(
    "掷骰",
    rollRules(rules).map((r) =>
      item(r.id, model.fields.find((f) => f.id === r.target)?.label ?? r.id, r),
    ),
  );
  group(
    "点数池",
    poolRules(rules).map((p) => item(p.id, p.label, p)),
  );
  group(
    "角色成长",
    rules.growth ? [item("growth", rules.growth.label, rules.growth)] : [],
  );
  group("计算与条件", [
    item("validation", "成卡校验标识", rules.validation.id),
    ...(!tables.collections
      ? [item("choice", "默认选项来源", rules.choice)]
      : []),
    item("effects", "选项加值", rules.effects),
    ...(rules.modifiers ?? []).map((r) => item("rule:" + r.id, r.label, r)),
    ...(rules.validation.checks ?? []).map((r) =>
      item("check:" + r.id, "成卡校验 · " + r.message, r),
    ),
  ]);
  group("成卡展示", [
    item("layout", "角色卡栏数", model.sheet?.columns),
    ...(model.sheet?.canvas
      ? [item("canvas", "成卡自由画布", model.sheet.canvas)]
      : []),
    ...(model.sheet?.defaultStyle
      ? [
          item(
            "defaultStyle",
            "全卡默认模板",
            model.sheet.styles?.find((t) => t.id === model.sheet?.defaultStyle)
              ?.name ?? model.sheet.defaultStyle,
          ),
        ]
      : []),
    ...(model.sheet?.styles ?? []).map((t) =>
      item("style:" + t.id, "样式模板 · " + t.name, t),
    ),
    ...(model.sheet?.responsive?.phone
      ? [item("phone", "手机排版", model.sheet.responsive.phone)]
      : []),
    ...(model.sheet?.responsive?.tablet
      ? [item("tablet", "平板排版", model.sheet.responsive.tablet)]
      : []),
    ...(model.sheet?.sections ?? []).map((s) =>
      item("section:" + s.id, s.title || "单项特写", s),
    ),
  ]);
  group(
    "PDF 映射",
    pdf.bindings.map((b) => item(b.field, b.field, b)),
  );
  group("PDF 设置", [
    item("id", "表单标识", pdf.id),
    item("mode", "可填 PDF", pdf.mode === "editable" ? "启用" : "关闭"),
  ]);
  return groups;
}
export function releaseChanges(before: Mod, after: Mod) {
  const old = definitionParts(before);
  const changes: ReleaseChange[] = [];
  for (const [group, parts] of definitionParts(after)) {
    const prior = old.get(group)!;
    const left = new Map(prior.map((row) => [row.id, row]));
    const right = new Map(parts.map((row) => [row.id, row]));
    for (const row of parts) {
      const a = left.get(row.id);
      if (!a)
        changes.push({ group, type: "新增", label: row.label, detail: "" });
      else if (canonical(a.value) !== canonical(row.value)) {
        const label =
          a.label === row.label ? row.label : a.label + " → " + row.label;
        changes.push({
          group,
          type: "调整",
          label,
          detail: changesIn(a.value, row.value),
        });
      }
    }
    for (const row of prior)
      if (!right.has(row.id))
        changes.push({ group, type: "移除", label: row.label, detail: "" });
    const previous = prior.filter((v) => right.has(v.id)).map((v) => v.id);
    const next = parts.filter((v) => left.has(v.id));
    if (next.some((v, i) => v.id !== previous[i]))
      changes.push({
        group,
        type: "调整",
        label: group + "顺序",
        detail: "原有项目的相对顺序已变化",
      });
  }
  if (
    before.template.length !== after.template.length ||
    before.template.some((b, i) => b !== after.template[i])
  ) {
    const type =
      before.template.length === 0
        ? "新增"
        : after.template.length === 0
          ? "移除"
          : "调整";
    changes.push({
      group: "PDF 模板",
      type,
      label: "可填 PDF 文件",
      detail: type === "调整" ? "模板文件已更换" : "",
    });
  }
  return changes;
}
