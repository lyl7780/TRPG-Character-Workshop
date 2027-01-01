import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Plus,
  ScanLine,
  Search,
  SquareCheck,
  TextCursorInput,
  TriangleAlert,
} from "lucide-react";
import type { TemplateInfo, TemplateField } from "../pdf";
import type { Change, Project, Destination } from "./project";
import {
  bindField,
  setAppendix,
  bindingLimit,
  bindingLabels,
  mappingSources,
  sourceId,
  type Spot,
} from "./mappingData";
import { MappingPaper } from "./MappingPaper";
import { BindingDialog } from "./BindingDialog";

type Props = {
  initial?: Destination;
  p: Project;
  change: Change;
  pageId: string;
  choose: (id: string) => void;
  info: TemplateInfo;
  missing: TemplateField[];
  conflicts: TemplateField[];
  list: boolean;
  setList: (list: boolean) => void;
};
const blockSize = 36;

export function MappingDesk({
  info,
  initial,
  missing,
  conflicts,
  list,
  setList,
  ...props
}: Props) {
  const { p, change } = props;
  const d = p.def;
  const [page, turn] = useState(1);
  const [selected, select] = useState<Spot>();
  const [query, search] = useState("");
  const [onPage, byPage] = useState("");
  const [status, filter] = useState("");
  const [block, go] = useState(0);
  const [creating, create] = useState<TemplateField>();
  const rows = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLDivElement>(null);
  const { checks, texts } = mappingSources(d);
  const bindings = new Map(d.pdf.bindings.map((b) => [b.field, b]));
  const labels = bindingLabels(d, { checks, texts });
  const term = query.trim().toLowerCase();
  const filtered = info.fields.filter((f) => {
    const b = bindings.get(f.name);
    if (onPage && !f.pages.includes(Number(onPage))) return false;
    if (
      term &&
      ![f.name, labels.get(f.name), sourceId(b)].some((v) =>
        v?.toLowerCase().includes(term),
      )
    )
      return false;
    switch (status) {
      case "bound":
        return !!b;
      case "open":
        return !b;
      case "missing":
        return f.required && !b;
      case "text":
        return !f.checkbox;
      case "checkbox":
        return f.checkbox;
      case "appendix":
        return b?.type === "text" && b.overflow === "appendix";
      case "locked":
        return f.readOnly || !!b?.readOnly;
      default:
        return true;
    }
  });
  const blocks = Math.ceil(filtered.length / blockSize);
  const shown = Math.max(0, Math.min(blocks - 1, block));
  const start = shown * blockSize;
  const visible = filtered.slice(start, start + blockSize);
  function reset() {
    search("");
    byPage("");
    filter("");
    go(0);
  }
  // Choosing an annotation always exposes its one canonical row, including when
  // the current filter/page of results would otherwise conceal it.
  function pick(f: TemplateField, index: number) {
    let i = filtered.indexOf(f);
    if (i < 0) {
      reset();
      i = info.fields.indexOf(f);
    }
    go(Math.floor(i / blockSize));
    turn(f.locations[index].page);
    select({ field: f, index, from: "paper" });
    if (window.matchMedia("(max-width: 800px)").matches) setList(true);
  }
  function locate(f: TemplateField, openPaper = false, position?: number) {
    const index =
      position ??
      Math.max(
        0,
        f.locations.findIndex((l) => l.page === (Number(onPage) || page)),
      );
    select({ field: f, index, from: "list" });
    turn(f.locations[index].page);
    if (openPaper) setList(false);
  }
  useEffect(() => {
    if (!initial?.pdfField) return;
    const f = info.fields.find((field) => field.name === initial.pdfField);
    if (f?.locations.length)
      pick(f, Math.min(initial.pdfWidget ?? 0, f.locations.length - 1));
  }, [info, initial]);
  useEffect(() => {
    rows.current?.scrollTo(0, 0);
  }, [shown, query, onPage, status]);
  useEffect(() => {
    const row = activeRow.current,
      box = rows.current;
    if (!selected || !row || !box) return;
    const reveal = () => {
      const a = row.getBoundingClientRect(),
        b = box.getBoundingClientRect();
      if (a.height && (a.top < b.top || a.bottom > b.bottom))
        box.scrollBy(0, a.top + a.height / 2 - b.top - box.clientHeight / 2);
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(box);
    if (selected.from === "paper") {
      reveal();
      row.querySelector("select")?.focus({ preventScroll: true });
    }
    return () => observer.disconnect();
  }, [selected, list]);
  return (
    <div className={"mappingDesk" + (list ? " listOnly" : "")}>
      <MappingPaper
        bytes={p.template}
        info={info}
        labels={labels}
        selected={selected}
        page={page}
        turn={(n) => {
          turn(n);
          select(undefined);
        }}
        pick={pick}
      />
      <div className="mapInspector">
        <div className="mapFilters">
          <div className="mapSearch">
            <Search />
            <input
              type="search"
              aria-label="搜索字段"
              placeholder="搜索 PDF 字段或已绑定的数据"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                go(0);
              }}
            />
          </div>
          <select
            aria-label="筛选页码"
            value={onPage}
            onChange={(e) => {
              byPage(e.target.value);
              go(0);
              if (e.target.value) {
                turn(Number(e.target.value));
                select(undefined);
              }
            }}
          >
            <option value="">全部页面</option>
            {Array.from({ length: info.pageCount }, (_, i) => (
              <option key={i} value={i + 1}>
                第 {i + 1} 页
              </option>
            ))}
          </select>
          <select
            aria-label="筛选字段"
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          >
            <option value="">全部字段</option>
            <option value="open">未绑定</option>
            <option value="bound">已绑定</option>
            <option value="missing">必填未绑定</option>
            <option value="text">文本框</option>
            <option value="checkbox">复选框</option>
            <option value="locked">只读</option>
            <option value="appendix">已启用长文附页</option>
          </select>
          <div className="mapSummary">
            {missing.length ? (
              <button
                className="mapMissing"
                title="定位首个未绑定的必填字段"
                onClick={() => pick(missing[0], 0)}
              >
                <TriangleAlert />
                {missing.length} 项必填未绑定
              </button>
            ) : conflicts.length ? (
              <button
                className="mapMissing"
                title="定位首个仅在部分路线有来源的必填字段"
                onClick={() => pick(conflicts[0], 0)}
              >
                <TriangleAlert />
                {conflicts.length} 项必填只覆盖部分路线
              </button>
            ) : (
              <span>{filtered.length} 个字段</span>
            )}
            {(query || onPage || status) && (
              <button onClick={reset}>清除筛选</button>
            )}
            <span className="space" />
            {blocks > 1 && (
              <>
                <button
                  disabled={shown === 0}
                  aria-label="上一组字段"
                  onClick={() => go(shown - 1)}
                >
                  <ChevronLeft />
                </button>
                <span>
                  {start + 1}–{start + visible.length} / {filtered.length}
                </span>
                <button
                  disabled={shown === blocks - 1}
                  aria-label="下一组字段"
                  onClick={() => go(shown + 1)}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mapRows" ref={rows}>
          {!visible.length && (
            <div className="mapNotice">
              没有匹配的字段<button onClick={reset}>查看全部字段</button>
            </div>
          )}
          {visible.map((f) => {
            const active = selected?.field === f;
            const b = bindings.get(f.name);
            const options = f.checkbox ? checks : texts;
            const limit = bindingLimit(d, f);
            const state = b ? "已绑定" : f.required ? "必填未绑定" : "未绑定";
            const focus = () => {
              if (!active) locate(f);
            };
            return (
              <div
                className="mappingLine"
                key={f.name}
                ref={active ? activeRow : undefined}
                data-active={active}
                data-paper-field={f.name}
                data-paper-widget={active ? selected.index : undefined}
              >
                <div className="mapField">
                  <button
                    aria-label={"定位 " + f.name}
                    title={"在纸面定位 · " + f.name}
                    onClick={() =>
                      locate(f, true, active ? selected.index : undefined)
                    }
                  >
                    {f.checkbox ? <SquareCheck /> : <TextCursorInput />}
                    <b>{f.name}</b>
                  </button>
                  <span className="space" />
                  <span data-state={state}>
                    {b ? (
                      <CheckCircle2 />
                    ) : f.required ? (
                      <TriangleAlert />
                    ) : (
                      <Circle />
                    )}
                    {state}
                  </span>
                </div>
                <div className="mapMeta">
                  <span>
                    {f.checkbox ? "复选框" : "文本框"}
                    {b && f.required ? " · 必填" : ""}
                    {f.readOnly ? " · 模板只读" : ""} · 第 {f.pages.join("、")}{" "}
                    页
                  </span>
                  {f.locations.length > 1 && (
                    <button
                      aria-label={"切换位置 " + f.name}
                      title="共享同一份数据，点击切换位置"
                      onClick={() =>
                        locate(
                          f,
                          true,
                          active
                            ? (selected.index + 1) % f.locations.length
                            : 0,
                        )
                      }
                    >
                      <ScanLine />
                      {active ? selected.index + 1 + "/" : ""}
                      {f.locations.length} 处
                    </button>
                  )}
                </div>
                <div className="mapSource">
                  <select
                    aria-label={"绑定 " + f.name}
                    value={sourceId(b)}
                    title={labels.get(f.name)}
                    disabled={!!limit && !b}
                    onFocus={focus}
                    onChange={(e) => {
                      const id = e.target.value;
                      focus();
                      change(({ def }) => bindField(def, f, id));
                    }}
                  >
                    <option value="">
                      {options.length
                        ? "不写入"
                        : f.checkbox
                          ? "请先创建选项"
                          : "请先创建数据"}
                    </option>
                    {options.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.kind} · {s.name} · {s.id}
                      </option>
                    ))}
                  </select>
                  {!b && (
                    <button
                      title="新建并绑定"
                      disabled={!!limit}
                      aria-label={"为 " + f.name + " 新建数据"}
                      onClick={() => {
                        focus();
                        create(f);
                      }}
                    >
                      <Plus />
                      新建
                    </button>
                  )}
                  <label className="studioCheck">
                    <input
                      type="checkbox"
                      disabled={!b || f.readOnly}
                      checked={!!b?.readOnly || f.readOnly}
                      onFocus={focus}
                      onChange={(e) => {
                        const locked = e.target.checked;
                        change(({ def }) => {
                          def.pdf.bindings.find(
                            (v) => v.field === f.name,
                          )!.readOnly = locked;
                        });
                      }}
                    />
                    只读
                  </label>
                </div>
                {b?.type === "text" && (
                  <div className="mapAppendix">
                    <label
                      className="studioCheck"
                      title="仅文字放不下时，在原框标出页码，把完整正文写入独立附页。"
                    >
                      <input
                        type="checkbox"
                        aria-label={"长文附页 " + f.name}
                        checked={b.overflow === "appendix"}
                        onFocus={focus}
                        onChange={(e) => {
                          const on = e.target.checked;
                          change(({ def }) => setAppendix(def, f.name, on));
                        }}
                      />
                      长文附页
                    </label>
                    <small>
                      {f.multiline ? "多行" : "单行"}
                      {f.maxLength !== undefined
                        ? " · 最多 " + f.maxLength + " 字符"
                        : ""}
                      {b.overflow
                        ? " · 放不下时原框标页码，附页收录全文"
                        : " · 放不下时提示修改"}
                    </small>
                  </div>
                )}
                {limit && <small role="alert">{limit}</small>}
              </div>
            );
          })}
        </div>
      </div>
      {creating && (
        <BindingDialog
          {...props}
          field={creating}
          close={() => create(undefined)}
        />
      )}
    </div>
  );
}
