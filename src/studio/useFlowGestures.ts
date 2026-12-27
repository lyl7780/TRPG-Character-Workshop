import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import {
  between,
  intersecting,
  moveGroup,
  type Box,
  type Positions,
} from "./flowLayout";
import type { Point } from "./project";

type Gesture = {
  pointer: number;
  start: Point;
  moved: boolean;
} & (
  | { type: "pan"; offset: Point }
  | { type: "move"; ids: string[]; next?: Positions }
  | { type: "box"; origin: Point; keep: string[]; selection?: string[] }
);
type Args = {
  layout: Positions;
  ids: string[];
  factor: number;
  linking: boolean;
  boxing: boolean;
  pick: (ids: string[]) => void;
  save: (layout: Positions) => void;
  clearLink: () => void;
  endBox: () => void;
};
export function useFlowGestures(args: Args | Pick<Args, "layout" | "factor">) {
  const { layout, factor } = args;
  const editor = "ids" in args ? args : undefined;
  const { ids = [], linking = false, boxing = false } = editor ?? {};
  const paper = useRef<HTMLDivElement>(null);
  const drag = useRef<Gesture>(undefined);
  const skipClick = useRef(false);
  const [temp, preview] = useState<Positions>();
  const [box, outline] = useState<Box>();
  const [members, mark] = useState<string[]>();
  const [pan, panning] = useState(false);

  function cancel() {
    if (!drag.current) return false;
    drag.current = undefined;
    preview(undefined);
    outline(undefined);
    mark(undefined);
    panning(false);
    return true;
  }
  useLayoutEffect(() => {
    cancel();
    const blur = () => cancel();
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, [layout, factor]);

  function down(e: PointerEvent<HTMLDivElement>) {
    if (!paper.current || !e.isPrimary || e.button !== 0 || drag.current)
      return;
    const target = e.target as Element;
    if (target.closest(".wireHandle")) return;
    const el = e.currentTarget;
    const card = target.closest<HTMLButtonElement>(".graphNode");
    if (card && !editor) return;
    const id = card?.dataset.node;
    const start = { x: e.clientX, y: e.clientY };
    const common = { pointer: e.pointerId, start, moved: false };
    if (id && card) {
      skipClick.current = false;
      if (linking || boxing) return;
      card.setPointerCapture(e.pointerId);
      drag.current = {
        ...common,
        type: "move",
        ids: ids.includes(id) ? ids : [id],
      };
    } else {
      const bounds = el.getBoundingClientRect();
      if (
        e.clientX >= bounds.left + el.clientWidth ||
        e.clientY >= bounds.top + el.clientHeight
      )
        return;
      editor?.clearLink();
      if (editor && (boxing || e.shiftKey || e.metaKey || e.ctrlKey)) {
        const rect = paper.current.getBoundingClientRect();
        drag.current = {
          ...common,
          type: "box",
          origin: { x: rect.left, y: rect.top },
          keep: e.ctrlKey || e.metaKey ? ids : [],
        };
      } else {
        if (e.pointerType === "touch") {
          if (ids.length > 1) editor?.pick([ids[0]]);
          return;
        }
        drag.current = {
          ...common,
          type: "pan",
          offset: { x: el.scrollLeft, y: el.scrollTop },
        };
      }
      el.setPointerCapture(e.pointerId);
      el.focus({ preventScroll: true });
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    const dx = e.clientX - g.start.x,
      dy = e.clientY - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < 5) return;
    g.moved = true;
    if (g.type === "pan") {
      panning(true);
      e.currentTarget.scrollLeft = g.offset.x - dx;
      e.currentTarget.scrollTop = g.offset.y - dy;
    } else if (g.type === "move") {
      skipClick.current = true;
      g.next = moveGroup(layout, g.ids, { x: dx / factor, y: dy / factor });
      preview(g.next);
      mark(g.ids);
    } else {
      const rect = between(
        {
          x: (g.start.x - g.origin.x) / factor,
          y: (g.start.y - g.origin.y) / factor,
        },
        {
          x: (e.clientX - g.origin.x) / factor,
          y: (e.clientY - g.origin.y) / factor,
        },
      );
      const inside = intersecting(layout, rect);
      g.selection = [...new Set([...g.keep, ...inside])];
      outline(rect);
      mark(g.selection);
    }
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    move(e);
    cancel();
    if (!editor) return;
    const { pick, save, endBox } = editor;
    if (g.type === "move") {
      if (g.moved) pick(g.ids);
      if (g.next && g.next !== layout) save(g.next);
    } else if (g.type === "box") {
      if (g.selection?.length) pick(g.selection);
      else if (ids.length > 1) pick([ids[0]]);
      endBox();
    } else if (!g.moved && ids.length > 1) pick([ids[0]]);
  }
  function abort(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === e.pointerId) cancel();
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (!editor || linking || drag.current) return;
    const { pick, save } = editor;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      if (ids.length)
        pick([ids[0], ...Object.keys(layout).filter((id) => id !== ids[0])]);
      return;
    }
    const id = (e.target as HTMLElement).closest<HTMLElement>(".graphNode")
      ?.dataset.node;
    if (!id || e.metaKey || e.ctrlKey || e.altKey) return;
    const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
      dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
    if (!dx && !dy) return;
    e.preventDefault();
    const step = e.shiftKey ? 24 : 4;
    const group = ids.includes(id) ? ids : [id];
    const next = moveGroup(layout, group, { x: dx * step, y: dy * step });
    if (next !== layout) {
      pick(group);
      save(next);
      const target = e.target as HTMLElement;
      requestAnimationFrame(() => {
        if (target === document.activeElement)
          target.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    }
  }
  return {
    paper,
    positions: temp ?? layout,
    box,
    highlight: members ?? ids,
    pan,
    cancel,
    skipClick,
    events: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: up,
      onPointerCancel: abort,
      onLostPointerCapture: abort,
      onKeyDown: key,
    },
  };
}
