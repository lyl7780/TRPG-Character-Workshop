import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Plus } from "lucide-react";
import type { Definition } from "../contracts";
import { acceptsLink, outlets, ports, title, type Point } from "./project";

import { width, height } from "./flowLayout";
import type { CanvasReview } from "./caseCoverage";
import type { foldedGraph } from "./canvasMeta";

const isReturn = (port: string) => ["back", "edit", "cancel"].includes(port);
function portColor(k: string) {
  if (k === "pass" || k === "yes") return "#80d6ba";
  if (k === "fail" || k === "no") return "#e6b868";
  return isReturn(k) ? "#899db9" : "#85bbef";
}
function hitNode(x: number, y: number) {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-node]")
    ?.dataset.node;
}
function route(a: Point, b: Point, k: string) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const x = a.x + width / 2,
    y = a.y + height / 2,
    X = x + dx,
    Y = y + dy;
  const returning = isReturn(k),
    color = portColor(k);
  let points: number[][], label: number[];
  if (returning && Math.abs(dy) < 110 && Math.abs(dx) > width) {
    const bottom = dy < 0 && Math.abs(dy) > 75 && Math.abs(dx) > width * 1.5;
    const top = Math.max(14, Math.min(a.y, b.y) - 36);
    const lane = bottom ? Math.max(a.y, b.y) + height + 40 : top;
    points = [
      [x, a.y + (bottom ? height : 0)],
      [x, lane],
      [X, lane],
      [X, b.y + (bottom ? height : 0)],
    ];
    label = [(x + X) / 2, lane];
  } else if (returning && Math.abs(dx) < 90) {
    const right = Math.max(a.x, b.x) + width + 40;
    points = [
      [a.x + width, y],
      [right, y],
      [right, Y],
      [b.x + width, Y],
    ];
    label = [right, (y + Y) / 2];
  } else if (
    Math.abs(dy) > 110 ||
    (Math.abs(dx) < width && Math.abs(dy) > height)
  ) {
    const sign = Math.sign(dy);
    const off = k === "fail" ? -32 : k === "done" ? 32 : k === "edit" ? -46 : 0;
    const mid = (y + Y) / 2 + (k === "edit" ? 18 : 0);
    points = [
      [x + off, y + (sign * height) / 2],
      [x + off, mid],
      [X + off, mid],
      [X + off, Y - (sign * height) / 2],
    ];
    label = [(x + X) / 2 + off, mid];
  } else {
    const sign = Math.sign(dx) || 1;
    const mid = (x + X) / 2;
    const offset = k === "yes" ? -16 : k === "no" ? 16 : 0;
    const toOffset = dy === 0 ? 0 : dy > 0 ? -15 : 15;
    points = [
      [x + (sign * width) / 2, y + offset],
      [mid, y + offset],
      [mid, Y + toOffset],
      [X - (sign * width) / 2, Y + toOffset],
    ];
    label = [mid, (y + Y + offset + toOffset) / 2];
  }
  return { points, label, color, returning };
}

function wire(
  { points, label, color, returning }: ReturnType<typeof route>,
  k: string,
  caption = ports[k],
) {
  const [u, v] = points[3],
    [m, n] = points[2];
  const angle = (Math.atan2(v - n, u - m) * 180) / Math.PI;
  return (
    <g>
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        stroke={color}
        strokeWidth="1.8"
        strokeDasharray={returning ? "5 5" : undefined}
        fill="none"
      />
      <path
        d="M 0 0 L -10 -5 L -10 5 Z"
        fill={color}
        transform={`translate(${u},${v}) rotate(${angle})`}
      />
      <text
        x={label[0]}
        y={label[1] + 5}
        textAnchor="middle"
        fill={color}
        fontSize="14"
        stroke="#11161f"
        strokeWidth="9"
        paintOrder="stroke"
      >
        {caption}
      </text>
    </g>
  );
}

