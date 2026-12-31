import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PanelsTopLeft, Rows3 } from "lucide-react";
import type { CardCanvas, CardFrame } from "./contracts";
import type { VisibleSection } from "./characterSheet";
import { frameStyle, overlappingGroups } from "./cardCanvas";
import "./cardArrangement.css";
import type { styleProps } from "./cardStyles";

export type ArrangementEditor = {
  scale: number;
  grid: number;
  overlay: (frame: CardFrame) => ReactNode;
  measure: (heights: Map<string, number>) => void;
};

type Props = {
  canvas: CardCanvas;
  columns: number;
  sections: VisibleSection[];
  groups: ReactNode[];
  appearance: ReturnType<typeof styleProps>[];
  reading?: boolean;
  paperOnly?: boolean;
  editor?: ArrangementEditor;
};

// Only the visible, already resolved groups participate. Keep reading and
// keyboard order independent of the z order, even if a section is hidden.
export function CardArrangement({
  canvas,
  columns,
  sections,
  groups,
  appearance,
  editor,
  paperOnly,
  reading,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, report] = useState(0);
  const [mode, setMode] = useState<{ narrow: boolean; paper: boolean }>();
  const [heights, setHeights] = useState(new Map<string, number>());
  const order = useMemo(
    () => new Map(canvas.frames.map((f, i) => [f.section, i])),
    [canvas.frames],
  );
  const layers = sections.map(
    ({ section }) => canvas.frames[order.get(section.id) ?? -1],
  );
  const narrow =
    width < Math.min(canvas.width, Math.max(600, canvas.width * 0.72));
  const active =
    !!(
      editor ||
      paperOnly ||
      (!reading && (mode?.narrow === narrow ? mode.paper : !narrow))
    ) && layers.every(Boolean);
  const scale = editor?.scale ?? Math.min(1, width / canvas.width);
  const overlaps = active && !editor ? overlappingGroups(layers).size : 0;
  const scrolling = active
    ? layers.filter((f) => (heights.get(f.section) ?? 0) > f.height).length
    : 0;
  const measure = editor?.measure;
  useLayoutEffect(() => {
    const elem = host.current;
    if (!elem || editor) return;
    const watch = new ResizeObserver(([e]) => report(e.contentRect.width));
    watch.observe(elem);
    return () => watch.disconnect();
  }, [!!editor]);
  useLayoutEffect(() => {
    const elem = host.current;
    if (!elem || !active) return;
    const boxes = [...elem.querySelectorAll<HTMLElement>(".ccWindow")];
    const refresh = () => {
      const next = new Map<string, number>();
      for (const box of boxes) {
        const article = box.firstElementChild as HTMLElement | null;
        if (article) next.set(box.dataset.section!, article.offsetHeight + 2);
      }
      setHeights((prev) =>
        prev.size === next.size &&
        [...next].every(([k, v]) => prev.get(k) === v)
          ? prev
          : next,
      );
      measure?.(next);
    };
    const observer = new ResizeObserver(refresh);
    boxes.forEach((b) => {
      if (b.firstElementChild) observer.observe(b.firstElementChild);
    });
    refresh();
    return () => observer.disconnect();
  }, [active, sections, measure]);
  const sized = active
    ? { width: canvas.width * scale, height: canvas.height * scale }
    : undefined;
  return (
    <div className="ccHost" ref={host} data-editor={!!editor}>
      {paperOnly && (scrolling || overlaps) ? (
        <p className="ccPaperStatus">
          {[
            scrolling ? scrolling + " 组可滚动" : "",
            overlaps ? overlaps + " 组有重叠" : "",
            "可切换顺序阅读",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {!editor && !paperOnly && (
        <div className="ccSwitch" role="group" aria-label="卡片排版">
          <div>
            <button
              type="button"
              aria-pressed={active}
              disabled={!!reading}
              onClick={() => setMode({ narrow, paper: true })}
            >
              <PanelsTopLeft />
              自由画布
            </button>
            <button
              type="button"
              aria-pressed={!active}
              disabled={!!reading}
              onClick={() => setMode({ narrow, paper: false })}
            >
              <Rows3 />
              顺序阅读
            </button>
          </div>
          <small>
            {reading
              ? "定位时按顺序展开全部内容"
              : active
                ? scrolling || overlaps
                  ? [
                      scrolling ? scrolling + " 组可滚动" : "",
                      overlaps ? overlaps + " 组有重叠" : "",
                      "可切换顺序阅读",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : Math.round(100 * scale) +
                    "% · " +
                    canvas.width +
                    " × " +
                    canvas.height
                : narrow
                  ? "当前宽度适合顺序阅读"
                  : "按分组顺序完整展开"}
          </small>
        </div>
      )}
      <div className="ccBoundary" data-paper={active} style={sized}>
        <div
          className="cardSections"
          data-columns={columns}
          data-paper={active}
          style={
            active
              ? {
                  width: canvas.width,
                  height: canvas.height,
                  transform: "scale(" + scale + ")",
                  backgroundSize: editor?.grid
                    ? editor.grid + "px " + editor.grid + "px"
                    : undefined,
                }
              : undefined
          }
        >
          {active
            ? groups.map((group, i) => {
                const frame = layers[i],
                  id = frame.section;
                const label =
                  sections[i].section.title ||
                  sections[i].values[0]?.label ||
                  "单项特写";
                const scroll = (heights.get(id) ?? 0) > frame.height;
                return (
                  <div
                    className="ccFrame"
                    data-frame={id}
                    key={id}
                    style={frameStyle(frame, order.get(id)!)}
                  >
                    <div
                      className="ccWindow"
                      {...appearance[i]}
                      data-section={id}
                      inert={editor ? true : undefined}
                      tabIndex={scroll && !editor ? 0 : undefined}
                      role={scroll && !editor ? "region" : undefined}
                      aria-label={
                        scroll && !editor ? label + "，可滚动阅读" : undefined
                      }
                    >
                      {group}
                    </div>
                    {editor?.overlay(frame)}
                  </div>
                );
              })
            : groups}
        </div>
      </div>
    </div>
  );
}
