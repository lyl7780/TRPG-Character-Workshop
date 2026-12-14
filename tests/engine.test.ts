import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { it, expect } from "vitest";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { loadMod } from "../src/loader";
import { dispatch, verifyDraft } from "../src/engine";
import { run, complete } from "./scenario";
import { fill } from "../src/pdf";
import { PDFDocument } from "pdf-lib";
const bytes = readFileSync("public/starlight.trpgmod");
const m = await loadMod(bytes);
const face = readFileSync("public/form.ttf");
it("rejects damaged saves and malformed payloads", () => {
  const d = run(m).draft;
  verifyDraft(m, d);
  expect(() => verifyDraft(m, { ...d, revision: -1 })).toThrow("SAVE_INVALID");
  expect(() =>
    verifyDraft(m, { ...d, snapshot: { ...d.snapshot, remaining: 9000 } }),
  ).toThrow("SAVE_SNAPSHOT_INVALID");
  expect(() => dispatch(m, d, {} as never, () => 0)).toThrow("ACTION_INVALID");
});
it("checks paths before activation", async () => {
  const f = unzipSync(bytes);
  f["rules/index.json"] = strToU8(
    strFromU8(f["rules/index.json"]).replace("skill.observe", "skill.missing"),
  );
  await expect(loadMod(zipSync(f))).rejects.toThrow(
    "rules/index.json#/effects/0/target",
  );
  delete f["rules/index.json"];
  await expect(loadMod(zipSync(f))).rejects.toThrow(
    "MOD_MISSING rules/index.json",
  );
});
it("accepts new field ids, labels, pool and mapping from a separate package", async () => {
  const f = unzipSync(bytes);
  for (const [file, data] of Object.entries(f))
    if (file.endsWith(".json")) {
      const json = JSON.parse(strFromU8(data));
      if (file === "rules/index.json") json.pool.budget = 9;
      f[file] = strToU8(
        JSON.stringify(json)
          .replaceAll("skill.observe", "quad.scan")
          .replaceAll("观测", "调查")
          .replaceAll("Skill.Observe", "Skill.Inspect"),
      );
    }
  // Equal byte lengths preserve the original cross-reference offsets.
  f["pdf/standard.pdf"] = Buffer.from(
    Buffer.from(f["pdf/standard.pdf"])
      .toString("latin1")
      .replace("Skill.Observe", "Skill.Inspect"),
    "latin1",
  );
  const x = await loadMod(zipSync(f));
  expect(x.lock.digest).not.toBe(m.lock.digest);
  const s = run(x);
  s.exit();
  s.choose(0);
  s.exit();
  s.spend(0, 9);
  expect(s.draft.snapshot.values["quad.scan"]).toBe(12);
  expect(s.draft.snapshot.skills[0].name).toBe("调查");
  s.exit();
  s.exit();
  const out = await PDFDocument.load(await fill(x, s.draft, face));
  expect(out.getForm().getTextField("Skill.Inspect").getText()).toBe("12");
});
it("A02-04 resume without reroll, reject overdraw, reverse only affected sources", () => {
  const s = run(m);
  s.resume(JSON.parse(JSON.stringify(s.draft)));
  expect(s.draft.rolls[0].total).toBe(12);
  expect(() =>
    s.send({ action: "roll", payload: { target: "inspiration" } }),
  ).toThrow("ROLL_LOCKED");
  s.exit();
  s.choose(0);
  s.exit();
  s.spend(0, 4);
  s.spend(1, 2);
  const before = s.draft;
  const repeated = dispatch(
    m,
    before,
    {
      draftId: before.draftId,
      expectedRevision: before.revision - 1,
      actionId: "a" + (before.revision - 1),
      action: "allocation.set",
      payload: { amount: 2, target: "skill.note", pool: "study" },
    },
    () => 0,
  );
  expect(repeated.draft).toBe(before);
  expect(repeated.result.revision).toBe(before.revision);
  expect(() => s.spend(1, 3)).toThrow("POOL_INSUFFICIENT");
  expect(s.draft).toBe(before);
  expect(before.snapshot.skills.map((x) => x.total)).toEqual([7, 3]);
  s.exit("back");
  s.choose(1);
  expect(s.draft.snapshot.skills[0].total).toBe(6);
  s.choose(0);
  expect(s.draft.snapshot.skills[0].total).toBe(7);
  expect(s.draft.ledger).toEqual(before.ledger);
  expect(s.draft.rolls).toEqual(before.rolls);
});
it("replays prior receipts, rejects collisions, stale edits, out-of-step actions and incorrect locks", () => {
  const s = run(m);
  const req = {
    action: "roll" as const,
    payload: { target: "inspiration" },
    draftId: "lin",
    actionId: "a1",
    expectedRevision: 1,
  };
  s.exit();
  expect(dispatch(m, s.draft, req, () => 0).result.revision).toBe(2);
  expect(() =>
    dispatch(m, s.draft, { ...req, payload: { target: "other" } }, () => 0),
  ).toThrow("ACTION_CONFLICT");
  expect(() =>
    dispatch(m, s.draft, { ...req, actionId: "x" }, () => 0),
  ).toThrow("SAVE_REV_CONFLICT");
  expect(() => s.spend(0, 1)).toThrow("ALLOCATION_INVALID");
  expect(() =>
    dispatch(m, { ...s.draft, lock: { ...m.lock, digest: "?" } }, req, () => 0),
  ).toThrow("MOD_LOCK");
});
it("branches to repair, then back to allocation", () => {
  const s = run(m);
  s.exit();
  s.choose(1);
  s.exit();
  expect(s.exit().node).toBe("repair");
  expect(s.exit("cancel").node).toBe("study");
  s.spend(1, 6);
  expect(s.exit().node).toBe("review");
});
it("exports editable form and leaves original inputs intact even on failure", async () => {
  const d = complete(m);
  const original = structuredClone(d),
    template = m.template.slice();
  await expect(
    fill({ ...m, template: new Uint8Array() }, d, face),
  ).rejects.toThrow();
  const result = await fill(m, d, face);
  const form = (await PDFDocument.load(result)).getForm();
  expect(form.getTextField("Hero.Name").getText()).toBe("林澈");
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
  expect(form.getTextField("Skill.Observe").isReadOnly()).toBe(true);
  expect(m.template).toEqual(template);
  expect(d).toEqual(original);
  mkdirSync("output/pdf", { recursive: true });
  writeFileSync("output/pdf/filled.pdf", result);
}, 20000);
it("wraps Chinese backgrounds and reports unsupported characters and vertical overflow", async () => {
  const card = (value: string) => {
    const s = run(m);
    s.send({ action: "input.set", payload: { target: "story", value } });
    s.exit();
    s.choose(1);
    s.exit();
    s.spend(0, 6);
    s.exit();
    return s.exit();
  };
  const story = "沿着山路走到天文台。".repeat(9);
  const result = await PDFDocument.load(await fill(m, card(story), face));
  expect(result.getForm().getTextField("Hero.Story").getText()).toBe(story);
  await expect(fill(m, card("🌕"), face)).rejects.toThrow("PDF_FONT_MISSING");
  await expect(fill(m, card("天文台\n".repeat(9)), face)).rejects.toThrow(
    "PDF_OVERFLOW",
  );
});
