import type { Definition } from "../contracts";
import type { Draft } from "../engine";
import type { ProjectIssue } from "./project";
import { canStartPage, initialInfo } from "./start";
import { availableName } from "./formBatch";

export type ReleaseCheck = {
  digest?: string;
  exported?: boolean;
  suggested?: string;
  warning?: string;
};
export type GuideContext = {
  issues: ProjectIssue[];
  pending: boolean;
  total?: number;
  matched?: number;
  trial?: Pick<Draft, "node" | "lock">;
  release?: ReleaseCheck;
};

// All checks describe the current definition, not a history of clicked buttons.
// A trial is local to this editor session. Only an exact package match counts.
export function guideState(d: Definition, ctx: GuideContext) {
  const { issues, pending, total = 0, matched = 0, trial, release } = ctx;
  const { manifest: m } = d;
  const pdfIssue = issues.find((i) => i.panel === "PDF 映射");
  const detailsIssue = issues.find(
    (i) => i.panel === "工程信息" || i.panel === "成卡展示",
  );
  const pageIssue = issues.find((i) =>
    ["车卡流程", "页面布局", "规则数据", "计算与条件"].includes(i.panel),
  );
  const empty = canStartPage(d);
  const hasForm = d.pdf.mode === "editable";
  const missingName = hasForm && availableName(d);
  const suggestedInfo = (["name", "description", "license"] as const).filter(
    (k) => m[k].trim() === initialInfo[k],
  );
  const labels = { name: "名称", description: "简介", license: "许可" };
  const pendingInfo = suggestedInfo.map((key) => labels[key]).join("、");
  const valid = !pending && !issues.length;
  const tested =
    valid &&
    !!trial &&
    trial.lock.digest === release?.digest &&
    d.flows.nodes.some((n) => n.type === "end" && n.id === trial.node);
  const exported = valid && !!release?.exported;
  const conflict = valid && release?.suggested;
  const steps = [
    {
      id: "pages",
      label: "页面与规则",
      summary: empty
        ? "尚无页面"
        : d.pages.length + " 页 · " + d.model.fields.length + " 个字段",
      done: !pageIssue && !empty,
      issue: !empty && pageIssue,
    },
    {
      id: "pdf",
      label: "PDF 映射",
      summary: pending
        ? "正在读取表单"
        : !hasForm
          ? "可选"
          : total
            ? matched + " / " + total + " 已绑定"
            : "检查模板",
      done: hasForm && !pending && !pdfIssue && matched > 0,
      issue: pdfIssue,
    },
    {
      id: "details",
      label: "展示与信息",
      summary: detailsIssue
        ? "需要修正"
        : pendingInfo
          ? "建议核对"
          : d.model.sheet
            ? d.model.sheet.sections.length + " 个分组"
            : "通用总览",
      done: !detailsIssue && !pendingInfo,
      issue: detailsIssue,
    },
    {
      id: "trial",
      label: "试跑车卡",
      summary: tested
        ? "已走到结束节点"
        : !valid
          ? "等待工程检查"
          : !trial
            ? "本次尚未试跑"
            : !release?.digest
              ? release?.warning
                ? "版本待确认"
                : "核对试跑版本"
              : trial.lock.digest !== release.digest
                ? "修改后待复测"
                : "上次未走完",
      done: tested,
    },
    {
      id: "release",
      label: "打包与更新",
      summary: conflict
        ? "版本号已占用"
        : exported
          ? "本机已有导出记录"
          : !valid
            ? "等待工程检查"
            : !release
              ? "正在核对版本"
              : release.warning
                ? "请核对版本"
                : "可导出 MOD",
      done: exported && !conflict,
    },
  ] as const;
  const next =
    pageIssue || empty
      ? "pages"
      : pdfIssue || pending
        ? "pdf"
        : detailsIssue
          ? "details"
          : conflict || exported
            ? "release"
            : pendingInfo && !trial
              ? "details"
              : tested
                ? "release"
                : "trial";
  return {
    steps,
    next,
    empty,
    pageIssue,
    detailsIssue,
    pdfIssue,
    pendingInfo,
    suggestedInfo,
    valid,
    hasForm,
    missingName,
    tested,
    exported,
    conflict,
  };
}
export type GuideStep = ReturnType<typeof guideState>["steps"][number]["id"];
