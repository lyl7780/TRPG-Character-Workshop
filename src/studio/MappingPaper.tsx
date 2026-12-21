import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minus,
  Plus,
  ScanLine,
  MousePointer2,
} from "lucide-react";
import type { TemplateField, TemplateInfo } from "../pdf";
import { usePdfPage, widgetStyle } from "../usePdfPage";
import type { Spot } from "./mappingData";

type Props = {
  bytes: Uint8Array;
  info: TemplateInfo;
  page: number;
  turn: (n: number) => void;
  selected?: Spot;
  pick: (field: TemplateField, index: number) => void;
  labels: Map<string, string>;
  pending?: ReadonlySet<string>;
};

export function MappingPaper({
  bytes,
  info,
  page,
  turn,
  selected,
  pick,
  labels,
  pending,
}: Props) {
  const { paper, view, error, retry } = usePdfPage(bytes, page);
  const scroll = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState(100);
  const [fit, fitPage] = useState(false);
  const [hover, inspect] = useState<TemplateField>();
  const current = hover ?? selected?.field;
  const label = current && labels.get(current.name);
  const count = info.pageCount;
  useEffect(() => {
    if (view) scroll.current?.scrollTo(0, 0);
    inspect(undefined);
  }, [view]);
  useEffect(() => {
    const button = target.current;
    const box = scroll.current;
    if (!button || !box || !view) return;
    const reveal = () => {
      const a = button.getBoundingClientRect(),
        b = box.getBoundingClientRect();
      if (
        a.width &&
        (a.top < b.top + 8 ||
          a.bottom > b.bottom - 8 ||
          a.left < b.left + 8 ||
          a.right > b.right - 8)
      ) {
        box.scrollBy(
          a.left + a.width / 2 - b.left - box.clientWidth / 2,
          a.top + a.height / 2 - b.top - box.clientHeight / 2,
        );
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(box);
    return () => observer.disconnect();
  }, [view, selected, zoom, fit]);
  function scale(n: number) {
    setZoom(n);
    fitPage(false);
  }
  return (
    <div className="mapViewer">
      <div className="mapTools">
        <button
          aria-label="上一页"
          title="上一页"
          disabled={page === 1}
          onClick={() => turn(page - 1)}
        >
          <ChevronLeft />
        </button>
        <select
          aria-label="预览页码"
          value={page}
          onChange={(e) => turn(Number(e.target.value))}
        >
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i + 1}>
              第 {i + 1} / {count} 页
            </option>
          ))}
        </select>
        <button
          aria-label="下一页"
          title="下一页"
          disabled={page === count}
          onClick={() => turn(page + 1)}
        >
          <ChevronRight />
        </button>
        <span className="space" />
        <button
          aria-label="缩小"
          title="缩小"
          disabled={zoom <= 50}
          onClick={() => scale(zoom - 25)}
        >
          <Minus />
        </button>
        <button
          className="zoomLevel"
          aria-label="适合宽度"
          title="适合宽度"
          onClick={() => scale(100)}
        >
          {fit ? "整页" : zoom + "%"}
        </button>
        <button
          aria-label="放大"
          title="放大"
          disabled={zoom >= 300}
          onClick={() => scale(zoom + 25)}
        >
          <Plus />
        </button>
        <button
          aria-label="适合整页"
          title="适合整页"
          aria-pressed={fit}
          onClick={() => {
            setZoom(100);
            fitPage(!fit);
          }}
        >
          <Maximize />
        </button>
      </div>
      <div ref={scroll} className="mapScroll" aria-busy={!view && !error}>
        {!view && (
          <div className="mapNotice">
            {error ? (
              <>
                <span role="alert">{error} 仍可在列表中绑定。</span>
                <button onClick={retry}>重试预览</button>
              </>
            ) : (
              <>
                <ScanLine />
                正在渲染第 {page} 页…
              </>
            )}
          </div>
        )}
        <div
          className="mapPaper"
          hidden={!view}
          style={
            view
              ? {
                  width: fit
                    ? "min(100%, " +
                      (100 * view.viewport.width) / view.viewport.height +
                      "cqh)"
                    : zoom + "%",
                }
              : undefined
          }
        >
          <div ref={paper} />
          {view &&
            info.fields.map((f) =>
              f.locations.map(({ rect, page: n }, i) => {
                if (n !== page) return null;
                const bound = labels.has(f.name);
                const marked = pending?.has(f.name);
                const active = selected?.field === f;
                const title =
                  f.name +
                  (marked
                    ? " · 本次已选"
                    : bound
                      ? " → " + labels.get(f.name)
                      : f.required
                        ? " · 必填未绑定"
                        : " · 未绑定");
                return (
                  <button
                    key={f.name + ":" + i}
                    ref={active && selected.index === i ? target : undefined}
                    className="mapWidget"
                    type="button"
                    tabIndex={-1}
                    aria-label={
                      "纸面字段 " +
                      f.name +
                      (f.locations.length > 1 ? " 位置 " + (i + 1) : "")
                    }
                    aria-pressed={marked ?? active}
                    data-status={
                      marked
                        ? "picked"
                        : bound
                          ? "bound"
                          : f.required
                            ? "missing"
                            : "open"
                    }
                    data-current={active && selected.index === i}
                    title={title}
                    style={widgetStyle(view, rect)}
                    onMouseEnter={() => inspect(f)}
                    onMouseLeave={() => inspect(undefined)}
                    onClick={() => pick(f, i)}
                  />
                );
              }),
            )}
        </div>
      </div>
      <div className="mapCaption">
        {current ? (
          <>
            <ScanLine />
            <b title={current.name}>{current.name}</b>
            <span title={label}>
              {pending?.has(current.name)
                ? "本次已选"
                : label
                  ? "→ " + label
                  : current.required
                    ? "必填未绑定"
                    : "未绑定"}
            </span>
          </>
        ) : (
          <>
            <MousePointer2 />
            <span>
              {pending
                ? "点选格子加入或移出本批，绿色为已有绑定"
                : "点击纸面上的字段，设置数据来源"}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
