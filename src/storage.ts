import { collision, partsOf, sameLock } from "./packageLocks";
import { allSubflows } from "./subflows";
import { characterName, openTables } from "./data";
import Dexie from "dexie";
import { db, memberOf } from "./workshopDb";
import {
  admissionIssue,
  availableSession,
  reservedSessionIssue,
  membership,
  sameSession,
  sessionLink,
  type SessionChoice,
} from "./campaign";
import {
  type Draft,
  type Request,
  create,
  dispatch,
  editRoute,
  current,
  verifyDraft,
} from "./engine";
import { beginGrowth, growthBase, requireGrowthBase } from "./growth";
import {
  verifyReserved,
  resumeChecks,
  reservedAfterRestore,
} from "./growthChecks";
import type { Lock, Mod, GrowthAttempt } from "./contracts";
import { isUpgrade, compareVersions, previewMigration } from "./migration";
import { loadMod } from "./loader";
import { randomFace, evaluateDice, type DiceRecord } from "./dice";
import {
  type Backup,
  verifyBackup,
  packCharacter,
  verifyCharacter,
} from "./backup";

import {
  appendRevision,
  editDraft,
  revisionList,
  type Timeline,
  type Revision,
} from "./revisions";
export type Journal = Timeline & { editToken?: string };
export type Workspace = {
  mod: Mod;
  draft: Draft;
  version: number;
  editToken?: string;
  base?: Draft;
  campaign?: ReturnType<typeof membership>;
  reserved?: GrowthAttempt[];
};
export type Location = "current" | "archive" | "trash";
export type Organizer = {
  location: Location;
  favorite: boolean;
  alias?: string;
  tags?: string[];
  migratedFrom?: { rule: string; version: number };
};
const defaults: Organizer = { location: "current", favorite: false };

export type Entry = Mod["lock"] & {
  extendable?: true;
  name: string;
  description: string;
  license: string;
  steps: { node: string; label: string }[];
  subflows?: { id: string; title: string; count: number }[];
};
export function callProgress(d: Draft, entry?: Entry) {
  const frame = d.subflow?.frames.at(-1);
  if (!frame) return "";
  const sub = entry?.subflows?.find((f) => f.id === frame.flow);
  return (
    (sub?.title ?? "子流程") +
    " · 第 " +
    (frame.index + 1) +
    (sub ? " / " + sub.count : "") +
    " 步"
  );
}
export type Card = Organizer & {
  draft: Draft;
  final: boolean;
  version: number;
  reserved?: GrowthAttempt[];
  touched: number;
};
export type ToolRoll = DiceRecord & { id?: number; at: number };
function numberOf(head: Draft | undefined, j?: Journal) {
  return head ? (j?.past.length ?? 0) + 1 : 0;
}

export async function organize(id: string, change: Partial<Organizer>) {
  await db.transaction("rw", db.organizer, db.active, async () => {
    const old = (await db.organizer.get(id)) ?? defaults;
    await db.organizer.put({ ...old, ...change }, id);
    if (
      change.location &&
      change.location !== "current" &&
      (await db.active.get("last")) === id
    )
      await db.active.delete("last");
  });
}

function entry(m: Mod): Entry {
  const { name, description, license } = m.manifest;
  const steps = m.flows.nodes.some((n) => n.type === "branch")
    ? m.flows.nodes.flatMap((n) =>
        n.type === "page" || n.type === "notice"
          ? [
              {
                node: n.id,
                label:
                  n.type === "notice"
                    ? n.title
                    : m.pages.find((p) => p.id === n.page)!.title,
              },
            ]
          : [],
      )
    : editRoute(m).map(({ id, title }) => ({
        node: id,
        label: title,
      }));
  return {
    ...m.lock,
    ...(!m.lock.recipe && openTables(m).length
      ? { extendable: true as const }
      : {}),
    name,
    description,
    license,
    steps,
    ...(m.flows.subflows
      ? {
          subflows: allSubflows(m).map((f) => ({
            id: f.id,
            title: f.title,
            count: f.steps.length,
          })),
        }
      : {}),
  };
}
export async function installedTemplates() {
  return (await db.catalog.toArray()).filter((m) => !m.recipe);
}
export async function templateBytes(digest: string) {
  const bytes = await db.packages.get(digest);
  if (!bytes || (await loadMod(bytes)).lock.digest !== digest)
    throw Error("本机规则已移除或校验失败");
  return bytes;
}
async function indexPackages() {
  const known = new Set(await db.catalog.toCollection().primaryKeys());
  const warnings: string[] = [];
  // Older databases have the actual locked packages but no searchable index.
  for (const key of await db.packages.toCollection().primaryKeys()) {
    if (known.has(key)) continue;
    try {
      const mod = await installed(key);
      await db.transaction("rw", db.packages, db.catalog, async () => {
        if (await db.packages.get(key)) await db.catalog.put(entry(mod));
      });
    } catch {
      warnings.push("无法读取原规则包 " + key.slice(0, 12) + "，已保留存档。");
    }
  }
  return warnings;
}

