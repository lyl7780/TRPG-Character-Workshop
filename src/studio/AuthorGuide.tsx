import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Compass, CircleAlert, X } from "lucide-react";
import { guideState, type GuideStep, type ReleaseCheck } from "./guideState";
import {
  compile,
  type Destination,
  type Project,
  type ProjectIssue,
} from "./project";
import { checkPublication } from "./installation";
import type { useTemplate } from "./mappingData";
import type { Entry } from "./store";
import type { Sample } from "./trial";
import "./authorGuide.css";

type Props = {
  p: Project;
  entry: Entry;
  sheet: ReturnType<typeof useTemplate>;
  issues: ProjectIssue[];
  sample?: Sample;
  failure: string;
  saving: boolean;
  close: () => void;
  go: (target: Destination) => void;
  start: () => void;
  batch: () => void;
  check: () => void;
  backup: () => void;
  output: (action: "trial" | "install" | "download") => void;
  version: (value: string) => void;
};

// Compile only on opening the guide, never on every keystroke. Publishing
// still performs its own final checks against other tabs and installed MODs.
async function checkRelease(p: Project, entry: Entry): Promise<ReleaseCheck> {
  const {
    mod: { lock },
  } = await compile(p);
  const { status, warnings } = await checkPublication(entry, lock);
  return {
    digest: lock.digest,
    exported: status.exported,
    suggested: status.conflict?.suggested,
    warning: warnings.length
      ? "本机规则库未能完整核对，分发前请确认版本号。"
      : undefined,
  };
}

