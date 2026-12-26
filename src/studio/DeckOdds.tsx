import { useLayoutEffect, useRef, useState } from "react";
import { cardIndex, totalWeight, type deckPool } from "../deckPool";

function percent(weight: number, total: number) {
  const value = (weight * 100) / total;
  if (value < 0.01) return "<0.01%";
  if (value > 99.99 && weight < total) return ">99.99%";
  return Number(value.toFixed(2)) + "%";
}

// A local scratch hand. It always starts with a full stock and never writes a
// character, touches an author's trial, or consumes random values.
export function DeckOdds({
  pool,
  weighted,
}: {
  pool: ReturnType<typeof deckPool>;
  weighted: boolean;
}) {
  const [open, show] = useState(false);
  const [used, exclude] = useState<{ id: string; ticket?: number }[]>([]);
  const [input, edit] = useState("1");
  const list = useRef<HTMLDivElement>(null);
  const removed = new Set(used.map((u) => u.id));
  const sequence = used.flatMap((u) => u.ticket ?? []).join(" ");
  const cards = pool.cards.filter((c) => !removed.has(c.row.id));
  const total = totalWeight(cards);
  const only = cards.length === 1;
  const index = only ? 0 : cardIndex(cards, Number(input));
  const chosen = cards[index];
  // Scroll the list alone. Moving the full dialog would pull the position
  // input away from the user while they are still typing a long number.
  useLayoutEffect(() => {
    const box = list.current;
    const hit = box?.querySelector("tr[data-hit=true]");
    if (!box || !hit) return;
    const top = box.getBoundingClientRect().top;
    const header = box.querySelector("thead")?.clientHeight ?? 0;
    const rect = hit.getBoundingClientRect();
    if (rect.top < top + header) box.scrollTop += rect.top - top - header;
    else if (rect.bottom > top + box.clientHeight)
      box.scrollTop += rect.bottom - top - box.clientHeight;
  }, [open, index, used]);
  let end = 0;
  return (
    <details className="deckOdds" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>
        试算抽牌概率 · 满堆 {pool.cards.length} 张
        {weighted && " · 总权重 " + pool.total}
        <small>
          筛除 {pool.filtered} 条 · 零权重 {pool.zero} 条
        </small>
      </summary>
      {open && (
        <>
          <small>
            从满堆开始。输入位置或点记录名，取走一张后重新计算概率。试算不影响实际抽取。
          </small>
          {!!cards.length && !only && (
            <label>
              试算抽牌位置
              <input
                type="number"
                min="1"
                max={total}
                value={input}
                onChange={(e) => edit(e.target.value)}
              />
              <span>1 至 {total}</span>
            </label>
          )}
          <div className="oddsResult">
            <div aria-live="polite">
              <b>
                {chosen
                  ? (only ? "自动取走最后一张 · " : "命中 · ") + chosen.row.name
                  : total
                    ? "请输入范围内的整数"
                    : "没有可抽取的牌"}
              </b>
              {!!cards.length && (
                <small>
                  剩余 {cards.length} 张
                  {weighted &&
                    chosen &&
                    " · 权重 " + chosen.weight + " / " + total}
                </small>
              )}
            </div>
            <button
              disabled={!chosen}
              onClick={() => {
                exclude([
                  ...used,
                  {
                    id: chosen.row.id,
                    ticket: only ? undefined : Number(input),
                  },
                ]);
                edit("1");
              }}
            >
              取走此牌
            </button>
            <button
              disabled={!used.length}
              onClick={() => {
                exclude([]);
                edit("1");
              }}
            >
              全部放回
            </button>
          </div>
          {!!cards.length && (
            <div className="oddsList" ref={list}>
              <table aria-label="下一张牌的抽取概率">
                <thead>
                  <tr>
                    <th>记录</th>
                    <th>位置</th>
                    <th>概率</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.map(({ row, weight }, i) => {
                    const start = end + 1;
                    end += weight;
                    return (
                      <tr key={row.id} data-hit={i === index}>
                        <td>
                          {only ? (
                            row.name
                          ) : (
                            <button
                              type="button"
                              aria-label={"试选" + row.name + "，位置 " + start}
                              aria-pressed={i === index}
                              onClick={() => edit(String(start))}
                            >
                              {row.name}
                            </button>
                          )}
                        </td>
                        <td>
                          {only
                            ? "自动"
                            : start === end
                              ? end
                              : start + "–" + end}
                        </td>
                        <td>{percent(weight, total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!!sequence && (
            <label className="oddsSequence">
              已取牌的固定序列
              <input
                readOnly
                value={sequence}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.currentTarget.select()}
              />
              <small>可复制到试跑。自动取走的最后一张不占位置。</small>
            </label>
          )}
        </>
      )}
    </details>
  );
}
