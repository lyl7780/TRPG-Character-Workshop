import {
  useEffect,
  useRef,
  useState,
  useMemo,
  type ComponentProps,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Smartphone,
  X,
  Search,
} from "lucide-react";
import { createPortal } from "react-dom";
import { CharacterCard } from "./CharacterCard";
import type { VisibleSection } from "./characterSheet";
import "./cardReader.css";

type Props = Omit<
  ComponentProps<typeof CharacterCard>,
  "design" | "reading" | "editor" | "focusRow"
> & {
  preview?: boolean;
  growth?: boolean;
  phone?: boolean;
  live?: boolean;
  disabled?: boolean;
};
const normalize = (s: string) => s.normalize("NFKC").toLowerCase();

// A note can exceed the entire viewport. Scroll to the text the player
// asked for, keeping React's rendered nodes intact and selecting no text.
function textHit(el: HTMLElement, query: string) {
  const term = normalize(query.trim()).split(/\s+/).at(-1);
  if (!term) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const value = normalize(text.data);
    const offset = value.indexOf(term);
    if (offset < 0) continue;
    let start = offset,
      end = start + term.length;
    if (value.length !== text.length) {
      const positions: number[] = [];
      let i = 0;
      for (const c of text.data) {
        for (let n = 0; n < normalize(c).length; n++) positions.push(i);
        i += c.length;
      }
      positions.push(i);
      if (positions.length !== value.length + 1) continue;
      while (end < value.length && positions[end] === positions[end - 1]) end++;
      start = positions[start];
      end = positions[end];
    }
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    if (range.getClientRects().length) return range;
  }
}
// Search within the visible card. Never look up hidden fields from the source
// model, including the hidden title and caption of a spotlight.
function readIndex(sections: VisibleSection[]) {
  const entries: { group: number; item?: number; text: string }[] = [];
  for (const [group, { section, values, table }] of sections.entries()) {
    if (section.layout === "spotlight") {
      if (values[0]) entries.push({ group, text: normalize(values[0].value) });
      continue;
    }
    entries.push({
      group,
      text: normalize(
        [section.title, section.note, ...(table?.heads ?? [])].join(" "),
      ),
    });
    values.forEach((v, item) =>
      entries.push({
        group,
        item,
        text: normalize(
          table
            ? [v.label, ...table.cells[item].map((c) => c.text)].join(" ")
            : [v.label, v.value, v.detail].join(" "),
        ),
      }),
    );
  }
  return entries;
}

