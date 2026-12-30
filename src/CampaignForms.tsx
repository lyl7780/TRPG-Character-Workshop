import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type FormEvent,
} from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import type { CampaignConfig, CampaignSession, Mod } from "./contracts";
import { installed, type Entry } from "./storage";
import { numericRows, numericLabel } from "./data";
import {
  creatingCampaign,
  resourceId,
  newSessionId,
  today,
  campaignBalances,
  verifyCampaign,
  rangeLabel,
  type Campaign,
} from "./campaign";
import { PackageSources } from "./PackageSources";

type Closing = { close: () => void; busy: boolean };
export function CampaignModal({
  title,
  children,
  close,
  busy,
}: { title: string; children: ReactNode } & Closing) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="campaignModal"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="campRow">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
          disabled={busy}
          aria-label="关闭"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "无法保存战役。";
export function FormActions({
  busy,
  close,
  action,
  issue,
}: { action: string; issue?: string } & Closing) {
  return (
    <>
      {issue && (
        <div className="campError" role="alert">
          {issue}
        </div>
      )}
      <div className="campEnd">
        <button type="button" disabled={busy} onClick={close}>
          取消
        </button>
        <button type="submit" className="primary" disabled={busy}>
          <Check />
          {action}
        </button>
      </div>
    </>
  );
}