export function AuthorGuide({
  p,
  entry,
  issues,
  sheet,
  sample,
  failure,
  saving,
  close,
  go,
  start,
  batch,
  check,
  backup,
  output,
  version,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, select] = useState<GuideStep>();
  const [release, setRelease] = useState<ReleaseCheck>();
  const { def: d } = p;
  const { manifest: m } = d;
  const total = sheet.info?.fields.length ?? 0;
  const matched = sheet.review?.matched.length ?? 0;
  const {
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
  } = guideState(d, {
    issues,
    pending: sheet.pending,
    total,
    matched,
    trial: sample?.trial.draft,
    release: failure ? { warning: failure } : release,
  });
  const selected = choice ?? next;
  const blocked = !valid || !!failure || saving;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (blocked) return;
    let active = true;
    checkRelease(p, entry).then(
      (result) => {
        if (active) setRelease(result);
      },
      (error) => {
        if (active)
          setRelease({
            warning:
              error instanceof Error ? error.message : "未能核对本机版本。",
          });
      },
    );
    return () => {
      active = false;
    };
  }, [p, entry, blocked]);
  function leave(action: () => void) {
    close();
    action();
  }
  const to = (target: Destination) => leave(() => go(target));
  const locate = (issue: ProjectIssue) => (
    <button className="primary" onClick={() => to(issue)}>
      定位到{issue.panel}
    </button>
  );
  function detail(id: GuideStep) {
    switch (id) {
      case "pages":
        if (empty)
          return (
            <>
              <h3>先做一页能试跑的角色卡</h3>
              <p>
                创建起始页会添加一页「角色信息」、一个角色名输入框，并连到「创建完成」。可一次撤销。
              </p>
              <div className="guideActions">
                <button className="primary" onClick={() => leave(start)}>
                  创建起始页
                </button>
                <button onClick={() => to({ panel: "车卡流程" })}>
                  自己添加节点
                </button>
              </div>
              <p>
                已有空白可填表单？也可以直接在「PDF
                映射」添加模板，再从表格批量生成页面。
              </p>
              <button onClick={() => select("pdf")}>
                从表单开始
                <ChevronRight />
              </button>
            </>
          );
        return (
          <>
            <h3>{pageIssue ? "先处理这处问题" : "安排玩家填写的内容"}</h3>
            {pageIssue && <p className="guideIssue">{pageIssue.message}</p>}
            <p>
              在「页面布局」添加输入、掷骰或点数分配。选择类组件可以复用「规则数据」中的表。
            </p>
            <p>在画布上把页面的确认出口连到下一页，最后连到「创建完成」。</p>
            <div className="guideActions">
              {pageIssue && locate(pageIssue)}
              {(
                ["页面布局", "车卡流程", "规则数据", "计算与条件"] as const
              ).map(
                (panel) =>
                  panel !== pageIssue?.panel && (
                    <button key={panel} onClick={() => to({ panel })}>
                      {panel}
                    </button>
                  ),
              )}
            </div>
          </>
        );
      case "pdf":
        return (
          <>
            <h3>{hasForm ? "把角色数据写进表单" : "需要导出可填 PDF 吗？"}</h3>
            {pdfIssue && <p className="guideIssue">{pdfIssue.message}</p>}
            {!hasForm && (
              <p>
                可以跳过这一步。需要导出时，添加一份含文本框或复选框的空白 PDF。
              </p>
            )}
            <p>
              还没有组件时，用「批量新建」把选中的格子变成输入、骰点或选项。已有数据时，点选纸面上的格子绑定来源。
            </p>
            {missingName && (
              <p>
                若表单有姓名格，在「核对与放置」选它写入「{missingName.label}
                」，避免重复输入。
              </p>
            )}
            {hasForm && !pdfIssue && !sheet.pending && (
              <p>
                已绑定 {matched} 项。
                {total > matched
                  ? "其余 " + (total - matched) + " 项将留空。"
                  : "请在试跑结束后测试导出，核对显示和勾选。"}
              </p>
            )}
            <div className="guideActions">
              {total > d.pdf.bindings.length && (
                <button className="primary" onClick={() => leave(batch)}>
                  从字段批量新建
                </button>
              )}
              <button onClick={() => to({ panel: "PDF 映射" })}>
                {hasForm ? "查看纸面映射" : "前往添加模板"}
              </button>
              {!hasForm && (
                <button onClick={() => select("details")}>跳过这一步</button>
              )}
            </div>
          </>
        );
      case "details":
        return (
          <>
            <h3>让玩家认出这份规则</h3>
            {detailsIssue && (
              <p className="guideIssue">{detailsIssue.message}</p>
            )}
            <p>
              {pendingInfo
                ? pendingInfo +
                  "仍使用初始值。请在「工程信息」核对，许可按实际授权填写。"
                : "规则名、简介和许可已填写。更新同一个 MOD 时请保留包标识。"}
            </p>
            <p>
              {d.model.sheet
                ? "已有 " +
                  d.model.sheet.sections.length +
                  " 个成卡分组。增删页面后，请在试跑中核对展示内容。"
                : "成卡默认显示通用总览。想按页面分组，可在「成卡展示」选「按车卡页面生成」。"}
            </p>
            <div className="guideActions">
              {detailsIssue ? (
                locate(detailsIssue)
              ) : (
                <button
                  className="primary"
                  onClick={() =>
                    to({
                      panel: "工程信息",
                      anchor: "info:" + (suggestedInfo[0] ?? "name"),
                    })
                  }
                >
                  编辑工程信息
                </button>
              )}
              <button onClick={() => to({ panel: "成卡展示" })}>
                编辑成卡展示
              </button>
              {!detailsIssue && (
                <button onClick={() => select("trial")}>
                  下一步
                  <ChevronRight />
                </button>
              )}
            </div>
          </>
        );
      case "trial":
        return (
          <>
            <h3>{tested ? "当前版本已完成一次试跑" : "像玩家一样走完流程"}</h3>
            {!valid && (
              <p className="guideIssue">
                {issues[0]?.message ?? "正在检查 PDF 字段…"}
              </p>
            )}
            <p>
              填写测试角色，走到「试跑完成」。可切换手机宽度，或用固定骰面检查计算结果。
              {hasForm && "在结束页点「测试导出 PDF」，检查每个值。"}
            </p>
            <p>
              {sample
                ? "可在试跑中选择「复测上次试跑」，比较修改前后的结果。"
                : "普通试跑记录在关闭或刷新工程后清除。"}
              要长期保留多条路线，可在「试跑案例」中保存，修改后一起复测。
            </p>
            <div className="guideActions">
              <button
                className="primary"
                disabled={!valid}
                onClick={() => leave(() => output("trial"))}
              >
                开始试跑
              </button>
              <button onClick={() => leave(check)}>查看工程检查</button>
              {valid && (
                <button onClick={() => select("release")}>
                  打包与更新
                  <ChevronRight />
                </button>
              )}
            </div>
          </>
        );
      case "release":
        return (
          <>
            <h3>
              {conflict
                ? "保留旧版，换一个版本号"
                : exported
                  ? "到另一个浏览器验证"
                  : "把 MOD 交给玩家"}
            </h3>
            {(failure || issues[0] || release?.warning) && (
              <p className="guideIssue">
                {failure || issues[0]?.message || release?.warning}
              </p>
            )}
            {conflict ? (
              <p>
                本机已有 v{m.version}{" "}
                的其他内容。保留包标识并递增版本，旧角色可以继续使用原版。
              </p>
            ) : (
              <p>
                「导出 MOD」生成
                .trpgmod，玩家可在「规则库」选择「导入规则包」。作者自己保留
                .trpgproject 工程备份，方便日后继续编辑。
              </p>
            )}
            {exported && !conflict && (
              <p>
                安装后保存一个角色。再修改一条说明，递增版本并重新导出。装好新版，确认旧角色仍可用原版打开。
              </p>
            )}
            <div className="guideActions">
              {conflict ? (
                <button
                  className="primary"
                  disabled={blocked}
                  onClick={() => leave(() => version(conflict))}
                >
                  改用 v{conflict}
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={blocked}
                  onClick={() => leave(() => output("download"))}
                >
                  {exported ? "再次导出 MOD" : "导出 MOD"}
                </button>
              )}
              <button onClick={() => leave(backup)}>备份工程</button>
              <button
                onClick={() =>
                  to({ panel: "工程信息", anchor: "info:version" })
                }
              >
                查看版本号
              </button>
            </div>
          </>
        );
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="guideTitle"
      className="rollBatch authorGuide"
      onClose={close}
    >
      <div className="guideHead">
        <Compass />
        <h2 id="guideTitle">制作清单</h2>
        <small>
          {m.name || "未命名工程"} · v{m.version}
        </small>
        <button aria-label="关闭制作清单" onClick={close}>
          <X />
        </button>
      </div>
      <div className="guideSteps">
        {steps.map((s, i) => {
          const active = s.id === selected;
          const attention =
            ("issue" in s && s.issue) || (s.id === "release" && conflict);
          return (
            <div className="guideItem" key={s.id}>
              <button
                className="guideRow"
                data-status={attention ? "issue" : s.done ? "done" : "next"}
                aria-expanded={active}
                aria-controls={active ? "guideDetail" : undefined}
                onClick={() => select(s.id)}
              >
                <span className="guideMark" aria-hidden="true">
                  {attention ? <CircleAlert /> : s.done ? <Check /> : i + 1}
                </span>
                <span>
                  <b>{s.label}</b>
                  <small>{s.summary}</small>
                </span>
                <ChevronRight />
              </button>
              {active && (
                <div id="guideDetail" className="guideDetail" key={s.id}>
                  <small>
                    第 {i + 1} 步　/　共 {steps.length} 步
                  </small>
                  {detail(s.id)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </dialog>
  );
}
