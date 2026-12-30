import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarPlus,
  ChevronRight,
  Compass,
  Download,
  FileUp,
  MapPin,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { characterName } from "./data";
import { filePart } from "./fileName";
import { installed, type Card, type Entry, type Workspace } from "./storage";
import type { CampaignConfig, CampaignSession, Mod } from "./contracts";
import {
  campaignBalances,
  findLock,
  claimed,
  reservedSessionIssue,
  sessionLink,
  admissionIssue,
  logText,
  packCampaign,
  resourceChanges,
  type Campaign,
  type CampaignResult,
} from "./campaign";
import {
  acceptCampaign,
  campaignList,
  campaignResults,
  campaignGrowth,
  deleteCampaign,
  inspectCampaign,
  startInCampaign,
  updateCampaign,
  type CampaignAction,
} from "./campaignStore";
import {
  AddSession,
  CampaignModal,
  CreateCampaign,
  EditNotes,
  FormActions,
  RuleDetails,
} from "./CampaignForms";
import { sameLock } from "./packageLocks";
import "./campaign.css";

type Props = {
  initial?: string;
  entries: Entry[];
  cards: Card[];
  open: (card: Card) => void;
  enter: (ws: Workspace) => void;
  refresh: () => Promise<void>;
  goRules: () => void;
  save: (bytes: Uint8Array, name: string, ext: string, mime: string) => void;
};
type Panel =
  | { action: "new" | "join" | "session" | "export" }
  | { action: "log"; session: CampaignSession }
  | { action: "inspect"; preview: Awaited<ReturnType<typeof inspectCampaign>> };
const idOf = (card: Card) => card.draft.draftId;
const display = (card: Card) =>
  card.alias || characterName(card.draft.snapshot);
const describe = (e: unknown) =>
  e instanceof Error ? e.message : "无法操作，请刷新后重试。";
