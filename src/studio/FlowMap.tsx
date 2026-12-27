import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent,
} from "react";
import { X } from "lucide-react";
import { type Point, type Node } from "./project";
import {
  width,
  height,
  paperSize,
  type Positions,
  type Box,
} from "./flowLayout";

export function FlowMap({
  frame,
  layout,
  nodes,
  ids,
  factor,
  center,
  close,
}: {
  frame: RefObject<HTMLDivElement | null>;
  layout: Positions;
  nodes: Node[];
  ids: string[];
  factor: number;
  center: (point: Point) => void;
  close: () => void;
}) {
  const { w, h } = paperSize(layout);
  const [view, show] = useState<Box>({ x: 0, y: 0, w, h });
  const overlay = useRef<HTMLDivElement>(null);
  const [dragging, drag] = useState(false);
  const [corner, dock] = useState({ left: false, top: false });
  const primary = layout[ids[0]];
  useLayoutEffect(() => {
    const el = frame.current!;
    const map = overlay.current!;
    function follow() {
      const vw = Math.min(el.clientWidth / factor, w);
      const vh = Math.min(el.clientHeight / factor, h);
      show({
        x: Math.min(el.scrollLeft / factor, w - vw),
        y: Math.min(el.scrollTop / factor, h - vh),
        w: vw,
        h: vh,
      });
      if (!primary || dragging) return;
      // Keep the primary card and its connector handles clickable. Never move
      // the map itself while a finger or mouse is dragging its viewport.
      const x =
        primary.x * factor -
        el.scrollLeft +
        Math.max(0, (el.clientWidth - w * factor) / 2);
      const y =
        primary.y * factor -
        el.scrollTop +
        Math.max(0, (el.clientHeight - h * factor) / 2);
      const right = x + width * factor,
        bottom = y + height * factor;
      if (right < 0 || bottom < 0 || x > el.clientWidth || y > el.clientHeight)
        return;
      const mx = map.offsetWidth + 40,
        my = map.offsetHeight + 40;
      dock((prev) => {
        const overlapsX = prev.left ? x < mx : right > el.clientWidth - mx;
        const overlapsY = prev.top ? y < my : bottom > el.clientHeight - my;
        if (!overlapsX || !overlapsY) return prev;
        if (prev.left ? right < el.clientWidth - mx : x > mx)
          return { ...prev, left: !prev.left };
        if (prev.top ? bottom < el.clientHeight - my : y > my)
          return { ...prev, top: !prev.top };
        return prev;
      });
    }
    follow();
    const resize = new ResizeObserver(follow);
    resize.observe(el);
    resize.observe(map);
    el.addEventListener("scroll", follow);
    return () => {
      resize.disconnect();
      el.removeEventListener("scroll", follow);
    };
  }, [frame, w, h, factor, primary, dragging]);
  function pan(e: PointerEvent<HTMLButtonElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    center({
      x: ((e.clientX - bounds.left) * w) / bounds.width,
      y: ((e.clientY - bounds.top) * h) / bounds.height,
    });
  }
  return (
    <div
      ref={overlay}
      role="group"
      aria-label="流程小地图"
      className="flowMap"
      data-left={corner.left}
      data-top={corner.top}
    >
      <div>
        <span>全图 · {nodes.length} 个节点</span>
        <button aria-label="关闭小地图" onClick={close}>
          <X />
        </button>
      </div>
      <button
        className="overview"
        aria-label="移动画布视野"
        title="点击、拖动或按方向键移动视野"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(true);
          pan(e);
        }}
        onLostPointerCapture={() => drag(false)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pan(e);
        }}
        onKeyDown={(e) => {
          const dx =
              Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
            dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
          if (!dx && !dy) return;
          e.preventDefault();
          center({
            x: view.x + view.w * (0.5 + dx * 0.65),
            y: view.y + view.h * (0.5 + dy * 0.65),
          });
        }}
      >
        <svg
          viewBox={"0 0 " + w + " " + h}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {nodes.map(
            (n) =>
              n.type !== "end" &&
              Object.entries(n.out).map(([port, id]) => {
                const a = layout[n.id],
                  b = layout[id];
                if (!a || !b) return null;
                return (
                  <line
                    key={port}
                    x1={a.x + width / 2}
                    y1={a.y + height / 2}
                    x2={b.x + width / 2}
                    y2={b.y + height / 2}
                    stroke="#36485e"
                    vectorEffect="non-scaling-stroke"
                  />
                );
              }),
          )}
          {nodes.map(
            (n) =>
              layout[n.id] && (
                <rect
                  key={n.id}
                  {...layout[n.id]}
                  width={width}
                  height={height}
                  rx="9"
                  fill={
                    ids.includes(n.id)
                      ? "#f6ca77"
                      : n.type === "end"
                        ? "#81d5bc"
                        : "#6b8caf"
                  }
                />
              ),
          )}
          <rect
            x={view.x}
            y={view.y}
            width={view.w}
            height={view.h}
            fill="#8fc8ff24"
            stroke="#9fceff"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </button>
    </div>
  );
}
