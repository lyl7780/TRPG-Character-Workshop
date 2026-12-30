import Dexie, { type Table } from "dexie";
import type { Journal, Organizer, ToolRoll, Entry } from "./storage";
import type { Draft } from "./engine";
import type { Campaign } from "./campaign";
import type { ReadingMark, ReadingHistory } from "./compendiumStore";

export const db = new Dexie("tcw-m0") as Dexie & {
  campaigns: Table<Campaign, string>;
  readingMarks: Table<ReadingMark, [string, string]>;
  readingHistory: Table<ReadingHistory, string>;
  journals: Table<Journal, string>;
  organizer: Table<Organizer, string>;
  packages: Table<Uint8Array, string>;
  drafts: Table<Draft, string>;
  versions: Table<Draft, string>;
  active: Table<string, string>;
  catalog: Table<Entry, string>;
  recent: Table<number, string>;
  dice: Table<ToolRoll, number>;
};
db.version(1).stores({
  packages: "",
  drafts: "draftId",
  versions: "draftId",
  active: "",
});
db.version(2).stores({
  catalog: "digest,[id+version]",
  recent: "",
  dice: "++id",
});

db.version(3).stores({ journals: "", organizer: "" });
// Additive schema: existing roles, packages and journals stay intact.
db.version(4).stores({ campaigns: "id,*members" });
db.version(5).stores({
  readingMarks: "[digest+key],digest",
  readingHistory: "digest",
});
export function memberOf(roleId: string) {
  return db.campaigns.where("members").equals(roleId).first();
}
