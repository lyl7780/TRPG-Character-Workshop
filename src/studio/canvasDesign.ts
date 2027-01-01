import {
  canvasBounds as bounds,
  type CardCanvas,
  type CardFrame,
  type CardLayout,
  type CardSection,
} from "../contracts";
import { insets, limits } from "../cardCanvas";

export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(n)));
export const snap = (n: number, step: number) => Math.round(n / step) * step;
export const edge = 16;
const header = 112;
function estimate(s: CardSection, width: number, amount: number) {
  if (s.layout === "spotlight") return header;
  if (s.layout === "table" && s.grid)
    return Math.min(1192, 248 + Math.min(20, s.grid.pageSize) * 48);
  const cols =
    s.layout === "tiles" ? Math.max(1, Math.floor((width - 36) / 106)) : 1;
  const note = s.note
    ? 24 + 28 * Math.ceil(s.note.length / Math.floor((width - 44) / 16))
    : 0;
  const rows = Math.ceil(amount / cols),
    unit = s.layout === "tiles" ? 90 : 55;
  const details = s.details ? Math.min(rows, 4) * 16 : 0;
  return snap(
    Math.min(1200, Math.max(152, 92 + note + rows * unit + details)),
    8,
  );
}
// A first arrangement. One frame per group, preserving binding ids. The
// author can subsequently move layers without changing the reflow order.
export function arrangeCanvas(
  sheet: CardLayout,
  counts: Map<string, number>,
  width = 960,
): CardCanvas {
  const lanes = [edge, edge];
  const frames = sheet.sections.map((s) => {
    const full = s.wide || sheet.columns === 1 || width < 560;
    const col = full || lanes[0] <= lanes[1] ? 0 : 1;
    const w = full ? width - edge * 2 : Math.floor((width - edge * 3) / 2);
    const h = estimate(s, w, counts.get(s.id) ?? s.items.length);
    const y = full ? Math.max(...lanes) : lanes[col];
    lanes[col] = y + h + edge;
    if (full) lanes[1] = lanes[0];
    return {
      section: s.id,
      x: edge + col * (w + edge),
      y,
      width: w,
      height: h,
    };
  });
  return { width, height: Math.max(...lanes, 320), frames };
}
export function extent(canvas: CardCanvas) {
  const { frames } = canvas;
  return {
    width: Math.max(
      bounds.width.minimum,
      ...frames.map((f) => f.x + f.width + insets(f).x),
    ),
    height: Math.max(
      bounds.height.minimum,
      ...frames.map((f) => f.y + f.height + insets(f).y),
    ),
  };
}
// Editing the source groups may insert, split, remove or reorder them.
// Never reflow an existing frame. In the unlikely case of a full board,
// place the new group on top and let the overlap warning direct the author.
export function syncCanvas(sheet: CardLayout) {
  const { canvas, sections } = sheet;
  if (!canvas) return;
  canvas.frames = canvas.frames.filter((f) =>
    sections.some((s) => s.id === f.section),
  );
  for (const s of sections) {
    if (canvas.frames.some((f) => f.section === s.id)) continue;
    const width = canvas.width - edge * 2,
      height = estimate(s, width, s.items.length);
    const y = Math.min(
      bounds.height.maximum - height - edge,
      extent(canvas).height + edge,
    );
    canvas.frames.push({ section: s.id, width, height, x: edge, y });
    canvas.height = Math.max(canvas.height, y + height + edge);
  }
}
export function place(
  canvas: CardCanvas,
  f: CardFrame,
  patch: Partial<Pick<CardFrame, "x" | "y" | "width" | "height" | "rotation">>,
) {
  if (f.locked) return false;
  const next = { ...f, ...patch };
  next.width = clamp(next.width, bounds.frameWidth.minimum, canvas.width);
  next.height = clamp(
    next.height,
    bounds.frameHeight.minimum,
    Math.min(canvas.height, bounds.frameHeight.maximum),
  );
  const range = limits(canvas, next);
  if (range.minX > range.maxX || range.minY > range.maxY) return false;
  next.x = clamp(next.x, range.minX, range.maxX);
  next.y = clamp(next.y, range.minY, range.maxY);
  Object.assign(f, next);
  if (!f.rotation) delete f.rotation;
  return true;
}
// Anchor the selection to the primary frame. Move the entire set by the
// same delta, including at the canvas edges, so relative spacing is stable.
export function moveFrames(
  c: CardCanvas,
  group: string[],
  dx: number,
  dy: number,
  step: number,
) {
  const frames = c.frames.filter((f) => group.includes(f.section));
  const selected = frames.find((f) => f.section === group[0]);
  if (!selected || frames.some((f) => f.locked)) return;
  const ranges = frames.map((f) => {
    const r = limits(c, f);
    return {
      x1: r.minX - f.x,
      x2: r.maxX - f.x,
      y1: r.minY - f.y,
      y2: r.maxY - f.y,
    };
  });
  const x = clamp(
    dx ? snap(selected.x + dx, step) - selected.x : 0,
    Math.max(...ranges.map((r) => r.x1)),
    Math.min(...ranges.map((r) => r.x2)),
  );
  const y = clamp(
    dy ? snap(selected.y + dy, step) - selected.y : 0,
    Math.max(...ranges.map((r) => r.y1)),
    Math.min(...ranges.map((r) => r.y2)),
  );
  for (const f of frames) {
    f.x += x;
    f.y += y;
  }
}

export function resizeFrame(
  c: CardCanvas,
  f: CardFrame,
  dx: number,
  dy: number,
  step: number,
) {
  if (f.locked) return;
  const a = ((f.rotation ?? 0) * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  const dw = dx * cos + dy * sin,
    dh = dy * cos - dx * sin;
  const width = clamp(
    dw ? snap(f.width + dw, step) : f.width,
    bounds.frameWidth.minimum,
    Math.min(c.width, f.rotation ? c.width : c.width - f.x),
  );
  const height = clamp(
    dh ? snap(f.height + dh, step) : f.height,
    bounds.frameHeight.minimum,
    Math.min(
      f.rotation ? c.height : c.height - f.y,
      bounds.frameHeight.maximum,
    ),
  );
  const deltaW = width - f.width,
    deltaH = height - f.height;
  return place(c, f, {
    width,
    height,
    x: f.x + ((cos - 1) * deltaW - sin * deltaH) / 2,
    y: f.y + (sin * deltaW + (cos - 1) * deltaH) / 2,
  });
}
export function alignFrames(
  c: CardCanvas,
  group: string[],
  axis: "x" | "y",
  factor: 0 | 0.5 | 1,
) {
  const fs = c.frames.filter((f) => group.includes(f.section));
  if (!fs.length || fs.some((f) => f.locked)) return;
  const dim = axis === "x" ? "width" : "height";
  const min =
    fs.length === 1 ? 0 : Math.min(...fs.map((f) => f[axis] - insets(f)[axis]));
  const max =
    fs.length === 1
      ? c[dim]
      : Math.max(...fs.map((f) => f[axis] + f[dim] + insets(f)[axis]));
  for (const f of fs) {
    const pad = insets(f)[axis];
    place(c, f, {
      [axis]: min + pad + factor * (max - min - f[dim] - 2 * pad),
    });
  }
}
export function restack(c: CardCanvas, id: string, to: number) {
  const n = c.frames.findIndex((f) => f.section === id);
  if (n < 0 || c.frames[n].locked) return;
  c.frames.splice(
    clamp(to, 0, c.frames.length - 1),
    0,
    c.frames.splice(n, 1)[0],
  );
}
