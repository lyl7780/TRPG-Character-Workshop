import type { CardCanvas, CardFrame, CardLayout } from "./contracts";

// Store an unrotated box with integer coordinates. The complete painted
// rectangle, including the corners after rotation, must remain on the sheet.
export function insets({ width, height, rotation }: CardFrame) {
  const radians = ((rotation ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(radians)),
    s = Math.abs(Math.sin(radians));
  return {
    x: Math.max(0, Math.ceil((width * c + height * s - width) / 2 - 1e-7)),
    y: Math.max(0, Math.ceil((width * s + height * c - height) / 2 - 1e-7)),
  };
}
export function limits(
  canvas: Pick<CardCanvas, "width" | "height">,
  frame: CardFrame,
) {
  const { x, y } = insets(frame);
  return {
    minX: x,
    minY: y,
    maxX: canvas.width - frame.width - x,
    maxY: canvas.height - frame.height - y,
  };
}
export function canvasIssue(sheet: CardLayout) {
  const { canvas, sections } = sheet;
  if (!canvas) return;
  const issue = (index: number, message: string) => ({
    index,
    id: sections[index]?.id ?? "",
    message: "成卡自由画布 · " + message,
  });
  const indices = new Map(sections.map((s, i) => [s.id, i]));
  const found = new Set<string>();
  for (const [i, frame] of canvas.frames.entries()) {
    const n = indices.get(frame.section);
    if (n === undefined)
      return issue(0, "第 " + (i + 1) + " 层引用的分组不存在");
    if (found.has(frame.section))
      return issue(n, "第 " + (n + 1) + " 组重复放置");
    found.add(frame.section);
    const { minX, minY, maxX, maxY } = limits(canvas, frame);
    if (frame.x < minX || frame.x > maxX || frame.y < minY || frame.y > maxY)
      return issue(
        n,
        "第 " + (n + 1) + " 组超出画布，请检查位置、大小或旋转角度",
      );
  }
  const missing = sections.findIndex((s) => !found.has(s.id));
  if (missing !== -1)
    return issue(missing, "第 " + (missing + 1) + " 组缺少位置");
}

export function frameStyle(f: CardFrame, z: number) {
  return {
    left: f.x,
    top: f.y,
    width: f.width,
    height: f.height,
    zIndex: z + 1,
    transform: f.rotation ? "rotate(" + f.rotation + "deg)" : undefined,
  };
}

// Two rectangles overlap only when their projections overlap on each edge
// normal. Touching at an edge is an intentional alignment, not an overlap.
function axes(f: CardFrame) {
  const a = ((f.rotation ?? 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    [c, s],
    [-s, c],
  ] as const;
}
export function overlaps(a: CardFrame, b: CardFrame) {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2),
    dy = b.y + b.height / 2 - (a.y + a.height / 2);
  const u = axes(a),
    v = axes(b);
  for (const [x, y] of [...u, ...v]) {
    const radius = (f: CardFrame, basis: ReturnType<typeof axes>) =>
      (Math.abs(basis[0][0] * x + basis[0][1] * y) * f.width +
        Math.abs(basis[1][0] * x + basis[1][1] * y) * f.height) /
      2;
    if (Math.abs(dx * x + dy * y) >= radius(a, u) + radius(b, v) - 1e-7)
      return false;
  }
  return true;
}
export function overlappingGroups(frames: CardFrame[]) {
  const ids = new Set<string>();
  for (let i = 0; i < frames.length; i++)
    for (let j = 0; j < i; j++) {
      if (overlaps(frames[i], frames[j])) {
        ids.add(frames[i].section);
        ids.add(frames[j].section);
      }
    }
  return ids;
}
