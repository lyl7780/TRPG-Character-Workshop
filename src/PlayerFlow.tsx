import { useLayoutEffect, useRef, useState } from "react";
import { CallHeader, CallEntry, CallFooter } from "./SubflowPanel";
import { currentCall } from "./subflowState";
import { controlKey, subflowById, visibleCalls } from "./subflows";
import {
  minimumPicks,
  numericLabel,
  optionsFor,
  selectedIds,
  sourceTable,
  cellText,
  type Selection,
} from "./data";
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Dices,
  BookOpen,
  ChevronRight,
} from "lucide-react";
import {
  type Action,
  current,
  problems,
  editRoute,
  checkReview,
  downstreamChoiceIssue,
  confirmTarget,
} from "./engine";
import { testLabel, testValue } from "./characterTests";
import { filterInputs } from "./routes";
import { lookupMatch } from "./lookup";
import { activeChoices, choiceStatus } from "./choiceGroups";
import { exclusiveStatus } from "./exclusions";
import "./choiceGroups.css";
import type { Workspace } from "./storage";
import { Allocation } from "./Allocation";
import { poolPauses } from "./poolActivation";
import { PausedAllocation } from "./PausedAllocation";
import { RollPanel } from "./RollPanel";
import { GeneratedSummary, GenerationControls } from "./GenerationPanel";
import { DeckPanel } from "./DeckPanel";
import { pageRolls, poolRules, rerollProblem, fundingRolls } from "./mechanics";
import { hasLiveRules } from "./settlement";
import { inspectBudget, poolIssues, visibleDraft } from "./sourceReport";
import { Diff } from "./Character";
import { useSourceDialog } from "./ValueSources";
export function Summary({ ws }: { ws: Workspace }) {
  const { snapshot: s } = ws.draft;
  const { open, dialog } = useSourceDialog({ def: ws.mod, draft: ws.draft });
  return (
    <>
      {dialog}
      <dl>
        {s.fields
          .filter((f) => !f.hidden)
          .map((x, i) => (
            <div key={i}>
              <dt>{x.label}</dt>
              <dd>{x.value ?? "—"}</dd>
            </div>
          ))}
        {s.skills.map((x) => {
          const label = numericLabel(ws.mod, x.id);
          return (
            <div className="summaryRecord" key={x.id}>
              <dt>{label}</dt>
              <dd>
                <button
                  type="button"
                  className="summaryValue"
                  aria-label={"查看" + label + "的数值来源 · " + x.total}
                  aria-haspopup="dialog"
                  onClick={() => open?.({ kind: "record", id: x.id })}
                >
                  {x.total}
                  <ChevronRight size={14} />
                </button>
              </dd>
            </div>
          );
        })}
      </dl>
    </>
  );
}

