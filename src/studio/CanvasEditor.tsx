import { previewValue } from "./spotlightPreview";
import { createPortal } from "react-dom";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowUp,
  ChevronsUp,
  ChevronsDown,
  Check,
  Grid3X3,
  Maximize2,
  Minus,
  Plus,
  Layers3,
  Lock,
  LockOpen,
  Undo2,
  Redo2,
  SlidersHorizontal,
  PanelsTopLeft,
  AlertTriangle,
  RotateCcw,
  X,
} from "lucide-react";
import {
  canvasBounds as bounds,
  type CardCanvas,
  type CardFrame,
  type CardLayout,
  type Definition,
} from "../contracts";
import {
  type VisibleSection,
  sectionName,
  cardSources,
  visibleSections,
} from "../characterSheet";
import { CharacterCard } from "../CharacterCard";
import { overlappingGroups, limits, insets } from "../cardCanvas";
import {
  alignFrames,
  arrangeCanvas,
  clamp,
  edge,
  extent,
  moveFrames,
  place,
  resizeFrame,
  restack,
} from "./canvasDesign";
import "./canvasEditor.css";

type Props = {
  def: Definition;
  sheet: CardLayout;
  live?: VisibleSection[];
  selected?: string;
  finish: (canvas?: CardCanvas, section?: string, edit?: boolean) => void;
};

type Gesture = {
  kind: "move" | "resize";
  pointer: number;
  x: number;
  y: number;
  before: CardCanvas;
  ids: string[];
  scale: number;
  moved: boolean;
};

type CoordinateProps = {
  label: string;
  name: string;
  value: number;
  min: number;
  max: number;
  change: (n: number) => void;
  disabled?: boolean;
};
function Coordinate({
  name,
  label,
  value,
  min,
  max,
  change,
  disabled,
}: CoordinateProps) {
  const [input, set] = useState<string>();
  function commit() {
    const n =
      input?.trim() && Number.isFinite(Number(input))
        ? clamp(Number(input), min, max)
        : value;
    // A rejected change (for instance, a rotated corner outside the page)
    // must leave the input synchronized even if the prop does not change.
    set(undefined);
    if (n !== value) change(n);
  }
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        aria-label={name}
        disabled={disabled}
        value={input ?? String(value)}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            set(undefined);
          }
        }}
      />
    </label>
  );
}
function IconButton({
  name,
  disabled,
  on,
  doIt,
  children,
}: {
  name: string;
  disabled?: boolean;
  on?: boolean;
  doIt: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      disabled={disabled}
      aria-pressed={on}
      onClick={doIt}
    >
      {children}
    </button>
  );
}
const same = (a: CardCanvas, b: CardCanvas) =>
  JSON.stringify(a) === JSON.stringify(b);

