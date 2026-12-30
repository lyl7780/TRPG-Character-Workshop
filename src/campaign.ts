import {
  checkCampaign,
  type CampaignConfig,
  type CampaignLink,
  type GrowthAttempt,
  type CampaignSession,
  type Mod,
  type Lock,
} from "./contracts";
import { sameLock, validRecipe } from "./packageLocks";
import { numericRows, numericLabel } from "./data";
import type { Draft } from "./engine";

export type Campaign = {
  id: string;
  // A deleted campaign may be imported again with the same public ID and revision.
  localId: string;
  config: CampaignConfig;
  members: string[];
  logs: boolean;
  notes: Record<string, string>;
  rev: number;
  archived?: true;
};
export function membership(c: Campaign | undefined) {
  if (!c) return;
  const d = c.config;
  return {
    id: c.id,
    localId: c.localId,
    rev: c.rev,
    name: d.name,
    onlySessions: d.onlySessions,
    archived: c.archived,
    admission: d.admission,
    sessions: d.sessions.flatMap((s) =>
      s.allowance === undefined ? [] : [sessionLink(d, s)],
    ),
  };
}
export type SessionChoice = {
  id: string;
  localId: string;
  sessionId: string;
  revision: number;
};
export const campaignId = () => "game." + crypto.randomUUID();
export const newSessionId = () => "event." + crypto.randomUUID();
export const resourceId = () => "res." + crypto.randomUUID();
export function today() {
  const d = new Date();
  return new Date(d.valueOf() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function validDate(s: string) {
  const date = new Date(s + "T00:00:00.000Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s
  );
}
export const creatingCampaign = (mod: Mod): CampaignConfig => ({
  id: campaignId(),
  name: "",
  brief: "",
  kind: "campaign",
  specVersion: "0.1.0",
  revision: 1,
  onlySessions: !!mod.rules.growth,
  lock: structuredClone(mod.lock),
  rule: mod.manifest.name,
  resources: [],
  sessions: [],
});
export const localCampaign = (config: CampaignConfig): Campaign => ({
  id: config.id,
  localId: crypto.randomUUID(),
  config,
  members: [],
  rev: 1,
  logs: false,
  notes: {},
});
export function campaignBalances(config: CampaignConfig) {
  const balances = new Map(config.resources.map((r) => [r.id, r.initial]));
  const resources = new Map(config.resources.map((r) => [r.id, r]));
  for (const session of config.sessions) {
    const seen = new Set<string>();
    for (const change of session.changes) {
      const r = resources.get(change.resource);
      if (!r || seen.has(r.id) || change.delta === 0)
        throw Error("「" + session.title + "」资源记录重复、为零或已不存在。");
      seen.add(r.id);
      const value = balances.get(r.id)! + change.delta;
      if (value < 0 || value > (r.cap ?? 1_000_000))
        throw Error(
          "「" +
            session.title +
            "」的「" +
            r.label +
            "」结余为 " +
            value +
            "，允许范围为 0 至 " +
            (r.cap ?? 1_000_000) +
            "。",
        );
      balances.set(r.id, value);
    }
  }
  return balances;
}
function checkLabel(name: string) {
  return name.trim() === name && !!name;
}
export function verifyCampaign(config: CampaignConfig, mod?: Mod) {
  if (!checkCampaign(config) || !validRecipe(config.lock))
    throw Error("战役配置格式、规则来源或版本不正确。");
  if (!checkLabel(config.name) || !config.rule.trim())
    throw Error("请填写战役与规则名称。");
  if (config.revision !== config.sessions.length + 1)
    throw Error("战役版本与场次数量不符。");
  const names = new Set<string>(),
    keys = new Set<string>();
  for (const r of config.resources) {
    if (keys.has(r.id) || names.has(r.label) || !checkLabel(r.label))
      throw Error("请为每项共享资源填写不同的名称和编号。");
    names.add(r.label);
    keys.add(r.id);
    if (r.cap !== undefined && r.initial > r.cap)
      throw Error("「" + r.label + "」的初始数量超过上限。");
  }
  const condition = config.admission;
  if (
    condition &&
    ((condition.minimum === undefined && condition.maximum === undefined) ||
      (condition.minimum ?? -Infinity) > (condition.maximum ?? Infinity))
  )
    throw Error("请检查入团要求的上下限。");
  const sessionKeys = new Set<string>();
  for (const session of config.sessions) {
    if (
      !checkLabel(session.title) ||
      !validDate(session.date) ||
      sessionKeys.has(session.id)
    )
      throw Error("请核对场次名称、日期和编号。同一个场次不能重复添加。");
    sessionKeys.add(session.id);
  }
  campaignBalances(config);
  if (!mod) return;
  if (!sameLock(config.lock, mod.lock) || config.rule !== mod.manifest.name)
    throw Error("战役要求完全一致的规则包、版本和组合。");
  if (condition && !numericRows(mod).some((r) => r.id === condition.record))
    throw Error("入团要求引用了不存在的数值项。");
  const plan = mod.rules.growth;
  if (config.onlySessions && !plan) throw Error("这份规则不支持按场次成长。");
  for (const s of config.sessions)
    if (s.allowance !== undefined && (!plan || s.allowance > plan.budget))
      throw Error("场次成长额度不能超过规则允许的额度。");
    else if (
      s.allowance !== undefined &&
      plan &&
      !plan.targets.some((t) => t.cost <= s.allowance!)
    )
      throw Error("本场额度不足以支付任何成长项目。请提高额度或关闭本场成长。");
}
function hasSession(config: CampaignConfig, link: CampaignLink) {
  const s = config.sessions.find((s) => s.id === link.sessionId);
  return (
    s && s.allowance !== undefined && sameSession(link, sessionLink(config, s))
  );
}
export function admissionIssue(
  config: CampaignConfig,
  mod: Mod,
  d: Draft,
  reserved?: GrowthAttempt[],
) {
  if (!sameLock(config.lock, mod.lock) || !sameLock(config.lock, d.lock))
    return "该角色未使用战役指定的精确规则版本。";
  for (const attempt of reserved ?? []) {
    const link = attempt.campaign;
    if (!link || attempt.round <= (d.advances?.length ?? 0)) continue;
    if (link.campaignId !== config.id)
      return "请先完成保留的「" + link.title + "」成长，再加入其他战役。";
    if (!hasSession(config, link))
      return "角色的场次成长与本机战役不一致。请先更新战役配置。";
  }
  let returning = false;
  for (const turn of d.advances ?? []) {
    const link = turn.campaign;
    if (link?.campaignId !== config.id) continue;
    if (!hasSession(config, link))
      return "角色的场次成长与本机战役不一致。请先更新战役配置。";
    returning = true;
  }
  if (returning) return "";
  const c = config.admission;
  if (!c) return "";
  const value = d.snapshot.values[c.record];
  if (
    typeof value === "number" &&
    value >= (c.minimum ?? -Infinity) &&
    value <= (c.maximum ?? Infinity)
  )
    return "";
  return (
    numericLabel(mod, c.record) +
    " 当前为 " +
    (value ?? "空") +
    "，入团要求为 " +
    rangeLabel(c) +
    "。"
  );
}
export function rangeLabel(c: NonNullable<CampaignConfig["admission"]>) {
  return c.minimum === undefined
    ? "不高于 " + c.maximum
    : c.maximum === undefined
      ? "不低于 " + c.minimum
      : c.minimum + " 至 " + c.maximum;
}
export function sessionLink(
  config: CampaignConfig,
  s: CampaignSession,
): CampaignLink {
  if (s.allowance === undefined) throw Error("这场没有开放成长。");
  return {
    campaignId: config.id,
    name: config.name,
    sessionId: s.id,
    title: s.title,
    date: s.date,
    allowance: s.allowance,
  };
}
export function sameSession(a: CampaignLink, b: CampaignLink) {
  return (
    a.campaignId === b.campaignId &&
    a.sessionId === b.sessionId &&
    a.name === b.name &&
    a.title === b.title &&
    a.date === b.date &&
    a.allowance === b.allowance
  );
}
export function claimed(d: Draft, campaignId: string, sessionId: string) {
  return !!d.advances?.some(
    (r) =>
      r.campaign?.campaignId === campaignId &&
      r.campaign.sessionId === sessionId,
  );
}
export function reservedSessionIssue(
  d: Draft,
  reserved: GrowthAttempt[] | undefined,
  link: CampaignLink,
) {
  const round = (d.advances?.length ?? 0) + 1;
  let spent = 0;
  for (const attempt of reserved ?? []) {
    const locked = attempt.campaign;
    if (attempt.round === round) {
      if (locked && !sameSession(locked, link))
        return "请先完成「" + locked.title + "」的成长。";
      spent += attempt.price;
    } else if (locked && sameSession(locked, link)) {
      return "本场已投检定保留在其他成长轮次，请按原顺序恢复。";
    }
  }
  if (spent > link.allowance)
    return "已投检定需 " + spent + " 点，超过本场额度。";
  return "";
}
export function availableSession(c: Campaign, d: Draft, choice: SessionChoice) {
  if (
    choice.id !== c.id ||
    c.archived ||
    !c.members.includes(d.draftId) ||
    !sameLock(d.lock, c.config.lock)
  )
    throw Error("请重新打开战役并确认角色和规则版本。");
  if (choice.localId !== c.localId || choice.revision !== c.rev)
    throw Error("战役已在其他窗口更新，请刷新后重试。");
  const s = c.config.sessions.find((row) => row.id === choice.sessionId);
  if (!s) throw Error("找不到对应的场次。");
  if (claimed(d, c.id, s.id)) throw Error("这名角色已使用本场成长机会。");
  return sessionLink(c.config, s);
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
}
export function mergeCampaign(
  previous: Campaign | undefined,
  config: CampaignConfig,
  mod: Mod,
) {
  verifyCampaign(config, mod);
  if (!previous) return localCampaign(config);
  const current = previous.config;
  if (current.id !== config.id || !sameLock(current.lock, config.lock))
    throw Error("战役标识或锁定规则与本机不同。");
  if (config.revision < current.revision)
    throw Error("本机已有较新的战役配置。");
  const prefix = {
    ...config,
    sessions: config.sessions.slice(0, current.sessions.length),
    revision: current.revision,
  };
  if (canonical(prefix) !== canonical(current))
    throw Error("战役设置或旧场次有冲突，不能覆盖本机记录。");
  if (config.revision === current.revision)
    throw Error("相同的战役配置已在本机。");
  return { ...previous, config, rev: previous.rev + 1 };
}
export function appendSession(c: Campaign, session: CampaignSession, mod: Mod) {
  if (c.archived) throw Error("请先恢复已归档的战役。");
  const config = {
    ...c.config,
    revision: c.config.revision + 1,
    sessions: [...c.config.sessions, session],
  };
  verifyCampaign(config, mod);
  return { ...c, config, rev: c.rev + 1 };
}
export function editNotes(c: Campaign, id: string, value: string) {
  if (!c.logs || c.archived || !c.config.sessions.some((s) => s.id === id))
    throw Error("该战役尚未开启本机日志，或对应场次不可编辑。");
  if (value.length > 6000) throw Error("每场日志最多 6000 字。");
  const notes = { ...c.notes };
  if (value.trim()) notes[id] = value;
  else delete notes[id];
  return { ...c, notes, rev: c.rev + 1 };
}

const maxCampaignBytes = 12_000_000;
export function packCampaign(config: CampaignConfig) {
  // A public export is strictly a fresh, validated config. The IndexedDB
  // record has a roster and private notes and must never be serialized here.
  verifyCampaign(config);
  const data = new TextEncoder().encode(JSON.stringify(config));
  if (data.length > maxCampaignBytes) throw Error("战役配置超过 12 MB。");
  return data;
}
export function unpackCampaign(bytes: Uint8Array) {
  if (bytes.length > maxCampaignBytes) throw Error("战役配置超过 12 MB。");
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw Error("无法读取战役配置，请选择 .trpgcampaign 文件。");
  }
  if (!checkCampaign(value))
    throw Error("这不是支持的战役配置，或文件含无法识别的字段。");
  verifyCampaign(value);
  return value;
}
export function findLock(entries: Lock[], config: CampaignConfig) {
  return entries.find((e) => sameLock(e, config.lock));
}
export function resourceChanges(c: CampaignConfig, s: CampaignSession) {
  return s.changes
    .map(
      (t) =>
        c.resources.find((r) => r.id === t.resource)!.label +
        " " +
        (t.delta > 0 ? "+" : "") +
        t.delta,
    )
    .join(" · ");
}
export type CampaignResult = {
  session: string;
  role: string;
  version: number;
  description: string;
};
export function logText(
  c: Campaign,
  results: CampaignResult[],
  includeNotes: boolean,
) {
  const d = c.config;
  const balances = campaignBalances(d);
  const lines = [
    d.name,
    d.rule + " · v" + d.lock.version,
    d.brief,
    ...d.resources.map(
      (r) => r.label + "　初始 " + r.initial + "　当前 " + balances.get(r.id),
    ),
  ];
  for (const [i, s] of d.sessions.entries()) {
    lines.push("", "第 " + (i + 1) + " 场　" + s.date + "　" + s.title);
    if (s.summary) lines.push(s.summary);
    if (s.changes.length) lines.push(resourceChanges(d, s));
    if (s.allowance !== undefined) lines.push("成长额度 " + s.allowance);
    for (const r of results.filter((r) => r.session === s.id))
      lines.push(r.role + " · V" + r.version + "　" + r.description);
    if (includeNotes && c.logs && Object.hasOwn(c.notes, s.id))
      lines.push("本机日志", c.notes[s.id]);
  }
  return "\ufeff" + lines.join("\r\n");
}
