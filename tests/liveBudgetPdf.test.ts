import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { journal, makeExercise } from "../examples/cases/mechanisms";
import { starterProject } from "../src/studio/start";
import templates from "../templates/studio.json" with { type: "json" };
import { projectFields, preset, reviewBindings } from "../src/pdfPlan";
import { templateFields, fill } from "../src/pdf";
import {
  bindingLabels,
  bindField,
  mappingSources,
  sourceId,
} from "../src/studio/mappingData";
import { compile, unpackProject, packProject } from "../src/studio/project";
import { cardUses } from "../src/studio/cardDesign";
import { validate } from "../src/loader";
import { playCase } from "../src/studio/trialCases";
import { newTrial, act } from "../src/studio/trial";
import { projectIndex } from "../src/studio/projectIndex";
describe("Point pool bindings", () => {
  it("exports the adopted die, adjusted scores, current budget, paid and surplus without recalculating the history", async () => {
    const { project, items } = await makeExercise(journal);
    const { mod } = await compile(unpackProject(packProject(project)));
    const readings = [
      [9, 11, 44, 7, 40, 44, 0],
      [9, 9, 36, 4, 35, 36, 0],
      [2, 4, 16, 4, 15, 16, 0],
      [9, 9, 36, 2, 17, 16, 20],
    ];
    for (const [i, item] of items.entries()) {
      const { trial, issue } = await playCase(
        mod,
        item,
        new AbortController().signal,
      );
      expect(issue).toBe("");
      const d = trial.draft;
      const report = projectFields(mod, d, preset(mod));
      const keys = [
        "rolled",
        "insight",
        "budget",
        "investigate",
        "note",
        "paid",
        "remaining",
      ];
      expect(keys.map((k) => report.find((r) => r.field === k)!.value)).toEqual(
        readings[i].map(String),
      );
      const omit = preset(mod, true);
      const share = projectFields(mod, d, {
        ...omit,
        excluded: new Set([...omit.excluded, "budget"]),
        edits: new Map([["budget", "54321"]]),
      });
      expect(share.find((r) => r.field === "budget")).toMatchObject({
        included: false,
        value: "",
        missing: false,
        editable: false,
      });
      expect(share.find((r) => r.field === "memo")!.value).toBe("");
      expect(share.find((r) => r.field === "remaining")?.value).toBe(
        String(readings[i][6]),
      );
      if (i === 1) {
        const bytes = await fill(
          mod,
          d,
          new Uint8Array(readFileSync("public/form.ttf")),
        );
        const form = (await PDFDocument.load(bytes)).getForm();
        expect(form.getFields()).toHaveLength(12);
        for (const [j, key] of keys.entries())
          expect(form.getTextField(key).getText()).toEqual(
            String(readings[i][j]),
          );
        expect(form.getTextField("post").getText()).toBe("抄录员");
        expect(form.getCheckBox("observer").isChecked()).toBe(false);
        expect(form.getCheckBox("scribe").isChecked()).toBe(true);
        expect(form.getTextField("memo").getText()).toContain("山道");
      }
    }
  });
  it("does not bind a required widget to an optional branch, and excludes paused pool values from a changed route", async () => {
    const p = starterProject(templates.branchJourney),
      d = p.def;
    p.template = journal().project.template;
    d.pdf.mode = "editable";
    const field = (await templateFields(p.template)).find(
      (f) => f.name === "paid",
    )!;
    const control = mappingSources(d).texts.find(
      (s) => s.name === "训练点 · 已花费",
    )!;
    bindField(d, field, control.id);
    expect(d.manifest.specVersion).toBe("0.2.21");
    expect(sourceId(d.pdf.bindings[0])).toBe("pool:riverPool:paid");
    expect(bindingLabels(d).get(field.name)).toBe("点数池 · 训练点 · 已花费");
    expect(
      reviewBindings([{ ...field, required: true }], d.pdf.bindings, d).issue,
    ).toContain("部分路线");
    expect(cardUses(d, { kind: "pool", id: "riverPool" })).toContain(
      "PDF · paid",
    );
    expect(
      projectIndex(p).uses.get("pool:riverPool")?.get("pdf:paid")?.reason,
    ).toContain("PDF");
    const { mod } = await compile(p);
    const go = (value: string) =>
      act(mod, newTrial(mod), {
        action: "choice.set",
        payload: { target: "path", value },
      }).draft;
    expect(projectFields(mod, go("river"), preset(mod))[0]).toMatchObject({
      value: "0",
      skipped: false,
      included: true,
    });
    expect(projectFields(mod, go("hill"), preset(mod))[0]).toMatchObject({
      value: "",
      skipped: true,
      included: false,
    });
    d.manifest.specVersion = "0.2.20";
    expect(() => packProject(p)).toThrow();
    expect(() => validate(d)).toThrow();
    d.manifest.specVersion = "0.2.21";
    for (const patch of [
      { source: "missing" },
      { type: "text" },
      { column: "paid" },
    ]) {
      const bad = structuredClone(d);
      Object.assign(bad.pdf.bindings[0], patch);
      expect(() => validate(bad)).toThrow();
    }
  });
});
