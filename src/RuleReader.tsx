import {
  useMemo,
  useEffect,
  useState,
  useLayoutEffect,
  useRef,
  useDeferredValue,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  CornerDownRight,
  Download,
  History,
  NotebookPen,
  Search,
  X,
} from "lucide-react";
import type { Draft } from "./engine";
import type { Mod } from "./contracts";
import {
  buildBook,
  browse,
  clearQuery,
  blankMark,
  blankPersonal,
  markText,
  resultDetail,
  compareArticles,
  readerPageSize,
  type Personal,
  type Mark,
  type Query,
  type Article,
  type Book,
  type Shelf,
} from "./compendium";
import {
  personalFor,
  visitArticle,
  clearReading,
  updateReading,
  type EditMark,
} from "./compendiumStore";
import { filePart } from "./fileName";
import { ReadingNote, type NoteEdit } from "./ReadingNote";
import "./ruleReader.css";

type ReaderProps = {
  mod: Mod;
  draft?: Draft;
  preview?: boolean;
  close: () => void;
};

const errorText =
  "未能更新本机记录。请检查存储空间，保留未保存的笔记后再重试。";
const filterTypes: [Shelf, string][] = [
  ["all", "全部"],
  ["chosen", "已选"],
  ["stars", "收藏"],
  ["notes", "笔记"],
  ["recent", "足迹"],
];
function writeNotes(mod: Mod, book: Book, personal: Personal) {
  const link = document.createElement("a");
  const blob = new Blob([markText(mod, book, personal)], {
    type: "text/plain;charset=utf-8",
  });
  link.href = URL.createObjectURL(blob);
  link.download =
    (filePart(mod.manifest.name) || "规则资料") +
    "-v" +
    mod.lock.version +
    "-个人笔记.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function Compare({ left, right }: { left: Article; right: Article }) {
  const [diff, only] = useState(false);
  const rows = compareArticles(left, right).filter((r) => !diff || r.different);
  return (
    <section className="rrCompare" aria-label="条目对照">
      <div className="rrRow">
        <h3>条目对照</h3>
        <label>
          <input
            type="checkbox"
            checked={diff}
            onChange={(e) => only(e.target.checked)}
          />
          只看差异
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">项目</th>
            <th scope="col">{left.title}</th>
            <th scope="col">{right.title}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.different ? "different" : ""}>
              <th scope="row">
                {r.label}
                {r.different && <small>不同</small>}
              </th>
              <td>{r.left || "—"}</td>
              <td>{r.right || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p>展示的项目一致。</p>}
    </section>
  );
}
function Incoming({
  book,
  article,
  go,
}: {
  book: Book;
  article: Article;
  go: (a: Article) => void;
}) {
  const [count, limit] = useState(10);
  if (!article.incoming.length) return null;
  return (
    <section className="rrRelated">
      <h3>引用此条的资料 · {article.incoming.length}</h3>
      {article.incoming.slice(0, count).map(({ key, label }, i) => {
        const from = book.byKey.get(key)!;
        return (
          <button
            key={i}
            onClick={() => go(from)}
            disabled={article.key === key}
          >
            <CornerDownRight size={16} />
            <span>
              {from.label} · {from.title}
            </span>
            <small>{label}</small>
            <ChevronRight size={15} />
          </button>
        );
      })}
      {count < article.incoming.length && (
        <button onClick={() => limit(count + 20)}>查看更多引用</button>
      )}
    </section>
  );
}
function ResultButton({
  article: a,
  text,
  active,
  flag,
  select,
}: {
  article: Article;
  text: string;
  active: boolean;
  flag?: Mark;
  select: () => void;
}) {
  const snippet = resultDetail(a, text);
  return (
    <button
      className="rrItem"
      aria-current={active ? "true" : undefined}
      onClick={select}
    >
      <span className="rrRow">
        <b>{a.title}</b>
        <span>
          {flag?.star && (
            <Bookmark aria-label="已收藏" fill="currentColor" size={14} />
          )}
          {flag?.note && <NotebookPen aria-label="有笔记" size={14} />}
        </span>
      </span>
      <small>
        {a.label}
        {a.current !== undefined ? " · 当前 " + a.current : ""}
        {a.selected.length > 0 ? " · 已选" : ""}
      </small>
      {snippet && <small className="rrSnippet">{snippet}</small>}
    </button>
  );
}
export function RuleReader({
  mod,
  draft,
  preview = false,
  close,
}: ReaderProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const details = useRef<HTMLElement>(null);
  const privateMode = !preview;
  const digest = mod.lock.digest;
  const book = useMemo(() => buildBook(mod, draft), [mod, draft]);
  const [personal, setPersonal] = useState<Personal>(blankPersonal);
  const [ready, setReady] = useState(preview);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [notice, say] = useState("");
  const [query, setQuery] = useState<Query>(clearQuery);
  const text = useDeferredValue(query.text);
  const [selected, select] = useState("");
  const [trail, stack] = useState<string[]>([]);
  const [pinned, pin] = useState("");
  const [page, turn] = useState(0);
  const [edit, change] = useState<NoteEdit>();
  const rows = useMemo(
    () => browse(book, { ...query, text }, personal),
    [book, query.table, query.shelf, query.column, query.value, personal, text],
  );
  const last = Math.max(0, Math.ceil(rows.length / readerPageSize) - 1);
  const index = Math.min(page, last);
  const items = rows.slice(
    index * readerPageSize,
    (index + 1) * readerPageSize,
  );
  const article = book.byKey.get(selected) ?? items[0];
  const first = book.byKey.get(pinned);
  const mark = (article && personal.marks.get(article.key)) || blankMark;
  const chapter = book.chapters.find((c) => c.id === query.table);
  const facet = chapter?.facets.find((c) => c.id === query.column);
  const allowed = filterTypes.filter(
    ([id]) => id === "all" || (id === "chosen" ? !!draft : privateMode),
  );
  const canWrite = privateMode && ready && !busy;
  const commitGuard = useRef(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = scroll;
    };
  }, []);
  useEffect(() => {
    if (preview) return;
    let active = true;
    personalFor(digest)
      .then((data) => {
        if (active) {
          setPersonal(data);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) fail("无法读取本机笔记。仍可查阅资料，关闭后可重试。");
      });
    return () => {
      active = false;
    };
  }, [digest, preview]);
  useLayoutEffect(() => {
    if (resultList.current) resultList.current.scrollTop = 0;
  }, [index, query]);
  useLayoutEffect(() => {
    if (edit?.key === selected) return;
    if (details.current) details.current.scrollTop = 0;
    if (selected) heading.current?.focus({ preventScroll: true });
  }, [selected]);
  function discard() {
    if (commitGuard.current) return false;
    if (
      edit &&
      edit.text !== edit.original &&
      !window.confirm("放弃尚未保存的个人笔记？")
    )
      return false;
    change(undefined);
    say("");
    if (ready) fail("");
    return true;
  }
  function escape() {
    if (discard()) {
      ref.current?.close();
      close();
    }
  }
  function search(next: Partial<Query>, page = 0) {
    if (!discard()) return;
    setQuery((old) => ({ ...old, ...next }));
    turn(page);
    select("");
    stack([]);
  }
  function table(id: string) {
    search({ table: id, column: "", value: "" });
  }
  function visit(key: string) {
    if (preview || !ready) return;
    void visitArticle(digest, key)
      .then((recent) => setPersonal((m) => ({ ...m, recent })))
      .catch(() => fail("未能记录阅读足迹。仍可查阅资料。"));
  }
  function open(a: Article, follow = false) {
    if (!discard()) return;
    stack(follow && article ? [...trail, article.key].slice(-60) : []);
    select(a.key);
    visit(a.key);
  }
  function back() {
    if (!discard()) return;
    if (!trail.length) {
      select("");
      return;
    }
    const key = trail.at(-1)!;
    stack(trail.slice(0, -1));
    select(key);
    visit(key);
  }
  function compare() {
    if (!article || !discard()) return;
    if (first) {
      pin("");
      return;
    }
    pin(article.key);
    select("");
    stack([]);
  }
  async function downloadMarks() {
    if (!canWrite || commitGuard.current || edit) return;
    commitGuard.current = true;
    wait(true);
    fail("");
    try {
      const latest = await personalFor(digest);
      setPersonal(latest);
      if (!latest.marks.size) fail("本版已没有收藏和笔记，无需下载。");
      else writeNotes(mod, book, latest);
    } catch {
      fail("无法读取最新笔记，请稍后再试。");
    } finally {
      commitGuard.current = false;
      wait(false);
    }
  }
  async function update(action: EditMark) {
    if (!article || !canWrite || commitGuard.current) return;
    const key = article.key;
    commitGuard.current = true;
    wait(true);
    fail("");
    say("");
    try {
      const result = await updateReading(digest, key, action);
      const saved = result.saved ?? result.conflict;
      setPersonal((old) => {
        const marks = new Map(old.marks);
        if (saved.star || saved.note) marks.set(key, saved);
        else marks.delete(key);
        return { ...old, marks };
      });
      if (result.conflict) {
        change((original) =>
          original ? { ...original, conflict: saved.note } : original,
        );
        return;
      }
      if ("note" in action) {
        change(undefined);
        say(saved.note ? "笔记已保存在当前浏览器。" : "已删除本条笔记。");
      }
    } catch {
      fail(errorText);
    } finally {
      wait(false);
      commitGuard.current = false;
    }
  }
  async function clearTrail() {
    if (
      !canWrite ||
      !window.confirm("清除这个规则版本的阅读足迹？收藏与笔记会保留。") ||
      !discard()
    )
      return;
    commitGuard.current = true;
    wait(true);
    try {
      await clearReading(digest);
      setPersonal((m) => ({ ...m, recent: [] }));
      select("");
      stack([]);
      turn(0);
    } catch {
      fail("未能清除足迹，请重试。");
    } finally {
      wait(false);
      commitGuard.current = false;
    }
  }
  const bySection = useMemo(() => {
    const sections = new Map<string, Book["chapters"]>();
    for (const chapter of book.chapters) {
      const list = sections.get(chapter.section) ?? [];
      list.push(chapter);
      sections.set(chapter.section, list);
    }
    return [...sections].map(([label, list]) => ({ label, list }));
  }, [book]);
  const filters = (
    <>
      <label className="rrSearch">
        <Search size={17} />
        <input
          type="search"
          aria-label="搜索资料条目"
          placeholder="搜索名称、说明或展示列"
          value={query.text}
          maxLength={160}
          onChange={(e) => search({ text: e.target.value })}
        />
      </label>
      <div className="rrViews" role="group" aria-label="浏览范围">
        {allowed.map(([id, label]) => (
          <button
            key={id}
            aria-pressed={query.shelf === id}
            onClick={() => search({ shelf: id })}
            disabled={id !== "all" && id !== "chosen" && !ready}
          >
            {label}
          </button>
        ))}
      </div>
      <select
        aria-label="选择资料表"
        className="rrChoose"
        value={query.table}
        onChange={(e) => table(e.target.value)}
      >
        <option value="">全部资料表 · {book.list.length}</option>
        {bySection.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.count}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {!!chapter?.facets.length && (
        <div className="rrFacets">
          <select
            aria-label="按列筛选资料"
            value={query.column}
            onChange={(e) => search({ column: e.target.value, value: "" })}
          >
            <option value="">按列筛选</option>
            {chapter.facets.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {facet && (
            <select
              aria-label="筛选列值"
              value={query.value}
              onChange={(e) => search({ value: e.target.value })}
            >
              <option value="">全部值</option>
              {facet.values.map((v) => (
                <option value={v} key={v}>
                  {v}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </>
  );

  const listOnly = !selected || !article;
  return createPortal(
    <dialog
      ref={ref}
      className={"ruleReader " + (listOnly ? "rrListing" : "rrReading")}
      aria-label="规则资料"
      onCancel={(e) => {
        e.preventDefault();
        escape();
      }}
    >
      <div className="rrFrame">
        <div className="rrTop">
          <BookOpenText size={24} />
          <div>
            <h2>规则资料</h2>
            <small>
              {mod.manifest.name} · v{mod.lock.version}{" "}
              {mod.lock.recipe ? " · 组合规则" : ""}
              {preview ? " · 试跑预览" : ""}
            </small>
          </div>
          {!preview && personal.marks.size > 0 && (
            <button
              className="rrExport"
              title="下载收藏和个人笔记"
              aria-label="下载收藏和个人笔记"
              disabled={!canWrite || !!edit}
              onClick={() => {
                if (
                  window.confirm(
                    "文本会包含这个规则版本中已保存的收藏、笔记和对应条目名称。确认下载到本机？",
                  )
                )
                  void downloadMarks();
              }}
            >
              <Download size={16} />
              <span>下载笔记</span>
            </button>
          )}
          <button
            className="rrClose"
            aria-label="关闭规则资料"
            disabled={busy}
            onClick={escape}
          >
            <X size={19} />
          </button>
        </div>
        {error && (
          <p className="rrError" role="alert">
            {error}
          </p>
        )}
        {first && (
          <div className="rrPinned">
            <Columns2 size={17} />
            <span>
              对照 · {first.label} / {first.title}
            </span>
            <button onClick={() => pin("")}>结束对照</button>
          </div>
        )}
        {book.list.length ? (
          <div className="rrBody">
            <aside className="rrTables" aria-label="资料分类">
              <button aria-pressed={!query.table} onClick={() => table("")}>
                <span>全部资料</span>
                <small>{book.list.length}</small>
              </button>
              {bySection.map((g) => (
                <div key={g.label}>
                  <h3>{g.label}</h3>
                  {g.list.map((t) => (
                    <button
                      key={t.id}
                      aria-pressed={t.id === query.table}
                      onClick={() => table(t.id)}
                    >
                      <span>{t.name}</span>
                      <small>{t.count}</small>
                    </button>
                  ))}
                </div>
              ))}
            </aside>
            <div className="rrResults">
              {filters}
              <div className="rrCount">
                <small role="status">{rows.length} 条结果</small>
                {query.shelf === "recent" && (
                  <button
                    disabled={!canWrite || !personal.recent.length}
                    onClick={() => void clearTrail()}
                  >
                    <History size={14} />
                    清除足迹
                  </button>
                )}
                {(query.table || query.text || query.shelf !== "all") && (
                  <button onClick={() => search(clearQuery)}>重置</button>
                )}
              </div>
              <div className="rrHits" ref={resultList}>
                {items.map((a) => (
                  <ResultButton
                    key={a.key}
                    article={a}
                    text={text}
                    flag={personal.marks.get(a.key)}
                    active={article?.key === a.key}
                    select={() => open(a)}
                  />
                ))}
                {!items.length && (
                  <div className="rrNone">
                    <Search size={22} />
                    <p>
                      {query.shelf === "recent" && !personal.recent.length
                        ? "点开条目后会保留最近 30 条阅读足迹。"
                        : "没有符合条件的条目。"}
                    </p>
                    <button onClick={() => search(clearQuery)}>清除筛选</button>
                  </div>
                )}
              </div>
              {!!last && (
                <div className="rrPager">
                  <button
                    aria-label="上一页资料"
                    disabled={!index}
                    onClick={() => search({}, index - 1)}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <small>
                    {index + 1} / {last + 1}
                  </small>
                  <button
                    aria-label="下一页资料"
                    disabled={index === last}
                    onClick={() => search({}, index + 1)}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              )}
            </div>
            <article ref={details} className="rrArticle" aria-label="资料正文">
              {article ? (
                <>
                  <div className="rrToolbar">
                    <button
                      className={trail.length ? "" : "rrBack"}
                      onClick={back}
                    >
                      <ArrowLeft size={16} />
                      {trail.length ? "返回上条" : "资料列表"}
                    </button>
                    <div className="rrGrow" />
                    {!preview && (
                      <button
                        aria-pressed={mark.star}
                        disabled={!canWrite}
                        onClick={() => void update({ star: !mark.star })}
                      >
                        <Bookmark
                          size={16}
                          fill={mark.star ? "currentColor" : "none"}
                        />
                        {mark.star ? "已收藏" : "收藏条目"}
                      </button>
                    )}
                    {!first && (
                      <button onClick={compare} disabled={book.list.length < 2}>
                        <Columns2 size={16} />
                        加入对照
                      </button>
                    )}
                  </div>
                  <div className="rrTitle">
                    <small>
                      {article.label} · {article.id}
                    </small>
                    <h2 ref={heading} tabIndex={-1}>
                      {article.title}
                    </h2>
                    {!!article.selected.length && (
                      <span>
                        <Check size={15} />
                        已选 · {article.selected.join("、")}
                      </span>
                    )}
                  </div>
                  {first && first.key !== article.key ? (
                    <Compare left={first} right={article} />
                  ) : (
                    <>
                      {first && (
                        <p className="rrHelp">请再选一条资料进行对照。</p>
                      )}
                      {article.description && (
                        <p className="rrDescription">{article.description}</p>
                      )}
                      {article.fields.length > 0 && (
                        <dl className="rrFacts">
                          {article.fields.map((f) => (
                            <div key={f.key}>
                              <dt>{f.label}</dt>
                              <dd>
                                {f.link && f.link !== article.key ? (
                                  <button
                                    onClick={() =>
                                      open(book.byKey.get(f.link!)!, true)
                                    }
                                  >
                                    {f.value}
                                    <ArrowRight size={15} />
                                  </button>
                                ) : (
                                  f.value
                                )}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {!article.description && !article.fields.length && (
                        <p className="rrHelp">
                          作者没有为这条资料填写其他展示内容。
                        </p>
                      )}
                      <Incoming
                        key={article.key}
                        book={book}
                        article={article}
                        go={(a) => open(a, true)}
                      />
                    </>
                  )}
                  {!preview && (
                    <ReadingNote
                      mark={mark}
                      edit={edit?.key === article.key ? edit : undefined}
                      change={change}
                      begin={() => {
                        select(article.key);
                        say("");
                        change({
                          key: article.key,
                          original: mark.note,
                          text: mark.note,
                        });
                      }}
                      discard={discard}
                      save={(note, previous) => void update({ note, previous })}
                      available={canWrite}
                      busy={busy}
                      notice={notice}
                    />
                  )}
                </>
              ) : (
                <p className="rrHelp">可以按资料表浏览，或搜索名称和说明。</p>
              )}
            </article>
          </div>
        ) : (
          <div className="rrNone">
            <BookOpenText size={28} />
            <h3>这份规则还没有可查阅的条目</h3>
            <p>作者可在 Studio 的「规则数据」中维护资料和展示列。</p>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
