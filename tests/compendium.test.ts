import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { fieldGuide } from "../examples/cases/fieldGuide";
import {
  buildBook,
  browse,
  blankPersonal,
  clearQuery,
  compareArticles,
  recentKeys,
  resultDetail,
  markText,
  type Query,
  type Book,
} from "../src/compendium";
import { packProject, unpackProject, compile } from "../src/studio/project";
import { complete } from "./scenario";
import { blankProject } from "../src/studio/start";
import type { Table } from "../src/data";

let ex: Awaited<ReturnType<typeof fieldGuide>>, book: Book;
beforeAll(async () => {
  ex = await fieldGuide();
  book = buildBook(ex.mod);
});
const matches = (changes: Partial<Query>, guide = book) =>
  browse(guide, { ...clearQuery, ...changes }, blankPersonal()).map(
    (r) => r.key,
  );
describe("public rule material", () => {
  it("isolates an author's optional catalog from the old specification, internal links, field values and choices", async () => {
    const fresh = buildBook(ex.updated.mod, ex.completed.draft);
    expect(fresh.chapters.map((c) => c.section)).toEqual([
      "出发准备",
      "出发准备",
      "岭上见闻",
    ]);
    expect(fresh.list).toHaveLength(24);
    expect(matches({ text: "岭上见闻 post12" }, fresh)).toEqual([
      "places:post12",
    ]);
    expect(matches({ text: "攀越", table: "abilities" }, fresh)).toEqual([]);
    expect(
      ex.updated.mod.tables.collections!.find((t) => t.id === "abilities")!
        .rows[0].base,
    ).toBe(1);
    const project = structuredClone(ex.project);
    project.def.tables.collections![0].reader = { hidden: true };
    await expect(compile(project)).rejects.toThrow("0.2.28");
    expect(() => unpackProject(packProject(project))).toThrow("0.2.28");
    project.def.manifest.specVersion = "0.2.28";
    const book = buildBook(
      (await compile(unpackProject(packProject(project)))).mod,
    );
    expect(book.byKey.has("categories:climb")).toBe(false);
    expect(
      book.byKey
        .get("supplies:rope")!
        .fields.some((f) => f.link || f.key === "category"),
    ).toBe(false);
    expect(
      book.chapters
        .find((t) => t.id === "supplies")!
        .facets.some((f) => f.id === "category"),
    ).toBe(false);
    const decoded = structuredClone(project);
    decoded.def.tables.collections![0].reader = { section: "   " };
    await expect(compile(decoded)).rejects.toThrow("空格");
    decoded.def.tables.collections![0].reader = {};
    await expect(compile(decoded)).rejects.toThrow("设置为空");
  });
  it("indexes author tables even without a control and keeps legacy field groups free of system-specific labels", async () => {
    expect(book.chapters.map((t) => [t.name, t.count])).toEqual([
      ["准备类别", 3],
      ["装备清单", 9],
      ["旅途能力", 3],
      ["沿途路标", 12],
    ]);
    const mod = await loadMod(readFileSync("public/starlight.trpgmod"));
    const old = buildBook(mod, complete(mod));
    expect(old.list.length).toEqual(
      mod.tables.skills.length + mod.tables.choices.length,
    );
    expect(
      old.list.find((a) => a.kind === "numbers" && a.current === 7),
    ).toBeTruthy();
    expect(old.list.filter((a) => a.selected.length)).toHaveLength(1);
    expect(
      buildBook({ ...ex.mod, tables: blankProject().def.tables }).list,
    ).toEqual([]);
  });
  it("drops archived rows and hidden values from every index and comparison, preserving zero and false", () => {
    expect(book.list).toHaveLength(27);
    expect(JSON.stringify(book)).not.toMatch(
      /旧式铁锚|仓底封签|旧版货号|stockCode|stockcode/,
    );
    const gear = book.byKey.get("supplies:piton")!;
    expect(gear.fields.find((f) => f.key === "shared")?.value).toBe("否");
    expect(
      book.list.some((a) =>
        a.fields.some((f) => f.key === "weight" && f.value === "0"),
      ),
    ).toBe(true);
    expect(matches({ text: "旧版货号" })).toHaveLength(0);
    const m = structuredClone(ex.mod);
    const table = m.tables.collections!.find((t) => t.id === "supplies")!;
    table.columns.find((c) => c.id === "category")!.shown = false;
    const limited = buildBook(m);
    expect(limited.byKey.get("categories:climb")!.incoming).toEqual([]);
    expect(limited.byKey.get("supplies:rope")!.fields.some((f) => f.link)).toBe(
      false,
    );
    expect(
      limited.chapters
        .find((t) => t.id === "supplies")!
        .facets.some((f) => f.id === "category"),
    ).toBe(false);
  });
  it("handles multiple terms, width/case folding, references and visible facets", () => {
    expect(matches({ text: "  ＲＯＰＥ   亚麻  攀登   负重 " })).toEqual([
      "supplies:rope",
    ]);
    expect(
      matches({ table: "supplies", column: "category", value: "攀登" }),
    ).toEqual(["supplies:rope", "supplies:piton", "supplies:pulley"]);
    expect(
      matches({
        table: "supplies",
        column: "shared",
        value: "否",
        text: "铸铁",
      }),
    ).toEqual(["supplies:piton"]);
    expect(matches({ text: "绳索 断桥驿" })).toEqual(["places:post1"]);
    const rope = book.byKey.get("supplies:rope")!;
    expect(rope.incoming.map((x) => x.key)).toEqual([
      "places:post1",
      "places:post11",
    ]);
    expect(rope.fields[0].link).toBe("categories:climb");
    expect(resultDetail(rope, "材质")).toContain("亚麻与藤芯");
    expect(resultDetail(rope, "绳索")).toBe("");
    expect(resultDetail(rope, "仓底封签")).toBe("");
  });
  it("keeps two identically named records independent and limits the selected view to active choices", () => {
    const ready = buildBook(ex.mod, ex.completed.draft);
    expect(
      ready.list.filter((a) => a.title === "救护").map((a) => a.key),
    ).toEqual(["categories:aid", "abilities:healing"]);
    expect(matches({ shelf: "chosen" }, ready)).toHaveLength(5);
    expect(
      ready.byKey.get("abilities:ascent")!.fields.map((f) => f.value),
    ).toEqual(["1", "3"]);
    const paused = buildBook(ex.mod, ex.paused.draft);
    expect(matches({ shelf: "chosen" }, paused)).toEqual([
      "categories:light",
      "categories:aid",
      "supplies:lamp",
    ]);
    expect(paused.byKey.get("abilities:ascent")!.current).toBe(1);
    expect(ready.byKey.get("supplies:rope")!.selected).toEqual(["随身装备"]);
    expect(book.byKey.get("abilities:ascent")!.current).toBeUndefined();
  });
  it("compares visible facts, keeping repeated headings or same-named references distinct", () => {
    const rope = book.byKey.get("supplies:rope")!,
      piton = book.byKey.get("supplies:piton")!;
    const rows = compareArticles(rope, piton);
    expect(rows.filter((r) => r.different).map((r) => r.label)).toEqual([
      "说明",
      "负重",
      "可借用",
      "材质",
    ]);
    const other = structuredClone(rope);
    other.table = "elsewhere";
    other.fields[0].link = "elsewhere:climb";
    other.fields.push({ ...other.fields[0], key: "second", value: "另一条" });
    expect(
      compareArticles(rope, other).filter(
        (r) => r.label === "用途" && r.different,
      ),
    ).toHaveLength(2);
  });
  it("keeps linked names and changed materials after an editable roundtrip without moving saved notes", async () => {
    const reloaded = await compile(unpackProject(packProject(ex.project)));
    expect(reloaded.mod.lock).toEqual(ex.mod.lock);
    expect(buildBook(reloaded.mod)).toEqual(book);
    expect(matches({ text: "新编藤芯" }, buildBook(ex.updated.mod))).toEqual([
      "supplies:rope",
    ]);
    expect(matches({ text: "新编藤芯" })).toEqual([]);
    expect(ex.mod.lock.digest).not.toEqual(ex.updated.mod.lock.digest);
  });
  it("keeps bookmarks independent from notes and never searches personal text or exports unvisited content", () => {
    const m = blankPersonal();
    m.marks.set("supplies:rope", { star: true, note: "" });
    m.marks.set("places:post1", { star: false, note: "独有私记" });
    m.marks.set("supplies:retired", { star: true, note: "不可见" });
    m.recent = ["places:post1", "supplies:retired", "supplies:rope"];
    expect(
      browse(book, { ...clearQuery, shelf: "stars" }, m).map((r) => r.title),
    ).toEqual(["绳索"]);
    expect(
      browse(book, { ...clearQuery, shelf: "notes" }, m).map((r) => r.title),
    ).toEqual(["断桥驿"]);
    expect(
      browse(book, { ...clearQuery, shelf: "recent" }, m).map((r) => r.title),
    ).toEqual(["断桥驿", "绳索"]);
    expect(browse(book, { ...clearQuery, text: "独有私记" }, m)).toEqual([]);
    const output = markText(ex.mod, book, m);
    expect(output).toContain("独有私记");
    expect(output).not.toMatch(/不可见|旧式铁锚|亚麻与藤芯|仓底封签|风灯/);
    let recent: string[] = [];
    for (let i = 0; i < 31; i++) recent = recentKeys(recent, String(i));
    recent = recentKeys(recent, "2");
    expect(recent).toHaveLength(30);
    expect(recent.slice(0, 2)).toEqual(["2", "30"]);
    expect(new Set(recent).size).toEqual(30);
    expect(recent).not.toContain("0");
  });
  it("returns one exact record in a 5,000-row library with repeated record IDs and cyclic references", () => {
    const tables: Table[] = Array.from({ length: 10 }, (_, i) => ({
      id: "t" + i,
      name: "手册 " + i,
      kind: "records",
      columns: [
        {
          id: "link",
          label: "同号记录",
          type: "reference",
          table: "t" + ((i + 1) % 10),
        },
      ],
      rows: Array.from({ length: 500 }, (_, j) => ({
        id: "r" + j,
        name: "编号 " + j,
        description: "第" + i + "册",
        values: { link: "r" + j },
      })),
    }));
    const large = buildBook({
      ...ex.mod,
      tables: { skills: [], choices: [], collections: tables },
    });
    expect(large.byKey.size).toBe(5000);
    expect(matches({ text: "第9册 r499" }, large)).toEqual(["t9:r499"]);
    expect(large.byKey.get("t0:r499")?.incoming).toEqual([
      { key: "t9:r499", label: "同号记录" },
    ]);
  });
});
