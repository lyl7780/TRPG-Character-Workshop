import Dexie, { type Table } from "dexie";
import { nextVersion, type Project } from "./project";
import type { Lock } from "../contracts";
export type Entry = {
  id: string;
  name: string;
  version: string;
  updated: number;
  revision: number;
  published: Record<string, string>;
};
const db = new Dexie("tcw-studio");
db.version(1).stores({ entries: "id,updated", drafts: "", templates: "" });
const entries = db.table<Entry, string>("entries");
const drafts: Table<Omit<Project, "template">, string> = db.table("drafts");
const templates: Table<Uint8Array, string> = db.table("templates");
export const projects = () => entries.orderBy("updated").reverse().toArray();
export function readProject(id: string) {
  return db.transaction("r", entries, drafts, templates, async () => {
    const entry = await entries.get(id),
      draft = await drafts.get(id),
      template = await templates.get(id);
    if (!entry || !draft || !template)
      throw Error("找不到此工程，请检查浏览器与站点地址。");
    return { entry, project: { ...draft, template } };
  });
}
export function saveProject(state: Entry, p: Project, writeTemplate: boolean) {
  return db.transaction("rw", entries, drafts, templates, async () => {
    const { id } = state;
    const current = await entries.get(id);
    if ((current?.revision ?? 0) !== state.revision)
      throw Error("其他窗口已更新工程。请先导出工程副本，再刷新。");
    const entry = {
      ...state,
      revision: state.revision + 1,
      name: p.def.manifest.name,
      version: p.def.manifest.version,
      updated: Date.now(),
    };
    await entries.put(entry);
    await drafts.put({ def: p.def, layout: p.layout }, id);
    if (writeTemplate) await templates.put(p.template, id);
    return entry;
  });
}
export function newProject(p: Project) {
  return saveProject(
    {
      id: crypto.randomUUID(),
      revision: 0,
      name: "",
      version: "",
      updated: 0,
      published: {},
    },
    p,
    true,
  );
}
export class VersionConflict extends Error {
  constructor(public readonly suggested: string) {
    super(
      "本机已有同标识、同版本的其他内容。请递增版本，或为独立规则更换包标识。",
    );
  }
}

// Compare and record exports in one Studio transaction. Importing an older
// project backup creates another entry, but keeps the original package ID.
export function recordExport(state: Entry, lock: Lock) {
  return db.transaction("rw", entries, async () => {
    const all = await entries.toArray();
    const current = all.find((item) => item.id === state.id);
    if (!current || current.revision !== state.revision)
      throw Error("其他窗口已更新工程。请先导出工程副本，再刷新。");
    const key = lock.id + "@" + lock.version;
    if (current.published[key] === lock.digest) return current;
    if (
      all.some(
        (item) => item.published[key] && item.published[key] !== lock.digest,
      )
    ) {
      const used = new Set(all.flatMap((item) => Object.keys(item.published)));
      let candidate = nextVersion(lock.version);
      while (used.has(lock.id + "@" + candidate))
        candidate = nextVersion(candidate);
      throw new VersionConflict(candidate);
    }
    const entry = {
      ...current,
      revision: current.revision + 1,
      updated: Date.now(),
      published: { ...current.published, [key]: lock.digest },
    };
    await entries.put(entry);
    return entry;
  });
}
export function removeProject(state: Entry) {
  return db.transaction("rw", entries, drafts, templates, async () => {
    if ((await entries.get(state.id))?.revision !== state.revision)
      throw Error("工程已更新，请刷新后再操作。");
    await entries.delete(state.id);
    await drafts.delete(state.id);
    await templates.delete(state.id);
  });
}
