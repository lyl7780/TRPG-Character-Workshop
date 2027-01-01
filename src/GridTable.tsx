import { useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
} from "lucide-react";
import { gridRows, type GridView } from "./cardGrid";
import type { CardValue } from "./characterSheet";
import "./cardGrid.css";
type Sort = { by: number; descending: boolean };
export type GridMemory = Map<
  string,
  { key: string; page: number; query: string; ordering?: Sort }
>;
type Props = {
  memory: GridMemory;
  section: string;
  sourceKey: string;
  title: string;
  pageSize: number;
  view: GridView;
  values: CardValue[];
  action: (
    v: CardValue,
  ) => { "aria-label": string; onClick: () => void } | undefined;
  focus?: number;
};
export function CardGrid({
  title,
  pageSize,
  view,
  values,
  action,
  focus,
  memory,
  section,
  sourceKey,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  // Switching between a board and the reader or collapsing a section remounts
  // the table. Keep only the user's local controls for the life of this card.
  const saved = memory.get(section);
  const initial = saved?.key === sourceKey ? saved : undefined;
  const [page, go] = useState(initial?.page ?? 0);
  const [query, filter] = useState(initial?.query ?? "");
  const [ordering, order] = useState<Sort | undefined>(initial?.ordering);
  useLayoutEffect(() => {
    memory.set(section, { key: sourceKey, page, query, ordering });
  }, [memory, section, sourceKey, page, query, ordering]);
  useLayoutEffect(() => {
    const grid = host.current!;
    resize(grid.clientWidth);
    const observer = new ResizeObserver(([e]) => resize(e.contentRect.width));
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);
  const targeted = focus !== undefined;
  const sort = targeted ? undefined : ordering;
  const rows = gridRows(
    values.map((v) => v.label),
    view,
    targeted ? "" : query,
    sort,
  );
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const active = Math.max(
    0,
    Math.min(pages - 1, targeted ? Math.floor(focus / pageSize) : page),
  );
  const start = active * pageSize;
  const end = Math.min(start + pageSize, rows.length);
  const visible = rows.slice(start, end);
  const stacked = width < Math.max(330, 130 + (view.heads.length - 1) * 76);
  function setSort(by: number, descending = false) {
    order(by < 0 ? undefined : { by, descending });
    go(0);
  }
  function changeQuery(q: string) {
    filter(q);
    go(0);
  }
  function to(n: number, footer: boolean) {
    go(n);
    const area = host.current?.closest(".ccWindow");
    if (area) area.scrollTop = 0;
    if (footer) {
      const top = host.current?.querySelector<HTMLElement>(".ctSearch input");
      top?.focus({ preventScroll: true });
      top?.scrollIntoView({ block: "nearest" });
    }
  }
  const count = rows.length
    ? start + 1 + "–" + end + " / " + rows.length
    : "没有匹配";
  const caption =
    query && !targeted ? count + " · 共 " + values.length + " 行" : count;
  const pager = (footer = false) => (
    <div
      className="ctPager"
      role="group"
      aria-label={footer ? "表尾翻页" : "表格翻页"}
    >
      <button
        type="button"
        disabled={!active || targeted}
        aria-label={footer ? "表尾上一页" : "表格上一页"}
        onClick={() => to(active - 1, footer)}
      >
        <ChevronLeft />
      </button>
      <select
        value={active}
        disabled={targeted}
        aria-label={footer ? "表尾页码" : "表格页码"}
        onChange={(e) => to(Number(e.target.value), footer)}
      >
        {Array.from({ length: pages }, (_, i) => (
          <option key={i} value={i}>
            {i + 1} / {pages}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={active >= pages - 1 || targeted}
        aria-label={footer ? "表尾下一页" : "表格下一页"}
        onClick={() => to(active + 1, footer)}
      >
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <div
      className="ctGrid"
      ref={host}
      data-stacked={stacked}
      role="group"
      aria-label={title + "表格"}
    >
      {targeted ? (
        <div className="ctMeta">
          <small>已定位到原表第 {focus + 1} 行 · 清空查找恢复本表筛选</small>
        </div>
      ) : (
        <>
          <div className="ctTools">
            <div className="ctSearch">
              <Search />
              <input
                type="search"
                aria-label={"筛选" + title + "表格"}
                value={query}
                maxLength={128}
                placeholder="筛选表内内容"
                onChange={(e) => changeQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空表内筛选"
                  onClick={() => changeQuery("")}
                >
                  <X />
                </button>
              )}
            </div>
            <div className="ctOrder">
              <select
                aria-label="表格排序依据"
                value={sort?.by ?? -1}
                onChange={(e) => setSort(Number(e.target.value))}
              >
                <option value={-1}>原表顺序</option>
                {view.heads.map((h, i) => (
                  <option key={i} value={i}>
                    {h}
                  </option>
                ))}
              </select>
              {sort && (
                <button
                  type="button"
                  aria-label={sort.descending ? "改为升序" : "改为降序"}
                  title={sort.descending ? "当前降序" : "当前升序"}
                  onClick={() => setSort(sort.by, !sort.descending)}
                >
                  {sort.descending ? (
                    <ArrowDownWideNarrow />
                  ) : (
                    <ArrowUpNarrowWide />
                  )}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      <div className="ctMeta">
        <small role="status">{caption}</small>
        {pages > 1 && pager()}
      </div>
      {visible.length > 0 && (
        <table aria-label={title} role="table">
          <thead role="rowgroup">
            <tr role="row">
              {view.heads.map((h, i) => (
                <th
                  key={i}
                  role="columnheader"
                  scope="col"
                  data-numeric={
                    i > 0 &&
                    view.cells.some((row) => row[i - 1]?.number !== undefined)
                  }
                  aria-sort={
                    sort?.by === i
                      ? sort.descending
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                >
                  {stacked || targeted ? (
                    h
                  ) : (
                    <button
                      type="button"
                      aria-label={"按" + h + "排序"}
                      onClick={() =>
                        setSort(i, sort?.by === i && !sort.descending)
                      }
                    >
                      <span>{h}</span>
                      {sort?.by === i ? (
                        sort.descending ? (
                          <ArrowDown />
                        ) : (
                          <ArrowUp />
                        )
                      ) : (
                        <ArrowUpDown />
                      )}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {visible.map((row) => {
              const button = action(values[row.index]);
              return (
                <tr key={row.index} data-table-row={row.index} role="row">
                  <th role="rowheader" scope="row">
                    {button ? (
                      <button type="button" {...button}>
                        <span>{row.label}</span>
                        <ChevronRight />
                      </button>
                    ) : (
                      row.label
                    )}
                  </th>
                  {row.cells.map((cell, k) => (
                    <td
                      role="cell"
                      key={k}
                      data-number={cell.number !== undefined}
                    >
                      {stacked && (
                        <span className="ctLabel" aria-hidden="true">
                          {view.heads[k + 1]}
                        </span>
                      )}
                      <span className="ctCell">{cell.text}</span>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {pages > 1 && visible.length > 3 && !targeted && (
        <div className="ctEnd">
          <button
            type="button"
            onClick={() => {
              host.current?.scrollIntoView({ block: "nearest" });
              host.current
                ?.querySelector<HTMLInputElement>(".ctSearch input")
                ?.focus();
            }}
          >
            回到表头
          </button>
          {pager(true)}
        </div>
      )}
    </div>
  );
}
