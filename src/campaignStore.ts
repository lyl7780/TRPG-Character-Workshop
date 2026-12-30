import { db, memberOf } from "./workshopDb";
import { beginEdit, installed, restore, type Workspace } from "./storage";
import { create } from "./engine";
import { verifyCharacter } from "./backup";
import { revisionList } from "./revisions";
import { characterName, numericLabel } from "./data";
import { growthCost } from "./growth";
import { sameLock } from "./packageLocks";
import type { CampaignConfig, CampaignSession, Mod } from "./contracts";
import {
  type Campaign,
  type CampaignResult,
  admissionIssue,
  appendSession,
  editNotes,
  mergeCampaign,
  membership,
  packCampaign,
  verifyCampaign,
  unpackCampaign,
} from "./campaign";

export function campaignList() {
  return db.campaigns
    .toArray()
    .then((list) =>
      list.sort(
        (a, b) =>
          Number(!!a.archived) - Number(!!b.archived) ||
          a.config.name.localeCompare(b.config.name, "zh-CN"),
      ),
    );
}
type Preview = {
  config: CampaignConfig;
  local?: Campaign;
  mod?: Mod;
  problem?: string;
};
export async function inspectCampaign(file: File): Promise<Preview> {
  if (file.size > 12_000_000) throw Error("战役配置超过 12 MB。");
  const config = unpackCampaign(new Uint8Array(await file.arrayBuffer()));
  const local = await db.campaigns.get(config.id);
  const row = await db.catalog.get(config.lock.digest);
  if (!row || !sameLock(row, config.lock))
    return {
      config,
      local,
      problem:
        "缺少完全匹配的规则包，请先到规则库安装下方指定的版本，再重新导入战役。",
    };
  const mod = await installed(row.digest);
  try {
    mergeCampaign(local, config, mod);
    return { config, local, mod };
  } catch (error) {
    return {
      config,
      local,
      problem: error instanceof Error ? error.message : "无法更新战役。",
    };
  }
}
function stale(): never {
  throw Error("战役已在其他窗口更新或移除，请刷新后重试。");
}
async function current(c: Campaign) {
  const record = await db.campaigns.get(c.id);
  if (!record || record.localId !== c.localId || record.rev !== c.rev)
    return stale();
  return record;
}
async function requirePackage(mod: Mod) {
  const entry = await db.catalog.get(mod.lock.digest);
  if (
    !entry ||
    !sameLock(mod.lock, entry) ||
    !(await db.packages.get(entry.digest))
  )
    throw Error("本机已找不到这份规则，请先在规则库中重新安装。");
}
export async function acceptCampaign(
  config: CampaignConfig,
  previous?: Campaign,
) {
  const mod = await installed(config.lock.digest);
  return db.transaction(
    "rw",
    db.campaigns,
    db.catalog,
    db.packages,
    async () => {
      await requirePackage(mod);
      const local = await db.campaigns.get(config.id);
      if (
        local?.localId !== previous?.localId ||
        local?.rev !== previous?.rev ||
        local?.id !== previous?.id
      )
        return stale();
      const saved = mergeCampaign(local, config, mod);
      packCampaign(saved.config);
      await db.campaigns.put(saved);
      return saved;
    },
  );
}

export type CampaignAction =
  | { action: "append"; session: CampaignSession }
  | { action: "log"; session: string; text: string }
  | { action: "logs"; enabled: boolean }
  | { action: "archive"; archived: boolean }
  | { action: "join" | "leave"; role: string };
