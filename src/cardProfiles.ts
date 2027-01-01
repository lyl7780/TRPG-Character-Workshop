import type { CardLayout, ReadingProfile, ResponsiveLayout } from "./contracts";
import type { VisibleSection } from "./characterSheet";
export const devices = ["phone", "tablet"] as const;
export const deviceName = { phone: "手机", tablet: "平板" } as const;
export function profileAt(layout: ResponsiveLayout | undefined, width: number) {
  if (!layout || width <= 0) return;
  return devices.find((k) => layout[k] && width <= layout[k]!.maxWidth);
}
export function profileIssue(sheet: CardLayout) {
  const byId = new Map(sheet.sections.map((s, i) => [s.id, i] as const));
  for (const key of devices) {
    const current = sheet.responsive?.[key];
    if (!current) continue;
    const fail = (reason: string, index = 0) => ({
      index,
      id: sheet.sections[index]?.id ?? "",
      message: "窄屏排版 · " + deviceName[key] + reason,
    });
    const seen = new Set<string>();
    for (const row of current.groups) {
      const i = byId.get(row.section);
      if (i === undefined) return fail("排版引用了不存在的分组");
      if (seen.has(row.section)) return fail("排版中分组重复", i);
      if (
        sheet.sections[i].layout === "spotlight" &&
        (row.layout || row.folded)
      )
        return fail("排版的单项特写不能折叠或改为列表、卡片", i);
      if (sheet.sections[i].layout === "table" && row.layout)
        return fail("排版的数值表格不能替换为列表、卡片", i);
      seen.add(row.section);
    }
    const missing = sheet.sections.findIndex((s) => !seen.has(s.id));
    if (missing >= 0) return fail("排版缺少分组", missing);
  }
}
// Resolve after conditions and empty-value checks. Never use the definition
// to resurrect a group which isn't in this character's visible slice.
export function projectProfile(
  parts: VisibleSection[],
  profile: ReadingProfile,
) {
  const refs = new Map(parts.map((p) => [p.section.id, p]));
  const result: VisibleSection[] = [];
  const initial = new Set<string>();
  for (const row of profile.groups) {
    const source = refs.get(row.section);
    if (!source) continue;
    refs.delete(row.section);
    const s = source.section;
    if (row.folded && s.layout !== "spotlight") initial.add(s.id);
    const layout =
      s.layout === "spotlight" || s.layout === "table"
        ? s.layout
        : (row.layout ?? s.layout);
    result.push({
      ...source,
      section: { ...s, layout, wide: (row.wide ?? s.wide) || undefined },
    });
  }
  // A draft can have a new section while the author is editing.
  return { parts: result.concat([...refs.values()]), initial };
}