const tabs = ["场次", "成员", "设置"] as const;
type Tab = (typeof tabs)[number];
export default function CampaignBoard({
  initial,
  entries,
  cards,
  refresh,
  save,
  open,
  enter,
  goRules,
}: Props) {
  const [list, setList] = useState<Campaign[]>([]);
  const [loaded, ready] = useState(false);
  const [active, select] = useState(initial);
  const [tab, show] = useState<Tab>("场次");
  const [panel, modal] = useState<Panel>();
  const [error, fail] = useState("");
  const [notice, say] = useState("");
  const [busy, wait] = useState(false);
  const [pendingLogs, setPendingLogs] = useState<{
    id: string;
    value: boolean;
  }>();
  const [privateNotes, include] = useState(false);
  const [review, store] = useState<{
    id: string;
    rev: number;
    mod: Mod;
    results: CampaignResult[];
  }>();
  const input = useRef<HTMLInputElement>(null);
  const writing = useRef(false);
  const party = list.find((g) => g.id === active) ?? list[0];
  const d = party?.config;
  const selected =
    review?.id === party?.id && review?.rev === party?.rev ? review : undefined;
  const mod = selected?.mod;
  const balances = d ? campaignBalances(d) : undefined;
  const roster =
    party?.members.map((id) => ({
      id,
      card: cards.find((c) => idOf(c) === id),
    })) ?? [];
  useEffect(() => {
    let active = true;
    campaignList()
      .then((rows) => {
        if (active) {
          setList(rows);
          ready(true);
        }
      })
      .catch((e) => {
        if (active) {
          fail(describe(e));
          ready(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    store(undefined);
    if (!party) return;
    if (!findLock(entries, party.config)) return;
    Promise.all([installed(party.config.lock.digest), campaignResults(party)])
      .then(([mod, results]) => {
        if (active) store({ id: party.id, rev: party.rev, mod, results });
      })
      .catch((e) => {
        if (active) fail(describe(e));
      });
    return () => {
      active = false;
    };
  }, [party, entries]);
  function edit(next?: Panel) {
    say("");
    fail("");
    modal(next);
    include(false);
  }
  const close = () => edit();
  const refreshList = async (id?: string) => {
    const rows = await campaignList();
    setList(rows);
    if (id) select(id);
    await refresh();
  };
  const work = async (fn: () => Promise<void>) => {
    if (writing.current) return;
    writing.current = true;
    wait(true);
    fail("");
    say("");
    try {
      await fn();
    } catch (e) {
      fail(describe(e));
    } finally {
      writing.current = false;
      wait(false);
    }
  };
  const update = (action: CampaignAction, message: string) =>
    work(async () => {
      if (!party) return;
      const changed = await updateCampaign(party, action);
      await refreshList(changed.id);
      close();
      say(message);
    });
  const accept = (config: CampaignConfig, previous?: Campaign) =>
    work(async () => {
      const next = await acceptCampaign(config, previous);
      await refreshList(next.id);
      close();
      show("场次");
      say(previous ? "场次已更新。本机成员和日志已保留。" : "战役已保存。");
    });
  const importFile = (file: File) =>
    work(async () =>
      edit({ action: "inspect", preview: await inspectCampaign(file) }),
    );
  const available = entries.length > 0;
  const hasRule = !!d && !!findLock(entries, d);
  const participants = new Set(list.flatMap((g) => g.members));
  const joinable =
    mod && d
      ? cards.filter(
          (c) =>
            c.location === "current" &&
            c.final &&
            !participants.has(idOf(c)) &&
            sameLock(c.draft.lock, d.lock),
        )
      : [];
  const name = d ? filePart(d.name) || "战役" : "";
  const transfer = () =>
    work(async () => {
      if (!party || !d) return;
      save(
        packCampaign(d),
        name + "-配置-V" + d.revision,
        ".trpgcampaign",
        "application/json",
      );
      say("已导出公开配置。成员名单、本机日志和规则包均未写入文件。");
    });
  const getLog = () =>
    work(async () => {
      if (!party) return;
      const results = await campaignResults(party);
      const text = logText(party, results, privateNotes);
      save(
        new TextEncoder().encode(text),
        name + "-场次记录",
        ".txt",
        "text/plain;charset=utf-8",
      );
      close();
      say("场次记录已导出。");
    });
  const removal = () =>
    work(async () => {
      if (
        !party ||
        !window.confirm(
          "永久删除「" +
            party.config.name +
            "」的本地配置和日志？已保存的角色及版本不受影响。",
        )
      )
        return;
      await deleteCampaign(party);
      await refreshList();
      select(undefined);
      show("场次");
      say("战役已删除。");
    });
  const createBtn = (
    <button
      disabled={busy || !loaded || !available}
      className="primary"
      onClick={() => edit({ action: "new" })}
    >
      <Plus />
      新建战役
    </button>
  );
  const activeMembers = roster.filter(
    (r) => r.card?.location === "current" && r.card.final,
  );
  return (
    <div className="campaignBoard">
      <div className="headRow">
        <h1>战役</h1>
        <span className="space" />
        <button
          disabled={busy}
          className="icon"
          title="刷新战役"
          aria-label="刷新战役"
          onClick={() =>
            work(async () => {
              await refreshList();
              ready(true);
              say("已读取最新战役。");
            })
          }
        >
          <RefreshCw />
        </button>
        <input
          ref={input}
          type="file"
          accept=".trpgcampaign"
          hidden
          aria-label="战役配置文件"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
        <button
          disabled={busy || !loaded}
          onClick={() => input.current?.click()}
        >
          <FileUp />
          导入战役
        </button>
        {createBtn}
      </div>
      {!panel && error && (
        <p className="campError" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {!loaded ? (
        <p>正在读取本机战役…</p>
      ) : !party || !d ? (
        <section className="campEmpty">
          <Compass size={48} />
          <h2>开启第一场战役</h2>
          <p>
            选定规则，登记成员，每次冒险后记录队伍收支和个人成长。战役保存在当前浏览器。
          </p>
          {available ? (
            <small>点「新建战役」，或导入同伴分享的 .trpgcampaign 配置。</small>
          ) : (
            <button onClick={goRules}>
              去规则库安装规则
              <ChevronRight />
            </button>
          )}
        </section>
      ) : (
        <div className="campLayout">
          <aside className="campList">
            <small>本机战役 · {list.length}</small>
            {list.map((c) => (
              <button
                key={c.id}
                aria-pressed={party.id === c.id}
                onClick={() => {
                  select(c.id);
                  show("场次");
                  close();
                }}
              >
                <b>{c.config.name}</b>
                <small>
                  {c.archived ? "已归档 · " : ""}
                  {c.members.length} 名成员 · {c.config.sessions.length} 场
                </small>
              </button>
            ))}
          </aside>
          <div className="campBody">
            <section className="campHero">
              <div className="campRow">
                <small>
                  <MapPin />
                  {d.rule} · v{d.lock.version}
                  {party.archived ? " · 已归档" : ""}
                </small>
                <button disabled={busy} onClick={transfer}>
                  <Download />
                  分享配置
                </button>
              </div>
              <h2>{d.name}</h2>
              {d.brief && <p>{d.brief}</p>}
              <small>
                {d.sessions.length} 场 · {party.members.length} 名成员 · 配置 V
                {d.revision}
              </small>
            </section>
            {!hasRule && (
              <div className="campError" role="alert">
                缺少本战役锁定的规则，请恢复原版本。
                <button onClick={goRules}>去规则库</button>
              </div>
            )}
            {d.resources.length > 0 && (
              <section className="campStocks" aria-label="共享资源">
                {d.resources.map((r) => (
                  <div key={r.id}>
                    <b>{r.label}</b>
                    <strong>
                      {balances!.get(r.id)}
                      {r.cap !== undefined && <small> / {r.cap}</small>}
                    </strong>
                    <small>初始 {r.initial}</small>
                  </div>
                ))}
              </section>
            )}
            <div className="campTabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => {
                    show(t);
                    say("");
                    fail("");
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            {tab === "场次" && (
              <section className="campSection">
                <div className="campRow">
                  <h3>场次记录</h3>
                  <div className="campActions">
                    {!!d.sessions.length && (
                      <button
                        disabled={busy || !mod}
                        onClick={() => edit({ action: "export" })}
                      >
                        <Download />
                        导出记录
                      </button>
                    )}
                    {!party.archived && (
                      <button
                        className="primary"
                        disabled={busy || !mod || d.sessions.length >= 500}
                        onClick={() => edit({ action: "session" })}
                      >
                        <CalendarPlus />
                        登记场次
                      </button>
                    )}
                  </div>
                </div>
                {!d.sessions.length && (
                  <div className="campIntro">
                    <BookOpen />
                    <b>尚未登记场次</b>
                    <p>
                      先在「成员」中加入角色，或直接登记第一场。场次的公开摘要、收支和成长额度会随配置分享。
                    </p>
                    {!party.members.length && !party.archived && (
                      <button onClick={() => show("成员")}>
                        <Users />
                        管理成员
                      </button>
                    )}
                  </div>
                )}
                {[...d.sessions].reverse().map((s, i) => {
                  const records =
                    selected?.results.filter((r) => r.session === s.id) ?? [];
                  const notes =
                    party.logs && Object.hasOwn(party.notes, s.id)
                      ? party.notes[s.id]
                      : "";
                  return (
                    <details className="campSession" key={s.id} open={i === 0}>
                      <summary>
                        <span>第 {d.sessions.length - i} 场</span>
                        <b>{s.title}</b>
                        <small>{s.date}</small>
                      </summary>
                      {s.summary && <p>{s.summary}</p>}
                      {s.changes.length > 0 && (
                        <div className="campChange">
                          {resourceChanges(d, s)}
                        </div>
                      )}
                      {s.allowance !== undefined && (
                        <div className="campClaims">
                          <b>
                            每名成员 {s.allowance}{" "}
                            {mod?.rules.growth?.label ?? "点"} · 每人一次
                          </b>
                          {activeMembers.map(({ card, id }) => {
                            const used = claimed(card!.draft, party.id, s.id);
                            const reason =
                              !used &&
                              reservedSessionIssue(
                                card!.draft,
                                card!.reserved,
                                sessionLink(d, s),
                              );
                            return (
                              <div key={id} className="campRow">
                                <span>{display(card!)}</span>
                                {used ? (
                                  <small>已成长</small>
                                ) : reason ? (
                                  <small>{reason}</small>
                                ) : (
                                  !party.archived && (
                                    <button
                                      aria-label={
                                        "按本场成长 · " + display(card!)
                                      }
                                      disabled={busy || !mod}
                                      onClick={() =>
                                        work(async () =>
                                          enter(
                                            await campaignGrowth(
                                              party,
                                              id,
                                              s.id,
                                            ),
                                          ),
                                        )
                                      }
                                    >
                                      <TrendingUp />
                                      按本场成长
                                    </button>
                                  )
                                )}
                              </div>
                            );
                          })}
                          {records.map((r, j) => (
                            <small key={j}>
                              {r.role} · V{r.version} · {r.description}
                            </small>
                          ))}
                        </div>
                      )}
                      {party.logs && (
                        <div className="campPrivate">
                          <div className="campRow">
                            <b>本机日志</b>
                            {!party.archived && (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  edit({ action: "log", session: s })
                                }
                              >
                                <PenLine />
                                编辑日志
                              </button>
                            )}
                          </div>
                          {notes ? (
                            <p>{notes}</p>
                          ) : (
                            <small>仅在当前浏览器保存，不随配置分享。</small>
                          )}
                        </div>
                      )}
                    </details>
                  );
                })}
              </section>
            )}
            {tab === "成员" && (
              <section className="campSection">
                <div className="campRow">
                  <h3>战役成员 · {roster.length}</h3>
                  {!party.archived && (
                    <div className="campActions">
                      <button
                        disabled={busy || !mod}
                        onClick={() => edit({ action: "join" })}
                      >
                        <UserPlus />
                        加入已有角色
                      </button>
                      <button
                        className="primary"
                        disabled={busy || !mod}
                        onClick={() =>
                          work(async () => enter(await startInCampaign(party)))
                        }
                      >
                        <Plus />
                        新建战役角色
                      </button>
                    </div>
                  )}
                </div>
                <small>
                  角色仍保存在角色仓库。移出战役不会删除角色或成长记录，复制和迁移产生的副本需要单独加入。
                </small>
                {!roster.length && (
                  <p>
                    还没有成员。可以选择同一规则版本的正式角色，也可以从头车卡。
                  </p>
                )}
                {roster.map(({ id, card }) => (
                  <div className="campMember" key={id}>
                    <div>
                      <b>{card ? display(card) : "缺少角色"}</b>
                      {card && (
                        <small>
                          {card.location === "trash"
                            ? "回收站"
                            : card.location === "archive"
                              ? "已归档"
                              : card.final
                                ? "正式版 V" + card.version
                                : card.draft.growthDraft
                                  ? "成长中"
                                  : card.version
                                    ? "编辑中"
                                    : "车卡中"}
                        </small>
                      )}
                    </div>
                    <div className="campActions">
                      {card?.location === "current" && (
                        <button
                          disabled={!mod || busy}
                          onClick={() => open(card)}
                        >
                          {card.final ? "查看角色" : "继续填写"}
                        </button>
                      )}
                      <button
                        disabled={busy || !!card?.draft.growthDraft}
                        onClick={() => {
                          if (
                            window.confirm(
                              "将这名成员移出战役？角色仍会保留在角色仓库。",
                            )
                          )
                            void update(
                              { action: "leave", role: id },
                              "已移出战役，原角色保留。",
                            );
                        }}
                      >
                        移出战役
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            {tab === "设置" && (
              <section className="campSection">
                <h3>规则与入团要求</h3>
                <RuleDetails config={d} mod={mod} />
                <h3>本地设置</h3>
                <label className="campCheck">
                  <input
                    type="checkbox"
                    disabled={busy || !!party.archived}
                    checked={
                      pendingLogs?.id === party.id
                        ? pendingLogs.value
                        : party.logs
                    }
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setPendingLogs({ id: party.id, value: enabled });
                      void update(
                        { action: "logs", enabled },
                        enabled
                          ? "本机日志已开启。"
                          : "本机日志已隐藏，已有内容保留。",
                      ).finally(() => setPendingLogs(undefined));
                    }}
                  />
                  开启本机日志
                </label>
                <small>
                  日志可按场次填写。分享配置只含公开资料和规则锁。记录导出可单独选择是否附加本机日志。
                </small>
                <p>战役编号 · {party.id}</p>
                <div className="campActions">
                  <button
                    disabled={busy}
                    onClick={() =>
                      update(
                        { action: "archive", archived: !party.archived },
                        party.archived
                          ? "战役已恢复。"
                          : "战役已归档，角色保留。",
                      )
                    }
                  >
                    {party.archived ? (
                      <>
                        <ArchiveRestore />
                        恢复战役
                      </>
                    ) : (
                      <>
                        <Archive />
                        归档战役
                      </>
                    )}
                  </button>
                  {party.archived && (
                    <button
                      disabled={busy || !!roster.length}
                      onClick={removal}
                    >
                      <Trash2 />
                      删除战役
                    </button>
                  )}
                </div>
                {party.archived && roster.length > 0 && (
                  <small>删除前请先移出所有成员。</small>
                )}
              </section>
            )}
          </div>
        </div>
      )}
      {panel?.action === "new" && (
        <CreateCampaign
          entries={entries}
          busy={busy}
          issue={error}
          close={close}
          save={accept}
        />
      )}
      {panel?.action === "session" && party && mod && (
        <AddSession
          busy={busy}
          close={close}
          campaign={party}
          mod={mod}
          issue={error}
          save={(s) =>
            update(
              { action: "append", session: s },
              "场次已保存，共享资源已更新。",
            )
          }
        />
      )}
      {panel?.action === "log" && party && (
        <EditNotes
          busy={busy}
          close={close}
          campaign={party}
          session={panel.session}
          issue={error}
          save={(text) =>
            update(
              { action: "log", session: panel.session.id, text },
              "已保存本机日志。",
            )
          }
        />
      )}
      {panel?.action === "join" && mod && d && (
        <CampaignModal title="加入已有角色" busy={busy} close={close}>
          <div className="campJoin">
            <RuleDetails config={d} mod={mod} />
            <p>
              只列出当前仓库中已成卡、未编辑、未加入其他战役并且规则完全相同的角色。
            </p>
            {!joinable.length && (
              <small>暂无符合条件的角色。可以返回「成员」新建战役角色。</small>
            )}
            {joinable.map((c) => {
              const issue = admissionIssue(d, mod, c.draft, c.reserved);
              return (
                <div className="campMember" key={idOf(c)}>
                  <div>
                    <b>
                      {display(c)} · V{c.version}
                    </b>
                    {issue && <small>{issue}</small>}
                  </div>
                  <button
                    aria-label={"加入战役 · " + display(c)}
                    disabled={!!issue || busy}
                    onClick={() =>
                      update(
                        { action: "join", role: idOf(c) },
                        "成员已加入战役。",
                      )
                    }
                  >
                    加入战役
                  </button>
                </div>
              );
            })}
            {error && (
              <div role="alert" className="campError">
                {error}
              </div>
            )}
          </div>
        </CampaignModal>
      )}
      {panel?.action === "inspect" && (
        <ImportCampaign
          preview={panel.preview}
          busy={busy}
          close={close}
          accept={accept}
          goRules={goRules}
          error={error}
        />
      )}
      {panel?.action === "export" && party && (
        <CampaignModal title="导出场次记录" close={close} busy={busy}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void getLog();
            }}
          >
            <p>
              文本包含共享资源、公开摘要，以及当前成员的角色名、成长内容和版本号。不会导出角色档。
            </p>
            {party.logs && (
              <label className="campCheck">
                <input
                  type="checkbox"
                  checked={privateNotes}
                  onChange={(e) => include(e.target.checked)}
                />
                附加本机日志
              </label>
            )}
            <small>只向他人发送规则与公开信息时，请使用「分享配置」。</small>
            <FormActions
              issue={error}
              busy={busy}
              close={close}
              action="下载文本"
            />
          </form>
        </CampaignModal>
      )}
    </div>
  );
}

function ImportCampaign({
  preview,
  accept,
  goRules,
  error,
  busy,
  close,
}: {
  preview: Awaited<ReturnType<typeof inspectCampaign>>;
  accept: (config: CampaignConfig, local?: Campaign) => Promise<void>;
  goRules: () => void;
  error: string;
  busy: boolean;
  close: () => void;
}) {
  const { config, mod, local, problem } = preview;
  return (
    <CampaignModal title="核对战役配置" busy={busy} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) void accept(config, local);
        }}
      >
        <b>
          {config.name} · 配置 V{config.revision}
        </b>
        {config.brief && <p>{config.brief}</p>}
        <RuleDetails config={config} mod={mod} />
        <p>
          共享资源 {config.resources.length} 项 · 已登记{" "}
          {config.sessions.length} 场
        </p>
        {config.resources.length > 0 && (
          <small>
            {config.resources
              .map((r) => r.label + " " + campaignBalances(config).get(r.id))
              .join(" · ")}
          </small>
        )}
        {config.sessions.length > 0 && (
          <details>
            <summary>查看场次</summary>
            {config.sessions.map((s) => (
              <p key={s.id}>
                {s.date} · {s.title}{" "}
                {s.allowance !== undefined
                  ? "· 每人 " + s.allowance + " 点"
                  : ""}
                <br />
                {s.summary}
              </p>
            ))}
          </details>
        )}
        {problem ? (
          <>
            <div role="alert" className="campError">
              {problem}
            </div>
            <div className="campEnd">
              <button type="button" onClick={close}>
                关闭预览
              </button>
              {!mod && problem.includes("缺少") && (
                <button type="button" onClick={goRules}>
                  去规则库
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <small>
              {local
                ? "将新增 " +
                  (config.sessions.length - local.config.sessions.length) +
                  " 场。现有场次、成员和本机日志均保留。"
                : "将建立一份本地战役。配置中没有成员名单、角色档和本机日志。"}
            </small>
            <FormActions
              issue={error}
              action={local ? "追加新场次" : "确认导入战役"}
              busy={busy}
              close={close}
            />
          </>
        )}
      </form>
    </CampaignModal>
  );
}
