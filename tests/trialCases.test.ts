import { it, expect, vi } from "vitest";
import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
import { starterProject, starters } from "../src/studio/start";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { remember, replay, act, newTrial } from "../src/studio/trial";
import {
  caseReport,
  capture,
  checkBook,
  mergeCases,
  nameIssue,
  playCase,
  playSuite,
  updateExpected,
  verdict,
  classify,
  type TrialCase,
  type Verdict,
  maxCases,
  maxSteps,
} from "../src/studio/trialCases";
import { packCases, unpackCases } from "../src/studio/caseArchive";
import { verifyDraft, type Action } from "../src/engine";
import {
  exercises,
  makeExercise,
  checkExercise,
} from "../examples/cases/mechanisms";

const starter = (name: string) =>
  starterProject(starters.find((s) => s.name === name)!);
const signal = () => new AbortController().signal;
const no = () => {
  throw Error("Unexpected random call");
};
const name = (value = "试跑名"): Action => ({
  action: "input.set",
  payload: { target: "name", value },
});
const next: Action = { action: "exit", payload: { port: "confirm" } };
const first: Action = { action: "deck.draw", payload: { target: "first" } };

it("reopens every example project and separately transported case with the same original and deliberately revised verdicts", async () => {
  const totals: string[] = [];
  for (const make of exercises) {
    const sample = await makeExercise(make);
    const base = (await compile(unpackProject(packProject(sample.project))))
      .mod;
    const revised = (await compile(unpackProject(packProject(sample.revised))))
      .mod;
    const { items } = mergeCases(
      [],
      unpackCases(packCases(sample.items, base.lock.id), revised.lock.id),
    );
    expect(items).toHaveLength(sample.items.length);
    expect(items[0].id).not.toBe(sample.items[0].id);
    expect(items[0].lock.digest).toBe(base.lock.digest);
    const unchanged = await checkExercise(
      base,
      items,
      items.map(() => "一致"),
    );
    const modified = await checkExercise(
      revised,
      items,
      sample.after.map(classify),
    );
    expect(unchanged.every((v) => !v.issue && !v.differences.length)).toBe(
      true,
    );
    totals.push(...modified.map(classify));
    for (const [i, c] of items.entries()) {
      const result = await playCase(revised, c, signal());
      verifyDraft(revised, result.trial.draft);
      if (modified[i].issue) {
        expect(result.trial.steps.length).toBeLessThan(
          c.recording.steps.length,
        );
        expect(() => updateExpected(revised, c, result)).toThrow();
      } else if (modified[i].differences.length) {
        const updated = updateExpected(revised, c, result);
        expect(updated.lock).toEqual(revised.lock);
        expect(updated.id).toBe(c.id);
        expect(
          (await playCase(revised, updated, signal())).differences,
        ).toEqual([]);
        expect((await playCase(revised, c, signal())).differences).not.toEqual(
          [],
        );
      }
    }
  }
  expect(totals.filter((v) => v === "一致")).toHaveLength(13);
  expect(totals.filter((v) => v === "变化")).toHaveLength(8);
  expect(totals.filter((v) => v === "中断")).toHaveLength(10);
});

it("retains a mid-route fixed hand, rewinds the queue at a stopped action and leaves temporary replay unchanged", async () => {
  const p = starter("加权抽取");
  const { mod } = await compile(p);
  const trial = act(
    mod,
    act(mod, { ...newTrial(mod), mode: "fixed", pending: "6 6 4" }, name(), no),
    first,
    no,
  );
  const c = capture(mod, trial, "  海边  ");
  expect(c.name).toBe("海边");
  expect(c.recording.finished).toBe(false);
  const pending = await playCase(mod, c, signal());
  expect(pending.trial.pending).toBe("4");
  expect(pending.trial.draft.draws).toEqual(trial.draft.draws);
  expect(pending.trial.draft.draftId).not.toBe(trial.draft.draftId);
  p.def.tables.collections![0].rows[0].values!.chance = 8;
  const changed = (await compile(p)).mod;
  const stopped = await playCase(changed, c, signal());
  const previous = replay(changed, remember(mod, trial));
  expect(stopped.issue).toMatch(/第 2 步.*权重总和/);
  expect(stopped.trial.pending).toBe("6 6 4");
  expect(stopped.trial.draft.draws).toBeUndefined();
  expect(stopped.issue).toBe(previous.issue);
  expect(trial.draft.draws).toHaveLength(1);
  expect(trial.pending).toBe("4");
  expect(verdict(stopped).reached).toBe(1);
  expect(() => capture(mod, newTrial(mod), "空")).toThrow(/操作/);
});

