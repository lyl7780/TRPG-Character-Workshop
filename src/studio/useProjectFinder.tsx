import { useEffect, useRef, useState, type FocusEvent } from "react";
import { Search, Undo2 } from "lucide-react";
import { ProjectFinder, startSearch, type FinderState } from "./ProjectFinder";
import type { Destination, Panel, Project } from "./project";
import { effectKey, type PdfSpot } from "./projectIndex";
import { poolRules, rollRules } from "../mechanics";

type Props = {
  p: Project;
  paper?: readonly PdfSpot[];
  tab: Panel;
  selected: string;
  page: string;
  enabled: boolean;
  go: (to: Destination) => void;
};

// Keep the last edit location apart from the search and from the project's
// undo stack. Only stable keys are captured; no user text becomes a selector.
export function useProjectFinder({
  p,
  paper,
  tab,
  selected,
  page,
  enabled,
  go,
}: Props) {
  const area = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const [finder, show] = useState<FinderState>();
  const [origin, remember] = useState<Destination>();
  const saved = useRef(startSearch());
  function track(e: FocusEvent<HTMLElement>) {
    const item = e.target.closest<HTMLElement>("[data-anchor]");
    if (item) focused.current = item;
  }
  function current(): Destination {
    const box = area.current;
    const anchor =
      focused.current && box?.contains(focused.current)
        ? focused.current.dataset.anchor
        : undefined;
    if (tab === "车卡流程")
      return {
        panel: tab,
        node:
          p.def.flows.nodes.find((n) => n.id === selected)?.id ??
          p.def.flows.nodes[0]?.id,
      };
    if (tab === "页面布局")
      return {
        panel: tab,
        page:
          p.def.pages.find((pg) => pg.id === page)?.id ?? p.def.pages[0]?.id,
        anchor,
      };
    if (tab === "规则数据") {
      const marker = box?.querySelector<HTMLElement>(
        "[data-current-table]",
      )?.dataset;
      return {
        panel: tab,
        table: marker?.currentTable,
        row: marker?.currentRow,
        column: anchor?.startsWith("column:") ? anchor.slice(7) : undefined,
      };
    }
    if (tab === "成卡展示")
      return {
        panel: tab,
        anchor: box?.querySelector<HTMLElement>(
          '.sectionList [aria-pressed="true"]',
        )?.dataset.anchor,
      };
    if (tab === "PDF 映射") {
      const marker = box?.querySelector<HTMLElement>(
        ".mappingLine[data-active=true]",
      )?.dataset;
      return {
        panel: tab,
        pdfField: marker?.paperField,
        pdfWidget: Number(marker?.paperWidget ?? 0),
      };
    }
    return { panel: tab, anchor };
  }
  function open(key?: string) {
    if (!enabled || document.querySelector("dialog[open]")) return;
    show(key ? startSearch(key) : saved.current);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !enabled ||
        e.isComposing ||
        e.defaultPrevented ||
        e.altKey ||
        e.shiftKey ||
        !(e.ctrlKey || e.metaKey) ||
        (e.key !== "/" && e.code !== "Slash") ||
        document.querySelector("dialog[open]")
      )
        return;
      e.preventDefault();
      open();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  function close(state: FinderState) {
    saved.current = state;
    show(undefined);
  }
  function visit(to: Destination, state: FinderState) {
    remember(current());
    close(state);
    go(to);
  }
  // A row or page may have been removed after a jump. A stale origin must
  // never send a user to a different record with the same visible title.
  function available(at: Destination) {
    if (at.table) {
      const t = p.def.tables.collections?.find((t) => t.id === at.table);
      return (
        !!t &&
        (!at.row || t.rows.some((r) => r.id === at.row)) &&
        (!at.column || t.columns.some((c) => c.id === at.column))
      );
    }
    if (at.page) return p.def.pages.some((pg) => pg.id === at.page);
    if (at.node) return p.def.flows.nodes.some((n) => n.id === at.node);
    if (at.pdfField) return paper?.some((f) => f.name === at.pdfField);
    if (at.panel === "计算与条件" && at.anchor) {
      const { rules } = p.def;
      if (at.anchor.startsWith("effect:"))
        return rules.effects.some((e, i) => effectKey(e, i) === at.anchor);
      if (at.anchor.startsWith("formula:"))
        return rules.modifiers?.some((m) => "formula:" + m.id === at.anchor);
      if (at.anchor.startsWith("pool:"))
        return poolRules(rules).some((pool) => "pool:" + pool.id === at.anchor);
      if (at.anchor.startsWith("roll:"))
        return rollRules(rules).some((r) => "roll:" + r.target === at.anchor);
      if (at.anchor.startsWith("requirement:"))
        return rules.validation.checks?.some(
          (c) => "requirement:" + c.id === at.anchor,
        );
    }
    if (at.anchor?.startsWith("sheet:"))
      return p.def.model.sheet?.sections.some(
        (s) => "sheet:" + s.id === at.anchor,
      );
    return true;
  }
  return {
    area,
    track,
    open,
    dialog: finder && (
      <ProjectFinder
        p={p}
        paper={paper}
        initial={finder}
        close={close}
        jump={visit}
      />
    ),
    actions: (
      <>
        <button
          title="工程查找 (Ctrl+/)"
          aria-label="工程查找"
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+/"
          disabled={!enabled}
          onClick={() => open()}
        >
          <Search />
          <span>工程查找</span>
        </button>
        {origin && available(origin) && (
          <button
            className="finderBack"
            aria-label="返回原处"
            title={"返回查找前的位置 · " + origin.panel}
            disabled={!enabled}
            onClick={() => {
              go(origin);
              remember(undefined);
            }}
          >
            <Undo2 />
            <span>返回原处</span>
          </button>
        )}
      </>
    ),
  };
}