export async function updateCampaign(c: Campaign, action: CampaignAction) {
  const mod =
    action.action === "join" || action.action === "append"
      ? await installed(c.config.lock.digest)
      : undefined;
  return db.transaction(
    "rw",
    [
      db.campaigns,
      db.drafts,
      db.versions,
      db.journals,
      db.organizer,
      db.catalog,
      db.packages,
    ],
    async () => {
      const local = await current(c);
      if (mod) await requirePackage(mod);
      let next: Campaign = { ...local, rev: local.rev + 1 };
      if (
        local.archived &&
        action.action !== "archive" &&
        action.action !== "leave"
      )
        throw Error("请先恢复已归档的战役。");
      switch (action.action) {
        case "append":
          next = appendSession(local, action.session, mod!);
          packCampaign(next.config);
          break;
        case "log":
          next = editNotes(local, action.session, action.text);
          break;
        case "logs":
          next.logs = action.enabled;
          break;
        case "archive":
          if (action.archived) next.archived = true;
          else delete next.archived;
          break;
        case "join": {
          if (await memberOf(action.role))
            throw Error("该角色已加入战役，请先移出原战役。");
          const d = await db.versions.get(action.role);
          if (
            !d ||
            (await db.drafts.get(action.role)) ||
            ((await db.organizer.get(action.role))?.location ?? "current") !==
              "current"
          )
            throw Error("请先将角色成卡、结束编辑或移回当前仓库。");
          const held = (await db.journals.get(action.role))?.reserved;
          const issue = admissionIssue(local.config, mod!, d, held);
          if (issue) throw Error(issue);
          verifyCharacter(mod!, d, true);
          next.members = [...local.members, action.role];
          break;
        }
        case "leave": {
          if (!local.members.includes(action.role)) return stale();
          if ((await db.drafts.get(action.role))?.growthDraft)
            throw Error("请先确认或取消该角色的成长，再移出战役。");
          next.members = local.members.filter((id) => id !== action.role);
          break;
        }
      }
      await db.campaigns.put(next);
      return next;
    },
  );
}
export async function deleteCampaign(c: Campaign) {
  await db.transaction("rw", db.campaigns, async () => {
    const local = await current(c);
    if (!local.archived || local.members.length)
      throw Error("请先移出所有成员并归档，角色会保留在仓库。");
    await db.campaigns.delete(c.id);
  });
}
export async function startInCampaign(c: Campaign): Promise<Workspace> {
  const mod = await installed(c.config.lock.digest);
  return db.transaction(
    "rw",
    [db.campaigns, db.catalog, db.packages, db.drafts, db.active, db.recent],
    async () => {
      const local = await current(c);
      if (local.archived) throw Error("请先恢复已归档的战役。");
      verifyCampaign(local.config, mod);
      await requirePackage(mod);
      const draft = create(mod, crypto.randomUUID());
      await db.drafts.add(draft);
      const next = {
        ...local,
        rev: local.rev + 1,
        members: [...local.members, draft.draftId],
      };
      await db.campaigns.put(next);
      await db.recent.put(Date.now(), draft.draftId);
      await db.active.put(draft.draftId, "last");
      return { mod, draft, version: 0, campaign: membership(next) };
    },
  );
}
export async function campaignGrowth(
  c: Campaign,
  who: string,
  sessionId: string,
) {
  const ws = await restore(who, false);
  if (!ws) throw Error("角色已移除。");
  return beginEdit(ws, "growth", {
    id: c.id,
    localId: c.localId,
    sessionId,
    revision: c.rev,
  });
}

export async function campaignResults(c: Campaign): Promise<CampaignResult[]> {
  const mod = await installed(c.config.lock.digest);
  return db.transaction(
    "r",
    db.campaigns,
    db.versions,
    db.organizer,
    db.journals,
    async () => {
      const party = await current(c);
      const results: CampaignResult[] = [];
      for (const id of party.members) {
        const info = await db.organizer.get(id);
        if (info?.location === "trash") continue;
        const head = await db.versions.get(id);
        if (!head || !sameLock(head.lock, party.config.lock)) continue;
        const versions = revisionList(head, await db.journals.get(id));
        const seen = new Set<number>();
        const active = new Set(head.advances?.map((t) => t.revision));
        for (const [i, v] of versions.entries()) {
          for (const t of v.draft.advances ?? []) {
            if (
              !t.campaign ||
              t.campaign.campaignId !== party.id ||
              seen.has(t.revision)
            )
              continue;
            seen.add(t.revision);
            const change = t.entries
              .map((e) => {
                const label = numericLabel(mod, e.record);
                return (
                  label +
                  (e.amount
                    ? " +" + e.amount
                    : "declined" in e && e.declined
                      ? " 已放弃提升"
                      : "check" in e && e.check.reward
                        ? " 已达上限"
                        : " 未通过")
                );
              })
              .join("、");
            results.push({
              session: t.campaign.sessionId,
              role: info?.alias || characterName(head.snapshot),
              version: i + 1,
              description:
                (active.has(t.revision) ? "" : "历史记录 · ") +
                change +
                " · 消耗 " +
                growthCost(t) +
                " " +
                mod.rules.growth!.label,
            });
          }
        }
      }
      return results;
    },
  );
}
