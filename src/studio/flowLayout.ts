import type { Point, Project } from "./project";

export const width = 184,
  height = 88;
export type Positions = Project["layout"];
export type Box = Point & { w: number; h: number };
export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

export function paperSize(layout: Positions) {
  const points = Object.values(layout);
  return {
    w: Math.max(850, ...points.map((p) => p.x + width + 74)),
    h: Math.max(624, ...points.map((p) => p.y + height + 54)),
  };
}

export function between(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function selectedBox(layout: Positions, ids: string[]): Box {
  const positions = ids.map((id) => layout[id]).filter(Boolean);
  const xs = positions.map((p) => p.x),
    ys = positions.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return {
    x,
    y,
    w: Math.max(...xs) - x + width,
    h: Math.max(...ys) - y + height,
  };
}
export function intersecting(layout: Positions, b: Box) {
  return Object.keys(layout).filter((id) => {
    const p = layout[id];
    return (
      p.x < b.x + b.w &&
      p.x + width > b.x &&
      p.y < b.y + b.h &&
      p.y + height > b.y
    );
  });
}

// Clamp the translation, not individual coordinates. Preserve the exact
// spacing in hand-positioned or imported layouts, even at the page limits.
export function moveGroup(
  layout: Positions,
  ids: string[],
  delta: Point,
): Positions {
  if (!ids.length) return layout;
  const box = selectedBox(layout, ids);
  const shift = (a: number, low: number, high: number) =>
    clamp(Math.round(a / 4) * 4, Math.min(0, low), Math.max(0, high));
  const dx = shift(delta.x, 20 - box.x, 11980 - (box.x + box.w - width));
  const dy = shift(delta.y, 52 - box.y, 11980 - (box.y + box.h - height));
  if (!dx && !dy) return layout;
  const next = { ...layout };
  for (const id of ids)
    next[id] = { x: layout[id].x + dx, y: layout[id].y + dy };
  return next;
}

export const arrangements = {
  left: "左对齐",
  top: "顶对齐",
  horizontal: "水平等距",
  vertical: "垂直等距",
  row: "排成一行",
  column: "排成一列",
};
export type Arrangement = keyof typeof arrangements;
type Plan = { layout?: Positions; issue?: string };
export function planArrangement(
  layout: Positions,
  ids: string[],
  mode: Arrangement,
): Plan {
  if (ids.length < 2) return { issue: "请至少选择两个节点" };
  const axis = mode === "row" || mode === "horizontal" ? "x" : "y";
  const other = axis === "x" ? "y" : "x";
  const ordered = [...ids].sort(
    (a, b) =>
      layout[a][axis] - layout[b][axis] || layout[a][other] - layout[b][other],
  );
  const bounds = selectedBox(layout, ids);
  const count = ids.length - 1;
  const linear = mode === "row" || mode === "column";
  const distribute = mode === "horizontal" || mode === "vertical";
  let start = bounds[axis],
    spacing = 0;
  if (distribute) {
    if (count < 2) return { issue: "等距排列至少需要三个节点" };
    spacing = (layout[ordered[count]][axis] - start) / count;
  }
  if (linear) {
    const min = axis === "x" ? 20 : 52;
    spacing = Math.min(
      axis === "x" ? 272 : 192,
      Math.floor((11980 - min) / count),
    );
    if (spacing < (axis === "x" ? width : height) + 24)
      return { issue: "所选节点过多，无法放入一排" };
    start = clamp(start, min, 11980 - spacing * count);
  }
  const next = { ...layout };
  for (const [i, id] of ordered.entries()) {
    const p = { ...layout[id] };
    if (mode === "left") p.x = bounds.x;
    if (mode === "top") p.y = bounds.y;
    if (linear || distribute) {
      if (linear || (i !== 0 && i !== count))
        p[axis] = Math.round(start + i * spacing);
      if (linear) p[other] = bounds[other];
    }
    next[id] = p;
  }
  const changed = ids.filter(
    (id) => layout[id].x !== next[id].x || layout[id].y !== next[id].y,
  );
  if (!changed.length) return { issue: "已是此排列" };
  const group = new Set(ids);
  for (const id of changed) {
    const conflict = intersecting(next, {
      ...next[id],
      w: width,
      h: height,
    }).find((key) => key !== id);
    if (conflict)
      return {
        issue: group.has(conflict)
          ? "排列后所选节点会重叠，请先拉开间距"
          : "会覆盖其他节点，请先移到空白处",
      };
  }
  return { layout: next };
}
