import { useEffect, useLayoutEffect, useRef } from "react";
import { ChevronRight, X, ClipboardCheck, CircleAlert } from "lucide-react";
import type { Definition } from "../contracts";
import { rollRules, poolRules } from "../mechanics";
import type { Destination, ProjectIssue, Panel } from "./project";
import "./checks.css";

export function CheckList({
  def,
  issues,
  pending,
  close,
  go,
}: {
  def: Definition;
  issues: ProjectIssue[];
  pending: boolean;
  close: () => void;
  go: (target: Destination) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const tables = def.tables.collections ?? [];
  const shortcuts: [Panel, string][] = [
    ["工程信息", def.manifest.id + " · v" + def.manifest.version],
    ["车卡流程", def.flows.nodes.length + " 个节点"],
    [
      "页面布局",
      def.pages.length + " 个页面 · " + def.model.fields.length + " 个字段",
    ],
    [
      "规则数据",
      tables.length +
        " 张表 · " +
        tables.reduce((s, t) => s + t.rows.length, 0) +
        " 条记录",
    ],
    [
      "计算与条件",
      rollRules(def.rules).length +
        " 项掷骰 · " +
        poolRules(def.rules).length +
        " 个点数池 · " +
        (def.rules.modifiers?.length ?? 0) +
        " 条条件",
    ],
    [
      "成卡展示",
      (def.model.sheet
        ? def.model.sheet.sections.length + " 个分组"
        : "通用总览") +
        " · " +
        (def.rules.validation.checks?.length ?? 0) +
        " 条校验",
    ],
    [
      "PDF 映射",
      pending
        ? "正在检查模板…"
        : def.pdf.mode === "none"
          ? "未启用"
          : def.pdf.bindings.length + " 项绑定",
    ],
  ];
  return (
    <dialog
      ref={ref}
      onClose={close}
      aria-labelledby="checkTitle"
      className="rollBatch projectChecks"
    >
      <div className="row">
        <ClipboardCheck />
        <h2 id="checkTitle">工程检查</h2>
        <span className="space" />
        <button aria-label="关闭工程检查" onClick={close}>
          <X />
        </button>
      </div>
      {issues.length > 0 ? (
        <>
          <p>
            当前发现 <b>{issues.length}</b>{" "}
            项问题。点击条目定位，修改后会重新检查。
          </p>
          <div className="checkList">
            {issues.map((item, i) => (
              <button key={i} onClick={() => go(item)}>
                <CircleAlert />
                <span>
                  <small>{item.panel}</small>
                  {item.message}
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <small>
            未完成的工程也能备份。修正当前问题后，编辑器会继续检查数据和文件引用。
          </small>
        </>
      ) : (
        <p>
          {pending
            ? "正在读取 PDF，完成后可检查绑定。"
            : "结构与引用检查通过。建议在试跑中走完创建流程，并检查实际导出结果。"}
        </p>
      )}
      <div className="checkSummary">
        {shortcuts.map(([panel, summary]) => (
          <button key={panel} onClick={() => go({ panel })}>
            <b>{panel}</b>
            <small>{summary}</small>
            <ChevronRight />
          </button>
        ))}
      </div>
    </dialog>
  );
}

// Navigation uses stable IDs. Repeated labels and user-entered strings are
// never interpreted as selectors.
export function useReveal(target?: Destination) {
  useLayoutEffect(() => {
    if (!target) return;
    // A fast click or Tab may have selected a different field by the time
    // the new panel is painted. Never move a user's active edit in that case.
    const focus = document.activeElement;
    const tick = requestAnimationFrame(() => {
      if (
        document.activeElement !== focus &&
        document.activeElement !== document.body
      )
        return;
      const area = document.querySelector<HTMLElement>(".studioWork");
      if (!area) return;
      let item: HTMLElement | null | undefined;
      const anchor = target.column ? "column:" + target.column : target.anchor;
      if (anchor)
        item = Array.from(
          area.querySelectorAll<HTMLElement>("[data-anchor]"),
        ).find((el) => el.dataset.anchor === anchor);
      if (!item && target.panel === "车卡流程")
        item = area.querySelector<HTMLElement>(
          '.graphNode[aria-pressed="true"]',
        );
      if (!item && target.panel === "规则数据")
        item = area.querySelector<HTMLElement>(
          target.row ? ".recordEditor" : ".tableTitle",
        );
      if (!item && target.panel === "页面布局")
        item = area.querySelector<HTMLElement>(
          '.pageTabs [aria-pressed="true"]',
        );
      if (!item) return;
      item.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (item.matches("button,input,textarea,select"))
        item.focus({ preventScroll: true });
      else {
        item.tabIndex = -1;
        item.focus({ preventScroll: true });
      }
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        item.animate(
          [
            { outline: "2px solid #e6bc73", outlineOffset: "2px" },
            { outline: "2px solid transparent", outlineOffset: "5px" },
          ],
          { duration: 1600 },
        );
    });
    return () => cancelAnimationFrame(tick);
  }, [target]);
}
