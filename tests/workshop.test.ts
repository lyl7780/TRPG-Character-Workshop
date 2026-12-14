import { editDraft, appendRevision, changes } from "../src/revisions";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateDice } from "../src/dice";
import { loadMod } from "../src/loader";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { run, complete } from "./scenario";

const bytes = readFileSync("public/starlight.trpgmod");
const sample = await loadMod(bytes);
function roll(text: string, ...values: number[]) {
  return evaluateDice(text, () => values.shift()!);
}
describe("Dice tool", () => {
  it("DICE-01 preserves stable discard order", () => {
    const result = roll("4d6kh3", 6, 2, 4, 5);
    expect(result.total).toBe(15);
    expect(result.groups[0].dice[1]).toMatchObject({ kept: false, face: 2 });
    expect(roll("3d8kl1", 6, 4, 4).groups[0].dice.map((d) => d.kept)).toEqual([
      false,
      true,
      false,
    ]);
  });
  it("DICE-02 handles precedence, die defaults and unary signs", () => {
    expect(roll("(2d6+6)*5", 2, 5).total).toBe(65);
    expect(roll("D100 - 3 * (d6 + 2) / 2", 100, 4).total).toBe(91);
    expect(roll("-d20+3", 13).total).toBe(-10);
  });
  it("DICE-05 bounds chains and tracks extras", () => {
    const result = roll("d6!", 6, 6, 1);
    expect(result.total).toBe(13);
    expect(result.groups[0].dice[2].extra).toBe(true);
    expect(() => evaluateDice("1d6!", () => 6)).toThrow("爆骰");
  });
  it("rejects invalid input before drawing and bounds arithmetic", () => {
    for (const x of [
      "1d6+2d8kh3",
      "d6foo",
      "d6+d1",
      "d6+",
      "0d20",
      "99d6+2d4",
      "d6(1)",
    ]) {
      let count = 0;
      expect(() => evaluateDice(x, () => ++count)).toThrow();
      expect(count).toBe(0);
    }
    expect(() => roll("d6/0", 1)).toThrow("除以零");
  });
});
describe("Character archives", () => {
  it("roundtrips pending and completed snapshots without carrying local action receipts", async () => {
    for (const [d, final] of [
      [run(sample).draft, false],
      [complete(sample), true],
    ] as const) {
      const data = unpackCharacter(
        packCharacter(d, final, final ? bytes : undefined),
      );
      expect(data.draft.receipts).toEqual({});
      expect(data.draft.snapshot).toEqual(
        JSON.parse(JSON.stringify(d.snapshot)),
      );
      expect(data.final).toBe(final);
      expect(!!data.bytes).toBe(final);
      await verifyBackup(data, data.bytes ?? bytes);
    }
  });
  it("rejects invalid locks, false formal status, and altered snapshots", async () => {
    const archive = packCharacter(run(sample).draft, false);
    for (const change of ["lock", "state", "summary"]) {
      const data = unpackCharacter(archive);
      if (change === "lock") data.draft.lock.digest = "0".repeat(64);
      if (change === "state") data.final = true;
      if (change === "summary") data.draft.snapshot.remaining = 1;
      await expect(verifyBackup(data, bytes)).rejects.toThrow();
    }
    expect(() => unpackCharacter(bytes)).toThrow();
  });
});
describe("revision integrity", () => {
  it("protects a formal head from pending changes, including the original roll", () => {
    const head = complete(sample);
    const edit = editDraft(sample, head);
    expect(edit.receipts).toEqual({});
    expect(edit.rolls).toEqual(head.rolls);
    edit.inputs.name = "苏遥";
    edit.snapshot.fields[0].value = "苏遥";
    expect(head.inputs.name).toBe("林澈");
    expect(changes(head, edit)).toEqual([
      { label: "姓名", before: "林澈", after: "苏遥" },
    ]);
  });
  it("rejects corrupted ancestors and impossible restore links", async () => {
    const d = complete(sample);
    const j = appendRevision(d, undefined, 1234);
    const history = { ancestors: j.past, stamp: j.head };
    const data = unpackCharacter(packCharacter(d, true, bytes, history));
    data.history!.ancestors[0].draft.snapshot.remaining = 80;
    await expect(verifyBackup(data, bytes)).rejects.toThrow(
      "SAVE_SNAPSHOT_INVALID",
    );
    expect(() =>
      unpackCharacter(
        packCharacter(d, true, bytes, {
          ...history,
          stamp: { at: 1234, restoredFrom: 2 },
        }),
      ),
    ).toThrow("版本日期或来源有误");
  });
});