export function RuleDetails({
  config,
  mod,
}: {
  config: CampaignConfig;
  mod?: Mod;
}) {
  const c = config.admission;
  return (
    <div className="campLock">
      <strong>
        {config.rule} · v{config.lock.version}
      </strong>
      <small>
        {config.lock.id} · {config.lock.digest}
      </small>
      {config.lock.recipe && (
        <small>
          组合含 {config.lock.recipe.layers.length} 个扩展，
          {config.lock.recipe.resolutions.length} 项冲突选择
        </small>
      )}
      {mod?.lock.recipe && (
        <PackageSources mod={mod} recipe={mod.lock.recipe} />
      )}
      {c && (
        <p>
          入团要求 · {mod ? numericLabel(mod, c.record) : c.record}{" "}
          {rangeLabel(c)}
        </p>
      )}
      <p>
        {config.onlySessions
          ? "成员仅能通过已开放的场次成长。"
          : mod && !mod.rules.growth
            ? "这份规则未启用角色成长。"
            : "成员可按规则独立成长，也可使用已开放的场次。"}
      </p>
    </div>
  );
}
export function CreateCampaign({
  busy,
  close,
  entries,
  save,
  issue,
}: Closing & {
  entries: Entry[];
  save: (config: CampaignConfig) => Promise<void>;
  issue: string;
}) {
  const [digest, pick] = useState(entries[0]?.digest ?? "");
  const [mod, load] = useState<Mod>();
  const [config, set] = useState<CampaignConfig>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    load(undefined);
    fail("");
    installed(digest)
      .then((m) => {
        if (!active) return;
        load(m);
        set((old) => {
          const clean = creatingCampaign(m);
          if (old)
            Object.assign(clean, {
              name: old.name,
              brief: old.brief,
              resources: old.resources,
            });
          return clean;
        });
      })
      .catch((e) => {
        if (active) fail(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [digest]);
  const edit = (fn: (d: CampaignConfig) => void) => {
    if (!config) return;
    const d = structuredClone(config);
    fn(d);
    set(d);
    fail("");
  };
  const numbers = mod ? numericRows(mod) : [];
  const saveForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!mod || !config || mod.lock.digest !== digest || busy) return;
    const next = structuredClone(config);
    next.name = next.name.trim();
    next.brief = next.brief.trim();
    for (const r of next.resources) r.label = r.label.trim();
    try {
      verifyCampaign(next, mod);
      await save(next);
    } catch (err) {
      fail(errorText(err));
    }
  };
  return (
    <CampaignModal title="新建战役" busy={busy} close={close}>
      <form onSubmit={saveForm}>
        <label>
          锁定规则
          <select value={digest} onChange={(e) => pick(e.target.value)}>
            {entries.map((m) => (
              <option key={m.digest} value={m.digest}>
                {m.name} · v{m.version} · {m.digest.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {config && mod && (
          <>
            <div className="campNote">
              新角色和已有成员使用同一份规则，包含其中的模板、已选扩展和房规。创建后固定此版本。
            </div>
            <label>
              战役名称
              <input
                required
                value={config.name}
                maxLength={80}
                placeholder="填写本次旅程的名称"
                onChange={(e) => edit((d) => (d.name = e.target.value))}
              />
            </label>
            <label>
              共享说明
              <textarea
                maxLength={2000}
                value={config.brief}
                placeholder="可写入团约定和公开背景，分享配置时会一并导出"
                onChange={(e) => edit((d) => (d.brief = e.target.value))}
              />
            </label>
            {mod.rules.growth && (
              <label className="campCheck">
                <input
                  type="checkbox"
                  checked={config.onlySessions}
                  onChange={(e) =>
                    edit((d) => (d.onlySessions = e.target.checked))
                  }
                />
                成员只按场次成长
              </label>
            )}
            {numbers.length > 0 && (
              <label>
                入团时检查
                <select
                  value={config.admission?.record ?? ""}
                  onChange={(e) =>
                    edit((d) => {
                      if (!e.target.value) delete d.admission;
                      else d.admission = { record: e.target.value };
                    })
                  }
                >
                  <option value="">不限制数值</option>
                  {numbers.map((n) => (
                    <option key={n.id} value={n.id}>
                      {numericLabel(mod, n.id)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {config.admission && (
              <div className="campCols">
                {(["minimum", "maximum"] as const).map((k) => (
                  <label key={k}>
                    {k === "minimum" ? "入团最低值" : "入团最高值"}
                    <input
                      type="number"
                      placeholder="不限"
                      value={config.admission?.[k] ?? ""}
                      onChange={(e) =>
                        edit((d) => {
                          if (e.target.value === "") delete d.admission![k];
                          else d.admission![k] = Number(e.target.value);
                        })
                      }
                    />
                  </label>
                ))}
                <small>
                  至少填写一个边界。加入已有角色或为本战役首次成卡时检查最终值，之后的成长不受入团门槛限制。
                </small>
              </div>
            )}
            <div className="campRow">
              <b>共享资源 · {config.resources.length}</b>
              <button
                type="button"
                disabled={config.resources.length >= 40}
                onClick={() =>
                  edit((d) =>
                    d.resources.push({
                      id: resourceId(),
                      label: "",
                      initial: 0,
                    }),
                  )
                }
              >
                <Plus />
                添加资源
              </button>
            </div>
            {config.resources.map((r, i) => (
              <div key={r.id} className="campResourceEdit">
                <label>
                  资源名称
                  <input
                    aria-label={"资源名称 " + (i + 1)}
                    maxLength={80}
                    value={r.label}
                    required
                    onChange={(e) =>
                      edit((d) => (d.resources[i].label = e.target.value))
                    }
                  />
                </label>
                <label>
                  初始数量
                  <input
                    aria-label={"初始数量 " + (i + 1)}
                    type="number"
                    min="0"
                    max="1000000"
                    value={r.initial}
                    onChange={(e) =>
                      edit(
                        (d) =>
                          (d.resources[i].initial = Number(e.target.value)),
                      )
                    }
                  />
                </label>
                <label>
                  上限
                  <input
                    aria-label={"资源上限 " + (i + 1)}
                    type="number"
                    min="0"
                    max="1000000"
                    value={r.cap ?? ""}
                    placeholder="不限"
                    onChange={(e) =>
                      edit((d) => {
                        if (e.target.value === "") delete d.resources[i].cap;
                        else d.resources[i].cap = Number(e.target.value);
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  aria-label={"移除资源 " + (i + 1)}
                  className="icon"
                  onClick={() => edit((d) => d.resources.splice(i, 1))}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <small>
              共享资源按队伍记账，按场次登记增减。每个角色的成长额度由锁定的 MOD
              单独限制。
            </small>
          </>
        )}
        <FormActions
          busy={busy || !mod}
          close={close}
          action="创建战役"
          issue={error || issue}
        />
      </form>
    </CampaignModal>
  );
}

export function AddSession({
  campaign,
  mod,
  busy,
  issue,
  close,
  save,
}: Closing & {
  campaign: Campaign;
  mod: Mod;
  issue: string;
  save: (s: CampaignSession) => Promise<void>;
}) {
  const config = campaign.config,
    plan = mod.rules.growth;
  const balances = campaignBalances(config);
  const [s, set] = useState<CampaignSession>(() => ({
    id: newSessionId(),
    date: today(),
    title: "",
    summary: "",
    changes: [],
    ...(plan ? { allowance: plan.budget } : {}),
  }));
  const [deltas, change] = useState<Record<string, string>>({});
  const [error, fail] = useState("");
  const edit = (patch: Partial<CampaignSession>) => {
    set({ ...s, ...patch });
    fail("");
  };
  function send(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next = {
      ...s,
      title: s.title.trim(),
      summary: s.summary.trim(),
      changes: config.resources.flatMap((r) => {
        const delta = Number(deltas[r.id] ?? 0);
        return delta ? [{ resource: r.id, delta }] : [];
      }),
    };
    if (next.allowance === undefined) delete next.allowance;
    try {
      verifyCampaign(
        {
          ...config,
          sessions: [...config.sessions, next],
          revision: config.revision + 1,
        },
        mod,
      );
      void save(next).catch((e) => fail(errorText(e)));
    } catch (e) {
      fail(errorText(e));
    }
  }
  return (
    <CampaignModal title="登记场次" busy={busy} close={close}>
      <form onSubmit={send}>
        <div className="campCols">
          <label>
            场次名称
            <input
              required
              maxLength={80}
              value={s.title}
              onChange={(e) => edit({ title: e.target.value })}
            />
          </label>
          <label>
            场次日期
            <input
              required
              type="date"
              value={s.date}
              onChange={(e) => edit({ date: e.target.value })}
            />
          </label>
        </div>
        <label>
          公开摘要
          <textarea
            maxLength={2000}
            placeholder="随战役配置分享，私人记录请在保存后写入本机日志"
            value={s.summary}
            onChange={(e) => edit({ summary: e.target.value })}
          />
        </label>
        {config.resources.length > 0 && (
          <div>
            <b>共享资源变化</b>
            <small>增加填正数，消耗填负数，留空表示不变。</small>
            {config.resources.map((r) => {
              const start = balances.get(r.id)!;
              const next = start + Number(deltas[r.id] ?? 0);
              return (
                <div key={r.id} className="campDelta">
                  <span>{r.label}</span>
                  <input
                    aria-label={r.label + "变化"}
                    type="number"
                    value={deltas[r.id] ?? ""}
                    placeholder="0"
                    onChange={(e) => {
                      change({ ...deltas, [r.id]: e.target.value });
                      fail("");
                    }}
                  />
                  <strong data-error={next < 0 || next > (r.cap ?? 1_000_000)}>
                    {start} → {next}
                    {r.cap !== undefined ? " / " + r.cap : ""}
                  </strong>
                </div>
              );
            })}
          </div>
        )}
        {plan && (
          <>
            <label className="campCheck">
              <input
                type="checkbox"
                checked={s.allowance !== undefined}
                onChange={(e) =>
                  edit({
                    allowance: e.target.checked ? plan.budget : undefined,
                  })
                }
              />
              开放本场成长
            </label>
            {s.allowance !== undefined && (
              <div className="campCols">
                <label>
                  每名成员的成长额度
                  <input
                    type="number"
                    required
                    min="0"
                    max={plan.budget}
                    value={s.allowance}
                    onChange={(e) =>
                      edit({ allowance: Number(e.target.value) })
                    }
                  />
                </label>
                <small>
                  每名角色在本场可成长一次。规则上限为 {plan.budget}{" "}
                  {plan.label}。剩余额度不结转。
                </small>
              </div>
            )}
          </>
        )}
        <div className="campNote">
          场次保存后会写入公开配置。要纠正收支，请另记一场调整。私人日志可以随时修改。
        </div>
        <FormActions
          close={close}
          busy={busy}
          issue={error || issue}
          action="保存场次"
        />
      </form>
    </CampaignModal>
  );
}

export function EditNotes({
  campaign,
  session,
  busy,
  issue,
  close,
  save,
}: Closing & {
  campaign: Campaign;
  session: CampaignSession;
  issue: string;
  save: (s: string) => Promise<void>;
}) {
  const original = Object.hasOwn(campaign.notes, session.id)
    ? campaign.notes[session.id]
    : "";
  const [text, set] = useState(original);
  const leave = () => {
    if (text === original || window.confirm("放弃未保存的本机日志？")) close();
  };
  return (
    <CampaignModal title="编辑本机日志" close={leave} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(text);
        }}
      >
        <b>
          {session.date} · {session.title}
        </b>
        <label>
          本机日志
          <textarea
            rows={8}
            maxLength={6000}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <small>
          仅保存在当前浏览器，分享配置不含此内容。清空后保存会删除这条日志。
        </small>
        <FormActions
          close={leave}
          busy={busy}
          issue={issue}
          action="保存日志"
        />
      </form>
    </CampaignModal>
  );
}
