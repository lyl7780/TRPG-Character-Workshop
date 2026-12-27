import { expect, it } from "vitest";
import templates from "../templates/studio.json";
import { starterProject, blankProject, starters } from "../src/studio/start";
import {
  projectIndex,
  relations,
  searchProject,
  rowKey,
  type Catalog,
} from "../src/studio/projectIndex";
import { saveGroup, setNote } from "../src/studio/canvasMeta";
import { newTable } from "../src/studio/records";
import { compile } from "../src/studio/project";
const related = (index: Catalog, key: string) => {
  const hit = index.items.get(key);
  if (!hit) throw Error("missing " + key);
  return relations(index, hit);
};
const users = (index: Catalog, key: string) =>
  related(index, key).uses.map((v) => v.item.key);
const inputs = (index: Catalog, key: string) =>
  related(index, key).reads.map((v) => v.item.key);
const via = (index: Catalog, key: string) =>
  related(index, key).inherited.map((v) => v.item.key);
it("indexes every starter and resolves all references without changing a definition", () => {
  for (const starter of starters) {
    const p = starterProject(starter);
    const before = structuredClone(p);
    const index = projectIndex(p);
    for (const [key, source] of index.reads) {
      expect(index.items.has(key), starter.name + " / " + key).toBe(true);
      for (const [target] of source) {
        expect(
          index.items.has(target),
          starter.name + " / " + key + " → " + target,
        ).toBe(true);
        expect(index.uses.get(target)?.has(key)).toBe(true);
      }
    }
    expect(p).toEqual(before);
  }
});
it("qualifies local keys by table and does not infer links from a label or a description", () => {
  const p = starterProject(templates.branchJourney),
    d = p.def;
  const extra = newTable(d, "备选路线", "records", "extra");
  extra.rows.push({
    id: "hill",
    name: "山路",
    description: "备用 · 仅提示 fork 和山间行装",
  });
  const index = projectIndex(p);
  const hits = searchProject(index, "山路 备用", "规则数据");
  expect(hits.map((item) => item.key)).toEqual(["row:extra:hill"]);
  expect(hits[0].where).toMatchObject({ table: "extra", row: "hill" });
  expect(users(index, "row:extra:hill")).toEqual([]);
  expect(users(index, "row:routes:hill")).toEqual(
    expect.arrayContaining(["node:fork", "sheet:hill", "sheet:water"]),
  );
  expect(via(index, "row:routes:hill")).toEqual(["field:path"]);
  expect(inputs(index, "node:begin")).toContain("node:fork");
  expect(users(index, "row:toolsList:rope")).toContain(
    "effect:0:tools:rope:climb",
  );
  expect(users(index, "row:abilities:climb")).toEqual(
    expect.arrayContaining(["effect:0:tools:rope:climb", "roll:hillDie"]),
  );
  expect(users(index, "row:abilities:rowBoat")).toContain("pool:riverPool");
  expect(via(index, "row:abilities:climb")).toEqual(["sheet:attributes"]);
  expect(
    related(index, "field:path").uses.find(
      (entry) => entry.item.key === "page:common",
    )?.where,
  ).toEqual({ panel: "页面布局", page: "common", anchor: "field:path" });
});
it("keeps notes and archived records discoverable while not treating archived rows as active table input", () => {
  const p = starterProject(templates.pricing);
  setNote(p, p.def.flows.start, "待核对Ａ１９费用");
  saveGroup(p, {
    id: "alpha",
    label: "启程",
    nodes: p.def.flows.nodes.slice(0, 2).map((n) => n.id),
    note: "看看联动",
    color: "red",
  });
  p.def.tables.collections![0].rows[1].archived = true;
  const index = projectIndex(p);
  expect(searchProject(index, "a19 启程", "车卡流程")).toHaveLength(1);
  expect(searchProject(index, "看看联动", "车卡流程")).toHaveLength(2);
  expect(
    searchProject(index, "已归档 碑文", "规则数据").map((e) => e.key),
  ).toEqual(["row:jobs:scribe"]);
  expect(via(index, "row:jobs:scribe")).toEqual([]);
  expect(via(index, "row:jobs:reader")).toEqual(["field:role"]);
  expect(via(index, "row:studies:search")).toEqual(["pool:study"]);
  expect(
    searchProject(index, "PAID >= 6", "计算与条件").map((e) => e.key),
  ).toEqual(["formula:focus"]);
  expect(inputs(index, "formula:focus")).toEqual(
    expect.arrayContaining(["pool:study", "row:studies:search"]),
  );
});
it("follows typed record references, column references, selection limits, prerequisites, weights and base dice", () => {
  const linked = projectIndex(starterProject(templates.linkedChoices));
  expect(inputs(linked, "row:supplies:rope")).toContain("row:categories:climb");
  expect(inputs(linked, "field:gear")).toEqual(
    expect.arrayContaining([
      "field:needs",
      "column:supplies:category",
      "table:supplies",
    ]),
  );
  const threshold = projectIndex(starterProject(templates.thresholds));
  expect(inputs(threshold, "field:talents")).toEqual(
    expect.arrayContaining([
      "field:check",
      "row:stats:force",
      "pool:training",
      "row:arts:lift",
    ]),
  );
  const prereq = projectIndex(starterProject(templates.prerequisites));
  expect(inputs(prereq, "field:advanced")).toEqual(
    expect.arrayContaining([
      "row:training:rope",
      "row:techniques:circle",
      "field:basics",
    ]),
  );
  const exclusions = projectIndex(starterProject(templates.exclusive));
  expect(inputs(exclusions, "field:gear")).toContain("row:tools:staff");
  const gems = projectIndex(starterProject(templates.swapDeck));
  expect(users(gems, "column:gems:chance")).toContain("field:accent");
  const joint = projectIndex(starterProject(templates.jointPurchase));
  expect(inputs(joint, "pool:study")).toEqual(
    expect.arrayContaining(["pool:supply", "field:prepDie"]),
  );
  const tagged = projectIndex(starterProject(templates.taggedDice));
  expect(
    inputs(tagged, "roll:pairTotal").some((name) => name.endsWith(":dawn")),
  ).toBe(true);
  expect(
    inputs(tagged, "field:sign").some((name) => name.endsWith(":rise")),
  ).toBe(true);
});
it("includes linked and unbound PDF widgets without using names containing punctuation as ID paths", () => {
  const p = starterProject(templates.linkedChoices);
  p.def.pdf.bindings = [
    {
      field: 'Line[0]."entry"',
      type: "text",
      source: "gear",
      column: "category",
    },
    {
      field: "Check Box56.2",
      type: "checkbox",
      source: "gear",
      equals: "rope",
    },
  ];
  const index = projectIndex(p, [
    { name: 'Line[0]."entry"', pages: [1, 2], checkbox: false },
    { name: "Check Box56.2", pages: [2], checkbox: true },
    { name: "Free", pages: [1], checkbox: false },
  ]);
  expect(inputs(index, 'pdf:Line[0]."entry"')).toEqual([
    "field:gear",
    "column:supplies:category",
  ]);
  expect(inputs(index, "pdf:Check Box56.2")).toEqual([
    "field:gear",
    "row:supplies:rope",
  ]);
  expect(
    searchProject(index, "未绑定", "PDF 映射").map((item) => item.label),
  ).toEqual(["Free"]);
  expect(
    searchProject(index, "check ５６.２", "PDF 映射")[0].where.pdfField,
  ).toBe("Check Box56.2");
});
it("keeps validation conditions, displayed values and implicit pool and roll reads distinct", async () => {
  const p = starterProject(templates.pricing),
    d = p.def;
  const before = (await compile(p)).bytes;
  const idx = projectIndex(p);
  searchProject(idx, "专精");
  expect(
    Buffer.from((await compile(p)).bytes).equals(Buffer.from(before)),
  ).toBe(true);
  const modifier = d.rules.modifiers![0];
  delete modifier.pool;
  modifier.when = "roll >= 5 and spent > 0";
  modifier.sourceRecord = "note";
  modifier.amount = "source";
  modifier.selected = { field: "role", row: "reader" };
  d.rules.validation.checks = [
    {
      id: "final",
      when: { type: "filled", source: "name", expected: true },
      test: { type: "remaining", source: "study", op: "eq", value: 0 },
      message: "请分完",
    },
  ];
  const index = projectIndex(p);
  expect(inputs(index, "formula:focus")).toEqual(
    expect.arrayContaining([
      "pool:study",
      "field:inspiration",
      "row:studies:note",
      "row:jobs:reader",
      "field:role",
    ]),
  );
  expect(inputs(index, "requirement:final")).toEqual([
    "field:name",
    "pool:study",
  ]);
  expect(users(index, "field:name")).toContain("info:nameField");
});
it("handles cycles in reference columns, empty drafts, incomplete fields and 5000 records without a graph traversal", () => {
  const p = blankProject();
  expect(searchProject(projectIndex(p), "", "车卡流程")).toHaveLength(0);
  for (let i = 0; i < 10; i++) {
    const t = newTable(p.def, "资料 " + i, "records", "list" + i);
    t.columns.push({
      type: "reference",
      id: "ref",
      label: "相关项",
      table: t.id,
    });
    for (let j = 0; j < 500; j++)
      t.rows.push({
        name: "记录 " + j,
        id: "row" + j,
        description: "备注 KEY" + i + "-" + j,
        values: { ref: "row" + ((j + 1) % 500) },
      });
  }
  p.def.model.fields.push({
    id: "newItem",
    type: "choice",
    label: "",
    required: false,
  });
  const index = projectIndex(p);
  expect(searchProject(index, "KEY9-499")[0].key).toEqual(
    rowKey("list9", "row499"),
  );
  expect(users(index, "row:list9:row0")).toEqual(["row:list9:row499"]);
  expect(searchProject(index, "KEY", "规则数据")).toHaveLength(5000);
  expect(index.items.get("field:newItem")?.where.anchor).toBe("field:newItem");
});