export function CardReader(props: Props) {
  const [open, show] = useState(false);
  const title = props.growth
    ? "预览成长后角色卡"
    : props.preview
      ? "放大预览"
      : "展开角色卡";
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="cardReaderButton"
        disabled={props.disabled || !props.sections.length}
        aria-haspopup="dialog"
        onClick={() => show(true)}
        title={title}
        aria-label={title}
      >
        <Maximize2 />
        <span>{title}</span>
      </button>
      {open &&
        createPortal(
          <Reader
            {...props}
            close={() => {
              show(false);
              trigger.current?.focus({ preventScroll: true });
            }}
          />,
          document.body,
        )}
    </>
  );
}
function Reader({
  sections,
  sheet,
  inspect,
  sources,
  nameSection,
  preview,
  growth,
  phone,
  live,
  close,
}: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [compact, narrow] = useState(!!phone);
  const [query, setQuery] = useState("");
  const [position, at] = useState(0);
  const [group, pick] = useState<number>();
  const [size, resize] = useState("");
  const index = useMemo(() => readIndex(sections), [sections]);
  const terms = normalize(query.trim()).split(/\s+/);
  const hits = query.trim()
    ? index.filter((v) => terms.every((t) => v.text.includes(t)))
    : [];
  const active = hits[position] ?? hits[0];
  const section = active?.group ?? group;
  const indexInSection = active?.item;
  useEffect(() => {
    modal.current?.showModal();
    const panel = body.current?.querySelector<HTMLElement>(".characterCard");
    if (!panel) return;
    const update = () => {
      const groups = panel.querySelector<HTMLElement>(".cardSections");
      if (!groups) return;
      const cols =
        getComputedStyle(groups).gridTemplateColumns.split(" ").length;
      resize(
        Math.round(panel.getBoundingClientRect().width) +
          " px · " +
          (groups.dataset.device === "phone"
            ? "手机排版 · "
            : groups.dataset.device === "tablet"
              ? "平板排版 · "
              : "") +
          (groups.dataset.paper === "true"
            ? "自由画布"
            : cols === 2
              ? "双栏"
              : "单栏"),
      );
    };
    const watch = new ResizeObserver(update);
    const changes = new MutationObserver(update);
    watch.observe(panel);
    changes.observe(panel, {
      attributes: true,
      attributeFilter: ["data-paper", "data-device", "data-columns"],
      childList: true,
      subtree: true,
    });
    return () => {
      watch.disconnect();
      changes.disconnect();
    };
  }, []);
  useEffect(() => {
    const area = body.current;
    if (!area) return;
    const part =
      section === undefined
        ? null
        : area.querySelectorAll<HTMLElement>(".cardSection")[section];
    const target =
      indexInSection === undefined
        ? part
        : (part?.querySelector<HTMLElement>(
            '[data-table-row="' + indexInSection + '"]',
          ) ??
          part?.querySelectorAll<HTMLElement>(".characterValue")[
            indexInSection
          ]);
    if (!target) return;
    target.classList.add("readerMatch");
    const range = textHit(target, query);
    const highlight =
      range && typeof Highlight === "function" && CSS.highlights
        ? new Highlight(range)
        : undefined;
    if (highlight) CSS.highlights.set("tcw-card-hit", highlight);
    const reveal = () => {
      const box = area.getBoundingClientRect(),
        rect = range?.getBoundingClientRect() ?? target.getBoundingClientRect();
      const margin =
        !range && indexInSection === undefined
          ? 16
          : Math.max(16, (area.clientHeight - rect.height) / 2);
      area.scrollTop += rect.top - box.top - margin;
    };
    reveal();
    // A shorter window or an on-screen keyboard can obscure a match even
    // when neither the card width nor its column count has changed.
    const observer = new ResizeObserver(reveal);
    observer.observe(area);
    observer.observe(target);
    return () => {
      observer.disconnect();
      if (highlight && CSS.highlights.get("tcw-card-hit") === highlight)
        CSS.highlights.delete("tcw-card-hit");
      target.classList.remove("readerMatch");
    };
  }, [section, indexInSection, compact, size, query]);
  function step(by: number) {
    if (hits.length) at((position + by + hits.length) % hits.length);
  }
  return (
    <dialog
      ref={modal}
      className="cardReader"
      aria-label={
        growth ? "成长后角色卡" : preview ? "成卡大图预览" : "角色卡阅读"
      }
      onClose={close}
    >
      <header>
        <b>{growth ? "成长预览" : preview ? "成卡预览" : "角色卡"}</b>
        <small className="readerSize">
          {size}
          {preview && (live ? " · 试跑结果" : " · 示例值")}
        </small>
        <span className="space" />
        {preview && (
          <button
            aria-pressed={compact}
            onClick={() => narrow(!compact)}
            aria-label="模拟手机宽度"
          >
            <Smartphone />
            手机
          </button>
        )}
        <button aria-label="关闭大图" onClick={() => modal.current?.close()}>
          <X />
        </button>
      </header>
      <div className="readerTools">
        <select
          aria-label="定位分组"
          value={group ?? ""}
          onChange={(e) => {
            setQuery("");
            at(0);
            pick(e.target.value === "" ? undefined : Number(e.target.value));
            if (e.target.value === "") body.current?.scrollTo({ top: 0 });
          }}
        >
          <option value="">全部分组 · {sections.length}</option>
          {sections.map(({ section: s }, i) => (
            <option key={i} value={i}>
              {i + 1}　
              {s.layout === "spotlight" ? "单项特写" : s.title || "未命名分组"}
            </option>
          ))}
        </select>
        <div className="readerQuery">
          <Search />
          <input
            type="text"
            aria-label="查找卡上内容"
            placeholder="查找卡上内容"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              pick(undefined);
              at(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.key !== "Enter") return;
              e.preventDefault();
              step(e.shiftKey ? -1 : 1);
            }}
          />
          {query && (
            <button
              aria-label="清空查找"
              onClick={() => {
                setQuery("");
                at(0);
              }}
            >
              <X />
            </button>
          )}
        </div>
        <div className="readerNav">
          <small role="status">
            {!query.trim()
              ? ""
              : hits.length
                ? position + 1 + " / " + hits.length
                : "无匹配"}
          </small>
          <button
            aria-label="上一个匹配"
            disabled={hits.length < 2}
            onClick={() => step(-1)}
          >
            <ChevronUp />
          </button>
          <button
            aria-label="下一个匹配"
            disabled={hits.length < 2}
            onClick={() => step(1)}
          >
            <ChevronDown />
          </button>
        </div>
      </div>
      <div className="readerBody" ref={body} tabIndex={0}>
        <div className="readerFrame" data-phone={compact}>
          <CharacterCard
            reading={section !== undefined}
            focusRow={
              active?.item !== undefined
                ? {
                    section: sections[active.group].section.id,
                    index: active.item,
                  }
                : undefined
            }
            sheet={sheet}
            sections={sections}
            nameSection={nameSection}
            sources={sources}
            inspect={
              inspect
                ? (record) => {
                    modal.current?.close();
                    inspect(record);
                  }
                : undefined
            }
          />
        </div>
      </div>
    </dialog>
  );
}
