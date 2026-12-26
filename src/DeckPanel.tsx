import { useState } from "react";
import { Layers, RotateCcw } from "lucide-react";
import { deckFields, deckStatus } from "./deck";
import { cellText, sourceTable, type Selection, type Table } from "./data";
import type { Action } from "./engine";
import type { CardDraw } from "./contracts";
import type { Workspace } from "./storage";
import "./deck.css";

function HandHistory({
  attempts,
  table,
}: {
  attempts: CardDraw[];
  table: Table;
}) {
  if (!attempts.length) return null;
  const names = new Map(table.rows.map((row) => [row.id, row.name]));
  return (
    <details className="handHistory">
      <summary>查看抽牌明细 · {attempts.length} 次</summary>
      {attempts.map((item, i) => (
        <div key={item.revision}>
          <small>
            第 {item.round} 轮 · {i ? "重抽 " + i : "首次抽取"} ·{" "}
            {i !== attempts.length - 1
              ? "已弃置"
              : item.rows.length
                ? "采用"
                : "空堆"}
          </small>
          <div>
            {item.rows.map((id) => names.get(id)).join("、") || "未抽到记录"}
          </div>
          {item.tickets && item.rows.length > 0 && (
            <small>
              权重位置 ·{" "}
              {item.rows
                .map((_, index) => item.tickets![index] ?? "自动")
                .join("、")}
            </small>
          )}
        </div>
      ))}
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
            <HandHistory attempts={status.attempts} table={table} />
          </div>
        );
      })}
    </div>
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
  const [asked, request] = useState<number>();
  const confirming = asked === draft.revision;
  const { attempts, current, remaining, round, retries, next, capacity, log } =
    deckStatus(mod, field, draft);
  const table = sourceTable(mod, field.id)!,
    deck = field.deck!;
  const active = new Map(table.rows.map((row) => [row.id, row]));
  const count = field.maxSelections ?? 1;
  const possibleRetries = ws.editToken
    ? 0
    : Math.min(
        current ? retries : (deck.redraws ?? 0),
        deck.empty === "shuffle"
          ? Infinity
          : Math.max(0, Math.ceil(remaining / count) - (current ? 0 : 1)),
      );
  const redrawing = !!current && possibleRetries > 0;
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
    <section className="deckPanel" role="group" aria-label={field.label}>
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
            <small>
              {!next.size
                ? "本项不会获得任何牌。确认后可继续。"
                : (next.shuffle ? "上一轮的牌可能再次出现。" : "") +
                  (possibleRetries
                    ? "最多可整手重抽 " +
                      possibleRetries +
                      " 次，原手牌将弃置。"
                    : ws.editToken
                      ? "正式角色编辑中，抽取后锁定。"
                      : deck.redraws
                        ? "本次会取完余牌，抽空后不能重抽。"
                        : "抽取后锁定，本项不能重抽。")}
            </small>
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
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="deckEmpty">已确认空堆 · 本项未获得任何牌。</p>
          )}
          {!!current.rows.length && (
            <div className="deckFoot">
              <small>
                {ws.editToken
                  ? "正式角色的抽牌结果已锁定"
                  : retries > 0
                    ? next.size
                      ? "还可重抽 " +
                        possibleRetries +
                        " 次" +
                        (next.shuffle ? " · 重抽会洗回全部牌" : "")
                      : "牌堆已空，保留当前手牌"
                    : deck.redraws
                      ? "重抽次数已用完"
                      : "本项已锁定"}
              </small>
              {redrawing && !confirming && (
                <button
                  disabled={locked}
                  onClick={() => request(draft.revision)}
                >
                  <RotateCcw size={15} />
                  重抽
                </button>
              )}
            </div>
          )}
          {redrawing && confirming && (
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
              <button onClick={() => request(undefined)}>保留手牌</button>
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
      <HandHistory attempts={attempts} table={table} />
    </section>
  );
}