function compareEntries(a: Entry, b: Entry) {
  return a.id.localeCompare(b.id) || compareVersions(b.version, a.version);
}
// A player preview only queries locally installed releases. Never fetch
// an upgrade from the network or touch the active character on discovery.
export async function installedVersions(id: string) {
  const entries = await db.catalog
    .where("[id+version]")
    .between([id, Dexie.minKey], [id, Dexie.maxKey])
    .toArray();
  return entries.sort(compareEntries);
}
export async function packageIndex(id: string) {
  const warnings = await indexPackages();
  const catalog = await db.catalog.toArray();
  const pinned = catalog
    .flatMap((row) => partsOf(row).slice(1))
    .filter((item) => item.id === id);
  return {
    entries: catalog.filter((m) => m.id === id).sort(compareEntries),
    pinned,
    warnings,
  };
}

// Only the counts go to Studio. Never transfer the character contents or
// load the full version history, and count work in progress on a card once.
export function packageUsage(id: string) {
  return db.transaction("r", db.drafts, db.versions, async () => {
    const counted = new Set<string>();
    const counts = new Map<string, number>();
    const tally = ({ draftId, lock }: Draft) => {
      if (lock.id !== id || counted.has(draftId)) return;
      counted.add(draftId);
      counts.set(lock.digest, (counts.get(lock.digest) ?? 0) + 1);
    };
    await db.drafts.each(tally);
    await db.versions.each(tally);
    return counts;
  });
}

export async function library() {
  const warnings = await indexPackages();
  return db.transaction(
    "r",
    [
      db.catalog,
      db.drafts,
      db.versions,
      db.recent,
      db.journals,
      db.organizer,
      db.campaigns,
    ],
    async () => {
      const drafts = await db.drafts.toArray();
      const heads = new Map(
        (await db.versions.toArray()).map((d) => [d.draftId, d]),
      );
      const ids = [
        ...new Set([...drafts.map((d) => d.draftId), ...heads.keys()]),
      ];
      const pending = new Map(drafts.map((d) => [d.draftId, d]));
      const journals = await db.journals.bulkGet(ids);
      const labels = await db.organizer.bulkGet(ids);
      const cards: Card[] = ids.map((id, i) => {
        const head = heads.get(id);
        return {
          ...(labels[i] ?? defaults),
          draft: pending.get(id) ?? head!,
          final: !pending.has(id),
          version: numberOf(head, journals[i]),
          reserved: journals[i]?.reserved,
          touched: 0,
        };
      });
      const times = await db.recent.bulkGet(cards.map((c) => c.draft.draftId));
      cards.forEach((card, i) => (card.touched = times[i] ?? 0));
      const entries = await db.catalog.toArray();
      entries.sort(compareEntries);
      return {
        entries,
        campaignCount: await db.campaigns.count(),
        cards: cards.sort((a, b) => b.touched - a.touched),
        warnings,
      };
    },
  );
}
export async function installed(digest: string) {
  const data = await db.packages.get(digest);
  if (!data) throw Error("MOD_LOCK");
  const mod = await loadMod(data);
  if (mod.lock.digest !== digest) throw Error("MOD_LOCK");
  return mod;
}
async function storePackage(mod: Mod, data: Uint8Array) {
  const item = entry(mod);
  // A combined ruleset pins every component. Check the complete catalog
  // inside the same write transaction as install / backup restore.
  const conflict = collision(mod.lock, await db.catalog.toArray());
  if (conflict)
    throw Error(
      "同一 ID 和版本已有不同内容。请使用新的版本号，原规则已保留。 · " +
        conflict.id +
        " v" +
        conflict.version,
    );
  await db.packages.put(data, item.digest);
  await db.catalog.put(item);
}
export async function install(data: Uint8Array) {
  const mod = await loadMod(data);
  await db.transaction("rw", db.packages, db.catalog, () =>
    storePackage(mod, data),
  );
  return mod.lock;
}
export async function removePackage(digest: string) {
  await db.transaction(
    "rw",
    db.catalog,
    db.packages,
    db.drafts,
    db.versions,
    db.campaigns,
    async () => {
      if (
        await db.campaigns
          .filter((c) => c.config.lock.digest === digest)
          .first()
      )
        throw Error("有战役正在使用此版本，请先移除对应战役。");
      for (const table of [db.drafts, db.versions]) {
        if (await table.filter((d) => d.lock.digest === digest).first())
          throw Error("有角色正在使用此版本，请保留规则包。");
      }
      await db.catalog.delete(digest);
      await db.packages.delete(digest);
    },
  );
}
export async function leave() {
  await db.active.delete("last");
}

