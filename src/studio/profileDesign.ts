import {
  profileLimits,
  type CardLayout,
  type ProfileKind,
  type ReadingProfile,
  type ProfileGroup,
} from "../contracts";
import { devices } from "../cardProfiles";
export function newProfile(
  sheet: CardLayout,
  kind: ProfileKind,
): ReadingProfile {
  return {
    maxWidth: profileLimits[kind].initial,
    columns: kind === "phone" ? 1 : 2,
    groups: sheet.sections.map((s) => ({ section: s.id })),
  };
}
export function syncProfiles(
  sheet: CardLayout,
  split?: { from: string; id: string },
) {
  if (!sheet.responsive) return;
  const defs = new Map(sheet.sections.map((s) => [s.id, s]));
  for (const kind of devices) {
    const profile = sheet.responsive[kind];
    if (!profile) continue;
    const seen = new Set<string>();
    const groups: ProfileGroup[] = [];
    for (const entry of profile.groups) {
      const s = defs.get(entry.section);
      if (!s || seen.has(s.id)) continue;
      if (s.layout === "table") delete entry.layout;
      if (s.layout === "spotlight") {
        delete entry.layout;
        delete entry.folded;
      }
      if (
        split &&
        s.id === split.from &&
        defs.has(split.id) &&
        !seen.has(split.id) &&
        !profile.groups.some((g) => g.section === split.id)
      ) {
        groups.push({ section: split.id });
        seen.add(split.id);
      }
      groups.push(entry);
      seen.add(s.id);
    }
    for (const s of sheet.sections)
      if (!seen.has(s.id)) groups.push({ section: s.id });
    profile.groups = groups;
  }
}