export function OverviewLines({
  w,
  h,
  data,
}: {
  w: number;
  h: number;
  data: ReturnType<typeof foldedGraph>;
}) {
  return (
    <svg width={w} height={h} aria-hidden="true">
      {data.lines.map(({ from, to, ports: keys }, i) => (
        <g key={i}>
          <title>{keys.map((k) => ports[k]).join("、")}</title>
          {wire(
            route(
              data.layout[from],
              data.layout[to],
              keys.some((k) => portColor(k) !== portColor(keys[0]))
                ? "confirm"
                : keys[0],
            ),
            keys[0],
            keys.length > 1 ? keys.length + " 条" : ports[keys[0]],
          )}
        </g>
      ))}
    </svg>
  );
}

export type Link = { source: string; port: string };

function freePort(pos: Point, port: string) {
  if (port === "back" || port === "edit") return [pos.x + width / 2, pos.y];
  if (port === "fail") return [pos.x + 60, pos.y + height];
  if (port === "yes" || port === "no")
    return [pos.x + width, pos.y + height / 2 + (port === "yes" ? -16 : 16)];
  if (port === "cancel") return [pos.x + width, pos.y + 22];
  return [pos.x + width, pos.y + height / 2];
}

export function GraphLinks({
  def,
  coverage,
  positions,
  w,
  h,
  link,
  setLink,
  attach,
  select,
}: {
  def: Definition;
  coverage?: CanvasReview;
  positions: Record<string, Point>;
  w: number;
  h: number;
  link?: Link;
  setLink: (link?: Link) => void;
  attach: (source: string, port: string, target: string) => void;
  select: (id: string) => void;
}) {
  const [cursor, setCursor] = useState<Point & { over?: string }>();
  const gesture = useRef<
    (Link & Point & { pointer: number; moved: boolean }) | undefined
  >(undefined);
  const skipClick = useRef(false);
  useEffect(() => {
    if (!link) {
      if (gesture.current?.moved) skipClick.current = true;
      gesture.current = undefined;
      setCursor(undefined);
    }
  }, [link]);
  const nodes = def.flows.nodes;
  const handles = nodes.flatMap((n) => {
    if (n.type === "end" || !positions[n.id]) return [];
    const start = positions[n.id];
    const origins: number[][] = [];
    return outlets(n).map((port) => {
      const target = (n.out as Record<string, string>)[port];
      const line =
        target && positions[target]
          ? route(start, positions[target], port)
          : undefined;
      const origin = line?.points[0] ?? freePort(start, port);
      // Two exits may point in the same direction. Keep both handles reachable.
      if (
        origins.some(
          ([x, y]) =>
            Math.abs(x - origin[0]) < 24 && Math.abs(y - origin[1]) < 24,
        )
      ) {
        const axis =
          origin[0] === start.x || origin[0] === start.x + width ? 1 : 0;
        const delta =
          origin[axis] >
          (axis === 1 ? start.y + height / 2 : start.x + width / 2)
            ? -26
            : 26;
        origin[axis] += delta;
        if (line) line.points[1][axis] += delta;
      }
      origins.push(origin);
      const color = portColor(port);
      return {
        n,
        port,
        target,
        line,
        origin,
        color,
        key: n.id + ":" + port,
        active: link?.source === n.id && link.port === port,
      };
    });
  });
  // An incoming arrow must not disappear under a return handle on the same side.
  for (const { target, line } of handles) {
    if (!line) continue;
    const [, , elbow, end] = line.points;
    const conflicts = handles.filter((h) => h.n.id === target);
    if (
      !conflicts.some(
        ({ origin }) => Math.hypot(origin[0] - end[0], origin[1] - end[1]) < 16,
      )
    )
      continue;
    const axis = elbow[0] === end[0] ? 0 : 1;
    const midpoint = axis
      ? positions[target].y + height / 2
      : positions[target].x + width / 2;
    const delta = midpoint >= end[axis] ? 26 : -26;
    end[axis] += delta;
    elbow[axis] += delta;
    line.label[axis] += delta / 2;
  }
  const active = handles.find((v) => v.active);
  const over = cursor && nodes.find((v) => v.id === cursor.over);
  const drop =
    active &&
    over &&
    active.n.id !== over.id &&
    acceptsLink(active.port, over.type) &&
    positions[over.id];
  return (
    <>
      <svg width={w} height={h} aria-hidden="true">
        {handles.map(
          ({ line, port, key, active }) =>
            line && (
              <g key={key} opacity={active && cursor ? 0.25 : 1}>
                {wire(line, port)}
              </g>
            ),
        )}
        {drop && (
          <rect
            x={drop.x - 7}
            y={drop.y - 7}
            width={width + 14}
            height={height + 14}
            rx="14"
            stroke="#efce8b"
            strokeWidth="3"
            fill="#efce8b2a"
          />
        )}
        {active && cursor && (
          <line
            x1={active.origin[0]}
            y1={active.origin[1]}
            x2={cursor.x}
            y2={cursor.y}
            stroke={active.color}
            strokeWidth={2.5}
            strokeDasharray="6 4"
          />
        )}
      </svg>
      {handles.map(
        ({ n, port, key, active, target, color, origin: [x, y] }) => {
          const name = title(def, n);
          const missed = coverage?.nodes.get(n.id)?.missing.includes(port);
          const destination = target && nodes.find((v) => v.id === target);
          const description =
            ports[port] +
            (destination ? " → " + title(def, destination) : " · 未连接");
          return (
            <button
              key={key}
              type="button"
              className={"wireHandle" + (target ? " connected" : "")}
              style={{ left: x, top: y, "--port": color } as CSSProperties}
              data-node={n.id}
              data-port={port}
              data-missed={missed}
              aria-label={"从「" + name + "」的" + ports[port] + "出口连线"}
              aria-pressed={active}
              title={
                description +
                (missed ? " · 本轮未走过" : "") +
                "。拖到目标节点，或点击后选择目标。"
              }
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary) return;
                skipClick.current = false;
                gesture.current = {
                  source: n.id,
                  port,
                  x: e.clientX,
                  y: e.clientY,
                  pointer: e.pointerId,
                  moved: false,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const drag = gesture.current;
                if (
                  !drag ||
                  e.pointerId !== drag.pointer ||
                  drag.source !== n.id ||
                  drag.port !== port
                )
                  return;
                if (!drag.moved) {
                  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)
                    return;
                  drag.moved = true;
                  select(n.id);
                  setLink({ source: n.id, port });
                }
                const rect =
                  e.currentTarget.parentElement!.getBoundingClientRect();
                setCursor({
                  x: ((e.clientX - rect.left) * w) / rect.width,
                  y: ((e.clientY - rect.top) * h) / rect.height,
                  over: hitNode(e.clientX, e.clientY),
                });
              }}
              onPointerUp={(e) => {
                const drag = gesture.current;
                if (!drag || drag.pointer !== e.pointerId) return;
                gesture.current = undefined;
                if (!drag.moved) return;
                skipClick.current = true;
                setCursor(undefined);
                const id = hitNode(e.clientX, e.clientY);
                const dest = nodes.find((v) => v.id === id);
                if (
                  dest &&
                  dest.id !== drag.source &&
                  acceptsLink(drag.port, dest.type)
                )
                  attach(drag.source, drag.port, dest.id);
                else setLink(undefined);
              }}
              onPointerCancel={() => {
                gesture.current = undefined;
                setLink(undefined);
                setCursor(undefined);
              }}
              onClick={(e) => {
                if (e.detail && skipClick.current) {
                  skipClick.current = false;
                  return;
                }
                if (link && link.source !== n.id) {
                  if (acceptsLink(link.port, n.type))
                    attach(link.source, link.port, n.id);
                  return;
                }
                select(n.id);
                setLink(active ? undefined : { source: n.id, port });
              }}
            >
              <span>{!target && <Plus />}</span>
              <b>{ports[port]}</b>
            </button>
          );
        },
      )}
    </>
  );
}