export async function restore(
  id?: string,
  activate = true,
): Promise<Workspace | undefined> {
  const key = id ?? (await db.active.get("last"));
  if (!key) return;
  const { pending, head, journal, campaign } = await db.transaction(
    "r",
    db.drafts,
    db.versions,
    db.journals,
    db.organizer,
    db.campaigns,
    async () => {
      if ((await db.organizer.get(key))?.location === "trash")
        throw Error("角色已移入回收站，请先还原。");
      return {
        pending: await db.drafts.get(key),
        head: await db.versions.get(key),
        journal: await db.journals.get(key),
        campaign: membership(await memberOf(key)),
      };
    },
  );
  const draft = pending ?? head;
  if (!draft) throw Error("SAVE_MISSING");
  const mod = await installed(draft.lock.digest);
  if (pending) {
    verifyCharacter(mod, pending, false);
    requireGrowthBase(pending, head);
  }
  if (head) verifyCharacter(mod, head, true);
  verifyReserved(mod, draft, journal?.reserved);
  if (!!journal?.editToken !== !!(pending && head))
    throw Error("编辑草稿与正式版本不匹配");
  if (activate)
    await db.transaction("rw", db.active, db.recent, async () => {
      await db.active.put(key, "last");
      await db.recent.put(Date.now(), key);
    });
  return {
    mod,
    draft,
    version: numberOf(head, journal),
    editToken: journal?.editToken,
    base: pending ? head : undefined,
    campaign,
    reserved: journal?.reserved,
  };
}
export async function start(digest: string): Promise<Workspace> {
  const mod = await installed(digest);
  const draft = create(mod, crypto.randomUUID());
  await db.transaction(
    "rw",
    [db.packages, db.drafts, db.active, db.recent],
    async () => {
      if (!(await db.packages.get(digest))) throw Error("MOD_LOCK");
      await db.drafts.add(draft);
      await db.active.put(draft.draftId, "last");
      await db.recent.put(Date.now(), draft.draftId);
    },
  );
  return { mod, draft, version: 0 };
}
export async function backup(
  id: string,
  includeRules: boolean,
  expected?: Workspace,
) {
  return db.transaction(
    "r",
    db.drafts,
    db.versions,
    db.journals,
    db.packages,
    async () => {
      const pending = await db.drafts.get(id);
      const head = await db.versions.get(id);
      const d = pending ?? head;
      if (!d) throw Error("SAVE_MISSING");
      const bytes = includeRules
        ? await db.packages.get(d.lock.digest)
        : undefined;
      if (includeRules && !bytes) throw Error("MOD_LOCK");
      const j = await db.journals.get(id);
      if (expected) checkOriginal(expected, head, pending, j);
      const ancestors =
        includeRules && head
          ? pending
            ? revisionList(head, j)
            : (j?.past ?? [])
          : [];
      return packCharacter(
        d,
        !pending,
        bytes,
        ancestors.length
          ? { ancestors, stamp: pending ? undefined : j?.head }
          : undefined,
        j?.reserved,
      );
    },
  );
}

