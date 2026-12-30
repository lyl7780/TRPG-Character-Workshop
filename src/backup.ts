import { zipSync, unzipSync, strToU8 } from "fflate";
import { sameLock, validRecipe } from "./packageLocks";
import { verifyReserved, verifyCheckHistory } from "./growthChecks";
import {
  checkSave,
  checkReserved,
  type GrowthAttempt,
  type Advancement,
  type Mod,
} from "./contracts";
import { type Draft, verifyDraft, current, problems } from "./engine";
import { requireGrowthBase } from "./growth";
import { loadMod } from "./loader";
import type { Revision, Stamp } from "./revisions";

const rulesPath = "mods/base.trpgmod";
const historyPath = "history/versions.json";
type ArchiveHistory = { ancestors: Revision[]; stamp?: Stamp };
function linked(turns: unknown) {
  return Array.isArray(turns) && turns.some((t) => !!t?.campaign);
}
function checked(turns: unknown) {
  return (
    Array.isArray(turns) &&
    turns.some(
      (t: Advancement) =>
        Array.isArray(t?.entries) &&
        t.entries.some((e) => e && typeof e === "object" && "check" in e),
    )
  );
}
function savedGenerations(stack: unknown) {
  return (
    !!stack &&
    typeof stack === "object" &&
    "frames" in stack &&
    Array.isArray(stack.frames) &&
    stack.frames.some((f) => f?.generated !== undefined)
  );
}
function backupSpec(
  state: {
    advances?: unknown;
    generated?: unknown;
    growthDraft?: unknown;
    subflow?: unknown;
    lock?: { recipe?: unknown };
  },
  history?: ArchiveHistory,
  reserved?: GrowthAttempt[],
) {
  if (
    state.generated !== undefined ||
    savedGenerations(state.subflow) ||
    history?.ancestors.some(
      (e) =>
        e?.draft?.generated !== undefined ||
        savedGenerations(e?.draft?.subflow),
    )
  )
    return "0.8.0";
  if (
    linked(state.advances) ||
    reserved?.some((a) => a.campaign) ||
    (state.growthDraft &&
      typeof state.growthDraft === "object" &&
      "campaign" in state.growthDraft) ||
    history?.ancestors.some((e) => linked(e?.draft?.advances))
  )
    return "0.7.0";
  if (
    reserved !== undefined ||
    checked(state.advances) ||
    (state.growthDraft &&
      typeof state.growthDraft === "object" &&
      "checks" in state.growthDraft) ||
    history?.ancestors.some((e) => checked(e?.draft?.advances))
  )
    return "0.6.0";
  if (state.lock?.recipe !== undefined) return "0.5.0";
  if (
    state.growthDraft !== undefined ||
    state.advances !== undefined ||
    history?.ancestors.some((e) => e?.draft?.advances !== undefined)
  )
    return "0.4.0";
  return state.subflow !== undefined ? "0.3.0" : history ? "0.2.0" : "0.1.0";
}
const required = [
  "character.json",
  "dependencies.json",
  "state/flow.json",
  "snapshot/summary.json",
];
const json = (value: unknown) => strToU8(JSON.stringify(value));
export function packCharacter(
  d: Draft,
  final: boolean,
  packageBytes?: Uint8Array,
  history?: ArchiveHistory,
  reserved?: GrowthAttempt[],
) {
  if (final && d.growthDraft) throw Error("请先确认或取消本次成长");
  if (d.growthDraft && history)
    requireGrowthBase(d, history.ancestors.at(-1)?.draft);
  if (final && d.subflow) throw Error("请先确认或取消当前子流程");
  const files = packageBytes ? [...required, rulesPath] : [...required];
  if (history) files.push(historyPath);
  const entries: Record<string, Uint8Array> = {
    "manifest.json": json({
      kind: "character",
      specVersion: backupSpec(d, history, reserved),
      characterId: d.draftId,
      version: final ? (history?.ancestors.length ?? 0) + 1 : 0,
      level: packageBytes ? "full" : "snapshot",
      exportedAt: new Date().toISOString(),
      files,
    }),
    "character.json": json({
      inputs: d.inputs,
      picks: d.picks,
      ledger: d.ledger,
      allocations: d.allocations,
      purchases: d.purchases,
      choiceChanges: d.choiceChanges,
      advances: d.advances,
      draws: d.draws,
      generated: d.generated,
      rolls: d.rolls,
    }),
    "dependencies.json": json([d.lock]),
    "state/flow.json": json({
      revision: d.revision,
      node: d.node,
      path: d.path,
      subflow: d.subflow,
      growthDraft: d.growthDraft,
      reserved,
    }),
    "snapshot/summary.json": json(d.snapshot),
  };
  if (packageBytes) entries[rulesPath] = packageBytes;
  if (history)
    entries[historyPath] = json({
      ...history,
      ancestors: history.ancestors.map((r) => ({
        ...r,
        draft: { ...r.draft, receipts: {} },
      })),
    });
  if (Object.values(entries).reduce((n, x) => n + x.length, 0) > 20_000_000)
    throw Error("历史记录过大，请导出当前快照。");
  const data = zipSync(entries);
  if (data.length > 16_000_000) throw Error("备份超过 16 MB，请导出当前快照。");
  return data;
}
function validStamp(value: Stamp, previous: number) {
  return (
    Number.isSafeInteger(value?.at) &&
    value.at >= 0 &&
    value.at <= 8640000000000000 &&
    (value.restoredFrom === undefined ||
      (Number.isSafeInteger(value.restoredFrom) &&
        value.restoredFrom > 0 &&
        value.restoredFrom <= previous))
  );
}
export function unpackCharacter(data: Uint8Array) {
  if (data.length > 16_000_000) throw Error("角色档超过 16 MB");
  let size = 0;
  const seen = new Set<string>();
  const entries = unzipSync(data, {
    filter: (e) => {
      size += e.originalSize;
      if (
        size > 20_000_000 ||
        seen.has(e.name) ||
        !["manifest.json", ...required, rulesPath, historyPath].includes(e.name)
      )
        throw Error("角色档文件清单异常");
      seen.add(e.name);
      return true;
    },
  });
  const read = (name: string) => {
    if (!entries[name]) throw Error("缺少 " + name);
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(entries[name]),
    );
  };
  const m = read("manifest.json");
  const deps = read("dependencies.json");
  if (!Array.isArray(deps) || deps.length !== 1)
    throw Error("不支持该角色的规则组合");
  const { node, path, revision, subflow, growthDraft, reserved } =
    read("state/flow.json");
  if (reserved !== undefined && !checkReserved(reserved))
    throw Error("角色档的成长检定清单格式有误");
  const character = read("character.json");
  const advances = character.advances;
  const bytes: Uint8Array | undefined = entries[rulesPath];
  const paths = bytes ? [...required, rulesPath] : [...required];
  const history: ArchiveHistory | undefined = entries[historyPath]
    ? read(historyPath)
    : undefined;
  if (entries[historyPath]) {
    if (
      !bytes ||
      !history ||
      !Array.isArray(history.ancestors) ||
      !history.ancestors.length
    )
      throw Error("历史版本清单不完整");
    paths.push(historyPath);
  }
  if (
    m?.kind !== "character" ||
    m.specVersion !==
      backupSpec(
        {
          subflow,
          growthDraft,
          advances,
          generated: character.generated,
          lock: deps[0],
        },
        history,
        reserved,
      ) ||
    ((subflow !== undefined || growthDraft !== undefined) && m.version !== 0) ||
    ![0, (history?.ancestors.length ?? 0) + 1].includes(m.version) ||
    m.level !== (bytes ? "full" : "snapshot") ||
    !Array.isArray(m.files) ||
    m.files.length !== paths.length ||
    paths.some((p) => !m.files.includes(p))
  )
    throw Error("角色档版本或清单不匹配");
  const {
    inputs,
    picks,
    ledger,
    allocations,
    purchases,
    choiceChanges,
    rolls,
    draws,
  } = character;
  const draft: Draft = {
    draftId: m.characterId,
    revision,
    node,
    path,
    ...(subflow !== undefined ? { subflow } : {}),
    ...(growthDraft !== undefined ? { growthDraft } : {}),
    ...(advances !== undefined ? { advances } : {}),
    inputs,
    ...(picks !== undefined ? { picks } : {}),
    ledger,
    ...(allocations !== undefined ? { allocations } : {}),
    ...(purchases !== undefined ? { purchases } : {}),
    ...(choiceChanges !== undefined ? { choiceChanges } : {}),
    ...(draws !== undefined ? { draws } : {}),
    ...(character.generated !== undefined
      ? { generated: character.generated }
      : {}),
    rolls,
    lock: deps[0],
    snapshot: read("snapshot/summary.json"),
    receipts: {},
  };
  if (!checkSave(draft)) throw Error("角色档数据格式错误");
  if (!validRecipe(draft.lock)) throw Error("角色档的扩展来源或冲突选择无效");
  if (history) {
    if (
      m.version
        ? !validStamp(history.stamp!, history.ancestors.length)
        : history.stamp !== undefined
    )
      throw Error("版本日期或来源有误");
    for (const [i, record] of history.ancestors.entries()) {
      const d = record?.draft;
      if (
        !validStamp(record, i) ||
        !checkSave(d) ||
        d.draftId !== draft.draftId ||
        !sameLock(d.lock, draft.lock) ||
        Object.keys(d.receipts).length
      )
        throw Error("历史版本数据有误");
    }
    requireGrowthBase(draft, history.ancestors.at(-1)?.draft);
  }
  return {
    draft,
    bytes,
    final: m.version > 0,
    history,
    ...(reserved ? { reserved: reserved as GrowthAttempt[] } : {}),
  };
}
export type Backup = ReturnType<typeof unpackCharacter>;
export function verifyCharacter(mod: Mod, d: Draft, final: boolean) {
  verifyDraft(mod, d);
  const isEnd = current(mod, d).node.type === "end";
  const nodes = new Map(mod.flows.nodes.map((n) => [n.id, n]));
  const invalidPath = d.path.some((id, i) => {
    if (!i) return false;
    const prev = nodes.get(d.path[i - 1]);
    return (
      !prev || prev.type === "end" || !Object.values(prev.out).includes(id)
    );
  });
  if (
    invalidPath ||
    (isEnd && !d.growthDraft) !== final ||
    (isEnd && problems(mod, d).length)
  )
    throw Error("角色数据与锁定规则不一致");
}
export async function verifyBackup(data: Backup, bytes: Uint8Array) {
  const mod = await loadMod(bytes);
  verifyCharacter(mod, data.draft, data.final);
  verifyReserved(mod, data.draft, data.reserved);
  if (data.history)
    requireGrowthBase(data.draft, data.history.ancestors.at(-1)?.draft);
  for (const r of data.history?.ancestors ?? [])
    verifyCharacter(mod, r.draft, true);
  if (data.history)
    verifyCheckHistory(data.draft, data.reserved, data.history.ancestors);
  return mod;
}
