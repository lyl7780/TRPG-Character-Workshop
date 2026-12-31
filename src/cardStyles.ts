import type { CardLayout, CardSection, GroupStyle } from "./contracts";
import type { CSSProperties } from "react";
export const baseStyle: Readonly<GroupStyle> = {
  background: "#1a202b",
  accent: "#e6bc73",
  radius: 13,
  scale: 100,
  alignment: "auto",
  density: "normal",
  border: "line",
  font: "sans",
};
export type StyleKey = keyof GroupStyle;
export const styleKeys = Object.keys(baseStyle) as StyleKey[];
export const hasCardStyles = (s?: CardLayout) =>
  !!(
    s &&
    (s.styles || s.defaultStyle || s.sections.some((part) => part.appearance))
  );
export function styleIssue(sheet: CardLayout) {
  const issue = (i: number, msg: string) => ({
    index: i,
    id: sheet.sections[i]?.id ?? "",
    message: "成卡样式 · " + msg,
  });
  const ids = new Set<string>(),
    names = new Set<string>();
  for (const template of sheet.styles ?? []) {
    const name = template.name.normalize("NFKC").trim().toLowerCase();
    if (!name) return issue(0, "模板名称不能为空");
    if (ids.has(template.id) || names.has(name))
      return issue(0, "模板标识或名称重复");
    names.add(name);
    ids.add(template.id);
  }
  if (sheet.defaultStyle && !ids.has(sheet.defaultStyle))
    return issue(0, "全卡默认模板不存在");
  for (const [i, s] of sheet.sections.entries()) {
    if (s.appearance?.template && !ids.has(s.appearance.template))
      return issue(i, "第 " + (i + 1) + " 组的样式模板不存在");
  }
}
// An explicit snapshot stands on its own. A snapshot with a template id
// stays pinned until the author chooses to follow updates again.
export function styleId(sheet: CardLayout, s: CardSection) {
  return (
    s.appearance?.template ??
    (s.appearance?.snapshot ? undefined : sheet.defaultStyle)
  );
}
export function baseFor(sheet: CardLayout, s: CardSection) {
  const id = styleId(sheet, s);
  return (
    s.appearance?.snapshot ??
    sheet.styles?.find((t) => t.id === id)?.settings ??
    baseStyle
  );
}
export function groupStyle(sheet: CardLayout, s: CardSection): GroupStyle {
  return { ...baseFor(sheet, s), ...s.appearance?.overrides };
}
export function differentStyle(a: GroupStyle, b: GroupStyle) {
  return styleKeys.filter((k) => a[k] !== b[k]);
}
const channels = (c: string) =>
  [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function blend(from: string, to: string, weight: number) {
  const dest = channels(to);
  return (
    "#" +
    channels(from)
      .map((c, i) =>
        Math.round(c + (dest[i] - c) * weight)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function luminance(hex: string) {
  const rgb = channels(hex)
    .map((n) => n / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Keep the requested colors in the file. Derive readable ink for each
// surface locally, including custom midtones and small numeric tiles.
export function tones(background: string, requested: string) {
  const high =
    contrast(background, "#ffffff") >= contrast(background, "#000000")
      ? "#ffffff"
      : "#000000";
  const ink = (color: string) => {
    for (let i = 0; i <= 20; i++) {
      const candidate = blend(color, high, i / 20);
      if (contrast(candidate, background) >= 4.5) return candidate;
    }
    return high;
  };
  const panel = blend(
    background,
    high === "#000000" ? "#ffffff" : "#000000",
    0.13,
  );
  const text = ink(blend(background, high, 0.94)),
    muted = ink(blend(background, high, 0.72));
  const accent = ink(requested);
  return {
    background,
    accent,
    text,
    muted,
    panel,
    edge: blend(background, high, 0.25),
    focus: blend(background, high, 0.86),
    adjusted: accent !== requested.toLowerCase(),
  };
}

export function styleProps(sheet: CardLayout, s: CardSection) {
  if (!s.appearance && !sheet.defaultStyle) return;
  const value = groupStyle(sheet, s);
  if (!differentStyle(value, baseStyle).length) return;
  const tone = tones(value.background, value.accent);
  const gap =
    value.density === "normal" ? 1 : value.density === "compact" ? 0.68 : 1.28;
  return {
    "data-binding": "custom",
    "data-justify": value.alignment,
    "data-outline": value.border,
    "data-font": value.font,
    style: {
      "--cg-fill": tone.background,
      "--cg-accent": tone.accent,
      "--cg-text": tone.text,
      "--cg-muted": tone.muted,
      "--cg-tile": tone.panel,
      "--cg-edge": tone.edge,
      "--cg-focus": tone.focus,
      "--cg-scale": value.scale / 100,
      "--cg-gap": gap,
      "--cg-radius": value.radius + "px",
    } as CSSProperties,
  };
}
