import { fieldRoom, type Definition } from "../contracts";
import { maxDieSides } from "../dice";
import {
  comparisonLabel,
  dieKeys,
  pairProblem,
  results,
  type DicePair,
} from "../dicePair";
import { numericRows, selection } from "../data";
import { lookupFields } from "../lookup";
import { rollRules } from "../mechanics";
import { requireSpec } from "./project";
import { newTable, addRecord } from "./records";
import { createControl, nextLabel } from "./components";

// This option is local to the dialog. It is never a valid persisted record ID.
export const newFace = "#create";
export type PairSetup = {
  pair: DicePair;
  sides: number;
  comparison?: { name: string; page: string };
};
export const pairLinks = (d: Definition, id: string) =>
  lookupFields(d).filter(
    (f) => f.lookup.mode === "compare" && f.lookup.roll === id,
  );
export const pairPages = (d: Definition, id: string) =>
  d.pages.filter((p) =>
    p.components.some((c) => c.type === "roll" && c.bind === id),
  );
export function setupIssue(d: Definition, id: string, settings: PairSetup) {
  const { pair, sides, comparison } = settings;
  const tableList = d.tables.collections;
  if (!tableList) return "请先在规则数据中转换为自定义数据表";
  const rule = rollRules(d.rules).find((r) => r.target === id);
  if (!rule || !d.model.fields.some((f) => f.id === id && f.type === "roll"))
    return "请先在页面布局中添加掷骰";
  if (!Number.isInteger(sides) || sides < 2 || sides > maxDieSides)
    return "每枚骰子的面数应为 2 至 " + maxDieSides + " 的整数";
  const generated = dieKeys.filter((k) => pair[k].record === newFace);
  const check = structuredClone(pair);
  for (const key of generated) delete check[key].record;
  const issue = pairProblem(d, {
    ...rule,
    pair: check,
    expression: "2d" + sides,
  });
  if (issue) return issue;
  if (comparison) {
    if (!comparison.name.trim() || comparison.name.length > 100)
      return "请填写 1 至 100 字的比较结果名称";
    const dest = pairPages(d, id).find((p) => p.id === comparison.page);
    if (!dest) return "请先在页面布局中放置这个掷骰项";
    if (dest.components.length >= 120 || !fieldRoom(d, "choice"))
      return "比较结果需要一个空字段和页面位置";
  }
  const count = generated.length + (comparison ? 3 : 0);
  if (
    tableList.length + Number(!!generated.length) + Number(!!comparison) >
    120
  )
    return "新建数据表后将超过 120 张，请使用已有数值项或取消新建比较结果";
  if (
    tableList.reduce((sum, t) => sum + t.rows.length, 0) + count > 5000 ||
    numericRows(d).length + generated.length > 500
  )
    return "没有足够的记录位置，请绑定已有数值项或先清理数据表";
  return "";
}
export function configurePair(d: Definition, id: string, settings: PairSetup) {
  const issue = setupIssue(d, id, settings);
  if (issue) throw Error(issue);
  const rule = rollRules(d.rules).find((r) => r.target === id)!;
  const field = d.model.fields.find((f) => f.id === id)!;
  const pair = structuredClone(settings.pair);
  const generated = dieKeys.filter((k) => pair[k].record === newFace);
  for (const key of dieKeys) pair[key].label = pair[key].label.trim();
  if (generated.length) {
    const table = newTable(
      d,
      field.label.slice(0, 90) + " · 单骰点数",
      "numbers",
    );
    table.noAllocation = true;
    for (const key of generated)
      pair[key].record = addRecord(table, pair[key].label).id;
  }
  rule.pair = pair;
  rule.expression = "2d" + settings.sides;
  requireSpec(d, "0.2.15");
  const add = settings.comparison;
  if (!add) return;
  const page = pairPages(d, id).find((p) => p.id === add.page)!;
  const label = nextLabel(d, add.name.trim());
  const table = newTable(d, label);
  const [first, tie, second] = results.map(
    (key) => addRecord(table, comparisonLabel(pair, key)).id,
  );
  const control = createControl(d, "choice");
  if (control.type !== "choice") throw Error("无法创建双骰比较");
  const output = selection(d, control.bind)!;
  output.required = field.required;
  output.label = label;
  output.table = table.id;
  output.lookup = { mode: "compare", roll: id, first, tie, second };
  const pos = page.components.findIndex(
    (c) => c.type === "roll" && c.bind === id,
  );
  page.components.splice(pos + 1, 0, control);
  return output;
}
export function clearPair(d: Definition, id: string) {
  if (pairLinks(d, id).length) throw Error("请先解除引用这组标签的双骰比较");
  const rule = rollRules(d.rules).find((r) => r.target === id);
  if (rule) delete rule.pair;
}
