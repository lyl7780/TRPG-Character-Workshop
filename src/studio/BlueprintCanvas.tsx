import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  CircleDot,
  Maximize2,
  Minus,
  Plus,
  ZoomIn,
  Scan,
  ArrowDown,
} from "lucide-react";
import {
  at,
  child,
  layout,
  nodeWidth,
  nodeHeight,
  canWire,
  sideOf,
  type Blueprint,
  type Visit,
} from "./blueprint";
import type { MetricLabels } from "./conditions";
import { category, labelFor, visibleValue } from "./NodeControls";
type Props = {
  graph: Blueprint;
  focus: string;
  from?: string;
  point?: string;
  issueId?: string;
  labels: MetricLabels;
  visits: Visit[];
  shown?: number;
  ready: boolean;
  pick: (id: string) => void;
};
export function BlueprintCanvas({
  graph,
  focus,
  from,
  point,
  issueId,
  labels,
  visits,
  shown,
  ready,
  pick,
}: Props) {
  const side = sideOf(focus);
  const { nodes, width, height } = useMemo(
    () => layout(graph, side),
    [graph, side],
  );
  const board = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const [scale, zoom] = useState<number>();
  const [fit, setFit] = useState(1);
  const [widthAvailable, resize] = useState(0);
  const [local, toggle] = useState<boolean>();
  const nearby =
    !from && (local ?? (widthAvailable > 0 && widthAvailable < 610));
  const selected = at(graph, focus),
    parent = focus.includes(".") ? focus.slice(0, -2) : undefined;
  const scroll = useRef<{ x: number; y: number; pointer: number } | undefined>(
    undefined,
  );
  const positions = new Map(nodes.map((n) => [n.id, n]));
  const readings = new Map(visits.map((v, i) => [v.id, { v: v.value, i }]));
  const ratio = scale ?? fit;
  useLayoutEffect(() => {
    const stage = board.current!;
    const adjust = () => {
      resize(stage.clientWidth);
      setFit(
        Math.max(
          0.8,
          Math.min(
            1,
            (stage.clientWidth - 6) / width,
            (stage.clientHeight - 6) / height,
          ),
        ),
      );
    };
    const observer = new ResizeObserver(adjust);
    observer.observe(stage);
    adjust();
    return () => observer.disconnect();
  }, [width, height]);
  useLayoutEffect(() => {
    const node = current.current;
    const stage = board.current!;
    if (!node) return;
    const rect = node.getBoundingClientRect(),
      area = stage.getBoundingClientRect();
    if (rect.left < area.left || rect.right > area.right)
      stage.scrollLeft += rect.left - area.left + (rect.width - area.width) / 2;
    if (rect.top < area.top || rect.bottom > area.bottom)
      stage.scrollTop += rect.top - area.top + (rect.height - area.height) / 2;
  }, [focus, graph, ratio, nearby, widthAvailable]);
  function start(e: PointerEvent<HTMLDivElement>) {
    if (
      e.button ||
      e.pointerType === "touch" ||
      (e.target as Element).closest("button")
    )
      return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    scroll.current = {
      pointer: e.pointerId,
      x: e.clientX + el.scrollLeft,
      y: e.clientY + el.scrollTop,
    };
  }
  const last = shown ? visits[shown - 1]?.id : undefined;
  return (
    <div className="bpViewport" data-near={nearby}>
      <div
        className="bpGraph"
        ref={board}
        tabIndex={0}
        aria-label={side === "when" ? "条件节点画布" : "加值节点画布"}
        onPointerDown={start}
        onLostPointerCapture={() => {
          scroll.current = undefined;
        }}
        onPointerMove={(e) => {
          if (scroll.current?.pointer !== e.pointerId) return;
          e.currentTarget.scrollLeft = scroll.current.x - e.clientX;
          e.currentTarget.scrollTop = scroll.current.y - e.clientY;
        }}
      >
        <div className="bpCenter">
          <div
            style={
              nearby
                ? undefined
                : {
                    width: width * ratio,
                    height: height * ratio,
                    flex: "none",
                    position: "relative",
                  }
            }
          >
            <div
              className="bpSurface"
              style={
                nearby
                  ? undefined
                  : { width, height, transform: "scale(" + ratio + ")" }
              }
            >
              {nearby && (
                <>
                  {!selected.args.length && (
                    <span className="bpTopHint">
                      {category(selected) === "读取"
                        ? "来自试算输入"
                        : "固定值"}
                    </span>
                  )}
                  <ArrowDown className="bpDownA" aria-hidden />
                  <ArrowDown className="bpDownB" aria-hidden />
                  {!parent && (
                    <span className="bpBottomHint">
                      {side === "when" ? "决定是否计算加值" : "计入目标数值"}
                    </span>
                  )}
                </>
              )}
              {!nearby && (
                <svg aria-hidden width={width} height={height}>
                  {nodes.flatMap((dest) =>
                    dest.n.args.map((_, i) => {
                      const id = child(dest.id, i),
                        input = positions.get(id)!;
                      const x = input.x + nodeWidth,
                        y = input.y + nodeHeight / 2;
                      const ty =
                        dest.y +
                        nodeHeight / 2 +
                        (dest.n.args.length === 1 ? 0 : i === 0 ? -12 : 12);
                      const mid = (x + dest.x) / 2;
                      return (
                        <g
                          key={id}
                          data-active={dest.id === focus || id === focus}
                          data-type={input.n.kind}
                        >
                          <path
                            d={`M${x} ${y} C${mid} ${y} ${mid} ${ty} ${dest.x - 3} ${ty}`}
                          />
                          <path d={`M${dest.x - 8} ${ty - 4} l6 4 -6 4`} />
                        </g>
                      );
                    }),
                  )}
                </svg>
              )}
              {nodes.map(({ id, n, x, y }, i) => {
                const slot =
                  id === focus
                    ? "selected"
                    : id === parent
                      ? "after"
                      : id === child(focus, 0)
                        ? selected.args.length === 1
                          ? "single"
                          : "left"
                        : id === child(focus, 1)
                          ? "right"
                          : undefined;
                if (nearby && !slot) return null;
                const result = readings.get(id);
                const value = !ready
                  ? "待校验"
                  : !result
                    ? "已跳过"
                    : shown !== undefined && result.i >= shown
                      ? "待运行"
                      : visibleValue(result.v);
                const connect =
                  from &&
                  id !== from &&
                  !id.startsWith(from + ".") &&
                  canWire(graph, id, at(graph, from));
                const label = labelFor(n, labels);
                return (
                  <button
                    key={id}
                    type="button"
                    ref={focus === id ? current : undefined}
                    className="bpNode"
                    data-slot={slot}
                    data-kind={category(n)}
                    data-connect={connect}
                    data-origin={id === from}
                    data-hot={id === last}
                    data-skip={!result && ready}
                    data-id={id}
                    data-issue={id === issueId}
                    aria-pressed={focus === id}
                    aria-label={"节点 " + (i + 1) + " · " + label}
                    title={label + " · " + value}
                    style={
                      nearby
                        ? undefined
                        : {
                            width: nodeWidth,
                            height: nodeHeight,
                            left: x,
                            top: y,
                          }
                    }
                    onClick={() => pick(id)}
                  >
                    <span>
                      <span>
                        {point === id && <CircleDot />}
                        {i + 1} · {category(n)}
                      </span>
                      <b>{value}</b>
                    </span>
                    <strong>{label}</strong>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="bpZoom">
        <button
          disabled={!!from}
          aria-pressed={nearby}
          onClick={() => toggle(!nearby)}
        >
          <Scan />
          {nearby ? "查看全图" : "聚焦节点"}
        </button>
        {!nearby && (
          <>
            <button
              aria-label="缩小蓝图"
              disabled={ratio <= 0.4}
              onClick={() => zoom(Math.max(0.4, ratio - 0.15))}
            >
              <Minus />
            </button>
            <button aria-label="原始大小" onClick={() => zoom(1)}>
              {Math.round(ratio * 100)}%
            </button>
            <button
              aria-label="放大蓝图"
              disabled={ratio >= 1.75}
              onClick={() => zoom(Math.min(1.75, ratio + 0.15))}
            >
              <Plus />
            </button>
            <button aria-label="自动缩放" onClick={() => zoom(undefined)}>
              <Maximize2 />
            </button>
          </>
        )}
        <small>
          <ZoomIn />
          {nearby
            ? "从上到下 · 点击切换节点"
            : nodes.length + " 个节点 · 拖动空白处平移"}
        </small>
      </div>
    </div>
  );
}
