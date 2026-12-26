import { useState } from "react";
import { ArrowLeftRight, Layers, RotateCcw } from "lucide-react";
import { deckFields, deckStatus } from "./deck";
import { cellText, sourceTable, type Selection, type Table } from "./data";
import type { Action } from "./engine";
import type { DeckRule } from "./contracts";
import type { Workspace } from "./storage";
import "./deck.css";

type Status = ReturnType<typeof deckStatus>;
function HandHistory({ status, table }: { status: Status; table: Table }) {
  const { attempts, automatic } = status;
  if (!attempts.length) return null;
  const names = new Map(table.rows.map((row) => [row.id, row.name]));
  return (
    <details className="handHistory">
      <summary>查看抽牌明细 · {attempts.length} 次</summary>
      {attempts.map((item, i) => {
        const slot = item.replaced
          ? (attempts[i - 1]?.rows.indexOf(item.replaced) ?? -1)
          : -1;
        const following = attempts[i + 1];
        const result = following
          ? following.replaced
            ? "换牌前"
            : "已弃置"
          : item.rows.length
            ? "采用"
            : "空堆";
        return (
          <div key={item.revision}>
            <small>
              第 {item.round} 轮 ·{" "}
              {item.replaced ? "单张换牌" : i ? "重抽 " + i : "首次抽取"} ·{" "}
              {result}
            </small>
            {item.replaced && slot >= 0 && (
              <small>
                第 {slot + 1} 张 · {names.get(item.replaced)} →{" "}
                {names.get(item.rows[slot])}
              </small>
            )}
            <div>
              {item.rows.map((id) => names.get(id)).join("、") || "未抽到记录"}
            </div>
            {item.replaced ? (
              <small>
                {item.tickets ? "补牌权重位置" : "补牌位置"} ·{" "}
                {automatic.has(item.revision)
                  ? "自动"
                  : (item.tickets ?? item.positions)[0]}
              </small>
            ) : (
              item.tickets &&
              item.rows.length > 0 && (
                <small>
                  权重位置 ·{" "}
                  {item.rows
                    .map((_, index) => item.tickets![index] ?? "自动")
                    .join("、")}
                </small>
              )
            )}
          </div>
        );
      })}
    </details>
  );
}

export function DeckOverview({ ws }: { ws: Workspace }) {
  const { mod, draft } = ws,
    route = draft.snapshot.route;
  const visible = deckFields(mod).filter(
    (f) => !route || route.fields.includes(f.id),
  );
  if (!visible.length) return null;
  return (
    <div className="deckOverview">
      <h3>抽牌记录</h3>
      {visible.map((f) => {
        const table = sourceTable(mod, f.id)!;
        const status = deckStatus(mod, f, draft);
        return (
          <div key={f.id}>
            <b>{f.label}</b>
            <small>
              {table.name} · {f.deck.scope === "table" ? "共用" : "独立"} · 第{" "}
              {status.round} 轮剩 {status.remaining} 张
              {!status.current && " · 未抽取"}
            </small>
            <HandHistory status={status} table={table} />
          </div>
        );
      })}
    </div>
  );
}

function startHint(deck: DeckRule, status: Status, editing: boolean) {
  const { next, available } = status;
  if (!next.size) return "本项不会获得任何牌。确认后可继续。";
  const shuffle = next.shuffle ? "上一轮的牌可能再次出现。" : "";
  if (editing) return shuffle + "正式角色编辑中，抽取后锁定。";
  if (!deck.redraws) return shuffle + "抽取后锁定，本项不能重抽。";
  if (!available) return shuffle + "本次会取完余牌，抽空后不能重抽。";
  if (deck.redrawMode === "single")
    return shuffle + "可从本轮余牌中单张换牌，最多 " + available + " 次。";
  if (deck.redrawMode && next.stock.remaining.length === next.size)
    return shuffle + "本次取完余牌，只能整手重抽，最多 " + available + " 次。";
  if (deck.redrawMode === "either")
    return (
      shuffle +
      "单张换牌和整手重抽共用机会，最多 " +
      available +
      " 次。单张换牌须有本轮余牌。"
    );
  return shuffle + "最多可整手重抽 " + available + " 次，原手牌将弃置。";
}
function retryHint(deck: DeckRule, status: Status, editing: boolean) {
  const { retries, available, swapIssue, next } = status;
  if (editing) return "正式角色的抽牌结果已锁定";
  if (!retries) return deck.redraws ? "重抽次数已用完" : "本项已锁定";
  if (!available) return deck.redrawMode ? swapIssue : "牌堆已空，保留当前手牌";
  if (deck.redrawMode && !swapIssue) {
    const label =
      deck.redrawMode === "single" ? "还可单张换牌 " : "换牌或重抽还可用 ";
    return label + available + " 次";
  }
  const reason = deck.redrawMode ? swapIssue + " · " : "";
  return (
    reason +
    "还可重抽 " +
    available +
    " 次" +
    (next.shuffle ? " · 重抽会洗回全部牌" : "")
  );
}

