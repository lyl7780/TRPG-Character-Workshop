import { pointerParts, SchemaProblem } from "../schemaProblem";
import { specVersions } from "../contracts";
import { ProjectFileProblem, type DraftFixes } from "./projectArchive";
import { previewProject, fromMod, type Project } from "./project";
import { startWithForm } from "./start";

const groups: Record<string, string> = {
  pages: "页",
  components: "个组件",
  fields: "个字段",
  sections: "个分组",
  items: "个展示项",
  collections: "张表",
  rows: "条记录",
  columns: "列",
  grid: "成卡数值表格",
  pageSize: "每页行数",
  nameLabel: "名称列标题",
  nodes: "个节点",
  rolls: "个掷骰项",
  pools: "个点数池",
  effects: "条加值",
  modifiers: "条公式",
  bindings: "条映射",
  checks: "条校验",
  prerequisites: "条前置条件",
  thresholds: "条数值门槛",
  exclusive: "个互斥组",
  targets: "个分配目标",
  entries: "个入口",
};
const labels: Record<string, string> = {
  sheet: "成卡展示",
  canvas: "自由画布",
  styles: "成卡样式模板",
  responsive: "窄屏排版",
  phone: "手机排版",
  tablet: "平板排版",
  maxWidth: "最大宽度",
  folded: "初始收起",
  defaultStyle: "全卡样式",
  appearance: "分组样式",
  overrides: "单独设置",
  settings: "样式参数",
  snapshot: "固定样式",
  background: "底色",
  accent: "强调色",
  radius: "圆角",
  scale: "字号比例",
  alignment: "对齐方式",
  density: "间距",
  border: "边框",
  font: "字体",
  frames: "图层",
  x: "横坐标",
  y: "纵坐标",
  width: "宽度",
  height: "高度",
  rotation: "旋转角度",
  locked: "锁定",
  manifest: "工程信息",
  id: "标识",
  tables: "规则数据",
  flows: "车卡流程",
  rules: "计算与条件",
  pdf: "PDF 映射",
  wide: "整行显示",
  details: "显示说明",
  hideEmpty: "隐藏空项",
  signed: "显示正负号",
  noAllocation: "不参与点数分配",
  archived: "归档",
  type: "类型",
  kind: "类别",
  mode: "模式",
  label: "显示名称",
  name: "名称",
  version: "版本号",
  title: "标题",
  layout: "展示方式",
  specVersion: "规约版本",
  description: "说明",
  source: "来源",
  field: "字段",
  required: "必填",
  limit: "字数上限",
  column: "数据列",
  base: "基础值",
  deck: "无放回抽取",
  generator: "随机填写",
  parents: "上级表",
  via: "关联列",
  retries: "空分支重试次数",
  scope: "牌堆范围",
  empty: "牌堆用尽",
  redraws: "重抽次数",
  redrawMode: "重抽方式",
  includeColumn: "抽牌筛选列",
  weightColumn: "抽牌权重列",
  maxSelections: "数量上限",
  minSelections: "最少选择",
  shown: "显示此列",
  table: "数据表",
  pair: "标签双骰",
  when: "条件",
  lookup: "掷骰查表",
  expression: "骰点公式",
  navigation: "流程按钮",
  bind: "绑定",
  out: "出口",
  values: "自定义列",
  targets: "分配目标",
  entries: "入口",
  start: "起点",
  match: "匹配方式",
  options: "依据记录",
  readOnly: "只读",
  overflow: "长文附页",
  equals: "勾选条件",
  first: "第一枚",
  second: "第二枚",
  max: "上限",
  min: "下限",
  price: "价格",
  add: "加值",
  selected: "已选项",
  expected: "预期结果",
  remaining: "余额",
  groupBy: "联动与名额",
  budget: "预算",
  poolValue: "点数池数值",
  activeWhen: "点数池启用条件",
  subflows: "子流程",
  steps: "步骤",
  free: "允许自由跳转",
  budgetRecords: "最终值预算来源",
  limits: "范围",
  multiplier: "倍率",
  spendAll: "用尽点数",
  rerolls: "重掷次数",
  validation: "校验",
  target: "目标",
  value: "值",
  record: "记录",
  template: "模板",
  files: "文件",
};
export function describePointer(
  pointer: string,
  context: Record<number, string> = {},
) {
  const parts = pointerParts(pointer),
    names: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i];
    if (
      (key === "def" && i === 0) ||
      (key === "model" && i < 2 && parts[i + 1])
    )
      continue;
    if (
      parts.includes("generator") &&
      (key === "includeColumn" || key === "weightColumn")
    ) {
      names.push(key === "includeColumn" ? "开关筛选列" : "整数权重列");
      continue;
    }
    if (Object.hasOwn(groups, key) && /^\d+$/.test(parts[i + 1])) {
      names.push(
        "第 " +
          (Number(parts[++i]) + 1) +
          " " +
          groups[key] +
          (context[i] ? "「" + context[i] + "」" : ""),
      );
    } else if (/^\d+$/.test(key))
      names.push(
        "第 " +
          (Number(key) + 1) +
          " 项" +
          (context[i] ? "「" + context[i] + "」" : ""),
      );
    else
      names.push(Object.hasOwn(labels, key) ? labels[key] : key.slice(0, 68));
  }
  return names.join(" · ");
}
export type PreparedFile = { project: Project; fixes?: DraftFixes };
export async function prepareFile(file: File): Promise<PreparedFile> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".trpgchar")) throw Error("CHARACTER_FILE");
  if (!/\.(pdf|trpgproject|trpgmod)$/.test(name)) throw Error("FILE_TYPE");
  if (file.size > 12000000) throw Error("MOD_SIZE");
  if (!file.size) throw Error("FILE_EMPTY");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".pdf")) return { project: await startWithForm(bytes) };
  if (name.endsWith(".trpgproject")) return previewProject(bytes);
  return { project: await fromMod(bytes) };
}
export type ImportProblem = {
  title: string;
  help: string;
  where?: string;
  detail?: string;
  character?: boolean;
};
function sourceHelp(pointer: string, isMod: boolean) {
  const action = isMod ? "重新导出 MOD" : "重新备份工程";
  if (pointer.includes("/generator"))
    return (
      "请在「页面布局 → 编辑随机填写」中核对上级表、关联列和重试次数，再" +
      action +
      "。最多串联 5 张表，停用重试时省略 retries。"
    );
  if (pointer.endsWith("/deck/redrawMode"))
    return (
      "请在原工程的「页面布局 → 编辑抽牌」中重新选择重抽方式，再" +
      action +
      "。仅允许整手重抽时应省略 redrawMode。"
    );
  if (pointer.endsWith("/deck/redraws"))
    return (
      "请在原工程的「页面布局 → 编辑抽牌」中设置 0 至 20 次重抽，再" +
      action +
      "。禁用重抽时文件中应省略 redraws。"
    );
  if (pointer.includes("/deck/"))
    return (
      "请在原工程的「页面布局 → 编辑抽牌」中检查牌堆设置，再" + action + "。"
    );
  if (pointer.includes("/sheet/sections/") && pointer.includes("/grid"))
    return (
      "请在原工程的「成卡展示 → 编辑表格」检查列来源和每页行数，再" +
      action +
      "。"
    );
  if (pointer.includes("/sheet/responsive"))
    return (
      "请在原工程的「成卡展示 → 窄屏排版」检查宽度、顺序和分组设置，再" +
      action +
      "。"
    );
  if (
    pointer.includes("/sheet/styles") ||
    pointer.endsWith("/sheet/defaultStyle") ||
    pointer.includes("/appearance/")
  )
    return (
      "请在原工程的「成卡展示 → 分组样式」核对模板和单独设置，再" +
      action +
      "。"
    );
  if (pointer.includes("/sheet/canvas"))
    return (
      "请在原工程的「成卡展示 → 编辑自由画布」检查画布尺寸、图层和分组位置，再" +
      action +
      "。"
    );
  if (pointer.includes("/sheet/sections/"))
    return "请在原工程的「成卡展示」中核对该分组，再" + action + "。";
  if (pointer.includes("/bindings/"))
    return "请在原工程的「PDF 映射」中重新绑定相应字段，再" + action + "。";
  return isMod
    ? "请在原工程修正这项设置，重新导出 MOD。"
    : "请核对标出的位置，修正后重新选择文件，或从原工程重新备份。";
}
export function explainImport(error: unknown, filename: string): ImportProblem {
  const msg = error instanceof Error ? error.message : "";
  if (error instanceof SchemaProblem) {
    const spec = error.pointer.endsWith("/specVersion");
    return {
      title: spec ? "规约版本不受支持" : error.reason,
      where: describePointer(error.pointer, error.names),
      help: spec
        ? "当前最高支持 " +
          specVersions.at(-1) +
          "，请使用与文件匹配的工坊版本。"
        : sourceHelp(
            error.pointer,
            filename.toLowerCase().endsWith(".trpgmod"),
          ),
      detail: error.file + "#" + error.pointer,
    };
  }
  if (error instanceof ProjectFileProblem)
    return { title: msg, help: error.suggestion, detail: error.location };
  if (msg === "CHARACTER_FILE")
    return {
      title: "这是角色备份",
      help: "请在角色仓库使用「导入角色」。如需编辑规则，请另选工程备份或 MOD。",
      character: true,
    };
  if (msg === "FILE_TYPE")
    return {
      title: "无法识别文件类型",
      help: "请选择 .trpgproject 工程备份、.trpgmod 规则包或可填写的 .pdf 模板。若下载的是试用包，请先解压。",
    };
  if (msg === "MOD_SIZE")
    return {
      title: "文件超过 12 MB",
      help: "请缩小原 PDF 中的图片或移除多余资源，保留可填字段后重新导出。",
    };
  if (msg === "FILE_EMPTY")
    return {
      title: "文件内容为空",
      help: "请检查下载或复制是否完成，再选择完整文件。",
    };
  if (error instanceof Error && error.name === "NotReadableError")
    return {
      title: "无法读取所选文件",
      help: "请确认文件仍在原位置，并重新选择本机副本。",
    };
  if (filename.toLowerCase().endsWith(".pdf")) {
    if (msg.includes("空白模板"))
      return {
        title: "模板里还有已填写的内容",
        where: msg.split(" · ").slice(1).join(" · "),
        help: "请另存一份空白表单，清空已填写的文字和勾选后再导入。",
      };
    if (msg.includes("动作、脚本"))
      return {
        title: "模板含动作、脚本或附件",
        help: "请另存为仅含表单字段的 PDF，移除自动动作、脚本和附件。",
      };
    if (/encrypt/i.test(msg))
      return {
        title: "无法打开受保护的 PDF",
        help: "请向模板提供者获取可直接打开和编辑的空白副本。",
      };
    if (
      msg.includes("可见控件") ||
      msg.includes("表单类型") ||
      msg.includes("字段名称重复")
    )
      return {
        title: msg,
        help: "请保留可见的文本框和复选框，确保不同字段的名称唯一。",
      };
    if (msg.includes("AcroForm") || msg.includes("包含文本框"))
      return {
        title: "没有找到可用的标准 PDF 表单",
        help: "请使用带有文本框或复选框的空白 AcroForm。扫描件、纯图片和 XFA 表单无法直接填写。",
      };
    return {
      title: "无法解析 PDF 模板",
      help: "请检查 PDF 是否完整，并使用可正常打开的空白表单副本。",
    };
  }
  const [code, part] = msg.split(" ");
  if (
    code === "MOD_MISSING" ||
    code === "MOD_JSON" ||
    code === "PDF_UNSUPPORTED"
  )
    return {
      title:
        code === "MOD_MISSING"
          ? "规则包缺少必要文件"
          : code === "MOD_JSON"
            ? "规则包中的 JSON 无法读取"
            : "规则包中的 PDF 缺失或文件头无效",
      help: "请使用完整的 .trpgmod 文件，或从 Studio 原工程重新导出。",
      detail: part,
    };
  if (code === "MOD_REF") {
    const [file, ptr] = part?.split("#") ?? [],
      hint = msg.split(" · ").slice(1).join(" · ");
    return {
      title: hint || "规则包中的引用或设置不一致",
      where: ptr ? describePointer(ptr) : undefined,
      help: "请在原工程运行「工程检查」，核对版本、来源表和引用后重新导出。",
      detail: file && part,
    };
  }
  if (code === "MOD_ARCHIVE")
    return {
      title: "包内文件名、文件数量或展开大小不符合要求",
      help: "请保留原始工程包或 MOD，不要向包内添加其他文件。",
      detail: part?.slice(0, 180),
    };
  if (/^[\u3400-\u9fff「]/.test(msg))
    return {
      title: msg,
      help: "请在原工程中运行「工程检查」，修正后重新导出。",
    };
  return {
    title: "无法读取工程包或 MOD",
    help: "请重新下载完整的原始文件。若外层是试用包，请先解压，再选择其中的工程或 MOD。",
  };
}
