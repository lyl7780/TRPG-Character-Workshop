import { expect, it } from "vitest";
import { type Definition, type Mod } from "../src/contracts";
import { selection, optionsFor } from "../src/data";
import { validate } from "../src/loader";
import {
  project,
  verifyDraft,
  downstreamChoiceIssue,
  type Action,
} from "../src/engine";
import {
  type Exclusive,
  exclusiveProblem,
  exclusiveStatus,
  quotaPlan,
} from "../src/exclusions";
import { starterProject, starters } from "../src/studio/start";
import {
  compile,
  checkProject,
  packProject,
  unpackProject,
  fromMod,
} from "../src/studio/project";
import { rowUses, bindTable, optionUses } from "../src/studio/records";
import {
  newTrial,
  act,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import { projectFields, preset } from "../src/pdfPlan";
import { releaseChanges } from "../src/studio/releaseChanges";

const sample = (name = "互斥选择") =>
  starterProject(starters.find((s) => s.name === name)!);
const gear = (d: Definition) => selection(d, "gear")!;
const choose = (value: string, target = "gear"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const need = (value: string) => choose(value, "needs");
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "南星" },
};
const play = (mod: Mod, t: Trial, ...steps: Action[]) =>
  steps.reduce(
    (a, s) =>
      act(mod, a, s, () => {
        throw Error("no dice");
      }),
    t,
  );
const linked = (groups: Exclusive[]) => {
  const p = sample("联动选择");
  p.def.manifest.specVersion = "0.2.12";
  gear(p.def).exclusive = groups;
  return p;
};