async function insertCopy(
  d: Draft,
  final: boolean,
  records: Revision[] = [],
  stamp?: Timeline["head"],
  reserved?: GrowthAttempt[],
) {
  const id = crypto.randomUUID();
  const copy = (src: Draft): Draft => ({ ...src, draftId: id, receipts: {} });
  const draft = copy(d);
  const past = records.map((r) => ({ ...r, draft: copy(r.draft) }));
  const head = final
    ? { draft, ...stamp, at: stamp?.at ?? Date.now() }
    : (past.pop() ??
      (draft.growthDraft
        ? { draft: growthBase(draft), at: Date.now(), restoredFrom: undefined }
        : undefined));
  requireGrowthBase(draft, head?.draft);
  if (!final) await db.drafts.add(draft);
  if (head) {
    await db.versions.add(head.draft);
    const { at, restoredFrom } = head;
    await db.journals.add(
      {
        past,
        head: { at, restoredFrom },
        editToken: final ? undefined : crypto.randomUUID(),
        ...(reserved ? { reserved } : {}),
      },
      id,
    );
  }
  if (!head && reserved) await db.journals.add({ past: [], reserved }, id);
  await db.recent.put(Date.now(), id);
  return id;
}
export async function duplicate(id: string) {
  return db.transaction("rw", characterTables, async () => {
    const pending = await db.drafts.get(id);
    const src = pending ?? (await db.versions.get(id));
    if (!src) throw Error("SAVE_MISSING");
    const label = characterName(src.snapshot);
    const used = new Set((await db.organizer.toArray()).map((o) => o.alias));
    let n = 1;
    const prefix = label.slice(0, 28) + " · 副本 ";
    while (used.has(prefix + n)) n++;
    const newId = await insertCopy(
      src,
      !pending,
      [],
      undefined,
      (await db.journals.get(id))?.reserved,
    );
    await db.organizer.add({ ...defaults, alias: prefix + n }, newId);
    return newId;
  });
}
export async function importCopy(data: Backup) {
  const key = data.draft.lock.digest;
  const bytes = data.bytes ?? (await db.packages.get(key));
  const mod = bytes ? await verifyBackup(data, bytes) : undefined;
  await db.transaction(
    "rw",
    [db.packages, db.catalog, db.drafts, db.versions, db.journals, db.recent],
    async () => {
      if (data.bytes && mod) await storePackage(mod, data.bytes);
      if (!data.bytes && bytes && !(await db.catalog.get(key)))
        throw Error("MOD_LOCK");
      await insertCopy(
        data.draft,
        data.final,
        data.history?.ancestors,
        data.history?.stamp,
        data.reserved,
      );
    },
  );
}
export async function history() {
  return db.dice.orderBy("id").reverse().limit(50).toArray();
}
export async function rollTool(expression: string) {
  const record = evaluateDice(expression);
  await db.transaction("rw", db.dice, async () => {
    await db.dice.add({ ...record, at: Date.now() });
    const old = await db.dice.orderBy("id").reverse().offset(50).primaryKeys();
    if (old.length) await db.dice.bulkDelete(old);
  });
  return history();
}
// Every change of the formal head checks the version and edit session inside
// the same transaction as the history append and draft removal.
const characterTables = [
  db.drafts,
  db.versions,
  db.journals,
  db.recent,
  db.organizer,
  db.campaigns,
];
async function loadState(ws: Workspace) {
  const id = ws.draft.draftId;
  if ((await db.organizer.get(id))?.location === "trash")
    throw Error("角色已移入回收站，请先还原。");
  const head = await db.versions.get(id);
  const journal = await db.journals.get(id);
  const draft = await db.drafts.get(id);
  if (
    ws.version !== numberOf(head, journal) ||
    ws.editToken !== journal?.editToken
  )
    throw Error("SAVE_REV_CONFLICT");
  return { id, head, journal, draft };
}
function checkOriginal(
  ws: Workspace,
  head: Draft | undefined,
  pending: Draft | undefined,
  journal: Journal | undefined,
): asserts head is Draft {
  if (
    ws.editToken ||
    pending ||
    journal?.editToken ||
    !head ||
    head.draftId !== ws.draft.draftId ||
    !sameLock(head.lock, ws.mod.lock) ||
    ws.version !== numberOf(head, journal) ||
    head.revision !== ws.draft.revision
  )
    throw Error("原角色已变化或正在编辑，请重新打开后再预览。");
}

