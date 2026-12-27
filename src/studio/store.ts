import Dexie, { type Table } from "dexie";
import type { Project } from "./project";
import { localVersion } from "./publication";
import type { Lock } from "../contracts";
import { checkBook, type CaseBookData, type TrialCase } from "./trialCases";
export type Entry = {
  id: string;
  name: string;
  version: string;
  updated: number;
  revision: number;
  published: Record<string, string>;
  // Only for the local project list. Never copied into the authored manifest
  // or either archive.
  sourcePdf?: string;
};
const db = new Dexie("tcw-studio");
db.version(1).stores({ entries: "id,updated", drafts: "", templates: "" });
db.version(2).stores({ cases: "" });
const entries = db.table<Entry, string>("entries");
const drafts: Table<Omit<Project, "template">, string> = db.table("drafts");
const templates: Table<Uint8Array, string> = db.table("templates");
const cases: Table<CaseBookData, string> = db.table("cases");
export async function readCases(id: string): Promise<CaseBookData> {
  return (await cases.get(id)) ?? { revision: 0, items: [] };
}
// Cases have their own revision. Saving a trial should never change the MOD,
// pollute undo history or cause a concurrent project edit to fail.
export function writeCases(entry: Entry, revision: number, items: TrialCase[]) {
  checkBook(items);
  return db.transaction("rw", entries, cases, async () => {
    const current = await entries.get(entry.id);
    if (!current || current.revision !== entry.revision)
      throw Error("工程已在其他窗口修改或删除，请重新打开工程。");
    const book = await readCases(entry.id);
    if (book.revision !== revision)
      throw Error("其他窗口已修改案例。请刷新案例列表后重试。");
    const next = { revision: revision + 1, items };
    await cases.put(next, entry.id);
    return next;
  });
}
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
    await drafts.put(
      {
        def: p.def,
        layout: p.layout,
        ...(p.canvas ? { canvas: p.canvas } : {}),
      },
      id,
    );
    if (writeTemplate) await templates.put(p.template, id);
    return entry;
  });
}
export function newProject(p: Project, sourcePdf?: string) {
  return saveProject(
    {
      id: crypto.randomUUID(),
      revision: 0,
      name: "",
      version: "",
      updated: 0,
      published: {},
      ...(sourcePdf ? { sourcePdf } : {}),
    },
    p,
    true,
  );
}
export function currentProject(state: Entry, all: Entry[]) {
  const current = all.find((item) => item.id === state.id);
  if (!current || current.revision !== state.revision)
    throw Error("其他窗口已更新工程。请先导出工程副本，再刷新。");
  return current;
}

// Compare and record exports in one Studio transaction. Importing an older
// project backup creates another entry, but keeps the original package ID.
export function recordExport(state: Entry, lock: Lock, installed: Lock[]) {
  return db.transaction("rw", entries, async () => {
    const all = await entries.toArray();
    const current = currentProject(state, all);
    const key = lock.id + "@" + lock.version;
    const { conflict } = localVersion(lock, all, installed);
    if (conflict) throw conflict;
    if (current.published[key] === lock.digest) return current;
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
  return db.transaction("rw", entries, drafts, templates, cases, async () => {
    if ((await entries.get(state.id))?.revision !== state.revision)
      throw Error("工程已更新，请刷新后再操作。");
    await entries.delete(state.id);
    await drafts.delete(state.id);
    await templates.delete(state.id);
    await cases.delete(state.id);
  });
}