export function CanvasEditor({ def, sheet, selected, live, finish }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | undefined>(undefined);
  const [selection, select] = useState([selected ?? sheet.sections[0].id]);
  const [side, show] = useState<"layers" | "properties">("properties");
  const [zoom, setZoom] = useState<number>();
  const [viewport, report] = useState(0);
  const [step, setStep] = useState(8);
  const [notice, tell] = useState("");
  const [measurements, measure] = useState(new Map<string, number>());
  const prior = useRef<CardCanvas[]>([]),
    future = useRef<CardCanvas[]>([]);
  const meta = useMemo(() => cardSources(def), [def]);
  const groups = useMemo(() => {
    const base = visibleSections(def, sheet).map((part) =>
      previewValue(part, false),
    );
    return live
      ? base.map((p) => live.find((v) => v.section.id === p.section.id) ?? p)
      : base;
  }, [def, sheet, live]);
  const counts = useMemo(
    () => new Map(groups.map((g) => [g.section.id, g.values.length])),
    [groups],
  );
  const names = useMemo(
    () => new Map(sheet.sections.map((s) => [s.id, sectionName(s, meta)])),
    [sheet, meta],
  );
  const [board, setBoard] = useState<CardCanvas>(() => {
    if (!sheet.canvas) return arrangeCanvas(sheet, counts);
    const current = structuredClone(sheet.canvas);
    delete current.flow;
    return current;
  });
  const [initial] = useState(board);
  const [dragging, setDragging] = useState(false);
  const [primary] = selection;
  const index = board.frames.findIndex((f) => f.section === primary);
  const frame = board.frames[index];
  const many = selection.length > 1;
  const locked = board.frames.some(
    (f) => selection.includes(f.section) && f.locked,
  );
  const limit = limits(board, frame);
  const lower = extent(board);
  const overlap = overlappingGroups(board.frames);
  const need = measurements.get(primary) ?? 0;
  const oversize = board.frames.filter(
    (f) => (measurements.get(f.section) ?? 0) > f.height,
  );
  const fit = Math.max(0.08, Math.min(1, (viewport - 48) / board.width));
  const scale = zoom ?? fit;
  const suitable = live ? new Set(live.map((a) => a.section.id)) : undefined;
  const recordMeasure = useCallback(
    (map: Map<string, number>) =>
      measure((old) =>
        map.size === old.size && [...map].every(([k, v]) => old.get(k) === v)
          ? old
          : map,
      ),
    [],
  );
  useLayoutEffect(() => {
    const d = modal.current!,
      el = scroller.current!;
    d.showModal();
    const watch = new ResizeObserver(() => report(el.clientWidth));
    report(el.clientWidth);
    watch.observe(el);
    return () => {
      watch.disconnect();
      d.close();
    };
  }, []);
  function commit(next: CardCanvas, before = board) {
    if (!same(next, before)) {
      prior.current.push(before);
      if (prior.current.length > 80) prior.current.shift();
      future.current = [];
      tell("");
    }
    setBoard(next);
  }
  function modify(edit: (value: CardCanvas, f: CardFrame) => boolean | void) {
    if (gesture.current) return;
    const next = structuredClone(board);
    if (edit(next, next.frames[index]) === false) {
      tell("旋转后尺寸超出画布。请先增大画布或缩小分组。");
      return;
    }
    commit(next);
  }
  function travel(redo = false) {
    if (gesture.current) return;
    const source = redo ? future : prior,
      dest = redo ? prior : future;
    const next = source.current.pop();
    if (!next) return;
    dest.current.push(board);
    setBoard(next);
    tell("");
  }
  function focusLayer(id: string, toggle = false, locate = false) {
    if (gesture.current) return;
    select((old) =>
      !toggle
        ? [id]
        : old.includes(id)
          ? old.length === 1
            ? old
            : old.filter((x) => x !== id)
          : [id, ...old],
    );
    if (locate)
      requestAnimationFrame(() => {
        const box = scroller.current?.querySelector<HTMLElement>(
          '[data-frame="' + id + '"]',
        );
        box?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
  }
  function start(
    e: ReactPointerEvent<HTMLButtonElement>,
    f: CardFrame,
    kind: Gesture["kind"],
  ) {
    if (e.button !== 0 || gesture.current || !e.isPrimary) return;
    const id = f.section;
    if (kind === "move" && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      focusLayer(id, true);
      return;
    }
    const ids =
      selection.includes(id) && kind === "move"
        ? [id, ...selection.filter((x) => x !== id)]
        : [id];
    select(ids);
    if (board.frames.some((v) => ids.includes(v.section) && v.locked)) return;
    const target = e.currentTarget;
    target.focus({ preventScroll: true });
    target.setPointerCapture(e.pointerId);
    gesture.current = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      kind,
      before: board,
      ids,
      scale,
      moved: false,
    };
    setDragging(true);
  }
  function draw(e: ReactPointerEvent) {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    const dx = (e.clientX - g.x) / g.scale,
      dy = (e.clientY - g.y) / g.scale;
    if (!g.moved && Math.hypot(dx, dy) * g.scale < 2) return;
    g.moved = true;
    const next = structuredClone(g.before);
    const grid = e.altKey ? 1 : step;
    if (g.kind === "move") moveFrames(next, g.ids, dx, dy, grid);
    else
      resizeFrame(
        next,
        next.frames.find((x) => x.section === g.ids[0])!,
        dx,
        dy,
        grid,
      );
    setBoard(next);
  }
  function stop(cancel: boolean, e?: ReactPointerEvent) {
    const g = gesture.current;
    if (!g || (e && e.pointerId !== g.pointer)) return;
    gesture.current = undefined;
    setDragging(false);
    if (cancel) setBoard(g.before);
    else if (g.moved) commit(board, g.before);
  }
  function keys(e: ReactKeyboardEvent<HTMLDialogElement>) {
    if (
      e.defaultPrevented ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.key === "Escape" && gesture.current) {
      e.preventDefault();
      stop(true);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      travel(e.shiftKey || e.key.toLowerCase() === "y");
      return;
    }
    if (
      !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey
    )
      return;
    const n = e.shiftKey ? 10 : 1;
    const dx = e.key === "ArrowLeft" ? -n : e.key === "ArrowRight" ? n : 0,
      dy = e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0;
    e.preventDefault();
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-frame]",
    );
    const id = target?.dataset.frame ?? primary;
    const ids = selection.includes(id) ? selection : [id];
    if (ids !== selection) select(ids);
    modify((c) => {
      if ((e.target as HTMLElement).closest(".ceResize")) {
        const f = c.frames.find((a) => a.section === id)!;
        place(c, f, { width: f.width + dx, height: f.height + dy });
      } else moveFrames(c, ids, dx, dy, 1);
    });
  }
  function overlay(f: CardFrame) {
    const id = f.section,
      active = selection.includes(id),
      first = id === primary;
    return (
      <>
        <button
          className="ceMove"
          data-current={first}
          aria-label={"移动分组" + names.get(id)}
          aria-pressed={active}
          data-locked={!!f.locked}
          data-inactive={!!suitable && !suitable.has(id)}
          onPointerDown={(e) => start(e, f, "move")}
          onClick={(e) => {
            if (e.detail === 0)
              focusLayer(id, e.shiftKey || e.ctrlKey || e.metaKey);
          }}
        >
          {f.locked && <Lock />}
        </button>
        {first && !many && !locked && (
          <button
            className="ceResize"
            aria-label={"调整大小" + names.get(id)}
            onPointerDown={(e) => start(e, f, "resize")}
            onClick={(e) => {
              if (e.detail === 0) show("properties");
            }}
          />
        )}
      </>
    );
  }
  function discard() {
    if (
      !same(board, initial) &&
      !window.confirm("放弃本次排版修改？工程中的原布局会保留。")
    )
      return;
    finish();
  }
  function adjustZoom(value: number) {
    const next = clamp(value * 100, 10, 200) / 100,
      el = scroller.current;
    if (!el) return;
    const centerX = (el.scrollLeft + el.clientWidth / 2 - 24) / scale;
    const centerY = (el.scrollTop + el.clientHeight / 2 - 24) / scale;
    setZoom(next);
    requestAnimationFrame(() => {
      el.scrollLeft = centerX * next - el.clientWidth / 2 + 24;
      el.scrollTop = centerY * next - el.clientHeight / 2 + 24;
    });
  }
  const degrees = frame.rotation ?? 0;
  const targetName = names.get(primary) ?? "分组";
  const layerOptions = [
    ["移到最上层", board.frames.length - 1, <ChevronsUp />],
    ["上移一层", index + 1, <ArrowUp />],
    ["下移一层", index - 1, <ArrowDown />],
    ["移到最下层", 0, <ChevronsDown />],
  ] as const;
  const alignment = [
    ["左对齐", "x", 0, <AlignHorizontalJustifyStart />],
    ["水平居中", "x", 0.5, <AlignHorizontalJustifyCenter />],
    ["右对齐", "x", 1, <AlignHorizontalJustifyEnd />],
    ["顶对齐", "y", 0, <AlignVerticalJustifyStart />],
    ["垂直居中", "y", 0.5, <AlignVerticalJustifyCenter />],
    ["底对齐", "y", 1, <AlignVerticalJustifyEnd />],
  ] as const;
  return createPortal(
    <dialog
      className="canvasEditor"
      ref={modal}
      aria-label="成卡自由画布"
      onCancel={(e) => {
        e.preventDefault();
        if (gesture.current) stop(true);
        else discard();
      }}
      onKeyDown={keys}
    >
      <header className="ceBar">
        <b>
          <PanelsTopLeft />
          自由画布
        </b>
        <div className="ceSet">
          <IconButton
            name="撤销排版"
            disabled={!prior.current.length || dragging}
            doIt={() => travel()}
          >
            <Undo2 />
          </IconButton>
          <IconButton
            name="重做排版"
            disabled={!future.current.length || dragging}
            doIt={() => travel(true)}
          >
            <Redo2 />
          </IconButton>
        </div>
        <span className="space" />
        <button className="ceCancel" aria-label="取消排版" onClick={discard}>
          <X />
          <span>取消</span>
        </button>
        <button
          className="primary"
          aria-label="应用画布"
          disabled={dragging}
          onClick={() => finish(board, primary)}
        >
          <Check />
          应用画布
        </button>
      </header>
      <div className="ceBody" data-side={side}>
        <aside className="ceLayers">
          <h3>
            <Layers3 />
            图层{" "}
            <small>
              {selection.length > 1
                ? "已选 " + selection.length
                : board.frames.length + " 组"}
            </small>
          </h3>
          <small>上方的图层在前。勾选多组一起移动。</small>
          <div className="ceStack">
            {[...board.frames].reverse().map((f, i) => {
              const id = f.section,
                label = names.get(id)!;
              return (
                <div
                  key={id}
                  className="ceLayer"
                  data-picked={selection.includes(id)}
                >
                  <input
                    type="checkbox"
                    aria-label={"多选图层" + label}
                    checked={selection.includes(id)}
                    onChange={() => focusLayer(id, true)}
                  />
                  <button
                    type="button"
                    onClick={() => focusLayer(id, false, true)}
                    aria-label={"定位图层" + label}
                    aria-pressed={primary === id}
                  >
                    <small>{board.frames.length - i}</small>
                    <span>{label}</span>
                    {f.locked && <Lock />}
                    {(overlap.has(id) || oversize.includes(f)) && (
                      <AlertTriangle className="ceWarn" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
          {many && (
            <button onClick={() => select([primary])}>只选当前组</button>
          )}
          <small>顺序阅读沿用成卡展示中的分组顺序。</small>
        </aside>
        <section className="ceDesk" aria-label="画布操作">
          <div className="ceTools">
            <div className="ceSet">
              <IconButton
                name="缩小画布"
                disabled={scale <= 0.1}
                doIt={() => adjustZoom(scale - 0.1)}
              >
                <Minus />
              </IconButton>
              <button
                title="原始大小"
                aria-label="原始大小"
                onClick={() => adjustZoom(1)}
              >
                {Math.round(scale * 100)}%
              </button>
              <IconButton
                name="放大画布"
                disabled={scale >= 2}
                doIt={() => adjustZoom(scale + 0.1)}
              >
                <Plus />
              </IconButton>
              <IconButton
                name="适合宽度"
                on={zoom === undefined}
                doIt={() => setZoom(undefined)}
              >
                <Maximize2 />
              </IconButton>
            </div>
            <span className="space" />
            <label>
              <Grid3X3 />
              <select
                aria-label="网格吸附"
                value={step}
                onChange={(e) => setStep(Number(e.target.value))}
              >
                <option value={1}>不吸附</option>
                {[4, 8, 16, 24, 32].map((n) => (
                  <option key={n} value={n}>
                    {n} px
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            ref={scroller}
            className="ceScroll"
            onPointerMove={draw}
            onPointerUp={(e) => stop(false, e)}
            onPointerCancel={(e) => stop(true, e)}
            onLostPointerCapture={(e) => stop(true, e)}
          >
            <div
              className="cePaper"
              data-grid={step > 1}
              style={{
                width: board.width * scale,
                height: board.height * scale,
              }}
            >
              <CharacterCard
                sheet={{ ...sheet, canvas: board }}
                sections={groups}
                editor={{ scale, grid: step, overlay, measure: recordMeasure }}
              />
            </div>
          </div>
          <div className="ceReadout">
            <span>
              {frame.x}, {frame.y}　·　{frame.width} × {frame.height}
            </span>
            <small role="status">
              {notice ||
                [
                  oversize.length ? oversize.length + " 组可滚动" : "",
                  overlap.size ? overlap.size + " 组有重叠" : "",
                ]
                  .filter(Boolean)
                  .join(" · ") ||
                (live ? "上次试跑 · 隐藏组用示例值" : "示例值")}
            </small>
          </div>
        </section>
        <aside className="ceProps">
          <h3>
            <SlidersHorizontal />
            排版属性
          </h3>
          <div className="cePair">
            <strong>
              {many ? "已选 " + selection.length + " 组" : targetName}
            </strong>
            {!many && (
              <IconButton
                name={frame.locked ? "解锁分组" : "锁定分组"}
                doIt={() =>
                  modify((_, f) => {
                    if (f.locked) delete f.locked;
                    else f.locked = true;
                  })
                }
              >
                {frame.locked ? <Lock /> : <LockOpen />}
              </IconButton>
            )}
          </div>
          {locked && <small>已锁定位置和尺寸。请先单独选择并解锁。</small>}
          {!many && (
            <button
              className="ceChange"
              disabled={dragging}
              onClick={() => finish(board, primary, true)}
            >
              应用并编辑分组内容
            </button>
          )}
          {many ? (
            <small>拖动选中分组或按方向键，同时移动所选图层。</small>
          ) : (
            <div className="ceNumbers" key={primary}>
              <Coordinate
                label="X"
                name="横坐标"
                value={frame.x}
                min={limit.minX}
                max={limit.maxX}
                disabled={locked}
                change={(x) => modify((c, f) => place(c, f, { x }))}
              />
              <Coordinate
                label="Y"
                name="纵坐标"
                value={frame.y}
                min={limit.minY}
                max={limit.maxY}
                disabled={locked}
                change={(y) => modify((c, f) => place(c, f, { y }))}
              />
              <Coordinate
                label="宽"
                name="分组宽度"
                value={frame.width}
                min={bounds.frameWidth.minimum}
                max={board.width}
                disabled={locked}
                change={(width) => modify((c, f) => place(c, f, { width }))}
              />
              <Coordinate
                label="高"
                name="分组高度"
                value={frame.height}
                min={bounds.frameHeight.minimum}
                max={Math.min(board.height, bounds.frameHeight.maximum)}
                disabled={locked}
                change={(height) => modify((c, f) => place(c, f, { height }))}
              />
              <Coordinate
                label="旋转 °"
                name="旋转角度"
                value={degrees}
                min={-180}
                max={180}
                disabled={locked}
                change={(rotation) =>
                  modify((c, f) => place(c, f, { rotation }))
                }
              />
              <button
                title="根据当前内容自动调整高度"
                disabled={
                  locked ||
                  !need ||
                  frame.height ===
                    clamp(
                      need,
                      bounds.frameHeight.minimum,
                      bounds.frameHeight.maximum,
                    )
                }
                onClick={() =>
                  modify((c, f) => {
                    const height = clamp(
                      need,
                      bounds.frameHeight.minimum,
                      bounds.frameHeight.maximum,
                    );
                    c.height = Math.min(
                      bounds.height.maximum,
                      Math.max(
                        c.height,
                        f.y + height + insets({ ...f, height }).y + edge,
                      ),
                    );
                    return place(c, f, { height });
                  })
                }
              >
                适应内容
              </button>
            </div>
          )}
          <div className="ceSet ceAlign">
            {alignment.map(([name, axis, factor, icon]) => (
              <IconButton
                key={name}
                name={name}
                disabled={locked}
                doIt={() =>
                  modify((c) => alignFrames(c, selection, axis, factor))
                }
              >
                {icon}
              </IconButton>
            ))}
          </div>
          <small>{many ? "在选中范围内对齐" : "对齐到画布边缘或中心"}</small>
          {!many && (
            <div className="ceRow">
              <small>层级 {index + 1}</small>
              <div className="ceSet">
                {layerOptions.map(([label, to, icon]) => (
                  <IconButton
                    name={label}
                    key={label}
                    disabled={
                      locked ||
                      to === index ||
                      to < 0 ||
                      to >= board.frames.length
                    }
                    doIt={() => modify((c) => restack(c, primary, to))}
                  >
                    {icon}
                  </IconButton>
                ))}
              </div>
            </div>
          )}
          {!!suitable && !suitable.has(primary) && (
            <small className="ceWarn">
              本次试跑未显示本组，画布显示示例值。
            </small>
          )}
          {overlap.has(primary) && (
            <small className="ceWarn">此组与其他组重叠，可能遮挡内容。</small>
          )}
          {oversize.includes(frame) && (
            <small className="ceWarn">
              内容约需 {need} px 高，玩家可滚动或切到顺序阅读。
            </small>
          )}
          <hr />
          <h3>
            <Grid3X3 />
            画布尺寸 <small>px</small>
          </h3>
          <div className="ceNumbers">
            <Coordinate
              label="宽"
              name="画布宽度"
              value={board.width}
              min={lower.width}
              max={bounds.width.maximum}
              change={(width) =>
                modify((c) => {
                  c.width = width;
                })
              }
            />
            <Coordinate
              label="高"
              name="画布高度"
              value={board.height}
              min={lower.height}
              max={bounds.height.maximum}
              change={(height) =>
                modify((c) => {
                  c.height = height;
                })
              }
            />
          </div>
          <small>
            最小 {lower.width} × {lower.height}，缩小时保留所有分组。
          </small>
          <button
            disabled={board.frames.some((f) => f.locked)}
            title="按分组顺序重新排版，替换当前坐标与尺寸"
            onClick={() => commit(arrangeCanvas(sheet, counts, board.width))}
          >
            <RotateCcw />按{sheet.columns === 2 ? "双栏" : "单栏"}重新排列
          </button>
          <small>
            方向键微调 1 px，按住 Shift 每次 10 px。拖动时按住 Alt 暂停吸附。
          </small>
        </aside>
        <div className="ceTabs">
          <button
            aria-pressed={side === "layers"}
            onClick={() => show("layers")}
          >
            <Layers3 />
            图层
          </button>
          <button
            aria-pressed={side === "properties"}
            onClick={() => show("properties")}
          >
            <SlidersHorizontal />
            排版属性
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