it("uses spec 0.2.12 only for modules with exclusion groups and round-trips field-local members", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.12");
  const copy = unpackProject(packProject(p));
  expect(gear(copy.def).exclusive).toEqual(gear(d).exclusive);
  const { mod, bytes } = await compile(copy);
  expect(gear((await fromMod(bytes)).def).exclusive).toEqual(
    gear(mod).exclusive,
  );
  const old = structuredClone(mod);
  delete gear(old).exclusive;
  expect(releaseChanges(old, mod)).toEqual([
    expect.objectContaining({ group: "字段", detail: "互斥组已调整" }),
  ]);
  d.manifest.specVersion = "0.2.11";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  delete gear(d).exclusive;
  expect(() => validate(d)).not.toThrow();
  expect(sample("联动选择").def.manifest.specVersion).toBe("0.2.11");
});
it("refuses malformed groups, dangling or archived rows, duplicate labels and repeated members", () => {
  const bad: [Exclusive[], RegExp][] = [
    [[{ label: "手持", rows: ["staff", "bad"] }], /失效记录/],
    [[{ label: " ", rows: ["staff", "torch"] }], /名称/],
    [[{ label: "左右手", rows: ["staff"] }], /至少需要 2/],
    [[{ label: "手持", rows: ["staff", "staff"] }], /一个互斥组/],
    [
      [
        { label: "手持", rows: ["staff", "torch"] },
        { label: "左手", rows: ["staff", "lamp"] },
      ],
      /一个互斥组/,
    ],
    [
      [
        { label: "手持", rows: ["staff", "torch"] },
        { label: " 手持 ", rows: ["hook", "lamp"] },
      ],
      /重复/,
    ],
    [
      [{ label: "仅一件", rows: ["staff", "torch", "hook", "lamp"] }],
      /最多可选 2/,
    ],
  ];
  for (const [groups, match] of bad) {
    const d = sample().def;
    gear(d).exclusive = groups;
    expect(checkProject(d)).toMatch(match);
    expect(() => validate(d)).toThrow(match);
  }
  const d = sample().def;
  optionsFor(d, "gear")[0].archived = true;
  expect(exclusiveProblem(d, gear(d))).toMatch(/失效/);
  const f = gear(d);
  delete f.maxSelections;
  delete f.minSelections;
  expect(exclusiveProblem(d, f)).toMatch(/手动多选/);
  f.maxSelections = 3;
  f.lookup = { roll: "other", mode: "order" };
  expect(exclusiveProblem(d, f)).toMatch(/手动多选/);
});
it("blocks either selection order during play, does not remove a pick implicitly and rejects forged snapshots", async () => {
  const { mod } = await compile(sample());
  const t = play(mod, newTrial(mod), name, choose("staff"));
  expect(() => play(mod, t, choose("torch"))).toThrow(/手持位.*已选.*长杖/);
  expect(t.draft.picks!.gear).toEqual(["staff"]);
  const swapped = play(mod, t, choose("staff"), choose("torch"));
  expect(() => play(mod, swapped, choose("staff"))).toThrow(/火把/);
  const ready = play(mod, swapped, choose("ladder"), choose("lamp"));
  expect(() => play(mod, ready, choose("hook"))).toThrow(/绳梯/);
  const end = play(mod, ready, next, next);
  expect(end.draft.snapshot.values).toMatchObject({
    gear: "火把、绳梯、头灯",
    travel: 3,
    scout: 4,
  });
  verifyDraft(mod, end.draft);
  expect(replay(mod, remember(mod, end)).differences).toEqual([]);
  for (const draft of [structuredClone(t.draft), structuredClone(end.draft)]) {
    draft.picks!.gear = ["staff", "torch", "lamp"];
    draft.snapshot = project(mod, draft);
    expect(() => verifyDraft(mod, draft)).toThrow("SAVE_INPUT_INVALID");
  }
  mod.pdf.bindings = [
    { type: "text", field: "Kit", source: "gear" },
    { type: "checkbox", field: "Staff", source: "gear", equals: "staff" },
    { type: "checkbox", field: "Torch", source: "gear", equals: "torch" },
  ];
  expect(
    projectFields(mod, end.draft, preset(mod)).map((c) => c.value),
  ).toEqual(["火把、绳梯、头灯", false, true]);
});
it("protects references and keeps restrictions independent across fields sharing one table", async () => {
  const p = sample(),
    d = p.def;
  const f = gear(d),
    second = { ...structuredClone(f), id: "backup", label: "备用装备" };
  delete second.exclusive;
  delete second.groupBy;
  d.model.fields.push(second);
  d.pages[0].components.push({ type: "choice", bind: second.id });
  const table = d.tables.collections!.find((t) => t.id === f.table)!;
  expect(rowUses(d, table, table.rows[0])).toContain(
    "互斥组 · 出行装备 / 手持位",
  );
  expect(optionUses(d, f.id)).toContain("互斥组");
  const { mod } = await compile(p);
  const t = play(
    mod,
    newTrial(mod),
    name,
    choose("staff"),
    choose("torch", "backup"),
    choose("staff", "backup"),
  );
  expect(t.draft.picks).toEqual({
    gear: ["staff"],
    backup: ["torch", "staff"],
  });
  verifyDraft(mod, t.draft);
  bindTable(d, f.id, "purpose");
  expect(f.exclusive).toBeUndefined();
  expect(f.groupBy).toBeUndefined();
  expect(second.table).toBe("tools");
});
it("reserves the only available shared slot for a mandatory category, even when other rows are still free", async () => {
  const p = sample();
  gear(p.def).groupBy!.limits = [{ category: "light", min: 2, max: 2 }];
  const { mod } = await compile(p);
  const t = play(mod, newTrial(mod), name);
  const status = exclusiveStatus(mod, t.draft, gear(mod))!;
  expect(status.reason("staff")).toContain("最低名额");
  expect(status.reason("torch")).toBe("");
  expect(() => play(mod, t, choose("staff"))).toThrow(/最低名额/);
  verifyDraft(
    mod,
    play(mod, t, choose("ladder"), choose("torch"), choose("lamp"), next, next)
      .draft,
  );
});
it("detects an impossible combination even when each category and total are feasible on their own", () => {
  const d = sample().def,
    f = gear(d),
    groups = f.groupBy!;
  f.minSelections = 2;
  f.exclusive = [{ label: "手持", rows: ["staff", "torch"] }];
  d.tables.collections![0].rows.push({
    id: "free",
    name: "任选",
    description: "",
  });
  for (const row of optionsFor(d, "gear"))
    if (!["staff", "torch"].includes(row.id)) row.values!.category = "free";
  groups.limits = [{ category: "free", min: 0, max: 2 }];
  expect(checkProject(d)).toMatch(/互斥组与分类名额/);
  expect(() => validate(d)).toThrow(/互斥组与分类名额/);
  delete f.groupBy;
  expect(checkProject(d)).toBe("");
});
it("checks all category minima at publish time when the linked source must select every category", () => {
  const { def: d } = linked([
    {
      label: "大件",
      rows: ["rope", "piton", "pulley", "lamp", "oil", "tinder"],
    },
  ]);
  const parent = selection(d, "needs")!;
  parent.minSelections = parent.maxSelections = 3;
  expect(checkProject(d)).toMatch(/互斥组与分类名额/);
  expect(() => validate(d)).toThrow(/互斥组与分类名额/);
  gear(d).exclusive![0].rows.pop();
  expect(checkProject(d)).toBe("");
  expect(() => validate(d)).not.toThrow();
});
it("reports conflicting linked categories on the source page, before committing a one-way step", async () => {
  const p = linked([
    { label: "大件", rows: ["rope", "piton", "pulley", "lamp"] },
    { label: "小件", rows: ["oil", "tinder"] },
  ]);
  const { mod } = await compile(p);
  const t = play(mod, newTrial(mod), name, need("climb"), need("light"));
  expect(downstreamChoiceIssue(mod, t.draft, "needs")).toMatch(
    /互斥组.*行程需要/,
  );
  expect(() => play(mod, t, next)).toThrow(/互斥组.*行程需要/);
  const valid = play(
    mod,
    t,
    need("light"),
    need("aid"),
    next,
    choose("rope"),
    choose("wrap"),
    choose("water"),
    next,
    next,
  );
  verifyDraft(mod, valid.draft);
});
it("paused rows reserve their exclusion slot until removed, and returning restores only the original choices", async () => {
  const { mod } = await compile(
    linked([{ label: "背挂", rows: ["rope", "wrap"] }]),
  );
  const t = play(
    mod,
    newTrial(mod),
    name,
    need("climb"),
    need("light"),
    next,
    choose("rope"),
    choose("lamp"),
    back,
    need("climb"),
    need("aid"),
    next,
  );
  expect(t.draft.snapshot.values.gear).toBe("风灯");
  expect(() => play(mod, t, choose("wrap"))).toThrow(/移除已暂停.*绳索/);
  const restored = play(mod, t, back, need("aid"), need("climb"), next);
  expect(restored.draft.snapshot.values.gear).toBe("绳索、风灯");
  const changed = play(
    mod,
    t,
    choose("rope"),
    choose("wrap"),
    choose("water"),
    next,
    next,
  );
  expect(changed.draft.snapshot.values).toMatchObject({
    gear: "风灯、绷带、水囊",
    healing: 2,
    ascent: 1,
  });
  verifyDraft(mod, changed.draft);
});
it("compares category matching against exhaustive completion with and without prior picks", () => {
  // Deterministic tiny arrangements cover intersecting category and group
  // constraints. Enumerate every completion and compare every partial choice.
  let seed = 1417;
  const rnd = (n: number) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  let comparisons = 0;
  for (let trial = 0; trial < 180; trial++) {
    const all = Array.from({ length: 6 }, (_, i) => ({
      id: "r" + i,
      name: "item" + i,
      description: "",
    }));
    const groups: Exclusive[] = Array.from({ length: 3 }, (_, i) => ({
      label: "g" + i,
      rows: [],
    }));
    const slots = new Map<string, Exclusive>();
    const categories = Array.from({ length: 1 + rnd(3) }, (_, i) => {
      const max = 1 + rnd(4);
      return {
        name: "category" + i,
        rows: [] as typeof all,
        min: rnd(max + 1),
        max,
      };
    });
    for (const r of all) {
      const j = rnd(5);
      if (j < groups.length) {
        groups[j].rows.push(r.id);
        slots.set(r.id, groups[j]);
      }
      categories[rnd(categories.length)].rows.push(r);
    }
    const max = 1 + rnd(6),
      min = rnd(max + 1);
    const possible = quotaPlan(categories, slots, min, max);
    const subsets = Array.from({ length: 64 }, (_, mask) =>
      all.filter((_, i) => mask & (1 << i)).map((r) => r.id),
    );
    const valid = subsets.flatMap((picks, mask) => {
      if (picks.length < min || picks.length > max) return [];
      if (
        groups.some((g) => g.rows.filter((r) => picks.includes(r)).length > 1)
      )
        return [];
      if (
        categories.some((g) => {
          const n = g.rows.filter((r) => picks.includes(r.id)).length;
          return n < g.min || n > g.max;
        })
      )
        return [];
      return [mask];
    });
    for (const [mask, picks] of subsets.entries()) {
      const feasible = valid.some((n) => (n & mask) === mask);
      if (possible(picks) !== feasible)
        throw Error(
          JSON.stringify({
            trial,
            picks,
            categories,
            groups,
            min,
            max,
            feasible,
          }),
        );
      comparisons++;
    }
  }
  expect(comparisons).toBe(11520);
});