it("the recorded random values work without any live roll and include point costs, refunds, changed balances and disappeared keys", async () => {
  const sample = await makeExercise(exercises[1]);
  const { mod } = await compile(sample.project);
  const trial = await playCase(mod, sample.items[0], signal());
  const t = trial.trial;
  expect(t.draft.snapshot.values.inspiration).toBe(65);
  const checkpoint = structuredClone(sample.items[0]);
  checkpoint.recording.steps.forEach((s) => (s.mode = "random"));
  checkpoint.recording.mode = "random";
  const random = vi.spyOn(crypto, "getRandomValues").mockImplementation(no);
  try {
    expect((await playCase(mod, checkpoint, signal())).differences).toEqual([]);
    expect(random).not.toHaveBeenCalled();
  } finally {
    random.mockRestore();
  }
  const r = sample.items[1].recording.expected;
  expect(r).toContainEqual(
    expect.objectContaining({ key: "pool:study:search", value: 2 }),
  );
  expect(r).toContainEqual(
    expect.objectContaining({ key: "pool:study:note", value: 6 }),
  );
  sample.project.def.rules.validation.spendAll = false;
  sample.project.def.rules.pool.budget = 10;
  sample.project.def.rules.pool.pricing = [{ from: 1, cost: 1 }];
  const changed = (await compile(sample.project)).mod;
  checkpoint.recording.expected.push({
    key: "value:former",
    label: "原内容",
    value: "失效项",
  });
  const result = await playCase(changed, checkpoint, signal());
  expect(result.issue).toBe("");
  expect(result.differences).toContainEqual({
    label: "研习点 · 余额",
    before: 0,
    after: 4,
  });
  expect(result.differences).toContainEqual({
    label: "原内容",
    before: "失效项",
    after: undefined,
  });
  expect(result.differences).toContainEqual(
    expect.objectContaining({
      label: expect.stringContaining("调查花费"),
      before: 6,
      after: 4,
    }),
  );
});

it("writes a review report with traceable versions, skipped cases and changes, without embedding inputs or random queues", async () => {
  const sample = await makeExercise(exercises[1]);
  const { mod } = await compile(sample.revised);
  const changed = verdict(await playCase(mod, sample.items[0], signal()));
  const report = JSON.parse(
    strFromU8(
      caseReport(mod, sample.items, new Map([[sample.items[0].id, changed]])),
    ),
  );
  expect(report).toMatchObject({ format: "tcw.test-report/1", mod: mod.lock });
  expect(report.cases[0]).toMatchObject({
    status: "变化",
    differences: [{ before: 7, after: 8, label: "调查" }],
    source: { version: "1.0.0" },
  });
  expect(report.cases[1]).toMatchObject({ status: "未复测" });
  expect(JSON.stringify(report)).not.toMatch(
    /录入|青屿|recording|pending|input\.set/,
  );
});

async function one() {
  const { mod } = await compile(starter("基础资料页"));
  const t = act(mod, act(mod, newTrial(mod), name("局部测试"), no), next, no);
  const c = capture(mod, t, "起始路线");
  return { mod, c, t, bytes: packCases([c], mod.lock.id) };
}

