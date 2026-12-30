import type { Mod } from "./contracts";
import { selectedIds, chapterName, type Table } from "./data";
import type { Draft } from "./engine";
import { visibleChoices } from "./choiceGroups";
import { visibleDraft } from "./sourceReport";

// One record can be used by many fields. It appears once, under the
// author's table, and keeps the table ID even when names are identical.
export type Fact = {
  key: string;
  label: string;
  value: string;
  link?: string;
  type: "text" | "integer" | "reference" | "boolean";
};
export type Article = {
  key: string;
  id: string;
  table: string;
  title: string;
  description: string;
  kind: Table["kind"];
  fields: Fact[];
  incoming: { key: string; label: string }[];
  label: string;
  search: string;
  selected: string[];
  current?: number;
};
export type Chapter = {
  section: string;
  id: string;
  name: string;
  kind: Table["kind"];
  count: number;
  facets: { id: string; label: string; values: string[] }[];
};
export type Book = {
  list: Article[];
  chapters: Chapter[];
  byKey: Map<string, Article>;
};
export type Shelf = "all" | "recent" | "stars" | "notes" | "chosen";
export type Mark = { star: boolean; note: string };
export type Personal = { marks: Map<string, Mark>; recent: string[] };
export type Query = {
  text: string;
  table: string;
  shelf: Shelf;
  column: string;
  value: string;
};
export const clearQuery: Query = {
  text: "",
  table: "",
  shelf: "all",
  column: "",
  value: "",
};
export const readerPageSize = 24;
export const recentLimit = 30;
export const blankMark: Mark = { star: false, note: "" };
export function blankPersonal(): Personal {
  return { marks: new Map(), recent: [] };
}
export function recentKeys(previous: string[], key: string) {
  return [key, ...previous.filter((id) => id !== key)].slice(0, recentLimit);
}
const identify = (table: string, id: string) => table + ":" + id;
const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
function tables(mod: Mod): Table[] {
  if (mod.tables.collections) return mod.tables.collections;
  // The first format attached choices directly to fields. Do not invent
  // an occupation, a class, or other system-specific table names here.
  const list: Table[] = [];
  for (const f of mod.model.fields) {
    if (f.type !== "choice") continue;
    const rows = mod.tables.choices.filter(
      (c) => (c.group ?? mod.rules.choice) === f.id,
    );
    if (rows.length)
      list.push({
        id: f.id,
        name: f.label,
        kind: "records",
        columns: [],
        rows,
      });
  }
  if (mod.tables.skills.length)
    list.push({
      id: "~values",
      name: "基础数值",
      kind: "numbers",
      columns: [],
      rows: mod.tables.skills,
    });
  return list;
}
export function buildBook(mod: Mod, draft?: Draft): Book {
  const collections = tables(mod).filter((t) => !t.reader?.hidden);
  const byKey = new Map<string, Article>(),
    chapters: Chapter[] = [];
  const list: Article[] = [];
  const selected = new Map<string, string[]>();
  const active = draft
    ? visibleChoices(mod, visibleDraft(mod, draft))
    : undefined;
  if (active)
    for (const f of mod.model.fields) {
      if (f.type !== "choice") continue;
      for (const id of selectedIds(active, f.id)) {
        const key = identify(f.table ?? f.id, id);
        const labels = selected.get(key) ?? [];
        labels.push(f.label);
        selected.set(key, labels);
      }
    }
  // Resolve names in a second pass. Only visible rows enter this map,
  // so unavailable links can never reintroduce their targets in search.
  for (const t of collections)
    for (const r of t.rows) {
      if (r.archived) continue;
      const key = identify(t.id, r.id);
      const current =
        t.kind === "numbers" ? draft?.snapshot.values[r.id] : undefined;
      const a: Article = {
        key,
        id: r.id,
        table: t.id,
        title: r.name,
        description: r.description,
        label: t.name,
        kind: t.kind,
        fields: [],
        incoming: [],
        search: "",
        selected: selected.get(key) ?? [],
        ...(typeof current === "number" ? { current } : {}),
      };
      byKey.set(key, a);
      list.push(a);
    }
  for (const t of collections) {
    const columns = t.columns.filter((c) => c.shown !== false);
    const facets = new Map(columns.map((c) => [c.id, new Set<string>()]));
    let count = 0;
    for (const r of t.rows) {
      if (r.archived) continue;
      const article = byKey.get(identify(t.id, r.id))!;
      count++;
      const fields = article.fields;
      if (t.kind === "numbers" && r.base !== undefined) {
        fields.push({
          key: "~base",
          label: "基础值",
          value: String(r.base),
          type: "integer",
        });
        if (article.current !== undefined)
          fields.push({
            key: "~current",
            label: "角色当前值",
            value: String(article.current),
            type: "integer",
          });
      }
      for (const c of columns) {
        const raw = r.values?.[c.id];
        if (raw === undefined || raw === "") continue;
        const target =
          c.type === "reference" && c.table
            ? byKey.get(identify(c.table, String(raw)))
            : undefined;
        if (c.type === "reference" && !target) continue;
        const value =
          target?.title ??
          (typeof raw === "boolean" ? (raw ? "是" : "否") : String(raw));
        const fact: Fact = { key: c.id, label: c.label, value, type: c.type };
        if (target) {
          fact.link = target.key;
          target.incoming.push({ key: article.key, label: c.label });
        }
        fields.push(fact);
        if (value.length <= 120) facets.get(c.id)!.add(value);
      }
      article.search = normalize(
        [
          chapterName(t),
          t.name,
          t.id,
          r.id,
          r.name,
          r.description,
          ...fields.flatMap((f) => [f.label, f.value]),
        ].join(" "),
      );
    }
    if (count)
      chapters.push({
        id: t.id,
        name: t.name,
        kind: t.kind,
        section: chapterName(t),
        count,
        facets: columns.flatMap((c) => {
          const values = [...facets.get(c.id)!];
          return values.length && values.length <= 160
            ? [{ id: c.id, label: c.label, values }]
            : [];
        }),
      });
  }
  return { list, chapters, byKey };
}
export function browse(book: Book, q: Query, personal: Personal) {
  const terms = normalize(q.text).split(" ").filter(Boolean);
  const input =
    q.shelf === "recent"
      ? personal.recent.flatMap((id) => book.byKey.get(id) ?? [])
      : book.list;
  return input.filter((a) => {
    if (q.table && q.table !== a.table) return false;
    if (q.shelf === "stars" && !personal.marks.get(a.key)?.star) return false;
    if (q.shelf === "notes" && !personal.marks.get(a.key)?.note) return false;
    if (q.shelf === "chosen" && !a.selected.length) return false;
    if (
      q.column &&
      q.value &&
      !a.fields.some((f) => f.key === q.column && f.value === q.value)
    )
      return false;
    return terms.every((t) => a.search.includes(t));
  });
}
// Only build snippets for the current page. Titles and table names are
// already shown, so prefer a matching description, fact or record ID.
export function resultDetail(article: Article, text: string) {
  const terms = normalize(text).split(" ").filter(Boolean);
  if (!terms.length) return "";
  const caption = normalize(article.title + " " + article.label);
  const hiddenMatch = terms.find((term) => !caption.includes(term));
  if (!hiddenMatch) return "";
  const sources = [
    article.description,
    ...article.fields.map((f) => f.label + " · " + f.value),
    article.id,
  ];
  const source = sources.find((s) => normalize(s).includes(hiddenMatch));
  if (!source) return "";
  const clean = source.replace(/\s+/g, " ").trim();
  const offset = Math.max(0, normalize(clean).indexOf(hiddenMatch) - 10);
  const units = Array.from(clean);
  const start = Math.min(
    Math.max(0, units.length - 48),
    Array.from(clean.slice(0, offset)).length,
  );
  return (
    (start ? "…" : "") +
    units.slice(start, start + 48).join("") +
    (units.length > start + 48 ? "…" : "")
  );
}
export function compareArticles(a: Article, b: Article) {
  // Align facts by stable column ID in a table. Across tables, the same
  // heading + type can be compared, with repeated headings kept separate.
  const index = (article: Article) => {
    const map = new Map<string, Fact>();
    const used = new Map<string, number>();
    const input: Fact[] = [
      { key: "~table", label: "所属表", type: "text", value: article.label },
      {
        key: "~description",
        label: "说明",
        type: "text",
        value: article.description,
      },
      ...article.fields,
    ];
    for (const f of input) {
      const base =
        a.table === b.table || f.key.startsWith("~")
          ? f.key
          : JSON.stringify([f.label, f.type]);
      const order = used.get(base) ?? 0;
      used.set(base, order + 1);
      map.set(base + ":" + order, f);
    }
    return map;
  };
  const left = index(a),
    right = index(b);
  return [...new Set([...left.keys(), ...right.keys()])].map((id) => {
    const x = left.get(id),
      y = right.get(id);
    const different =
      x?.value !== y?.value ||
      x?.link !== y?.link ||
      (id.startsWith("~table:") && a.table !== b.table);
    return {
      id,
      label: (x ?? y)!.label,
      left: x?.value,
      right: y?.value,
      different,
    };
  });
}
export function markText(mod: Mod, book: Book, personal: Personal) {
  const lines = [
    mod.manifest.name + " · v" + mod.lock.version,
    "我的收藏与笔记",
    mod.lock.digest,
  ];
  for (const item of book.list) {
    const mark = personal.marks.get(item.key);
    if (!mark?.star && !mark?.note) continue;
    lines.push(
      "",
      (mark.star ? "★ " : "") + item.label + " · " + item.title,
      "编号 " + item.key,
    );
    if (mark.note) lines.push(mark.note);
  }
  return "\ufeff" + lines.join("\r\n");
}