export function DeckPanel({
  ws,
  field,
  send,
  locked,
}: {
  ws: Workspace;
  field: Selection;
  send: (action: Action) => void;
  locked: boolean;
}) {
  const { draft, mod } = ws;
  const [asked, request] = useState<{
    draftId: string;
    revision: number;
    row?: string;
  }>();
  const confirming =
    asked?.draftId === draft.draftId && asked.revision === draft.revision
      ? asked
      : undefined;
  const confirm = (row?: string) =>
    request({ draftId: draft.draftId, revision: draft.revision, row });
  const status = deckStatus(mod, field, draft);
  const {
    attempts,
    current,
    remaining,
    round,
    available,
    next,
    capacity,
    log,
    swapIssue,
  } = status;
  const table = sourceTable(mod, field.id)!,
    deck = field.deck!;
  const active = new Map(table.rows.map((row) => [row.id, row]));
  const count = field.maxSelections ?? 1;
  const editing = !!ws.editToken;
  const canRetry = !editing && !!current && available > 0;
  const redrawing = canRetry && deck.redrawMode !== "single";
  const canSwap = canRetry && !swapIssue;
  const draw = (again = false) => {
    request(undefined);
    send({
      action: again ? "deck.redraw" : "deck.draw",
      payload: { target: field.id },
    });
  };
  const target = next.shuffle
    ? "洗回并抽取 " + next.size + " 张"
    : next.size
      ? "抽取 " + next.size + " 张"
      : "确认空堆";
  return (
    <section
      className="deckPanel"
      role="group"
      aria-label={field.label}
      onKeyDown={(e) => {
        if (confirming && e.key === "Escape") {
          e.stopPropagation();
          request(undefined);
        }
      }}
    >
      <div className="deckHeading">
        <div className="deckTitle">
          <Layers size={18} />
          <b>{field.label}</b>
          {!field.required && <small>选填</small>}
        </div>
        <span>
          第 {round} 轮 · 剩余 {remaining} / {capacity} 张
        </span>
      </div>
      <small>
        {table.name} ·{" "}
        {deck.scope === "table" ? "同表共用牌堆" : "本字段独立牌堆"} ·{" "}
        {deck.empty === "stop" ? "抽空后停止" : "抽空后下次洗回"}
        {deck.includeColumn && " · 已筛选"}
        {deck.weightColumn && " · 按权重抽取"}
      </small>
      {!current ? (
        <div className="deckStart">
          <div
            className={"deckBack" + (!next.size ? " empty" : "")}
            aria-hidden
          >
            <i />
            <i />
            <i>✦</i>
          </div>
          <div>
            <b>
              {!next.size
                ? "牌堆已空"
                : next.shuffle
                  ? "将洗回全部牌，开始第 " + next.stock.round + " 轮"
                  : next.size < count
                    ? "余牌不足 " + count + " 张，将取完余牌"
                    : "每次抽取 " + count + " 张"}
            </b>
            <small>{startHint(deck, status, editing)}</small>
          </div>
          <button className="primary" disabled={locked} onClick={() => draw()}>
            {target}
          </button>
        </div>
      ) : (
        <div aria-live="polite">
          {current.rows.length ? (
            <div className="drawnHand">
              {current.rows.map((id, i) => {
                const row = active.get(id)!;
                const cells = table.columns.flatMap((c) => {
                  if (c.shown === false) return [];
                  const text = cellText(mod, row, c);
                  return text ? [{ ...c, text }] : [];
                });
                return (
                  <article className="deckCard" key={id}>
                    <div>
                      <span aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                      <strong>{row.name}</strong>
                    </div>
                    {row.description && <p>{row.description}</p>}
                    {cells.length > 0 && (
                      <dl>
                        {cells.map((v) => (
                          <div key={v.id}>
                            <dt>{v.label}</dt>
                            <dd>{v.text}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {canSwap &&
                      (confirming?.row === id ? (
                        <div
                          className="deckConfirm swapConfirm"
                          role="group"
                          aria-label={"确认换掉第 " + (i + 1) + " 张"}
                        >
                          <p>用 1 次机会换掉「{row.name}」，其余牌不动。</p>
                          <button autoFocus onClick={() => request(undefined)}>
                            保留这张
                          </button>
                          <button
                            className="primary"
                            disabled={locked}
                            onClick={() => {
                              request(undefined);
                              send({
                                action: "deck.swap",
                                payload: { target: field.id, row: id },
                              });
                            }}
                          >
                            确认换牌
                          </button>
                        </div>
                      ) : (
                        <button
                          className="swapCard"
                          disabled={locked || !!confirming}
                          aria-label={
                            "换掉这张 · 第 " + (i + 1) + " 张 · " + row.name
                          }
                          onClick={() => confirm(id)}
                        >
                          <ArrowLeftRight size={15} />
                          换掉这张
                        </button>
                      ))}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="deckEmpty">已确认空堆 · 本项未获得任何牌。</p>
          )}
          {!!current.rows.length && (
            <div className="deckFoot">
              <small>{retryHint(deck, status, editing)}</small>
              {redrawing && !confirming && (
                <button disabled={locked} onClick={() => confirm()}>
                  <RotateCcw size={15} />
                  {deck.redrawMode ? "整手重抽" : "重抽"}
                </button>
              )}
            </div>
          )}
          {redrawing && confirming && !confirming.row && (
            <div
              className="deckConfirm"
              role="group"
              aria-label={"确认重抽" + field.label}
            >
              <p>
                弃置当前 {current.rows.length} 张牌，
                {next.shuffle ? "洗回全部牌后" : ""}抽取 {next.size}{" "}
                张。原手牌的效果将撤销。
                {next.shuffle && "可能再次抽到上一轮的牌。"}
              </p>
              <button autoFocus onClick={() => request(undefined)}>
                保留手牌
              </button>
              <button
                className="primary"
                disabled={locked}
                onClick={() => draw(true)}
              >
                确认重抽
              </button>
            </div>
          )}
        </div>
      )}
      {deck.scope === "table" && log.length > attempts.length && (
        <small className="deckShared">
          其他步骤也用过此牌堆，返回上一步不会退还已抽的牌。
        </small>
      )}
      <HandHistory status={status} table={table} />
    </section>
  );
}