function LookupResult({ ws, field }: { ws: Workspace; field: Selection }) {
  const { mod, draft } = ws;
  const match = lookupMatch(mod, field, draft.rolls);
  const source = mod.model.fields.find((f) => f.id === field.lookup!.roll)!;
  const table = sourceTable(mod, field.id)!;
  const cells = match
    ? table.columns
        .filter((c) => c.shown !== false)
        .flatMap((c) => {
          const text = cellText(mod, match.row, c);
          return text ? [{ ...c, text }] : [];
        })
    : [];
  return (
    <div role="group" aria-label={field.label} className="lookupResult">
      <div className="row">
        <Dices size={17} />
        <b>{field.label}</b>
        <small>
          {field.lookup?.mode === "compare" ? "双骰比较" : "掷骰查表"}
        </small>
      </div>
      <div aria-live="polite">
        {match ? (
          <>
            <strong>{match.row.name}</strong>
            <small>
              {match.comparison ?? (
                <>
                  {source.label} {match.total} · {table.name} ·{" "}
                  {match.min === match.max
                    ? match.min + " 点"
                    : match.min + " 至 " + match.max + " 点"}
                </>
              )}
            </small>
            {match.row.description && <p>{match.row.description}</p>}
            {cells.length > 0 && (
              <dl>
                {cells.map((c) => (
                  <div key={c.id}>
                    <dt>{c.label}</dt>
                    <dd>{c.text}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        ) : (
          <small>
            掷出「{source.label}」后自动从「{table.name}」读取结果。
          </small>
        )}
      </div>
    </div>
  );
}

function ChoicePanel({
  ws,
  field,
  heading,
  locked,
  send,
}: {
  ws: Workspace;
  field: Selection;
  heading: boolean;
  locked: boolean;
  send: (action: Action) => void;
}) {
  const [query, search] = useState("");
  const [review, setReview] = useState(false);
  const [showChecks, setShowChecks] = useState(false);
  const { mod, draft } = ws;
  const target = field.id;
  const table = sourceTable(mod, target);
  const options = optionsFor(mod, target);
  const max = field.maxSelections ?? 1;
  const status = choiceStatus(mod, draft, field);
  const exclusive = exclusiveStatus(mod, draft, field, status);
  const pending =
    (status?.source && !status.groups.length && status.pending) ||
    status?.conflict ||
    exclusive?.conflict ||
    status?.pending ||
    exclusive?.pending ||
    downstreamChoiceIssue(mod, draft, target);
  const picked = status ? [...status.active] : selectedIds(draft, target);
  const offered = status ? status.groups.flatMap((g) => g.rows) : options;
  const names = new Map(status?.groups.map((g) => [g.id, g.name]));
  const searchable = offered.length > 8;
  const term = review || !searchable ? "" : query.trim().toLocaleLowerCase();
  const conditions = status?.thresholds?.checks;
  const passing = conditions?.filter((c) => c.ok).length;
  const labels =
    showChecks && conditions
      ? new Map(options.map((o) => [o.id, o.name]))
      : undefined;
  const byCondition =
    term && conditions
      ? new Set(
          conditions
            .filter((c) =>
              (c.label + " " + (c.hint ?? ""))
                .toLocaleLowerCase()
                .includes(term),
            )
            .flatMap((c) => c.rows),
        )
      : undefined;
  const visible =
    review && searchable
      ? offered
          .filter((row) => picked.includes(row.id))
          .sort((a, b) => picked.indexOf(a.id) - picked.indexOf(b.id))
      : offered;
  const rows = visible
    .map((row) => ({
      row,
      cells:
        table?.columns
          .filter((c) => c.shown !== false && c.id !== field.groupBy?.column)
          .map((c) => ({
            id: c.id,
            label: c.label,
            value: cellText(mod, row, c),
          }))
          .filter((c) => c.value) ?? [],
    }))
    .filter(
      ({ row, cells }) =>
        !term ||
        byCondition?.has(row.id) ||
        [
          row.name,
          row.description,
          exclusive?.slots.get(row.id)?.label,
          status?.blocked.get(row.id),
          status?.thresholds?.met.get(row.id),
          field.groupBy &&
            names.get(String(row.values?.[field.groupBy.column])),
          ...cells.map((c) => c.value),
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term),
    );
  const byRow = new Map(rows.map((r) => [r.row.id, r]));
  const drawOption = ({ row, cells }: (typeof rows)[number]) => {
    const active = picked.includes(row.id);
    const group = exclusive?.slots.get(row.id);
    const prerequisite = status?.blocked.get(row.id);
    const passed = status?.thresholds?.met.get(row.id);
    const inlineReason =
      prerequisite ||
      exclusive?.reason(row.id) ||
      (!field.groupBy && status?.reason(row.id));
    const blocked = inlineReason || status?.reason(row.id);
    return (
      <button
        key={row.id}
        disabled={
          locked || !!blocked || (!active && max > 1 && picked.length >= max)
        }
        aria-pressed={active}
        title={blocked || undefined}
        className="option"
        onClick={() => {
          if (review && picked.length === 1) setReview(false);
          send({ action: "choice.set", payload: { target, value: row.id } });
        }}
      >
        {active && <Check aria-hidden />}
        {row.name}
        {row.description && <span>{row.description}</span>}
        {(group || inlineReason) && (
          <small
            className={inlineReason ? "exclusiveReason" : "exclusiveLabel"}
          >
            {inlineReason || "互斥组 · " + group!.label}
          </small>
        )}
        {!prerequisite && passed && (
          <small className="thresholdMet">数值达标 · {passed}</small>
        )}
        {cells.map((c) => (
          <small key={c.id}>
            {c.label} · {c.value}
          </small>
        ))}
      </button>
    );
  };
  return (
    <div role="group" aria-label={field.label} className="choicePanel">
      {heading && <h3>{field.label}</h3>}
      {field.generator && (
        <GenerationControls
          m={mod}
          d={draft}
          field={field}
          locked={locked}
          send={(action) => {
            search("");
            setReview(false);
            send(action);
          }}
        />
      )}
      {(max > 1 || !field.required || !!status || !!field.generator) && (
        <div className="row pickActions">
          <small aria-live="polite">
            {field.required
              ? minimumPicks(field) === max
                ? "需选 " + max + " 项"
                : "至少选 " + minimumPicks(field) + " 项"
              : "选填"}{" "}
            · 已选 {picked.length} / {max}
          </small>
          <span className="space" />
          {searchable && max > 1 && (
            <button
              aria-pressed={review}
              disabled={!picked.length && !review}
              onClick={() => setReview(!review)}
            >
              {review ? "返回列表" : "只看已选"}
            </button>
          )}
          <button
            disabled={locked || (!picked.length && !status?.paused.length)}
            onClick={() => {
              setReview(false);
              send({ action: "choice.clear", payload: { target } });
            }}
          >
            {status?.paused.length ? "全部清空" : "清空选择"}
          </button>
        </div>
      )}
      {exclusive && <div className="quotaInfo">每个互斥组最多选 1 项</div>}
      {(field.prerequisites || field.thresholds) && status && (
        <div className="quotaInfo" aria-live="polite">
          {field.thresholds ? "符合条件" : "符合前置条件"}{" "}
          {offered.filter((row) => !status.blocked.has(row.id)).length} /{" "}
          {offered.length} 项
          {field.thresholds?.some((t) => t.test.type === "record") &&
            " · 选前数值不计本列表的加值"}
        </div>
      )}
      {conditions && conditions.length > 1 && (
        <details
          className="thresholdList"
          open={showChecks}
          onToggle={(e) => setShowChecks(e.currentTarget.open)}
        >
          <summary>
            数值门槛明细 · 已达标 {passing} / {conditions.length} 条
          </summary>
          {labels && (
            <ul>
              {conditions.map(({ ok, label, rows, hint }, index) => (
                <li key={index} data-met={ok}>
                  <b>
                    {ok ? "已达标" : "未达标"} · {label}
                  </b>
                  <small>
                    {rows.map((id) => labels.get(id) ?? id).join("、")}
                  </small>
                  {!ok && hint && <small>{hint}</small>}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {!status && !!pending && (
        <small className="quotaPending" aria-live="polite">
          {pending}
        </small>
      )}
      {status && (
        <>
          {field.groupBy && (
            <div className="quotaInfo">
              {status.source && <span>跟随「{status.source}」 · </span>}
              {field.groupBy?.limits
                ? "各类名额见下方"
                : status.minimum === status.maximum
                  ? "每类选 " + status.maximum + " 项"
                  : (status.minimum
                      ? "每类 " + status.minimum + " 至 "
                      : "每类最多 ") +
                    status.maximum +
                    " 项"}
            </div>
          )}
          {!!status.paused.length && (
            <div className="pausedPicks" role="status">
              <div className="row">
                <b>已暂停 {status.paused.length} 项</b>
                {status.paused.length > 1 && (
                  <button
                    disabled={locked}
                    onClick={() => {
                      setReview(false);
                      send({
                        action: "choice.clear",
                        payload: { target, pausedOnly: true },
                      });
                    }}
                  >
                    移除全部暂停项
                  </button>
                )}
              </div>
              <small>
                这些选项暂不计入角色。
                {field.thresholds
                  ? "再次满足全部条件后会自动恢复，也可移除后重选。"
                  : "恢复" +
                    status.sourceLabels +
                    "的选择可重新生效，或移除后重选。"}
              </small>
              {status.paused.map((id) => {
                const name = options.find((r) => r.id === id)?.name;
                return (
                  <div className="row" key={id}>
                    <span>
                      {name}
                      {status.blocked.has(id) && (
                        <small>{status.blocked.get(id)}</small>
                      )}
                    </span>
                    <button
                      disabled={locked}
                      aria-label={"移除暂停项" + name}
                      onClick={() => {
                        setReview(false);
                        send(
                          max === 1
                            ? { action: "choice.clear", payload: { target } }
                            : {
                                action: "choice.set",
                                payload: { target, value: id },
                              },
                        );
                      }}
                    >
                      移除
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {(!status.paused.length || status.conflict || exclusive?.conflict) &&
            !!pending && (
              <small className="quotaPending" aria-live="polite">
                {pending}
              </small>
            )}
        </>
      )}
      {searchable && !review && (
        <input
          type="search"
          aria-label={"筛选" + field.label}
          placeholder="搜索名称、说明或列内容"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {!rows.length && (!status || !!term || review) && (
        <small>没有匹配的记录。</small>
      )}
      {status && !status.groups.length && !status.pending && status.source && (
        <small>选择「{status.source}」后显示相关选项。</small>
      )}
      <div className={searchable ? "optionScroll" : undefined}>
        {!status || !field.groupBy
          ? rows.map(drawOption)
          : status.groups.map((g) => {
              const list = g.rows.flatMap((row) => byRow.get(row.id) ?? []);
              if (!list.length && (term || (searchable && review))) return null;
              const next = list.find(
                (v) =>
                  !status.active.has(v.row.id) && !status.blocked.has(v.row.id),
              );
              const reason = next && status.reason(next.row.id);
              return (
                <div
                  role="group"
                  key={g.id}
                  className="quotaGroup"
                  aria-label={g.name}
                >
                  <div className="quotaTitle">
                    <b>{g.name}</b>
                    <small className={g.count < g.min ? "quotaPending" : ""}>
                      {field.groupBy?.limits && g.min > 0
                        ? (g.min === g.limit
                            ? "需选 " + g.min
                            : "至少 " + g.min) + " 项 · "
                        : ""}
                      已选 {g.count} / {g.limit}
                    </small>
                  </div>
                  {reason && <small className="quotaReason">{reason}</small>}
                  {list.length ? (
                    list.map(drawOption)
                  ) : (
                    <small>此分类没有可选记录。</small>
                  )}
                </div>
              );
            })}
      </div>
    </div>
  );
}
export function PlayerFlow({
  ws,
  locked = false,
  failed = false,
  send,
  alert,
  preview = false,
}: {
  ws: Workspace;
  locked?: boolean;
  failed?: boolean;
  send: (a: Action) => void;
  alert?: ReactNode;
  preview?: boolean;
}) {
  const { mod: m, draft: d } = ws;
  const { node, page: caller } = current(m, d);
  const call = currentCall(m, d);
  const page =
    call && caller
      ? {
          ...caller,
          title: call.flow.title,
          navigation: undefined,
          columns: undefined,
          subflows: undefined,
          components: caller.components.filter(
            (c) => controlKey(c) === controlKey(call.step),
          ),
        }
      : caller;
  const entries = visibleCalls(m, page);
  const callProps =
    call && caller
      ? { ws, call, page: caller, send, disabled: locked || failed }
      : undefined;
  const stage = useRef<HTMLElement>(null);
  const lastCall = useRef<string | undefined>(undefined);
  const screen = call ? call.flow.id + ":" + call.frame.index : "";
  useLayoutEffect(() => {
    if (screen) {
      const heading = stage.current?.querySelector("h2");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        const track = stage.current?.querySelector<HTMLElement>(".callTrack");
        const step = track?.querySelector<HTMLElement>('[aria-current="step"]');
        if (track && step && track.scrollHeight > track.clientHeight)
          track.scrollTop +=
            step.getBoundingClientRect().top -
            track.getBoundingClientRect().top -
            10;
        stage.current
          ?.querySelector(".callHeader")
          ?.scrollIntoView({ block: "nearest" });
      }
    } else if (lastCall.current) {
      stage.current
        ?.querySelector<HTMLButtonElement>(
          '[data-call="' + lastCall.current + '"]',
        )
        ?.focus();
    }
    lastCall.current = call?.flow.id;
  }, [screen]);
  const steps = editRoute(m, d);
  const next = confirmTarget(m, d);
  const review = checkReview(m, d);
  const problemCount = review
    ? review.pending.length + review.failed.length
    : 0;
  const index = steps.findIndex((p) => p.id === node.id);
  const progress = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = progress.current;
    if (!nav) return;
    const reveal = () => {
      const active = nav.querySelector<HTMLElement>('[aria-current="step"]');
      if (!active || nav.scrollWidth <= nav.clientWidth) return;
      const item = active.getBoundingClientRect();
      const frame = nav.getBoundingClientRect();
      if (item.left < frame.left || item.right > frame.right)
        nav.scrollLeft +=
          item.left - frame.left + (item.width - frame.width) / 2;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [index, ws.editToken]);
  const interactive = node.type === "page" || node.type === "notice";
  const exit = (port: string) => send({ action: "exit", payload: { port } });
  const active = d.snapshot.route;
  const pools = poolRules(m.rules).filter(
    (p) => !active || active.pools.includes(p.id),
  );
  const visible = visibleDraft(m, d);
  const watched =
    interactive && !review && !call
      ? pools.filter(
          (p) =>
            (hasLiveRules(p) || d.snapshot.suspended?.includes(p.id)) &&
            !page?.components.some((c) => c.type === "pool" && c.bind === p.id),
        )
      : [];
  const picks =
    watched.length || d.snapshot.suspended
      ? activeChoices(m, visible)
      : visible;
  const reasons = d.snapshot.suspended ? poolPauses(m.rules, picks) : undefined;
  const changes = watched.flatMap((pool) => {
    const issues = poolIssues(m, visible, pool, picks, true);
    if (!issues.length) return [];
    const pages = new Set(
      m.pages
        .filter((p) =>
          p.components.some((c) => c.type === "pool" && c.bind === pool.id),
        )
        .map((p) => p.id),
    );
    const destination = steps.find((s) =>
      m.flows.nodes.some(
        (n) => n.id === s.id && n.type === "page" && pages.has(n.page),
      ),
    );
    return [
      {
        id: pool.id,
        issues,
        destination,
        title: destination?.title ?? pool.label,
      },
    ];
  });
  const { rolls, pending: unrolled, tables } = pageRolls(m, page, d.rolls);
  const onlyTable = tables.find((t) => t.size === rolls.length);
  const thresholdWarning = m.model.fields.some(
    (f) => f.type === "choice" && f.thresholds,
  )
    ? page?.components
        .flatMap((c) =>
          c.type === "roll" || c.type === "pool"
            ? [downstreamChoiceIssue(m, d, c.bind, c.type === "pool")]
            : [],
        )
        .find(Boolean)
    : undefined;
  const actions = callProps ? (
    <CallFooter {...callProps} />
  ) : (
    <div
      className="actions row"
      data-align={page?.navigation?.align ?? "split"}
      data-placement={page?.navigation?.placement ?? "bottom"}
    >
      {interactive && (node.out.back || node.out.edit) && (
        <button
          disabled={locked}
          onClick={() => exit(node.out.back ? "back" : "edit")}
        >
          <ArrowLeft />
          {page?.navigation?.back ?? "上一步"}
        </button>
      )}
      {node.type === "repair" && (
        <>
          <button disabled={locked} onClick={() => exit("cancel")}>
            <ArrowLeft />
            返回调整
          </button>
          <button disabled={locked} onClick={() => exit("done")}>
            重新校验
          </button>
        </>
      )}

      {interactive && (
        <button
          disabled={
            locked || failed || (next?.type === "end" && problemCount > 0)
          }
          className="primary"
          onClick={() => exit("confirm")}
        >
          {next?.type === "end"
            ? ws.editToken
              ? "保存为 V" + (ws.version + 1)
              : preview
                ? "完成试跑"
                : "保存角色"
            : (page?.navigation?.next ?? "下一步")}
          <ArrowRight />
        </button>
      )}
    </div>
  );

  return (
    <>
      {ws.editToken ? (
        <nav className="editSteps" aria-label="跳转到编辑步骤">
          {steps.map((step, i) => (
            <button
              key={step.id}
              aria-current={step.id === node.id ? "step" : undefined}
              disabled={locked || failed || !!call || step.id === node.id}
              onClick={() =>
                send({ action: "edit.jump", payload: { target: step.id } })
              }
            >
              <b>{i + 1}</b>
              {step.title}
            </button>
          ))}
        </nav>
      ) : (
        <nav
          ref={progress}
          aria-label="车卡进度"
          className={"flowSteps" + (steps.length > 5 ? " many" : "")}
        >
          {steps.map((p, i) => (
            <div
              key={p.id}
              className={i <= index ? "on" : ""}
              aria-current={index === i ? "step" : undefined}
            >
              <b>{i < index ? <Check /> : i + 1}</b>
              <span>{p.title}</span>
            </div>
          ))}
        </nav>
      )}
      {alert}
      <div className="grid">
        <section ref={stage}>
          {callProps ? (
            <CallHeader {...callProps} />
          ) : (
            <h2>
              {node.type === "notice"
                ? node.title
                : (page?.title ??
                  (problemCount ? "校验未通过" : "分配尚未完成"))}
            </h2>
          )}
          {call && active && !active.nodes.includes(node.id) && (
            <small className="callPending">
              选择改变了主流程。确认最外层子流程后，会回到分支前的页面。
            </small>
          )}
          {page?.navigation?.placement === "top" && actions}
          {node.type === "notice" && <p className="stepNotice">{node.body}</p>}
          {rolls.length > 1 && unrolled.length > 0 && (
            <div className="batchRoll row">
              <button
                disabled={locked || failed}
                onClick={() => send({ action: "roll.page", payload: {} })}
              >
                <Dices />
                一键掷骰
              </button>
              <small>
                {onlyTable && "「" + onlyTable.name + "」 · "}
                仅投掷本页尚未掷过的 {unrolled.length} 项，已掷结果保留。
              </small>
              {!onlyTable && tables.some((t) => t.pending.length) && (
                <div
                  className="rollByTable"
                  role="group"
                  aria-label="按数值表掷骰"
                >
                  {tables.map((table) => (
                    <button
                      key={table.id}
                      title={table.name}
                      disabled={locked || failed || !table.pending.length}
                      onClick={() =>
                        send({
                          action: "roll.page",
                          payload: { table: table.id },
                        })
                      }
                    >
                      <span>掷「{table.name}」</span>
                      <small>
                        {table.pending.length
                          ? "剩 " + table.pending.length + " 项"
                          : "已掷完"}
                      </small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {call && <GeneratedSummary m={m} d={d} withinCall />}
          <div className={page?.columns === 2 ? "pageColumns" : "pageStack"}>
            {call?.step.type === "call" && (
              <CallEntry
                ws={ws}
                flow={subflowById(m, call.step.bind)!}
                send={send}
                disabled={locked || failed}
              />
            )}
            {page?.components.map((c, i) => {
              const entry = entries[i];
              if (entry === null) return null;
              if (entry)
                return (
                  <CallEntry
                    key={"call:" + entry.id}
                    ws={ws}
                    flow={entry}
                    send={send}
                    disabled={locked || failed}
                  />
                );
              if (
                call &&
                c.type !== "summary" &&
                active &&
                !(c.type === "pool" ? active.pools : active.fields).includes(
                  c.bind,
                )
              )
                return <small key={i}>该步骤不在改选后的路线中。</small>;
              if (c.type === "summary") return <Summary key={i} ws={ws} />;
              const target = c.bind,
                f = m.model.fields.find((v) => v.id === target);
              switch (c.type) {
                case "input": {
                  if (f?.type !== "text") return null;
                  const props = {
                    defaultValue: d.inputs[target],
                    disabled: failed,
                    maxLength: f.limit,
                    required: f.required,
                    onChange: (
                      e: React.ChangeEvent<
                        HTMLInputElement | HTMLTextAreaElement
                      >,
                    ) =>
                      send({
                        action: "input.set",
                        payload: { target, value: e.target.value },
                      }),
                  };
                  return (
                    <label key={target} className={c.wide ? "wide" : undefined}>
                      {f.label}
                      {!f.required && <small>选填</small>}
                      {f.limit > 60 ? (
                        <textarea {...props} rows={3} />
                      ) : (
                        <input {...props} />
                      )}
                    </label>
                  );
                }
                case "choice":
                  if (f?.type === "choice" && f.deck)
                    return (
                      <DeckPanel
                        key={node.id + ":" + target}
                        ws={ws}
                        field={f}
                        send={send}
                        locked={locked || failed}
                      />
                    );
                  if (f?.type === "choice" && f.lookup)
                    return <LookupResult key={target} ws={ws} field={f} />;
                  return (
                    f?.type === "choice" && (
                      <ChoicePanel
                        key={node.id + ":" + target}
                        ws={ws}
                        field={f}
                        send={send}
                        locked={locked || failed}
                        heading={
                          m.model.fields.filter((v) => v.type === "choice")
                            .length > 1 || page.title !== f.label
                        }
                      />
                    )
                  );
                case "roll": {
                  const rule = rolls.find((r) => r.target === target)!;
                  return (
                    <RollPanel
                      key={node.id + ":" + target}
                      rule={rule}
                      label={f!.label}
                      skill={
                        rule.skill ? numericLabel(m, rule.skill) : undefined
                      }
                      total={
                        rule.skill ? d.snapshot.values[rule.skill] : undefined
                      }
                      rerollIssue={rerollProblem(m.rules, d, rule)}
                      budgets={pools
                        .filter(
                          (pool) =>
                            !d.snapshot.suspended?.includes(pool.id) &&
                            fundingRolls(m.rules, pool).some(
                              (r) => r.target === rule.target,
                            ),
                        )
                        .map((pool) => {
                          const report = inspectBudget(m, visible, pool);
                          return {
                            id: pool.id,
                            label: pool.label,
                            value: report.budget,
                            live: !!pool.budgetRecords,
                            invalid: !!report.issue && !report.missing.length,
                          };
                        })}
                      records={d.rolls.filter((v) => v.id === rule.id)}
                      locked={locked || failed}
                      editing={!!ws.editToken}
                      send={send}
                    />
                  );
                }
                case "pool":
                  if (d.snapshot.suspended?.includes(target))
                    return (
                      <PausedAllocation
                        key={node.id + ":paused:" + target}
                        reason={reasons?.get(target)}
                        ws={ws}
                        pool={pools.find((p) => p.id === target)!}
                        disabled={locked || failed}
                        send={send}
                      />
                    );
                  return (
                    <Allocation
                      key={node.id + ":pool:" + target}
                      ws={ws}
                      pool={pools.find((p) => p.id === target)!}
                      locked={locked}
                      failed={failed}
                      send={send}
                    />
                  );
              }
            })}
          </div>
          {changes.map(({ id, title, issues, destination }) => (
            <div key={id} className="budgetWarning" role="status">
              <b>请在「{title}」调整分配</b>
              {issues.slice(0, 4).map((issue, i) => (
                <small key={i}>{issue}</small>
              ))}
              {issues.length > 4 && (
                <small>还有 {issues.length - 4} 项需要调整。</small>
              )}
              {ws.editToken && destination && (
                <button
                  type="button"
                  disabled={locked || failed}
                  onClick={() =>
                    send({
                      action: "edit.jump",
                      payload: { target: destination.id },
                    })
                  }
                >
                  前往{title}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          ))}
          {thresholdWarning && (
            <small className="quotaPending" aria-live="polite">
              {thresholdWarning}
            </small>
          )}
          {node.type === "repair" &&
            !review &&
            problems(m, d).map((t, i) => <p key={i}>{t}</p>)}
          {review && problemCount > 0 && (
            <div className="checkReview" role="status">
              <b>还有 {problemCount} 项成卡条件未满足</b>
              {review.pending.map((message, i) => (
                <strong key={i}>{message}</strong>
              ))}
              {review.failed.map((r) => {
                const value = testValue(m, d, r.test);
                return (
                  <div key={r.id}>
                    <strong>{r.message}</strong>
                    <small>
                      {r.when && testLabel(m, r.when) + " 时，"}需要
                      {testLabel(m, r.test)}
                      {typeof value === "number"
                        ? " · 当前 " + value
                        : value === undefined
                          ? " · 暂无结果"
                          : ""}
                    </small>
                  </div>
                );
              })}
              {review.steps.length > 0 && (
                <div className="row">
                  <span>返回调整</span>
                  {review.steps.map((s) => (
                    <button
                      key={s.id}
                      disabled={locked || failed}
                      aria-label={"返回调整 · " + s.title}
                      onClick={() =>
                        send({
                          action: "check.return",
                          payload: { target: s.id },
                        })
                      }
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {ws.base && interactive && !call && next?.type === "end" && (
            <>
              <h3>相对 V{ws.version} 的变化</h3>
              <Diff before={ws.base} after={d} mod={ws.mod} />
            </>
          )}
          {page?.navigation?.placement !== "top" && actions}
        </section>
        <aside>
          <div className="row">
            <BookOpen />
            <h2>
              {page?.components.some((c) => c.type === "summary")
                ? "档案信息"
                : "角色摘要"}
            </h2>
          </div>
          {page?.components.some((c) => c.type === "summary") ? (
            <p>
              {m.manifest.name} · v{m.lock.version}
              <br />
              等待确认
              {m.pdf.mode === "editable" &&
                " · " + m.pdf.bindings.length + " 个表单字段"}
            </p>
          ) : (
            <Summary ws={ws} />
          )}
          {m.model.fields.some(
            (f) =>
              f.type === "roll" && (!active || active.fields.includes(f.id)),
          ) && (
            <small>
              掷骰记录 ·{" "}
              {active
                ? filterInputs(m, d, active).rolls.length
                : d.rolls.length}{" "}
              次
            </small>
          )}
        </aside>
      </div>
    </>
  );
}
