import { MemberHint, ChooseCampaignGrowth } from "./MemberGrowth";
import type { SessionChoice } from "./campaign";
import { ReferenceButton } from "./ReferenceButton";
import { PackageSources } from "./PackageSources";
import { characterName, titleField, subtitleField, numericLabel } from "./data";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Download,
  History,
  Pencil,
  RotateCcw,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { RollHistory } from "./RollPanel";
import { PairDisplay } from "./PairDisplay";
import { GeneratedSummary } from "./GenerationPanel";
import { DeckOverview } from "./DeckPanel";
import { CharacterCard } from "./CharacterCard";
import { CardReader } from "./CardReader";
import { activePools, visibleDraft } from "./sourceReport";
import { ValueBreakdown } from "./ValueSources";
import { visibleSections } from "./characterSheet";
import {
  rollRules,
  effectiveRoll,
  balance,
  budgetFor,
  originalDice,
  replayRoll,
} from "./mechanics";
import type { Draft } from "./engine";
import { type Workspace, revisions } from "./storage";
import { changes, type Revision } from "./revisions";
import "./character.css";
import { GrowthLog } from "./GrowthEditor";
import { ExportDialog } from "./ExportDialog";
import { MigrationButton, useInstalledVersions } from "./MigrationDialog";

// The stored edit token survives reload. The browser lock only lives as long
// as this editor is open, so another tab can still inspect the formal head.
export function useEditLock(token?: string) {
  const [lock, setLock] = useState<{
    token: string;
    status: "held" | "other";
  }>();
  useEffect(() => {
    if (!token) return;
    if (!navigator.locks) {
      setLock({ token, status: "other" });
      return;
    }
    let disposed = false;
    let release: () => void;
    const wait = new Promise<void>((resolve) => (release = resolve));
    void navigator.locks
      .request("tcw-edit-" + token, { ifAvailable: true }, async (lock) => {
        if (disposed) return;
        setLock({ token, status: lock ? "held" : "other" });
        if (lock) await wait;
      })
      .catch(() => {
        if (!disposed) setLock({ token, status: "other" });
      });
    return () => {
      disposed = true;
      release();
    };
  }, [token]);
  if (!token) return "none";
  return lock?.token === token ? lock.status : "loading";
}

