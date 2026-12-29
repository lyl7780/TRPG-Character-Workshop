import { describe, it, expect } from "vitest";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { subflowIssues, subflowById, pageCalls } from "../src/subflows";
import {
  applyCall,
  choicesForCall,
  orderAdvice,
  planCall,
  removeCall,
  unlinkCall,
} from "../src/studio/subflowDesign";
import {
  projectIndex,
  relations,
  searchProject,
} from "../src/studio/projectIndex";
import { flowIndex, findNodes } from "../src/studio/flowIndex";
import { changeFieldType, removeDefinition } from "../src/studio/components";
import { cardUses } from "../src/studio/cardDesign";
import type { Subflow } from "../src/contracts";

const shared = () => starterProject(templates.shared);
const child: Subflow = {
  id: "child",
  title: "沿途备选",
  steps: [{ type: "choice", bind: "other" }],
};
const group: Subflow = {
  id: "group",
  title: "选择行程",
  steps: [
    { type: "choice", bind: "first" },
    { type: "call", bind: child.id },
  ],
};
describe("Studio subflow extraction and reuse", () => {
  it("folds a child entry, places only missing fields, edits all users and round trips without data loss", async () => {
    const p = shared(),
      d = p.def;
    const before = structuredClone(d.pages[0].components);
    applyCall(d, { flow: child, place: "profile" });
    const plan = planCall(d, { flow: group, place: "profile" });
    expect(plan.impacts[0]).toMatchObject({ folded: [child.title], added: 0 });
    expect(d.pages[0].subflows).toEqual(["child"]);
    applyCall(d, { flow: group, place: "profile" });
    expect(d.pages[0].components).toEqual(before);
    expect(d.pages[0].subflows).toEqual(["group"]);
    expect(pageCalls(d, d.pages[0]).get("choice:other")?.title).toBe(
      group.title,
    );
    const reuse = { place: "review", flow: group };
    expect(planCall(d, reuse).impacts.map((i) => i.added)).toEqual([0, 2]);
    applyCall(d, reuse);
    const next: Subflow = {
      ...child,
      steps: [{ type: "input", bind: "name" }],
    };
    expect(
      planCall(d, { flow: next }).impacts.map((i) => [i.added, i.released]),
    ).toEqual([
      [0, 1],
      [1, 1],
    ]);
    applyCall(d, { flow: next });
    expect(pageCalls(d, d.pages[1]).has("choice:other")).toBe(false);
    expect(d.pages[1].components).toContainEqual({
      type: "choice",
      bind: "other",
    });
    expect(subflowIssues(d)).toEqual([]);
    const { mod } = await compile(unpackProject(packProject(p)));
    expect(mod.pages).toEqual(d.pages);
    expect(mod.flows).toEqual(d.flows);
  });
  it("blocks recursive, conflicting or over-capacity calls atomically and preserves definitions on unlink", () => {
    const d = shared().def;
    applyCall(d, { flow: child });
    applyCall(d, { flow: group, place: "profile" });
    const before = structuredClone(d);
    const bad: Subflow = { ...child, steps: [{ type: "call", bind: "group" }] };
    expect(() => applyCall(d, { flow: bad })).toThrow(/循环/);
    expect(() => applyCall(d, { flow: child, place: "profile" })).toThrow(
      /其他入口/,
    );
    expect(() =>
      applyCall(d, {
        flow: { ...child, title: "第三项", id: "third" },
        place: "profile",
      }),
    ).toThrow(/共用/);
    expect(() => removeCall(d, "child")).toThrow(/先解除/);
    expect(() => removeCall(d, "group")).toThrow(/先解除/);
    expect(d).toEqual(before);
    d.pages[1].components = Array.from({ length: 119 }, () => ({
      type: "summary" as const,
    }));
    expect(() => applyCall(d, { flow: group, place: "review" })).toThrow(/120/);
    expect(d.pages[1].components).toHaveLength(119);
    unlinkCall(d, "profile", "group");
    expect(d.pages[0].subflows).toBeUndefined();
    expect(d.pages[0].components).toEqual(before.pages[0].components);
    removeCall(d, "group");
    removeCall(d, "child");
    expect(d.flows.subflows).toBeUndefined();
  });
  it("keeps references findable in both editors and retains a field used only by a detached definition", () => {
    const p = starterProject(templates.subflows),
      d = p.def;
    const index = projectIndex(p);
    const inner = searchProject(index, "沿途交流", "页面布局").find(
      (i) => i.type === "子流程" && i.code === "local",
    )!;
    expect(inner.where).toMatchObject({ page: "signup", anchor: "subflows" });
    expect(relations(index, inner).uses.map((i) => i.item.key)).toContain(
      "subflow:prepare",
    );
    const root = relations(index, index.items.get("subflow:prepare")!);
    expect(root.uses.map((i) => i.item.key).sort()).toEqual([
      "page:review",
      "page:signup",
    ]);
    expect(root.reads.map((i) => i.item.key)).toContain("pool:study");
    expect(
      findNodes(flowIndex(d, []), "沿途交流", "all").map((hit) => hit.entry.id),
    ).toEqual(["step0", "step1"]);
    for (const pg of d.pages) {
      unlinkCall(d, pg.id, "prepare");
      pg.components = pg.components.filter(
        (c) => c.type !== "input" || c.bind !== "note",
      );
    }
    expect(cardUses(d, { kind: "field", id: "note" })).toContain(
      "子流程 · 行前准备",
    );
    removeDefinition(d, { type: "input", bind: "note" });
    expect(d.model.fields.some((f) => f.id === "note")).toBe(true);
    changeFieldType(d, "note", "choice");
    expect(subflowById(d, "prepare")?.steps[0]).toEqual({
      type: "choice",
      bind: "note",
    });
  });
  it("shows which later source a step needs, distinguishes ordinary choices and never captures random actions", () => {
    const d = starterProject(templates.linkedChoices).def;
    const f: Subflow = {
      id: "test",
      title: "测试",
      steps: [
        { type: "choice", bind: "gear" },
        { type: "choice", bind: "needs" },
      ],
    };
    expect(orderAdvice(d, f)?.message).toMatch(
      /随身装备.*第 2 步.*行程需要.*自由跳转/,
    );
    f.steps.reverse();
    expect(orderAdvice(d, f)).toBeUndefined();
    for (const definition of [
      templates.lookup,
      templates.weightedDeck,
      templates.taggedDice,
    ]) {
      const d = starterProject(definition).def;
      const choices = choicesForCall(d, d.pages[0], "sample");
      for (const item of choices) {
        const field = d.model.fields.find((f) => f.id === item.step.bind);
        expect(field?.type).not.toBe("roll");
        if (field?.type === "choice" && (field.lookup || field.deck)) {
          expect(item.reason).toMatch(/主页面/);
          expect(() =>
            applyCall(d, { flow: { ...f, steps: [item.step] } }),
          ).toThrow(/主页面/);
        }
      }
    }
  });
});
