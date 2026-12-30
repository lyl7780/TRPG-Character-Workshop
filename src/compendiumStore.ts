import { db } from "./workshopDb";
import { blankMark, recentKeys, type Mark, type Personal } from "./compendium";

export type ReadingMark = Mark & { digest: string; key: string };
export type ReadingHistory = { digest: string; recent: string[] };

export async function personalFor(digest: string): Promise<Personal> {
  return db.transaction("r", db.readingMarks, db.readingHistory, async () => {
    const rows = await db.readingMarks.where("digest").equals(digest).toArray();
    const history = await db.readingHistory.get(digest);
    return {
      marks: new Map(rows.map(({ key, note, star }) => [key, { note, star }])),
      recent: history?.recent ?? [],
    };
  });
}
export async function visitArticle(digest: string, key: string) {
  return db.transaction("rw", db.readingHistory, async () => {
    const recent = recentKeys(
      (await db.readingHistory.get(digest))?.recent ?? [],
      key,
    );
    await db.readingHistory.put({ digest, recent });
    return recent;
  });
}
export async function clearReading(digest: string) {
  await db.readingHistory.delete(digest);
}

export type EditMark = { star: boolean } | { note: string; previous: string };
export async function updateReading(
  digest: string,
  key: string,
  change: EditMark,
) {
  return db.transaction("rw", db.readingMarks, async () => {
    const current = (await db.readingMarks.get([digest, key])) ?? blankMark;
    const next: Mark = { star: current.star, note: current.note };
    if ("star" in change) next.star = change.star;
    else {
      if (current.note !== change.previous && change.note !== current.note)
        return { conflict: { note: current.note, star: current.star } };
      if (change.note.length > 2000) throw Error("每条资料笔记最多 2000 字。");
      next.note = change.note.trim() ? change.note : "";
    }
    if (next.star || next.note)
      await db.readingMarks.put({ digest, key, ...next });
    else await db.readingMarks.delete([digest, key]);
    return { saved: next };
  });
}