export function Diff({
  before,
  after,
  mod,
}: {
  before: Draft;
  after: Draft;
  mod: Workspace["mod"];
}) {
  const rows = changes(before, after, mod.rules);
  if (!rows.length) return <p>角色数据相同。</p>;
  return (
    <div className="diff">
      {rows.map((x, i) => (
        <div key={i}>
          <small>{x.label}</small>
          <span>{x.before === "" ? "未填写" : x.before}</span>
          <ChevronRight size={17} />
          <b>{x.after === "" ? "未填写" : x.after}</b>
        </div>
      ))}
    </div>
  );
}
function HistoryPanel({
  ws,
  restore,
  disabled,
}: {
  ws: Workspace;
  restore: (n: number) => void;
  disabled: boolean;
}) {
  const [list, setList] = useState<Revision[]>([]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(Math.max(1, ws.version - 1));
  useEffect(() => {
    let stale = false;
    revisions(ws)
      .then((items) => {
        if (!stale) setList(items);
      })
      .catch(() => {
        if (!stale) setError("角色状态已更新，请刷新后再查看历史。");
      });
    return () => {
      stale = true;
    };
  }, [ws]);
  const chosen = list[selected - 1];
  if (error) return <p role="alert">{error}</p>;
  if (!chosen) return <p>正在读取版本…</p>;
  const isHead = selected === ws.version;
  return (
    <div className="historyGrid">
      <section>
        <h2>版本历史</h2>
        {list
          .map((r, i) => (
            <button
              className="versionRow"
              key={i}
              aria-pressed={selected === i + 1}
              onClick={() => setSelected(i + 1)}
            >
              <b>V{i + 1}</b>
              <span>
                {r.restoredFrom
                  ? "恢复自 V" + r.restoredFrom
                  : i > 0 &&
                      (r.draft.advances?.length ?? 0) >
                        (list[i - 1]?.draft.advances?.length ?? 0)
                    ? "成长 · " + r.draft.advances!.at(-1)!.session
                    : i
                      ? "编辑提交"
                      : "初始版本"}
                {i + 1 === ws.version ? " · 当前" : ""}
                <small>
                  {r.at ? new Date(r.at).toLocaleString("zh-CN") : "早期存档"}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))
          .reverse()}
      </section>
      <section>
        <h2>
          {isHead
            ? "当前版本 V" + selected
            : "从当前 V" + ws.version + " 恢复到 V" + selected + " 的变化"}
        </h2>
        {!isHead && (
          <Diff before={ws.draft} after={chosen.draft} mod={ws.mod} />
        )}
        <GrowthLog mod={ws.mod} draft={chosen.draft} />
        <h3>V{selected} 的角色数据</h3>
        <dl>
          {chosen.draft.snapshot.fields
            .filter((f) => !f.hidden)
            .map((f, i) => (
              <div key={i}>
                <dt>{f.label}</dt>
                <dd>{f.value === "" ? "—" : (f.value ?? "—")}</dd>
              </div>
            ))}
          {chosen.draft.snapshot.skills.map((x) => (
            <div key={x.id}>
              <dt>{x.name}</dt>
              <dd>{x.total}</dd>
            </div>
          ))}
        </dl>
        {!isHead && (
          <>
            <p>恢复会创建 V{ws.version + 1}，所有已有版本都会保留。</p>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => {
                if (
                  window.confirm(
                    "将 V" +
                      selected +
                      " 的数据恢复为新版本 V" +
                      (ws.version + 1) +
                      "？",
                  )
                )
                  restore(selected);
              }}
            >
              <RotateCcw />
              恢复为 V{ws.version + 1}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
type Props = {
  ws: Workspace;
  disabled: boolean;
  back: () => void;
  edit: () => void;
  grow: (choice?: SessionChoice) => void;
  migrated: (ws: Workspace) => void;
  restore: (n: number) => void;
  readOnly?: boolean;
};
export function Character({
  ws,
  disabled,
  back,
  edit,
  grow,
  migrated,
  restore,
  readOnly,
}: Props) {
  const { mod: m, draft: original, version } = ws;
  const versions = useInstalledVersions(m.lock.id);
  const route = original.snapshot.route;
  const d = visibleDraft(m, original);
  const [exporting, setExporting] = useState(false);
  const sheet = m.model.sheet;
  const sections = sheet ? visibleSections(m, sheet, original) : [];
  const card = sheet && sections.length ? sheet : undefined;
  const [chosen, setTab] = useState<string>();
  const tab =
    (!card && chosen === "角色卡" ? undefined : chosen) ??
    (card ? "角色卡" : "角色总览");
  const tabs = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const detail = useRef<HTMLElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  function showSkill(index: number, fromLink = false) {
    if (index < 0) return;
    setSelected(index);
    requestAnimationFrame(() => {
      const area = detail.current;
      if (!area) return;
      area.scrollTop = 0;
      const stacked = window.matchMedia("(max-width:930px)").matches;
      if (stacked || fromLink)
        area.querySelector("h2")?.focus({ preventScroll: true });
      if (stacked) area.scrollIntoView({ block: "start" });
    });
  }
  const { skills } = d.snapshot;
  const fields = d.snapshot.fields.filter((f) => !f.hidden);
  const skill = skills[selected];
  const spotlight = (field?: string) =>
    tab === "角色卡" && field
      ? sections.find(
          ({ section, values }) =>
            section.layout === "spotlight" &&
            values[0]?.key === "field:" + field &&
            !values[0].empty,
        )?.section.id
      : undefined;
  const subtitleId = subtitleField(m);
  const subtitle = spotlight(subtitleId)
    ? undefined
    : d.snapshot.fields[m.model.fields.findIndex((f) => f.id === subtitleId)]
        ?.value;
  const stats = rollRules(m.rules).filter(
    (r) =>
      (!route || route.fields.includes(r.target)) &&
      m.model.fields.some((f) => f.id === r.target),
  );
  const pools = activePools(m, d);
  const activeRollIds = new Set(stats.map((r) => r.id));
  const records = d.rolls.filter((v) => activeRollIds.has(v.id));
  const roll =
    stats.length === 1 ? effectiveRoll(stats[0], records) : undefined;
  const name = characterName(d.snapshot);
  const nameSection = spotlight(titleField(m)?.id);
  function inspectRecord(record: string) {
    setTab("角色总览");
    showSkill(
      skills.findIndex((s) => s.id === record),
      true,
    );
    if (!window.matchMedia("(max-width:930px)").matches)
      requestAnimationFrame(() =>
        tabs.current?.scrollIntoView({ block: "start" }),
      );
  }
  return (
    <div className="characterPage">
      <div className="roleTop">
        <button aria-label="返回工作区" disabled={disabled} onClick={back}>
          <ArrowLeft />
          工作区
        </button>
        <span className="space" />
        <ReferenceButton source={m} draft={original} disabled={disabled} />
        {card && (
          <CardReader
            sheet={card}
            sections={sections}
            nameSection={nameSection}
            inspect={inspectRecord}
            sources={{ def: m, draft: original }}
            disabled={disabled}
          />
        )}
        {!readOnly && (
          <button disabled={disabled} onClick={edit}>
            <Pencil />
            编辑角色
          </button>
        )}
        {!readOnly &&
          m.rules.growth &&
          (ws.campaign ? (
            <ChooseCampaignGrowth ws={ws} grow={grow} disabled={disabled} />
          ) : (
            <button disabled={disabled} onClick={() => grow()}>
              <TrendingUp />
              角色成长
            </button>
          ))}
        {m.pdf.mode === "editable" && (
          <button
            className="primary"
            disabled={disabled}
            onClick={() => setExporting(true)}
          >
            <Download />
            导出可填 PDF
          </button>
        )}
      </div>
      {exporting && (
        <ExportDialog
          ws={ws}
          includeRuleVersion={versions.length > 1}
          close={() => setExporting(false)}
        />
      )}
      {readOnly && (
        <p role="status">
          {navigator.locks
            ? "另一窗口正在编辑。这里显示正式版本。关闭编辑窗口后，刷新此页可以继续编辑。"
            : "此浏览器无法锁定编辑草稿。请使用支持 Web Locks 的浏览器打开本机或 HTTPS 站点。"}
        </p>
      )}
      <article className={"roleCover" + (nameSection ? " compactCover" : "")}>
        <strong>
          <Sparkles size={18} />
          {m.manifest.name}
        </strong>
        <div className="row">
          {!nameSection && <h1>{name}</h1>}
          <span>正式版 V{version}</span>
        </div>
        <div className="roleRule">
          <small>
            {subtitle !== undefined && subtitle !== "" && subtitle + " · "}规则
            v{m.lock.version}
          </small>
          {!readOnly && (
            <MigrationButton
              ws={ws}
              versions={versions}
              disabled={disabled}
              done={migrated}
            />
          )}
        </div>
      </article>
      <MemberHint ws={ws} />
      {tab !== "版本历史" && !!ws.reserved?.length && (
        <p className="checkNotice">
          已保留 {ws.reserved.length}{" "}
          项成长检定。进入对应的成长轮次时，将沿用原骰面、门槛和费用。
        </p>
      )}
      {tab !== "版本历史" && <GrowthLog mod={m} draft={original} />}
      <div className={"roleTabs" + (card ? " withCard" : "")} ref={tabs}>
        {[...(card ? ["角色卡"] : []), "角色总览", "角色资料", "版本历史"].map(
          (t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === "版本历史" && <History />}
              {t}
            </button>
          ),
        )}
      </div>
      {tab === "角色卡" && card && (
        <CharacterCard
          sheet={card}
          sections={sections}
          nameSection={nameSection}
          inspect={inspectRecord}
          sources={{ def: m, draft: original }}
        />
      )}
      {tab === "角色总览" && (
        <div className={skill ? "roleGrid" : ""}>
          {!stats.length && (
            <section>
              <h2>角色资料</h2>
              <dl>
                {fields.map((f, i) => (
                  <div key={i}>
                    <dt>{f.label}</dt>
                    <dd>{f.value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {stats.length === 1 && (
            <section className="rollBox">
              <div className="row">
                <h2>
                  {m.model.fields.find((f) => f.id === stats[0].target)?.label}
                </h2>
                <span className="space" />
                <small>{stats[0].expression}</small>
              </div>
              <div className="resultCircle">
                <strong>{roll?.total ?? "—"}</strong>
                <small>{roll ? "已确认" : "未投掷"}</small>
              </div>
              {stats[0].pair ? (
                <PairDisplay pair={stats[0].pair} record={roll} />
              ) : (
                <div className="dieList">
                  {roll &&
                    replayRoll(stats[0], roll)
                      .groups.flatMap((g) => g.dice)
                      .map((die, i) => (
                        <b key={i}>
                          {die.kept ? die.face : <del>{die.face}</del>}
                        </b>
                      ))}
                </div>
              )}
              <small>掷骰记录 · {records.length} 次</small>
              <RollHistory rule={stats[0]} records={records} />
            </section>
          )}
          {stats.length > 1 && (
            <section className="rollOverview">
              <h2>掷骰结果</h2>
              {stats.map((r) => {
                const records = d.rolls.filter((v) => v.id === r.id);
                const chosen = effectiveRoll(r, records);
                return (
                  <div key={r.id} className="statRecord">
                    <div className="row">
                      <b>
                        {m.model.fields.find((f) => f.id === r.target)?.label}
                      </b>
                      <span className="space" />
                      <strong>{chosen?.total ?? "—"}</strong>
                    </div>
                    <small>
                      {r.expression}
                      {chosen &&
                        !r.pair &&
                        originalDice.test(r.expression) &&
                        " · " + chosen.faces.join(" + ")}
                    </small>
                    {r.pair && <PairDisplay pair={r.pair} record={chosen} />}
                    <RollHistory rule={r} records={records} />
                  </div>
                );
              })}
              <small>掷骰记录 · {records.length} 次</small>
            </section>
          )}
          {skill && (
            <>
              <section>
                <div className="row">
                  <h2>
                    {m.tables.collections?.filter((t) => t.kind === "numbers")
                      .length === 1
                      ? m.tables.collections.find((t) => t.kind === "numbers")!
                          .name
                      : "数值明细"}
                  </h2>
                  <span className="space" />
                  <div>
                    {pools.map((pool) => {
                      const budget = budgetFor(
                        m.rules,
                        pool,
                        d.rolls,
                        d.snapshot.values,
                      );
                      return (
                        <small key={pool.id}>
                          {pool.label} {budget - balance(m.rules, d, pool)} /{" "}
                          {budget}
                        </small>
                      );
                    })}
                  </div>
                </div>
                {skills.map((s, i) => (
                  <button
                    key={s.id}
                    className="skillChoice"
                    ref={i === selected ? active : undefined}
                    aria-pressed={i === selected}
                    onClick={() => showSkill(i)}
                  >
                    <BookOpen />
                    <span>
                      {numericLabel(m, s.id)}
                      <small>{s.description}</small>
                    </span>
                    <strong>{s.total}</strong>
                    <ChevronRight />
                  </button>
                ))}
              </section>
              <section aria-live="polite" className="breakdown" ref={detail}>
                <button
                  className="backToSkill"
                  onClick={() => {
                    active.current?.focus({ preventScroll: true });
                    active.current?.scrollIntoView({ block: "center" });
                  }}
                >
                  <ArrowLeft />
                  返回选中项
                </button>
                <ValueBreakdown
                  def={m}
                  draft={d}
                  pools={pools}
                  skill={skill}
                  jump={(record) =>
                    showSkill(
                      skills.findIndex((s) => s.id === record),
                      true,
                    )
                  }
                />
              </section>
            </>
          )}
        </div>
      )}
      {tab === "角色资料" && (
        <section>
          <h2>角色资料</h2>
          <dl>
            {fields.map((f, i) => (
              <div key={i}>
                <dt>{f.label}</dt>
                <dd>{f.value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <GeneratedSummary m={m} d={d} />
          <DeckOverview ws={ws} />
          <h3>锁定规则</h3>
          <small>
            {m.lock.id} · v{m.lock.version}
          </small>
          <small>SHA-256　{m.lock.digest}</small>
          {m.lock.recipe && <PackageSources recipe={m.lock.recipe} mod={m} />}
        </section>
      )}
      {tab === "版本历史" && (
        <HistoryPanel
          ws={ws}
          disabled={disabled || !!readOnly}
          restore={restore}
        />
      )}
    </div>
  );
}