it("serializes a portable recipe only and validates every incoming field before it can enter the local library", async () => {
  const { mod, bytes } = await one();
  const raw = unzipSync(bytes);
  expect(Object.keys(raw)).toEqual(["trials.json"]);
  const json = strFromU8(raw["trials.json"]);
  expect(json).not.toMatch(
    /"draft(Id)?"|"receipts"|"published"|"cardData"|template\.pdf|"snapshot"/,
  );
  expect(json).toContain("局部测试");
  expect(() => unpackCases(bytes, "another.mod")).toThrow(/另一个规则包/);
  expect(() => unpackCases(new Uint8Array(1), mod.lock.id)).toThrow(/案例文件/);
  expect(() =>
    unpackCases(
      zipSync({ ...raw, "template.pdf": new Uint8Array() }),
      mod.lock.id,
    ),
  ).toThrow(/案例文件/);
  const edits: ((c: TrialCase) => void)[] = [
    (c) => (c.name = "   "),
    (c) => (c.lock.digest = "invalid"),
    (c) =>
      (c.recording.steps[0].action = {
        action: "edit.jump",
        payload: { target: "entry" },
      }),
    (c) =>
      Object.assign(c.recording.steps[0].action.payload, { script: "noop" }),
    (c) => Object.assign(c.recording, { draftId: "unexpected" }),
    (c) => (c.recording.steps[0].draws = [{ face: 7, sides: 6 }]),
    (c) => c.recording.expected.push(c.recording.expected[0]),
    (c) => (c.recording.steps = []),
  ];
  for (const mutate of edits) {
    const payload = JSON.parse(json);
    mutate(payload.cases[0]);
    const malformed = zipSync({
      "trials.json": strToU8(JSON.stringify(payload)),
    });
    expect(() => unpackCases(malformed, mod.lock.id)).toThrow(/案例文件/);
  }
});

it("uses the current package identifier for transport, preserving original case provenance after a project rename", async () => {
  const { mod, c } = await one();
  const renamed = "changed.package";
  const bytes = packCases([c], renamed);
  expect(unpackCases(bytes, renamed)[0].lock).toEqual(mod.lock);
  expect(() => unpackCases(bytes, mod.lock.id)).toThrow(/另一个规则包/);
});

it("merges without accidental replacement and never changes names or baselines on the existing objects", async () => {
  const { mod, t, c, bytes } = await one();
  const original = structuredClone(c);
  const payload = unpackCases(bytes, mod.lock.id);
  expect(mergeCases([c], payload)).toMatchObject({
    added: 0,
    skipped: 1,
    renamed: 0,
  });
  const another = capture(mod, t, "不同的名称");
  const imported = mergeCases(
    [],
    unpackCases(packCases([c, another], mod.lock.id), mod.lock.id),
  );
  expect(imported.items.map((e) => e.name)).toEqual([c.name, another.name]);
  payload[0].recording.expected[0].value = "新版";
  const merged = mergeCases([c], payload);
  expect(merged.items[1].name).toBe("起始路线 (2)");
  expect(mergeCases(merged.items, payload)).toMatchObject({
    added: 0,
    skipped: 1,
  });
  expect(merged.items[1].id).not.toBe(c.id);
  expect(merged).toMatchObject({ added: 1, skipped: 0, renamed: 1 });
  expect(c).toEqual(original);
  expect(nameIssue(" 起始路线 ", [c])).toContain("同名");
  expect(nameIssue(c.name, [c], c.id)).toBe("");
  expect(() => checkBook(Array(maxCases + 1).fill(c))).toThrow(/最多保存/);
  expect(() =>
    capture(mod, { ...t, steps: Array(maxSteps + 1).fill(t.steps[0]) }, "超长"),
  ).toThrow(/最多记录/);
});

it("aborts a suite between cases and starting a cancelled replay consumes nothing", async () => {
  const { mod, c } = await one();
  const abort = new AbortController();
  const seen: Verdict[] = [];
  const run = playSuite(
    mod,
    [c, { ...c, id: "next" }],
    abort.signal,
    (_, r) => {
      seen.push(r);
      abort.abort();
    },
  );
  await expect(run).rejects.toThrow();
  expect(seen.map(classify)).toEqual(["一致"]);
  await expect(playCase(mod, c, abort.signal)).rejects.toThrow();
});

it("ignores differences in object-key order across file tools while checking the exact end position", async () => {
  const sample = await makeExercise(exercises[3]);
  const { mod } = await compile(sample.project);
  const item = structuredClone(sample.items[0]);
  for (const step of item.recording.steps) {
    if (step.hand)
      step.hand = {
        weighted: step.hand.weighted,
        rows: step.hand.rows,
        round: step.hand.round,
      };
    step.groups = step.groups.map((g) => ({
      pair: g.pair,
      count: g.count,
      id: g.id,
      target: g.target,
      record: g.record,
    }));
  }
  expect(classify(verdict(await playCase(mod, item, signal())))).toBe("一致");
  item.recording.finished = false;
  expect((await playCase(mod, item, signal())).issue).toContain("复测终点");
});
