import { beforeAll, describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { campaignExamples } from "../examples/cases/campaign";
import { layerKit } from "../examples/cases/layers";
import {
  verifyCampaign,
  creatingCampaign,
  appendSession,
  unpackCampaign,
  packCampaign,
  mergeCampaign,
  admissionIssue,
  logText,
  campaignBalances,
  editNotes,
  availableSession,
  sessionLink,
  localCampaign,
  findLock,
  claimed,
} from "../src/campaign";
import { dispatch, type Action, type Draft } from "../src/engine";
import type { CampaignConfig, CampaignSession } from "../src/contracts";
import { beginGrowth, growthBill } from "../src/growth";
import { verifyReserved, reservedAfterRestore } from "../src/growthChecks";
import {
  packCharacter,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "../src/backup";

let ex: Awaited<ReturnType<typeof campaignExamples>>;
beforeAll(async () => {
  ex = await campaignExamples();
});
const version = (bytes: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(bytes)["manifest.json"])).specVersion;
const roleId = "local.member.a";
const done: Action = { action: "growth.commit", payload: {} };
const grant = (amount: number): Action => ({
  action: "growth.set",
  payload: { target: "note", amount },
});
describe("local campaign files and session ledger", () => {
  it("replays every session individually, including depletion, exact cap and corrections", () => {
    const { mod, initial, first, second, arrival } = ex;
    expect([...campaignBalances(initial).values()]).toEqual([6, 10]);
    expect([...campaignBalances(first.config).values()]).toEqual([4, 9]);
    expect([...campaignBalances(second.config).values()]).toEqual([7, 5]);
    const all = { ...arrival, changes: [{ resource: "oil", delta: -6 }] };
    const depleted = appendSession(localCampaign(initial), all, mod);
    const full = appendSession(
      depleted,
      { ...all, id: "back", changes: [{ resource: "oil", delta: 8 }] },
      mod,
    );
    expect(campaignBalances(full.config).get("oil")).toBe(8);
    const invalid = structuredClone(second.config);
    invalid.sessions[0].changes[0].delta = -7;
    expect(() => verifyCampaign(invalid, mod)).toThrow("结余为 -1");
    expect(() =>
      appendSession(
        second,
        { ...arrival, id: "high", changes: [{ resource: "oil", delta: 2 }] },
        mod,
      ),
    ).toThrow("允许范围");
    expect(second.config.sessions.length).toBe(2);
  });
  it("validates strict text, numeric boundaries, calendar dates, new sessions and declared resources", () => {
    const { mod, first } = ex;
    const bad: ((c: CampaignConfig) => void)[] = [
      (c) => (c.name = " "),
      (c) => (c.name = "bad\nname"),
      (c) => (c.revision = 1),
      (c) => (c.resources[1].label = "灯油"),
      (c) => (c.resources[1].id = "oil"),
      (c) => (c.resources[0].cap = 1),
      (c) => (c.resources[0].initial = -1),
      (c) => (c.sessions[0].date = "2025-02-29"),
      (c) => (c.sessions[0].changes[0].delta = 0),
      (c) => (c.sessions[0].changes[0].resource = "ghost"),
      (c) => c.sessions[0].changes.push({ resource: "oil", delta: 1 }),
      (c) => {
        c.sessions.push(c.sessions[0]);
        c.revision++;
      },
      (c) => (c.sessions[0].title = "  "),
      (c) => (c.admission = { record: "insight", minimum: 10, maximum: 9 }),
      (c) => (c.admission = { record: "insight" }),
      (c) => (c.admission = { record: "unknown", minimum: 1 }),
      (c) => (c.sessions[0].allowance = 3),
    ];
    for (const edit of bad) {
      const c = structuredClone(first.config);
      edit(c);
      expect(() => verifyCampaign(c, mod)).toThrow();
    }
    const leap = structuredClone(first.config);
    leap.sessions[0].date = "2024-02-29";
    verifyCampaign(leap, mod);
    expect(() => unpackCampaign(new Uint8Array([0xff]))).toThrow("无法读取");
    expect(() => unpackCampaign(new Uint8Array(12_000_001))).toThrow("12 MB");
  });
  it("keeps the public projection separate from membership, notes, roles and exact local package bytes", () => {
    const { first, mod } = ex;
    const privateCopy = editNotes(
      { ...first, members: [roleId], logs: true },
      "courtyard",
      "只给主持人看的私密记录",
    );
    const content = packCampaign(privateCopy.config);
    const text = new TextDecoder().decode(content);
    expect(text).not.toContain("只给主持人");
    expect(text).not.toContain(roleId);
    expect(text).not.toContain("青屿");
    expect(Object.keys(JSON.parse(text))).not.toContain("members");
    expect(unpackCampaign(content)).toEqual(first.config);
    expect(
      mergeCampaign(undefined, unpackCampaign(content), mod),
    ).toMatchObject({ members: [], notes: {}, logs: false, rev: 1 });
    const leak = { ...first.config, notes: privateCopy.notes };
    expect(() => packCampaign(leak)).toThrow();
    expect(() =>
      unpackCampaign(new TextEncoder().encode(JSON.stringify(leak))),
    ).toThrow("字段");
    const rows = [
      {
        role: "青屿",
        session: "courtyard",
        version: 2,
        description: "灵感 +4",
      },
    ];
    expect(logText(privateCopy, rows, false)).toContain("青屿 · V2");
    expect(logText(privateCopy, rows, false)).not.toContain("只给主持人");
    expect(logText(privateCopy, rows, true)).toContain("只给主持人");
    expect(logText({ ...privateCopy, logs: false }, rows, true)).not.toContain(
      "只给主持人",
    );
    expect(editNotes(privateCopy, "courtyard", "").notes).toEqual({});
    expect(() => editNotes(first, "courtyard", "禁止")).toThrow("日志");
  });
  it("applies append-only updates without replacing local data, including archived status, and catches divergent histories", () => {
    const { mod, first, second } = ex;
    const local = {
      ...first,
      rev: 9,
      members: [roleId],
      logs: true,
      notes: { courtyard: "秘密" },
      archived: true as const,
    };
    const updated = mergeCampaign(local, second.config, mod);
    expect(updated).toEqual({ ...local, config: second.config, rev: 10 });
    expect(() => mergeCampaign(updated, first.config, mod)).toThrow("较新");
    expect(() => mergeCampaign(updated, second.config, mod)).toThrow(
      "已在本机",
    );
    for (const edit of [
      (d: CampaignConfig) => (d.sessions[0].summary = "改写"),
      (d: CampaignConfig) => (d.sessions[0].allowance = 2),
      (d: CampaignConfig) => (d.resources[0].initial = 5),
      (d: CampaignConfig) => (d.onlySessions = false),
    ]) {
      const next = structuredClone(second.config);
      edit(next);
      expect(() => mergeCampaign(local, next, mod)).toThrow("冲突");
    }
    expect(() => appendSession(updated, { ...ex.watch, id: "z" }, mod)).toThrow(
      "归档",
    );
  });
  it("locks exact package digests and all extension selections, with non-growth rules remaining usable", async () => {
    const kit = await layerKit();
    const d = creatingCampaign(kit.mod);
    d.name = "渡口";
    expect(d.onlySessions).toBe(false);
    verifyCampaign(d, kit.mod);
    const back = unpackCampaign(packCampaign(d));
    expect(back.lock.recipe).toEqual(kit.mod.lock.recipe);
    expect(findLock([kit.base.mod.lock], back)).toBeUndefined();
    expect(findLock([kit.mod.lock], back)).toEqual(kit.mod.lock);
    const altered = structuredClone(back);
    altered.lock.recipe!.resolutions[0].use = kit.charts.lock.id;
    expect(findLock([kit.mod.lock], altered)).toBeUndefined();
    expect(() => verifyCampaign(altered, kit.mod)).toThrow("完全一致");
    expect(() =>
      verifyCampaign({ ...back, onlySessions: true }, kit.mod),
    ).toThrow("不支持");
    expect(() =>
      appendSession(localCampaign(back), { ...ex.watch, changes: [] }, kit.mod),
    ).toThrow("额度");
    const event: CampaignSession = {
      id: "walk",
      date: "2026-12-30",
      title: "岸上巡查",
      summary: "",
      changes: [],
    };
    expect(
      appendSession(localCampaign(back), event, kit.mod).config.sessions,
    ).toHaveLength(1);
    expect(() => sessionLink(back, event)).toThrow("没有开放");
  });
  it("applies admission to a newcomer, permits a returning member after legitimate growth, and catches mismatched session history", () => {
    const { first, role, mod, member, complete, source } = ex;
    expect(admissionIssue(first.config, mod, role)).toBe("");
    expect(admissionIssue(first.config, mod, complete)).toContain("当前为 13");
    expect(admissionIssue(first.config, mod, member)).toBe("");
    expect(admissionIssue(first.config, mod, source.role)).toContain(
      "精确规则版本",
    );
    const changed = structuredClone(first.config);
    changed.sessions[0].title = "别的冒险";
    expect(admissionIssue(changed, mod, member)).toContain("不一致");
    const min = structuredClone(first.config);
    min.admission!.minimum = 10;
    expect(admissionIssue(min, mod, role)).toContain("10 至 12");
  });
});
describe("campaign-linked growth", () => {
  it("checks membership, version, archived state, one use per session and frozen allowances on replay", () => {
    const { first, mod, role, member, entry, arrival, step, invited } = ex;
    const c = { ...first, members: [role.draftId] };
    const choice = {
      id: c.id,
      localId: c.localId,
      sessionId: arrival.id,
      revision: c.rev,
    };
    expect(availableSession(c, role, choice)).toEqual(
      sessionLink(c.config, arrival),
    );
    expect(() => availableSession(first, role, choice)).toThrow("确认角色");
    expect(() =>
      availableSession({ ...c, archived: true }, role, choice),
    ).toThrow("确认角色");
    expect(() => availableSession({ ...c, rev: 12 }, role, choice)).toThrow(
      "更新",
    );
    expect(() =>
      availableSession({ ...c, localId: "new-instance" }, role, choice),
    ).toThrow("更新");
    expect(() => availableSession(c, member, choice)).toThrow("已使用");
    expect(claimed(member, c.id, arrival.id)).toBe(true);
    expect(() =>
      beginGrowth(mod, member, undefined, sessionLink(c.config, arrival)),
    ).toThrow("已使用");
    expect(growthBill(mod, entry).remaining).toBe(1);
    expect(growthBill(mod, invited).remaining).toBe(0);
    expect(() => step(entry, grant(2))).toThrow("最多可用 1");
    const next = step(step(entry, grant(1)), done);
    expect(next.advances![0].session).toBe(arrival.title);
    expect(next.advances![0].campaign!.title).toBe(arrival.title);
    verifyCharacter(mod, next, true);
  });
  it("keeps a zero-cost option available under a zero allowance without letting paid checks consume dice", () => {
    const { mod, role, first, arrival, step, run } = ex;
    const link = sessionLink(first.config, { ...arrival, allowance: 0 });
    const d = beginGrowth(mod, role, undefined, link);
    expect(() => step(d, run("insight"))).toThrow("不足");
    const free = step(step(d, run("investigate"), [8]), done);
    expect(free.snapshot.values.investigate).toBe(6);
    verifyCharacter(mod, free, true);
    const costly = structuredClone(mod);
    costly.rules.growth!.targets[1].cost = 1;
    const changed = structuredClone(first.config);
    changed.sessions[0].allowance = 0;
    expect(() => verifyCampaign(changed, costly)).toThrow("不足");
  });
  it("binds cancelled tests to the original session and persists them in full, snapshot, history and restored archives", async () => {
    const { role, mod, watch, arrival, second, member, invited, bytes } = ex;
    const held = reservedAfterRestore(member, role);
    expect(held).toEqual(invited.growthDraft!.checks);
    expect(held![0].campaign).toEqual(sessionLink(second.config, arrival));
    const same = beginGrowth(mod, role, held);
    expect(same.growthDraft!.campaign).toEqual(held![0].campaign);
    expect(() =>
      beginGrowth(mod, role, held, sessionLink(second.config, watch)),
    ).toThrow("旧塔点灯");
    for (const rules of [undefined, bytes]) {
      for (const [d, final, checks] of [
        [role, true, held],
        [invited, false, undefined],
        [member, true, undefined],
      ] as const) {
        const packed = packCharacter(d, final, rules, undefined, checks);
        expect(version(packed)).toBe("0.7.0");
        const read = unpackCharacter(packed);
        expect(read.reserved).toEqual(checks);
        await verifyBackup(read, bytes);
      }
    }
    const full = packCharacter(
      role,
      true,
      bytes,
      {
        ancestors: [
          { at: 1, draft: role },
          { at: 2, draft: member },
        ],
        stamp: { at: 3, restoredFrom: 1 },
      },
      held,
    );
    expect(version(full)).toBe("0.7.0");
    await verifyBackup(unpackCharacter(full), bytes);
    const tamper = structuredClone(held)!;
    tamper[0].campaign!.allowance = 0;
    expect(() => verifyReserved(mod, role, tamper)).toThrow("原场次额度");
    const other = structuredClone(invited);
    other.growthDraft!.campaign!.sessionId = watch.id;
    expect(() => verifyCharacter(mod, other, false)).toThrow("另一场");
  });
  it("does not let a tampered allowance, repeated session or invalid date pass character verification", () => {
    const { mod, member, second, watch, step } = ex;
    const link = sessionLink(second.config, watch);
    const d = step(
      step(beginGrowth(mod, member, undefined, link), grant(1)),
      done,
    );
    verifyCharacter(mod, d, true);
    const edit = (fn: (d: Draft) => void) => {
      const copy = structuredClone(d);
      fn(copy);
      return copy;
    };
    expect(() =>
      verifyCharacter(
        mod,
        edit((v) => (v.advances![1].campaign!.allowance = 3)),
        true,
      ),
    ).toThrow("额度");
    expect(() =>
      verifyCharacter(
        mod,
        edit((v) => (v.advances![1].campaign!.date = "2026-13-01")),
        true,
      ),
    ).toThrow("场次");
    expect(() =>
      verifyCharacter(
        mod,
        edit((v) => (v.advances![1].campaign = v.advances![0].campaign)),
        true,
      ),
    ).toThrow("重复成长");
    expect(() =>
      verifyCharacter(
        mod,
        edit((v) => (v.advances![1].campaign!.allowance = 0)),
        true,
      ),
    ).toThrow("不足");
    const req = {
      ...grant(1),
      draftId: d.draftId,
      expectedRevision: d.revision,
      actionId: "new",
    };
    expect(() => dispatch(mod, d, req, () => 1, true)).toThrow("请先");
  });
});