// The dialog never supplies character data. Rebuild the result from the
// persisted head under a single transaction before inserting the new ID.
export async function createMigration(
  ws: Workspace,
  lock: Lock,
  status: "ready" | "repair",
): Promise<Workspace> {
  const lost = "目标规则包已移除或内容改变，请重新打开预览。";
  const data = await db.packages.get(lock.digest);
  if (!data || !isUpgrade(ws.mod.lock, lock)) throw Error(lost);
  const mod = await loadMod(data);
  if (!sameLock(mod.lock, lock)) throw Error(lost);
  return db.transaction(
    "rw",
    [...characterTables, db.catalog, db.packages, db.active],
    async () => {
      const id = ws.draft.draftId;
      if ((await db.organizer.get(id))?.location === "trash")
        throw Error("原角色已移入回收站，请先还原。");
      const head = await db.versions.get(id);
      checkOriginal(
        ws,
        head,
        await db.drafts.get(id),
        await db.journals.get(id),
      );
      const current = await db.packages.get(lock.digest);
      if (
        !current ||
        current.length !== data.length ||
        current.some((v, i) => v !== data[i]) ||
        !(await db.catalog.get(lock.digest)) ||
        (await db.packages.get(head.lock.digest)) === undefined
      )
        throw Error(lost);
      const reserved = (await db.journals.get(id))?.reserved;
      const result = previewMigration(ws.mod, head, mod, reserved);
      if (result.status !== status) throw Error("预览结果已变化，请重新核对。");
      const final = status === "ready";
      const newId = await insertCopy(
        result.draft,
        final,
        [],
        undefined,
        reserved,
      );
      const used = new Set((await db.organizer.toArray()).map((o) => o.alias));
      const title =
        Array.from(characterName(head.snapshot)).slice(0, 24).join("") +
        " · 新版副本";
      let alias = title,
        copy = 1;
      while (used.has(alias)) alias = title + " " + ++copy;
      await db.organizer.add(
        {
          ...defaults,
          alias,
          migratedFrom: { rule: head.lock.version, version: ws.version },
        },
        newId,
      );
      await db.active.put(newId, "last");
      return {
        mod,
        draft: { ...result.draft, draftId: newId },
        reserved,
        version: final ? 1 : 0,
      };
    },
  );
}
export async function beginEdit(
  ws: Workspace,
  mode: "edit" | "growth" = "edit",
  choice?: SessionChoice,
): Promise<Workspace> {
  return db.transaction("rw", [...characterTables, db.active], async () => {
    const { id, head, journal, draft } = await loadState(ws);
    if (!head || draft) throw Error("SAVE_REV_CONFLICT");
    verifyCharacter(ws.mod, head, true);
    const party = await memberOf(id);
    if (choice && (!party || mode !== "growth"))
      throw Error("未加入本次成长的战役。");
    if (mode === "growth" && party?.config.onlySessions && !choice)
      throw Error("请从战役的可用场次发起成长。");
    const link =
      party && choice ? availableSession(party, head, choice) : undefined;
    const editToken = crypto.randomUUID();
    verifyReserved(ws.mod, head, journal?.reserved);
    const { checks, later } = resumeChecks(head, journal?.reserved);
    if (link) {
      const issue = reservedSessionIssue(head, journal?.reserved, link);
      if (issue) throw Error(issue);
      if (((await db.organizer.get(id))?.location ?? "current") !== "current")
        throw Error("请先将角色移回当前仓库。");
      await db.active.put(id, "last");
      await db.recent.put(Date.now(), id);
    }
    const reserved = mode === "growth" ? later : journal?.reserved;
    const copy =
      mode === "growth"
        ? beginGrowth(ws.mod, head, checks, link)
        : editDraft(ws.mod, head);
    await db.drafts.add(copy);
    await db.journals.put(
      {
        past: [],
        ...journal,
        editToken,
        ...(journal?.reserved ? { reserved } : {}),
      },
      id,
    );
    return {
      ...ws,
      draft: copy,
      base: head,
      editToken,
      reserved,
      campaign: membership(party),
    };
  });
}
export async function cancelEdit(ws: Workspace): Promise<Workspace> {
  return db.transaction("rw", characterTables, async () => {
    const { id, head, journal, draft } = await loadState(ws);
    if (!head || !journal?.editToken || draft?.revision !== ws.draft.revision)
      throw Error("SAVE_REV_CONFLICT");
    await db.drafts.delete(id);
    const checks = draft.growthDraft?.checks;
    const reserved = checks
      ? [...checks, ...(journal.reserved ?? [])]
      : journal.reserved;
    verifyReserved(ws.mod, head, reserved);
    await db.journals.put(
      { ...journal, editToken: undefined, ...(reserved ? { reserved } : {}) },
      id,
    );
    return {
      mod: ws.mod,
      draft: head,
      version: ws.version,
      reserved,
      campaign: membership(await memberOf(id)),
    };
  });
}
export async function revisions(ws: Workspace) {
  return db.transaction("r", characterTables, async () => {
    const { head, journal } = await loadState(ws);
    if (!head) throw Error("SAVE_MISSING");
    return revisionList(head, journal);
  });
}
export async function restoreRevision(
  ws: Workspace,
  number: number,
): Promise<Workspace> {
  return db.transaction("rw", characterTables, async () => {
    const { id, head, journal, draft } = await loadState(ws);
    const source = journal?.past[number - 1]?.draft;
    if (!head || !source || draft) throw Error("SAVE_REV_CONFLICT");
    verifyCharacter(ws.mod, source, true);
    const copy = { ...source, receipts: {}, revision: head.revision + 1 };
    const reserved = reservedAfterRestore(head, source, journal?.reserved);
    verifyReserved(ws.mod, copy, reserved);
    const timeline = appendRevision(head, journal, Date.now(), number);
    if (reserved) timeline.reserved = reserved;
    else delete timeline.reserved;
    await db.journals.put(timeline, id);
    await db.versions.put(copy);
    await db.recent.put(Date.now(), id);
    return {
      mod: ws.mod,
      draft: copy,
      version: ws.version + 1,
      reserved,
      campaign: membership(await memberOf(id)),
    };
  });
}
export async function commit(
  ws: Workspace,
  request: Request,
): Promise<Workspace> {
  return db.transaction("rw", characterTables, async () => {
    const { mod } = ws;
    // A retried final confirmation may arrive after the draft was removed.
    // Only reuse a matching receipt on the immediately following formal head.
    if (request.draftId !== ws.draft.draftId) throw Error("SAVE_REV_CONFLICT");
    if (request.action === "exit" || request.action === "growth.commit") {
      const saved = await db.versions.get(request.draftId);
      if (saved && Object.hasOwn(saved.receipts, request.actionId)) {
        const version = numberOf(saved, await db.journals.get(request.draftId));
        if (
          version === ws.version + 1 &&
          saved.receipts[request.actionId].result.revision === saved.revision
        ) {
          dispatch(mod, saved, request, randomFace);
          return {
            mod,
            draft: saved,
            version,
            reserved: (await db.journals.get(request.draftId))?.reserved,
            campaign: membership(await memberOf(request.draftId)),
          };
        }
      }
    }
    const { id, head, journal, draft: prior } = await loadState(ws);
    if (!prior || id !== request.draftId) throw Error("SAVE_REV_CONFLICT");
    verifyDraft(mod, prior);
    requireGrowthBase(prior, head);
    const { draft } = dispatch(
      mod,
      prior,
      request,
      randomFace,
      Boolean(head && journal?.editToken),
    );
    if (draft === prior) return { ...ws, draft };
    const at = Date.now();
    await db.recent.put(at, id);
    if (draft.growthDraft || current(mod, draft).node.type !== "end") {
      await db.drafts.put(draft);
      return { ...ws, draft };
    }
    verifyCharacter(mod, draft, true);
    const party = await memberOf(id);
    if (party && !head) {
      const issue = admissionIssue(party.config, mod, draft);
      if (issue)
        throw Error(issue + " 请调整后再成卡，或先在战役中移出该草稿。");
    }
    if (party && prior.growthDraft) {
      const link = prior.growthDraft.campaign;
      const s = party.config.sessions.find((r) => r.id === link?.sessionId);
      if (
        link
          ? !s || !sameSession(link, sessionLink(party.config, s))
          : party.config.onlySessions
      )
        throw Error("当前成长未匹配战役场次。");
    }
    await db.journals.put(
      head
        ? appendRevision(head, journal, at)
        : {
            past: [],
            head: { at },
            ...(journal?.reserved ? { reserved: journal.reserved } : {}),
          },
      id,
    );
    await db.versions.put(draft);
    await db.drafts.delete(id);
    return {
      mod,
      draft,
      version: ws.version + 1,
      reserved: journal?.reserved,
      campaign: membership(party),
    };
  });
}
