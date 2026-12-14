import Dexie, { type Table } from "dexie";
import type { Project } from "./project";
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
export function removeProject(state: Entry) {
  return db.transaction("rw", entries, drafts, templates, async () => {
    if ((await entries.get(state.id))?.revision !== state.revision)
      throw Error("工程已更新，请刷新后再操作。");
    await entries.delete(state.id);
    await drafts.delete(state.id);
    await templates.delete(state.id);
  });
}
