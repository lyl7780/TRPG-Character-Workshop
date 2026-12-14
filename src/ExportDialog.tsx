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
import {
  projectFields,
  preset,
  pdfFilename,
  type ExportOptions,
} from "./pdfPlan";
import type { renderPdf } from "./renderPdf";
import "./export.css";

type View = Awaited<ReturnType<typeof renderPdf>>;
type Result = { options: ExportOptions; report?: Report; error?: string };

export function ExportDialog({
  ws,
  close,
}: {
  ws: Workspace;
  close: () => void;
}) {
  const { mod, draft, version } = ws;
  const dialog = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const font = useRef<Uint8Array>(undefined);
  const [options, setOptions] = useState(() => preset(mod));
  const [result, setResult] = useState<Result>();
  const [page, setPage] = useState(1);
  const [rendered, setRendered] = useState<{
    bytes: Uint8Array;
    page: number;
    view: View;
  }>();
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState("");
  const [zoom, setZoom] = useState(100);
  const [expanded, expand] = useState(false);
  const rows = projectFields(mod, draft, options);
  const filename = pdfFilename(mod, rows, version, draft, options.share);
  const count = rows.filter((r) => r.included).length;
  // A change invalidates both the download and preview before the next effect runs.
  const current = result?.options === options ? result : undefined;
  const report = current?.report;
  const bytes = report?.bytes;
  const view =
    rendered?.bytes === bytes && rendered?.page === page
      ? rendered.view
      : undefined;
  const shared = !!options.share || options.excluded.size > 0;
  const issues = report?.issues ?? [];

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
        if (!font.current) {
          const res = await fetch("./form.ttf", { signal }).catch(() => null);
          if (!res?.ok) throw Error("无法加载表单字体，请检查本地资源或网络。");
          font.current = new Uint8Array(await res.arrayBuffer());
        }
        if (signal.aborted) return;
        const report = await preparePdf(mod, draft, font.current, options);
        if (!signal.aborted) setResult({ options, report });
      } catch (e) {
        if (signal.aborted) return;
        font.current = undefined;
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
  }, [options, mod, draft, count]);
  useEffect(() => {
    if (!bytes) return;
    const ctl = new AbortController();
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "第 " + page + " 页预览");
    void import("./renderPdf")
      .then(async ({ renderPdf }) => {
        if (ctl.signal.aborted) return;
        const view = await renderPdf(bytes, page, canvas, ctl.signal);
        if (ctl.signal.aborted) return;
        paper.current!.replaceChildren(canvas);
        setRendered({ bytes, page, view });
      })
      .catch(() => {
        if (!ctl.signal.aborted)
          setResult({ options, error: "预览加载失败，请重试。" });
      });
    return () => {
      ctl.abort();
      canvas.remove();
    };
  }, [bytes, page, options]);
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
    setRendered(undefined);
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
    ? "请至少选择一个字段"
    : current?.error
      ? "导出失败"
      : issues.length
        ? issues.length + " 项需要处理"
        : view
          ? "字段检查通过"
          : report
            ? "正在绘制预览…"
            : "正在检查字段…";
  const failed = !count || !!current?.error || issues.length > 0;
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
          <div className="pdfViewport">
            {!view && (
              <div className="pdfNotice">
                {failed ? <TriangleAlert /> : <FileText />}
                <b>{status}</b>
                {current?.error && (
                  <>
                    <p role="alert">{current.error}</p>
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
                        <b>{x.field}</b>　{x.message}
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
                  .map(({ rect }, i) => {
                    const v = view.viewport;
                    const [x, y, endX, endY] =
                      v.convertToViewportRectangle(rect);
                    return (
                      <div
                        key={i}
                        className="pdfMark"
                        style={{
                          left: (Math.min(x, endX) / v.width) * 100 + "%",
                          top: (Math.min(y, endY) / v.height) * 100 + "%",
                          width: (Math.abs(endX - x) / v.width) * 100 + "%",
                          height: (Math.abs(endY - y) / v.height) * 100 + "%",
                        }}
                      />
                    );
                  })}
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
                shared && rows.every((r) => r.included === (r.type !== "text"))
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
          </small>
          <div className="pdfList">
            {rows.map((r) => {
              const error = issues.find((x) => x.field === r.field);
              const size = report?.sizes.get(r.field);
              const modified = r.included && options.edits.has(r.field);
              const label = r.label;
              return (
                <div
                  key={r.field}
                  className={"pdfItem" + (error ? " pdfIssue" : "")}
                >
                  <div className="pdfLine">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={"导出" + label}
                        checked={r.included}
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
                      {!r.included
                        ? "已排除"
                        : typeof r.value === "boolean"
                          ? r.value
                            ? "已勾选"
                            : "未勾选"
                          : r.value || "空白"}
                      {modified && <small>本次修改</small>}
                      {size && size < 14 && <small>缩至 {size} pt</small>}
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
                  {error && <small>{error.message}</small>}
                  {editing === r.field && r.included && (
                    <div className="pdfEdit">
                      <textarea
                        autoFocus
                        aria-label={"本次导出" + label}
                        maxLength={500}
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
          <small>{(bytes.length / 1048576).toFixed(2)} MB</small>
        )}
        <button className="primary" disabled={!view} onClick={download}>
          <Download />
          下载 PDF
        </button>
      </div>
    </dialog>
  );
}
