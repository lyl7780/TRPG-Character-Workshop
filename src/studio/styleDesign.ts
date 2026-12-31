import {
  maxStyles,
  type CardSection,
  type CardLayout,
  type GroupStyle,
  type StyleTemplate,
} from "../contracts";
import {
  baseStyle,
  baseFor,
  groupStyle,
  styleId,
  differentStyle,
  type StyleKey,
} from "../cardStyles";
export const styleKeysLabel: Record<StyleKey, string> = {
  background: "底色",
  accent: "强调色",
  scale: "字号",
  radius: "圆角",
  alignment: "对齐",
  density: "间距",
  border: "边框",
  font: "字体",
};
export const swatches = [
  ["星夜", "#1a202b", "#e6bc73"],
  ["海松", "#123337", "#80e5c8"],
  ["雾紫", "#312940", "#e9b5ee"],
  ["绛红", "#381e2b", "#ffad92"],
  ["浅瓷", "#e0eee9", "#116156"],
  ["羊皮纸", "#f7ebd4", "#974412"],
  ["冰川", "#e6edfa", "#325490"],
  ["墨黑", "#151618", "#e5edf2"],
] as const;
function clearEmpty(group: CardSection) {
  if (
    group.appearance?.overrides &&
    !Object.keys(group.appearance.overrides).length
  )
    delete group.appearance.overrides;
  if (group.appearance && !Object.keys(group.appearance).length)
    delete group.appearance;
}
export function setLocal<K extends StyleKey>(
  s: CardSection,
  key: K,
  value: GroupStyle[K] | undefined,
) {
  if (value === undefined) {
    if (s.appearance?.overrides) delete s.appearance.overrides[key];
    clearEmpty(s);
    return;
  }
  const a = (s.appearance ??= {});
  a.overrides ??= {};
  a.overrides[key] = value;
}
export function useTemplate(s: CardSection, template?: string) {
  const own = s.appearance?.overrides;
  s.appearance = {
    ...(template ? { template } : {}),
    ...(own ? { overrides: own } : {}),
  };
  clearEmpty(s);
}
export function pinStyle(sheet: CardLayout, s: CardSection) {
  const template = styleId(sheet, s);
  if (!template) return;
  s.appearance = {
    ...s.appearance,
    template,
    snapshot: { ...baseFor(sheet, s) },
  };
}
export function detachStyle(sheet: CardLayout, s: CardSection) {
  const overrides = s.appearance?.overrides;
  s.appearance = {
    snapshot: { ...baseFor(sheet, s) },
    ...(overrides ? { overrides } : {}),
  };
}
export function clearOverrides(s: CardSection) {
  if (s.appearance) delete s.appearance.overrides;
  clearEmpty(s);
}
export function createTemplate(
  sheet: CardLayout,
  group: CardSection,
  id: string,
) {
  const list = (sheet.styles ??= []);
  if (list.length >= maxStyles) return;
  let n = 1;
  const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase();
  while (list.some((t) => norm(t.name) === "样式 " + n)) n++;
  const t: StyleTemplate = {
    id,
    name: "样式 " + n,
    settings: groupStyle(sheet, group),
  };
  list.push(t);
  group.appearance = { template: id };
  return t;
}
export function removeTemplate(sheet: CardLayout, id: string) {
  if (!sheet.styles?.some((t) => t.id === id)) return;
  for (const s of sheet.sections) {
    if (styleId(sheet, s) === id) detachStyle(sheet, s);
  }
  if (sheet.defaultStyle === id) delete sheet.defaultStyle;
  sheet.styles = sheet.styles.filter((t) => t.id !== id);
  if (!sheet.styles.length) delete sheet.styles;
}
export function styleChanges(before: CardLayout, next: CardLayout) {
  return next.sections.map((group, i) => {
    const prior = before.sections[i];
    const oldId = styleId(before, prior),
      newId = styleId(next, group);
    const from = groupStyle(before, prior),
      to = groupStyle(next, group);
    const changes = differentStyle(from, to);
    const own = Object.keys(group.appearance?.overrides ?? {}) as StyleKey[];
    const updated =
      next.styles?.find((t) => t.id === newId)?.settings ?? baseStyle;
    const previous =
      before.styles?.find((t) => t.id === oldId)?.settings ?? baseStyle;
    const inherited = differentStyle(previous, updated);
    const retained = own.filter(
      (k) => inherited.includes(k) && !changes.includes(k),
    );
    const pinned = !!(group.appearance?.template && group.appearance.snapshot);
    const bindingChanged =
      oldId !== newId ||
      JSON.stringify(prior.appearance) !== JSON.stringify(group.appearance);
    return {
      group,
      changes,
      pinned,
      retained,
      affected: bindingChanged || !!changes.length || !!inherited.length,
    };
  });
}
