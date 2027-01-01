import { tideBook } from "./profiles";
import { sail } from "./canvas";
import { bindGrid } from "../../src/studio/gridDesign";
const extra = [
  "水深测量",
  "绳结",
  "观星",
  "辨潮",
  "风向记录",
  "浅滩测绘",
  "夜航灯语",
  "船体检视",
  "靠泊",
  "引水",
  "修帆",
  "配载",
  "操舟",
  "号旗",
  "雾中瞭望",
  "识礁",
  "海图校订",
  "救生索",
  "辨云",
  "逆流操舵",
];
export function chartBook(grid = false) {
  const project = tideBook(true);
  const d = project.def;
  Object.assign(d.manifest, {
    name: "远潮测绘 · " + (grid ? "表格版" : "原版"),
    version: grid ? "1.1.0" : "1.0.0",
    specVersion: grid ? "0.2.33" : "0.2.32",
    id: "tcw.practice.chart",
    description:
      "原创练习 · 比较 23 行数值的总览与多列表格，核对同一行的修正和投入。",
  });
  const table = d.tables.collections!.find((t) => t.id === "skills")!;
  table.columns = [
    { id: "area", type: "text", label: "领域" },
    { id: "watch", type: "boolean", label: "适合值夜" },
    { id: "level", type: "integer", label: "训练级别" },
    { id: "guide", type: "reference", table: "posts", label: "带队职务" },
    { id: "memo", type: "text", label: "内部备注", shown: false },
  ];
  extra.forEach((name, i) =>
    table.rows.push({
      id: "seamanship." + i,
      name,
      base: (i * 3) % 11,
      description: "记录" + name + "练习的次数和当天海况。",
    }),
  );
  table.rows.forEach((r, i) => {
    r.values = {
      area: i === 22 ? "潮门航道" : ["航法", "甲板", "观测", "测量"][i % 4],
      watch: i % 2 === 0,
      level: (i % 6) + 1,
      guide: i % 2 === 0 ? "pilot" : "keeper",
      memo: "内部校对 " + i,
    };
  });
  table.rows.push({
    id: "retired",
    name: "停用旗语",
    description: "仅供旧版查证。",
    base: 7,
    archived: true,
  });
  d.rules.effects.push(
    { source: "pilot", field: "role", target: "listen", add: 1 },
    { source: "keeper", field: "role", target: "repair", add: 2 },
  );
  const sheet = d.model.sheet!;
  const board = sheet.canvas!;
  board.height = 940;
  for (const frame of board.frames) {
    if (frame.section === "skills")
      Object.assign(frame, { x: 16, y: 144, width: 864, height: 440 });
    if (frame.section === "cargo")
      Object.assign(frame, { x: 16, y: 600, width: 352, height: 156 });
    if (frame.section === "history")
      Object.assign(frame, { x: 16, y: 772, width: 352, height: 152 });
    if (frame.section === "guide")
      Object.assign(frame, { x: 384, y: 600, width: 496, height: 324 });
  }
  const tablet = sheet.responsive!.tablet!;
  for (const row of tablet.groups)
    row.wide = ["skills", "guide"].includes(row.section);
  if (grid) {
    const target = bindGrid(sheet.sections[3], table, "unused");
    target.grid = {
      pageSize: 5,
      columns: [
        { kind: "property", column: "area" },
        { kind: "base" },
        { kind: "adjustment" },
        { kind: "invested" },
        { kind: "total", label: "合计" },
      ],
    };
    sheet.sections[3] = target;
  }
  return project;
}
export const chartRoutes = (grid = false) => sail(chartBook(grid));
