import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Minus,
  Plus,
  RotateCcw,
  X,
  TriangleAlert,
  LocateFixed,
  Pencil,
  SlidersHorizontal,
} from "lucide-react";
import type { Workspace } from "./storage";
import type { Report } from "./pdf";
import { pdfFontFile } from "./pdfFont";
import {
  projectFields,
  preset,
  pdfFilename,
  type ExportOptions,
} from "./pdfPlan";
import { usePdfPage, widgetStyle } from "./usePdfPage";
import "./export.css";

type Result = { options: ExportOptions; report?: Report; error?: string };

export function ExportDialog({
  ws,
  includeRuleVersion = false,
  close,
}: {
  ws: Workspace;
  includeRuleVersion?: boolean;
  close: () => void;
}) {
  const { mod, draft, version } = ws;
  const dialog = useRef<HTMLDialogElement>(null);
  const fonts = useRef(new Map<string, Uint8Array>());
  const [options, setOptions] = useState(() => preset(mod));
  const [result, setResult] = useState<Result>();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState("");
  const [zoom, setZoom] = useState(100);
  const [expanded, expand] = useState(false);
  const rows = projectFields(mod, draft, options);
  const fontFile = pdfFontFile(rows);
  const wide = fontFile === "form-wide.ttf";
  const filename = pdfFilename(
    mod,
    rows,
    version,
    draft,
    options.share,
    includeRuleVersion,
  );
  const count = rows.filter((r) => r.included).length;
  // A change invalidates both the download and preview before the next effect runs.
  const current = result?.options === options ? result : undefined;
  const report = current?.report;
  const bytes = report?.bytes;
  const { paper, view, error: previewError } = usePdfPage(bytes, page);
  const error = current?.error ?? previewError;
  const shared = !!options.share || options.excluded.size > 0;
  const issues = report?.issues ?? [];
  const appendices = bytes ? (report?.appendices ?? []) : [];
  const byField = new Map(appendices.map((entry) => [entry.field, entry]));
  const entries = appendices.flatMap((a) =>
    a.entries.map((e) => ({ ...e, source: a.field })),
  );
  const currentPart = entries.find((x) => x.page === page);
  const currentAnnex = currentPart && byField.get(currentPart.source);
  const labels = new Map(rows.map((r) => [r.field, r.label]));
  function showField(name: string, which?: number) {
    const loc = report?.locations.get(name)?.[0];
    if (!loc) return;
    setPage(which ?? loc.page);
    setSelected(name);
  }
  function revealProblem(name: string) {
    const index = rows.findIndex((r) => r.field === name);
    if (index < 0) return;
    expand(true);
    setEditing(rows[index].included && rows[index].editable ? name : "");
    requestAnimationFrame(() => {
      const line =
        dialog.current?.querySelectorAll<HTMLElement>(".pdfItem")[index];
      line?.scrollIntoView({ block: "center" });
      (
        line?.querySelector<HTMLElement>("textarea") ??
        line?.querySelector<HTMLElement>("input:enabled") ??
        line
      )?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (!count) return;
    const ctl = new AbortController();
    const { signal } = ctl;
    const timer = setTimeout(async () => {
      try {
        const { preparePdf } = await import("./pdf");
        if (signal.aborted) return;
        let face = fonts.current.get(fontFile);
        if (!face) {
          const res = await fetch("./" + fontFile, { signal }).catch(
            () => null,
          );
          if (!res?.ok)
            throw Error(
              wide
                ? "无法加载扩展字库，请检查本地资源或网络后重新生成。"
                : "无法加载表单字体，请检查本地资源或网络。",
            );
          face = new Uint8Array(await res.arrayBuffer());
          if (signal.aborted) return;
          fonts.current.set(fontFile, face);
        }
        const report = await preparePdf(mod, draft, face, options);
        if (!signal.aborted) setResult({ options, report });
      } catch (e) {
        if (signal.aborted) return;
        fonts.current.delete(fontFile);
        setResult({
          options,
          error:
            e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : "无法生成 PDF，请检查规则包中的模板和字体。",
        });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [options, mod, draft, count, fontFile, wide]);
  useEffect(() => {
    if (view && selected)
      dialog.current
        ?.querySelector(".pdfMark")
        ?.scrollIntoView({ block: "center", inline: "center" });
  }, [view, selected, zoom]);

  function change(next: ExportOptions) {
    setOptions(next);
    setSelected("");
    setPage(1);
  }
  function edit(field: string, value?: string) {
    const edits = new Map(options.edits);
    if (value === undefined) edits.delete(field);
    else edits.set(field, value);
    change({ ...options, edits });
  }
  function toggleOptions() {
    expand(!expanded);
    setSelected("");
    if (!expanded && window.matchMedia("(max-width: 800px)").matches)
      requestAnimationFrame(() =>
        dialog.current
          ?.querySelector(".pdfFields")
          ?.scrollIntoView({ block: "start" }),
      );
  }
  function download() {
    if (!view || !bytes) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    );
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    close();
  }
  const status = !count
    ? rows.length && rows.every((r) => r.skipped)
      ? "当前路线没有可导出的字段，请联系 MOD 作者检查 PDF 映射"
      : "请至少选择一个字段"
    : error
      ? "导出失败"
      : issues.length
        ? issues.length + " 项需要处理"
        : view
          ? "字段检查通过"
          : report
            ? "正在绘制预览…"
            : "正在检查字段…";
  const failed = !count || !!error || issues.length > 0;
  return (
    <dialog
      ref={dialog}
      className={"pdfDialog" + (expanded ? "" : " pdfCompact")}
      aria-labelledby="exportTitle"
      onCancel={close}
    >
      <div className="pdfBar">
        <FileText />
        <h2 id="exportTitle">导出可填 PDF</h2>
        <span className="pdfBadge" title={filename}>
          {filename}
        </span>
        <span className="space" />
        <button
          className="pdfToggle"
          aria-expanded={expanded}
          aria-controls="pdfOptions"
          onClick={toggleOptions}
        >
          <SlidersHorizontal />
          {expanded ? "收起选项" : "导出选项"} · {count}/{rows.length}
        </button>
        <button className="icon" aria-label="关闭导出" onClick={close}>
          <X />
        </button>
      </div>
      <div className="pdfBody">
        <div className="pdfLeft">
          <div className="pdfTools">
            {view && view.count > 1 && (
              <button
                aria-label="上一页"
                disabled={page === 1}
                onClick={() => {
                  setSelected("");
                  setPage(page - 1);
                }}
              >
                <ChevronLeft />
              </button>
            )}
            <span>
              {view ? "第 " + page + " / " + view.count + " 页" : "页面预览"}
            </span>
            {view && view.count > 1 && (
              <button
                aria-label="下一页"
                disabled={page === view.count}
                onClick={() => {
                  setSelected("");
                  setPage(page + 1);
                }}
              >
                <ChevronRight />
              </button>
            )}
            <span className="space" />
            <button
              aria-label="缩小"
              disabled={!view || zoom <= 75}
              onClick={() => setZoom(zoom - 25)}
            >
              <Minus />
            </button>
            <button
              aria-label="重置缩放"
              disabled={!view}
              onClick={() => setZoom(100)}
            >
              {zoom}%
            </button>
            <button
              aria-label="放大"
              disabled={!view || zoom >= 250}
              onClick={() => setZoom(zoom + 25)}
            >
              <Plus />
            </button>
          </div>
          {entries.length > 0 && (
            <nav aria-label="PDF 长文附页" className="pdfAnnex">
              <strong>附页 · {entries.length}</strong>
              <select
                aria-label="跳至附页"
                value={currentPart?.field ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) showField(id);
                  else if (currentPart) showField(currentPart.source);
                }}
              >
                <option value="">
                  {currentPart ? "回到原框" : "查看附页内容"}
                </option>
                {entries.map((x) => (
                  <option key={x.field} value={x.field}>
                    第 {x.page} 页 · {labels.get(x.source)}
                  </option>
                ))}
              </select>
              <span className="annexGap" />
              <button
                type="button"
                onClick={() =>
                  showField(currentAnnex?.field ?? entries[0].field)
                }
              >
                {currentAnnex ? "回到原框" : "查看附页"}
              </button>
            </nav>
          )}
          <div className="pdfViewport">
            {!view && (
              <div className="pdfNotice">
                {failed ? <TriangleAlert /> : <FileText />}
                <b>{status}</b>
                {error && (
                  <>
                    <p role="alert">{error}</p>
                    <button onClick={() => change({ ...options })}>
                      <RotateCcw />
                      重新生成
                    </button>
                  </>
                )}
                {issues.length > 0 && (
                  <div role="alert">
                    {issues.map((x, i) => (
                      <p key={i}>
                        <b>{labels.get(x.field) ?? x.field}</b>{" "}
                        {labels.has(x.field) &&
                          labels.get(x.field) !== x.field && (
                            <small>（{x.field}）</small>
                          )}
                        　{x.message}
                        {labels.has(x.field) && (
                          <button
                            className="pdfResolve"
                            type="button"
                            aria-label={"处理字段 " + x.field}
                            onClick={() => revealProblem(x.field)}
                          >
                            查看字段
                          </button>
                        )}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div
              className="pdfSheet"
              hidden={!view}
              style={
                view
                  ? {
                      width: `min(${zoom}%, ${(zoom * view.viewport.width) / view.viewport.height}cqh)`,
                    }
                  : undefined
              }
            >
              <div ref={paper} />
              {view &&
                report?.locations
                  .get(selected)
                  ?.filter((l) => l.page === page)
                  .map(({ rect }, i) => (
                    <div
                      key={i}
                      className="pdfMark"
                      style={widgetStyle(view, rect)}
                    />
                  ))}
            </div>
          </div>
        </div>
        <div className="pdfFields" id="pdfOptions" hidden={!expanded}>
          <div className="row">
            <h3>导出范围</h3>
            <span className="space" />
            <small>
              已选 {count} / {rows.length}
            </small>
          </div>
          <div className="pdfPresets">
            <button
              aria-pressed={!shared}
              onClick={() => change({ ...preset(mod), edits: options.edits })}
            >
              全部字段
            </button>
            <button
              aria-pressed={
                shared &&
                rows.every(
                  (r) => r.skipped || r.included === (r.type !== "text"),
                )
              }
              onClick={() => {
                setEditing("");
                change({ ...preset(mod, true), edits: options.edits });
              }}
            >
              分享预设
            </button>
          </div>
          <small>
            分享预设排除自由文本，保留数值和勾选项。请核对下方清单。
            {wide && "所选文字需要扩展字库，导出的文件会稍大。"}
          </small>
          <div className="pdfList">
            {rows.map((r) => {
              const error = issues.find((x) => x.field === r.field);
              const size = report?.sizes.get(r.field);
              const annex = byField.get(r.field);
              const modified = r.included && options.edits.has(r.field);
              const label = r.label;
              return (
                <div
                  key={r.field}
                  tabIndex={-1}
                  className={"pdfItem" + (error ? " pdfIssue" : "")}
                >
                  <div className="pdfLine">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={"导出" + label}
                        checked={r.included}
                        disabled={r.skipped}
                        onChange={() => {
                          const excluded = new Set(options.excluded);
                          if (r.included) excluded.add(r.field);
                          else excluded.delete(r.field);
                          change({ ...options, excluded, share: false });
                          if (editing === r.field) setEditing("");
                        }}
                      />
                      <span>
                        {label}
                        <small>
                          {r.field}
                          {r.readOnly ? " · 只读" : ""}
                        </small>
                      </span>
                    </label>
                    <span className="pdfValue">
                      {r.skipped
                        ? "当前分支未使用"
                        : !r.included
                          ? "已排除"
                          : typeof r.value === "boolean"
                            ? r.value
                              ? "已勾选"
                              : "未勾选"
                            : r.value || "空白"}
                      {modified && <small>本次修改</small>}
                      {!annex && size && size < 14 && (
                        <small>缩至 {size} pt</small>
                      )}
                    </span>
                    {r.editable && r.included && (
                      <button
                        aria-label={"调整" + label}
                        aria-expanded={editing === r.field}
                        onClick={() =>
                          setEditing(editing === r.field ? "" : r.field)
                        }
                      >
                        <Pencil />
                      </button>
                    )}
                    <button
                      aria-label={"定位" + label}
                      aria-pressed={selected === r.field}
                      disabled={!view}
                      onClick={() => {
                        const loc = report?.locations.get(r.field)?.[0];
                        if (loc) {
                          setPage(loc.page);
                          setSelected(selected === r.field ? "" : r.field);
                        }
                      }}
                    >
                      <LocateFixed />
                    </button>
                  </div>
                  {annex && (
                    <div className="pdfAnnexSource">
                      <span>
                        {annex.reason === "length"
                          ? "超过字数上限"
                          : "原框空间不足"}{" "}
                        · 原框显示「{annex.marker}」
                      </span>
                      <button
                        type="button"
                        onClick={() => showField(annex.entries[0].field)}
                        aria-label={"查看附页 " + r.label}
                      >
                        查看全文
                      </button>
                    </div>
                  )}
                  {error && <small>{error.message}</small>}
                  {editing === r.field && r.included && (
                    <div className="pdfEdit">
                      <textarea
                        autoFocus
                        aria-label={"本次导出" + label}
                        maxLength={Math.max(500, String(r.value).length)}
                        rows={3}
                        value={String(r.value)}
                        onChange={(e) => edit(r.field, e.target.value)}
                      />
                      <div className="row">
                        <small>仅影响本次 PDF</small>
                        <span className="space" />
                        <button
                          disabled={!modified}
                          onClick={() => edit(r.field)}
                        >
                          恢复原文
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <small>
            使用规则包内的模板，不附带角色存档、历史版本或掷骰记录。
          </small>
        </div>
      </div>
      <div className="pdfBar pdfBottom">
        <div
          role="status"
          className={failed ? "pdfWarning" : view ? "pdfOk" : ""}
        >
          {view ? (
            <CheckCircle2 size={18} />
          ) : failed ? (
            <TriangleAlert size={18} />
          ) : null}
          {status}
        </div>
        <span className="space" />
        {view && bytes && (
          <small>
            {wide && "扩展字库 · "}
            {(bytes.length / 1048576).toFixed(2)} MB
          </small>
        )}
        <button className="primary" disabled={!view} onClick={download}>
          <Download />
          下载 PDF
        </button>
      </div>
    </dialog>
  );
}
