import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import type { Destination, Panel, Project } from "./project";
import {
  projectIndex,
  matchingExcerpt,
  relations,
  searchProject,
  type Item,
  type PdfSpot,
  type Related,
} from "./projectIndex";
import "./projectFinder.css";

export type FinderState = {
  query: string;
  panel: Panel | "";
  trail: string[];
  active: string;
  limit: number;
  scroll: number;
};
const batch = 40;
export const startSearch = (key?: string): FinderState => ({
  query: "",
  panel: "",
  active: "",
  trail: key ? [key] : [],
  limit: batch,
  scroll: 0,
});
const panels: Panel[] = [
  "车卡流程",
  "页面布局",
  "规则数据",
  "计算与条件",
  "成卡展示",
  "PDF 映射",
  "工程信息",
];

type Props = {
  p: Project;
  paper?: readonly PdfSpot[];
  initial: FinderState;
  close: (state: FinderState) => void;
  jump: (to: Destination, state: FinderState) => void;
};
export function ProjectFinder({ p, paper, initial, close, jump }: Props) {
  const catalog = useMemo(() => projectIndex(p, paper), [p, paper]);
  const [state, set] = useState(initial);
  const { query, panel, trail, active, limit } = state;
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const detail = catalog.items.get(trail.at(-1) ?? "");
  const results = useMemo(
    () => searchProject(catalog, query, panel || undefined),
    [query, panel, catalog],
  );
  const links = detail ? relations(catalog, detail) : undefined;
  const sections: { title: string; entries: Related[] }[] = links
    ? [
        { title: "直接引用此项", entries: links.uses },
        { title: "本项使用", entries: links.reads },
        { title: "使用整张表", entries: links.inherited },
        {
          title: "所属数据表",
          entries: links.owner
            ? [
                {
                  item: links.owner,
                  reason: "所属表",
                  where: links.owner.where,
                },
              ]
            : [],
        },
      ]
    : [];
  const shown = detail
    ? sections.flatMap((s) => s.entries).slice(0, limit)
    : results
        .slice(0, limit)
        .map((item) => ({ item, reason: "", where: item.where }));
  const count = detail
    ? sections.reduce((n, s) => n + s.entries.length, 0)
    : results.length;
  const index = Math.max(
    0,
    shown.findIndex((v) => v.item.key === active),
  );
  const reset = { limit: batch, active: "", scroll: 0 };
  function remember() {
    return { ...state, scroll: list.current?.scrollTop ?? 0 };
  }
  function follow(key: string) {
    set({ ...state, ...reset, trail: [...trail, key].slice(-32) });
  }
  function prev() {
    const last = trail.at(-1) ?? "";
    const previous = trail.slice(0, -1);
    const position = previous.length
      ? 0
      : results.findIndex((item) => item.key === last);
    set({
      ...state,
      ...reset,
      limit: Math.max(batch, position + 1),
      active: last,
      trail: previous,
    });
  }
  function choose(entry: Related) {
    jump(entry.where, { ...remember(), active: entry.item.key });
  }
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    if (detail)
      dialog.current
        ?.querySelector<HTMLButtonElement>(".subjectLocate")
        ?.focus({ preventScroll: true });
    else input.current?.focus({ preventScroll: true });
    const box = list.current!;
    box.scrollTop = state.scroll;
    if (!state.scroll && active)
      box
        .querySelector("[data-current=true]")
        ?.scrollIntoView({ block: "nearest" });
  }, [detail?.key, query, panel]);
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && shown[index]) {
      e.preventDefault();
      if (e.shiftKey) follow(shown[index].item.key);
      else choose(shown[index]);
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(e.key) || !shown.length) return;
    e.preventDefault();
    const next = Math.max(
      0,
      Math.min(count - 1, index + (e.key === "ArrowDown" ? 1 : -1)),
    );
    set({
      ...state,
      active: results[next].key,
      limit: next >= limit ? limit + batch : limit,
    });
    requestAnimationFrame(() =>
      list.current
        ?.querySelector("[data-current=true]")
        ?.scrollIntoView({ block: "nearest" }),
    );
  }
  function result(entry: Related, i: number) {
    const { item, reason } = entry;
    const current = !detail && i === index;
    const excerpt = !detail && matchingExcerpt(item, query);
    const title = item.label + " · " + (item.code || item.type);
    return (
      <div
        className="lookupHit"
        key={i + "-" + item.key}
        data-current={current}
      >
        <button
          className="lookupLocate"
          title={"定位 " + title}
          aria-label={"定位 " + title}
          aria-description={[
            item.where.panel,
            item.context,
            item.where.table,
            reason,
          ]
            .filter(Boolean)
            .join(" · ")}
          onClick={() => choose(entry)}
        >
          <div>
            <small>
              {reason || item.where.panel} <span>·</span> {item.type}
            </small>
            <strong>{item.label}</strong>
            {excerpt && (
              <small className="hitExcerpt">
                {excerpt.before}
                <mark>{excerpt.match}</mark>
                {excerpt.after}
              </small>
            )}
            {(item.context || item.code) && (
              <small className="hitContext">
                {[item.context, item.code].filter(Boolean).join(" · ")}
              </small>
            )}
          </div>
          <ArrowUpRight />
        </button>
        <button
          className="lookupRefs"
          onClick={() => follow(item.key)}
          title={"查看关联 " + title}
          aria-label={"查看关联 " + title}
          aria-description={[item.where.panel, item.context, item.where.table]
            .filter(Boolean)
            .join(" · ")}
        >
          <Waypoints />
          <span>关联</span>
          <ChevronRight />
        </button>
      </div>
    );
  }
  let offset = 0;
  return (
    <dialog
      ref={dialog}
      className="projectFinder"
      aria-label="工程查找"
      onKeyDown={(e) => {
        // A native search input consumes Escape to clear its query first.
        // Close in one press without losing the user's place on return.
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        close(remember());
      }}
      onCancel={() => close(remember())}
    >
      <header>
        <Search />
        <h3>工程查找</h3>
        <button
          title="关闭查找"
          aria-label="关闭工程查找"
          onClick={() => close(remember())}
        >
          <X />
        </button>
      </header>
      {detail ? (
        <div className="lookupSubject">
          <div className="lookupHeading">
            <button onClick={prev}>
              <ArrowLeft />
              {trail.length > 1 ? "上一级" : "查找列表"}
            </button>
            {trail.length > 1 && (
              <button
                title="回到查找列表"
                aria-label="回到查找列表"
                onClick={() => set({ ...state, ...reset, trail: [] })}
              >
                <Search />
              </button>
            )}
            <span className="space" />
            <button
              className="subjectLocate"
              onClick={() => jump(detail.where, remember())}
            >
              定位此项
              <ArrowUpRight />
            </button>
          </div>
          <h4>{detail.label}</h4>
          <small>
            {[detail.where.panel, detail.type, detail.context, detail.code]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
      ) : (
        <>
          <div className="lookupControls">
            <input
              type="search"
              ref={input}
              placeholder="名称、编号、说明、公式或 PDF 字段"
              aria-label="搜索整个工程"
              value={query}
              onChange={(e) =>
                set({ ...state, ...reset, trail: [], query: e.target.value })
              }
              onKeyDown={key}
            />
            <select
              value={panel}
              aria-label="工程查找范围"
              onChange={(e) =>
                set({
                  ...state,
                  ...reset,
                  trail: [],
                  panel: e.target.value as Panel | "",
                })
              }
            >
              <option value="">全部面板</option>
              {panels.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="lookupCount">
            <b role="status">{count} 项结果</b>
            <span>↑ ↓ 选择 · 回车定位 · Shift + 回车查看关联</span>
          </div>
          {trail.length > 0 && (
            <small className="lookupMissing">此项已移除，请重新查找。</small>
          )}
        </>
      )}
      <div
        ref={list}
        className="lookupList"
        aria-label={detail ? "引用关系" : "查找结果"}
        role="region"
      >
        {!detail
          ? shown.map(result)
          : sections.map((s) => {
              if (!s.entries.length || offset >= limit) return null;
              const start = offset;
              offset += s.entries.length;
              return (
                <section key={s.title}>
                  <h4>
                    {s.title} · {s.entries.length}
                  </h4>
                  {s.entries === links?.inherited && (
                    <small>
                      这些设置使用整张表，具体记录仍受筛选和条件限制。
                    </small>
                  )}
                  {s.entries
                    .slice(0, limit - start)
                    .map((v, i) => result(v, start + i))}
                </section>
              );
            })}
        {!count && (
          <div className="emptyLookup">
            {detail ? "没有关联到其他已索引内容。" : "没有匹配的内容"}
            {!detail && (
              <button
                onClick={() => {
                  set(startSearch());
                  input.current?.focus();
                }}
              >
                清空筛选
              </button>
            )}
          </div>
        )}
        {count > limit && (
          <button
            className="lookupMore"
            onClick={() => set({ ...state, limit: limit + batch })}
          >
            再显示 {Math.min(batch, count - limit)} 项
          </button>
        )}
      </div>
      <footer>
        {detail
          ? "点一行定位，点关联可以沿引用继续查找。"
          : "点名称定位，点「关联」查看使用位置和数据来源。"}
      </footer>
    </dialog>
  );
}
