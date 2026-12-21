import { fieldRoom, type DeckRule, type Definition } from "../contracts";
import { selection, type Table } from "../data";
import { createControl, nextLabel } from "./components";
import {
  insertFormPage,
  requireSpec,
  type Destination,
  type Project,
} from "./project";

export type DeckSetup = {
  table: string;
  field?: string;
  count: number;
  redraws: number;
  scope: DeckRule["scope"];
  empty: DeckRule["empty"];
  required: boolean;
  name: string;
  page: string;
  after?: string;
};

export function deckSetupIssue(d: Definition, c: DeckSetup) {
  const table = d.tables.collections?.find((t) => t.id === c.table);
  if (!table) return "请选择来源数据表";
  if (!Number.isInteger(c.count) || c.count < 1 || c.count > 120)
    return "每次抽取应为 1 至 120 张的整数";
  if (!Number.isInteger(c.redraws) || c.redraws < 0 || c.redraws > 20)
    return "重抽次数应为 0 至 20 的整数";
  if (c.empty === "shuffle" && !table.rows.some((row) => !row.archived))
    return "没有可洗回的牌，请添加记录或改用抽空后停止";
  if (c.field) {
    const f = selection(d, c.field);
    if (!f || f.table !== table.id) return "字段或来源表已更换";
    if (f.lookup || f.groupBy || f.exclusive || f.prerequisites || f.thresholds)
      return "请先解除手动选择条件、分类名额和查表";
  } else {
    if (!c.name.trim() || c.name.length > 100)
      return "请填写 1 至 100 字的抽牌名称";
    if (!fieldRoom(d, "choice")) return "字段已达上限，请复用现有选项列表";
    if (c.page) {
      const dest = d.pages.find((pg) => pg.id === c.page);
      if (!dest) return "放置页面已失效";
      if (dest.components.length >= 120) return "该页组件已达上限，请另选页面";
    } else {
      if (d.flows.nodes.length >= 120 || d.pages.length >= 120)
        return "无法新增页面，请选择已有页面";
      if (
        c.after &&
        !d.flows.nodes.some(
          (n) => n.id === c.after && (n.type === "page" || n.type === "notice"),
        )
      )
        return "插入位置已失效";
    }
  }
  return "";
}
export function setupDeck(p: Project, c: DeckSetup): Destination {
  const d = p.def;
  const error = deckSetupIssue(d, c);
  if (error) throw Error(error);
  let id = c.field,
    page = c.page;
  if (!id) {
    const dest =
      d.pages.find((pg) => pg.id === c.page) ??
      insertFormPage(p, c.name, c.after);
    const name = nextLabel(d, c.name.trim());
    const control = createControl(d, "choice");
    if (control.type !== "choice") throw Error("无法创建抽牌组件");
    const f = selection(d, control.bind)!;
    f.table = c.table;
    f.label = name;
    dest.components.push(control);
    id = f.id;
    page = dest.id;
  }
  const field = selection(d, id)!;
  field.deck = {
    scope: c.scope,
    empty: c.empty,
    ...(c.redraws ? { redraws: c.redraws } : {}),
  };
  field.required = c.required;
  if (c.count === 1) delete field.maxSelections;
  else field.maxSelections = c.count;
  delete field.minSelections;
  requireSpec(d, "0.2.16");
  return { panel: "页面布局", page, anchor: "field:" + id };
}
export function drawPreview(
  table: Table,
  config: DeckSetup,
  remaining: number,
) {
  const total = table.rows.filter((r) => !r.archived).length;
  if (!Number.isInteger(remaining) || remaining < 0 || remaining > total)
    return "请输入 0 至 " + total + " 的整数";
  const reset = remaining === 0 && config.empty === "shuffle" && total > 0;
  const stock = reset ? total : remaining;
  if (!stock) return "牌堆已空，确认后跳过本项，不添加任何记录。";
  const needed = Math.min(stock, config.count);
  return (
    (reset ? "先洗回全部 " + total + " 张牌。" : "") +
    "本次抽 " +
    needed +
    " 张，抽后剩 " +
    (stock - needed) +
    " 张。" +
    (needed < config.count ? "余牌不足，取完即止。" : "")
  );
}
