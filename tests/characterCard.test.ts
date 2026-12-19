import { it, expect } from "vitest";
import type { CharacterTest, Mod } from "../src/contracts";
import { checkSave, parse } from "../src/contracts";
import {
  act,
  newTrial,
  previewDraft,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import {
  compile,
  packProject,
  unpackProject,
  fromMod,
  inspectProject,
} from "../src/studio/project";
import { validate } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import { matchesTest, failedChecks } from "../src/characterTests";
import {
  visibleSections,
  sheetIssues,
  cardSources,
  maxCardItems,
} from "../src/characterSheet";
import {
  cardUses,
  canPlace,
  suggestedSheet,
  sectionKeys,
} from "../src/studio/cardDesign";
import {
  addRecord,
  rowUses,
  tableUses,
  bindTable,
} from "../src/studio/records";
import { changeFieldType, removeDefinition } from "../src/studio/components";
import {
  verifyCharacter,
  packCharacter,
  unpackCharacter,
  verifyBackup,
} from "../src/backup";
import type { Action } from "../src/engine";

const sample = (name = "成卡展示") =>
  starterProject(starters.find((s) => s.name === name)!);
const next: Action = { action: "exit", payload: { port: "confirm" } };
const text = (target: string, value: string): Action => ({
  action: "input.set",
  payload: { target, value },
});
const choose = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const give = (target: string, amount: number): Action => ({
  action: "allocation.set",
  payload: { pool: "learning", target, amount },
});
const roll: Action = { action: "roll.page", payload: {} };
const go = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce(
    (state, action) =>
      act(m, state, action, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const first = (mod: Mod, job = "pilot") =>
  go(
    mod,
    { ...newTrial(mod), mode: "high" },
    text("name", "青岚"),
    choose("role", job),
    roll,
    next,
  );
const review = (m: Mod, t: Trial) => go(m, t, give("repair", 4), next);

it("reads the accepted snapshot, distinguishes empty fields and zero, and preserves the original data behind conditional sections", async () => {
  const { mod, bytes } = await compile(sample());
  const copy = await fromMod(bytes);
  expect(copy.def.model.sheet).toEqual(mod.model.sheet);
  expect(copy.def.rules.validation.checks).toEqual(mod.rules.validation.checks);
  const before = go(
    mod,
    first(mod, "keeper"),
    text("notes", "待留档"),
    give("listen", 4),
    next,
    next,
  );
  const saved = structuredClone(before.draft);
  const output = visibleSections(mod, mod.model.sheet!, before.draft);
  expect(output.map((item) => item.section.title)).toEqual([
    "船员档案",
    "航行本领",
    "登船记录",
  ]);
  expect(output[0].values.map((x) => x.label)).toEqual(["姓名", "船上职务"]);
  expect(output[0].values[1]).toMatchObject({
    value: "记录员",
    detail: "记录沿途的岛屿和遇到的人。",
  });
  expect(output[1].values.map((x) => x.value)).toEqual(["1", "0", "5"]);
  expect(output[2].values[1].meter).toEqual({ remaining: 0, budget: 4 });
  expect(before.draft).toEqual(saved);
  expect(before.draft.inputs.notes).toBe("待留档");
  const backup = unpackCharacter(packCharacter(saved, true, bytes));
  await verifyBackup(backup, bytes);
  expect(visibleSections(mod, mod.model.sheet!, backup.draft)).toEqual(output);
});
it("includes future active table rows, protects explicit bindings, labels and signs and catches a duplicate row hidden inside a table", () => {
  const d = sample().def;
  const sheet = d.model.sheet!;
  const table = d.tables.collections![1];
  const specific = table.rows[0];
  const row = addRecord(table, "新记录");
  row.base = 7;
  const section = sheet.sections[1];
  section.items = [{ kind: "table", source: table.id, signed: true }];
  const idx = cardSources(d);
  const used = sectionKeys(idx, section.items);
  expect(canPlace(idx, used, { kind: "record", source: row.id })).toBe(false);
  expect(tableUses(d, table)).toContain("成卡展示 · 航行本领");
  expect(rowUses(d, table, row)).toEqual([]);
  expect(visibleSections(d, sheet)[1].values.at(-1)?.value).toBe("+7");
  row.archived = true;
  expect(visibleSections(d, sheet)[1].values).toHaveLength(3);
  section.items.push({ kind: "record", source: specific.id, label: "自定义" });
  expect(sheetIssues(d)[0].message).toContain("重复展示");
  section.items.shift();
  expect(rowUses(d, table, specific)).toContain("成卡展示 · 航行本领");
  expect(visibleSections(d, sheet)[1].values[0].label).toBe("自定义");
  specific.archived = true;
  expect(
    inspectProject(d).some((issue) => issue.anchor === "sheet:skills"),
  ).toBe(true);
  expect(() => validate(d)).toThrow();
});
it("bounds the preview of unfinished layouts and refuses to publish more than the expanded item limit", async () => {
  const p = sample();
  const d = p.def;
  const table = d.tables.collections!.find((t) => t.kind === "numbers")!;
  for (let i = 0; i < 48; i++)
    table.rows.push({ ...table.rows[0], id: "extra" + i });
  const sheet = d.model.sheet!;
  sheet.sections = Array.from({ length: 32 }, (_, i) => ({
    id: "part" + i,
    title: "数据 " + i,
    layout: "tiles" as const,
    items: [{ kind: "table" as const, source: table.id }],
  }));
  expect(sheetIssues(d).at(-1)?.message).toContain("超过 " + maxCardItems);
  expect(visibleSections(d, sheet).flatMap((s) => s.values)).toHaveLength(
    maxCardItems,
  );
  await expect(compile(p)).rejects.toThrow("超过 " + maxCardItems);
  sheet.sections[0].items.push(...Array(400).fill(sheet.sections[0].items[0]));
  expect(visibleSections(d, sheet)[0].values).toHaveLength(table.rows.length);
});
it("a failed check can revisit a previously seen page without consuming a die and cannot jump forward or bypass saving", async () => {
  const p = sample();
  for (const n of p.def.flows.nodes) if (n.type === "page") delete n.out.back;
  const { mod } = await compile(p);
  const firstPage = first(mod);
  const goBack: Action = {
    action: "check.return",
    payload: { target: "step1" },
  };
  expect(() => go(mod, firstPage, goBack)).toThrow("校验未通过时");
  const blocked = review(mod, firstPage);
  expect(failedChecks(mod, blocked.draft)).toHaveLength(1);
  expect(() => go(mod, blocked, next)).toThrow("领航员的辨向");
  const wrong = structuredClone(blocked.draft);
  wrong.node = "finish";
  wrong.path.push("finish");
  expect(() => verifyCharacter(mod, wrong, true)).toThrow();
  const repair = go(mod, blocked, goBack);
  expect(repair.draft.path).toEqual(["step0", "step1"]);
  verifyCharacter(mod, repair.draft, false);
  const final = go(
    mod,
    repair,
    give("repair", 2),
    give("navigate", 2),
    next,
    next,
  );
  expect(final.draft.rolls).toEqual(firstPage.draft.rolls);
  verifyCharacter(mod, final.draft, true);
  expect(() => go(mod, final, goBack)).toThrow();
  const cache = remember(mod, final);
  expect(replay(mod, cache)).toMatchObject({ issue: "", differences: [] });
  expect(previewDraft(p.def, cache)).toEqual(final.draft);
  p.def.model.sheet!.sections[0].title = "改名";
  expect(previewDraft(p.def, cache)).toEqual(final.draft);
  p.def.rules.roll.expression = "1d10";
  expect(previewDraft(p.def, cache)).toBeUndefined();
});
it("named validation nodes follow the same checks, accept corrected data and preserve previous attempts", async () => {
  const p = sample();
  const node = p.def.flows.nodes.find((n) => n.id === "step2");
  if (node?.type !== "page") throw Error();
  node.out.confirm = "validation";
  p.def.flows.nodes.push(
    {
      id: "validation",
      type: "validate",
      rule: "required",
      out: { pass: "finish", fail: "repair" },
    },
    {
      id: "repair",
      type: "repair",
      out: { done: "validation", cancel: "step1" },
    },
  );
  const { mod } = await compile(p);
  const repair = go(mod, review(mod, first(mod)), next);
  expect(repair.draft.node).toBe("repair");
  const fixed = go(
    mod,
    repair,
    { action: "check.return", payload: { target: "step1" } },
    give("repair", 2),
    give("navigate", 2),
    next,
    next,
  );
  verifyCharacter(mod, fixed.draft, true);
  expect(fixed.draft.rolls).toHaveLength(1);
});
it("conditions use the accepted die, handle zero and unknowns and can read an actual pool balance", async () => {
  const { mod } = await compile(sample("数值表掷骰"));
  const t = newTrial(mod);
  const match = (state: Trial, test: CharacterTest) =>
    matchesTest(mod, state.draft, test);
  const die = {
    type: "roll",
    source: "suppliesRoll",
    op: "ne",
    value: 0,
  } as const;
  const remaining = {
    type: "remaining",
    source: "training",
    op: "gte",
    value: 0,
  } as const;
  expect(match(t, die)).toBe(false);
  expect(match(t, remaining)).toBe(false);
  expect(match(t, { type: "filled", source: "name", expected: false })).toBe(
    true,
  );
  const high = go(mod, { ...t, mode: "high" }, roll);
  expect(match(high, die)).toBe(true);
  expect(match(high, { ...remaining, op: "eq", value: 14 })).toBe(true);
  const retry = go(
    mod,
    { ...high, mode: "low" },
    { action: "reroll", payload: { target: "observeRoll" } },
  );
  expect(
    match(retry, { ...die, source: "observeRoll", op: "eq", value: 12 }),
  ).toBe(true);
  expect(
    match(retry, { type: "record", source: "observe", op: "eq", value: 14 }),
  ).toBe(true);
  const sheet = suggestedSheet(mod);
  expect(
    visibleSections(mod, sheet, retry.draft)
      .flatMap((s) => s.values)
      .some((v) => v.value === "剩余 14 / 14"),
  ).toBe(true);
});
it("tracks option identities and dependencies before allowing a destructive change of field, table or pool", () => {
  const d = sample().def;
  const role = d.model.fields.find((f) => f.id === "role")!;
  expect(cardUses(d, { kind: "choice", id: "role" })).toHaveLength(2);
  expect(
    rowUses(d, d.tables.collections![0], d.tables.collections![0].rows[0]),
  ).toHaveLength(2);
  bindTable(d, "role", "skills");
  changeFieldType(d, "role", "text");
  expect(d.model.fields.find((f) => f.id === "role")).toMatchObject({
    type: "choice",
    table: "posts",
  });
  d.pages.forEach(
    (p) =>
      (p.components = p.components.filter(
        (c) =>
          c.type !== "pool" && !(c.type === "choice" && c.bind === role.id),
      )),
  );
  removeDefinition(d, { type: "choice", bind: "role" });
  removeDefinition(d, { type: "pool", bind: "learning" });
  expect(d.model.fields).toContain(role);
  expect(d.rules.pool.id).toBe("learning");
  if (role.type === "choice") role.table = "skills";
  expect(
    inspectProject(d).some((issue) => issue.message.includes("来源表")),
  ).toBe(true);
});
it("accepts unfinished project backups while flagging single problems and protecting older versions", async () => {
  const p = sample();
  const d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.8");
  expect(unpackProject(packProject(p)).def.model.sheet).toEqual(d.model.sheet);
  d.manifest.specVersion = "0.2.7";
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
  d.manifest.specVersion = "0.2.8";
  d.model.sheet!.sections[0].title = "";
  d.rules.validation.checks![0].message = "";
  const roundtrip = unpackProject(packProject(p));
  const problems = inspectProject(roundtrip.def);
  expect(problems.map((i) => i.anchor)).toEqual([
    "sheet:profile",
    "requirement:pilotCheck",
  ]);
  await expect(compile(p)).rejects.toThrow("分组标题");
  const legacy = sample("数值表掷骰");
  const { mod } = await compile(legacy);
  expect(mod.model.sheet).toBeUndefined();
  expect(mod.manifest.specVersion).toBe("0.2.7");
  expect(checkSave(newTrial(mod).draft)).toBe(true);
  const model = structuredClone(sample().def.model);
  expect(() =>
    parse("model", "test", {
      ...model,
      sheet: { ...model.sheet, script: "ignored" },
    }),
  ).toThrow("MOD_SCHEMA");
});
