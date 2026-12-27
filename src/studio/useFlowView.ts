import { useLayoutEffect, useRef, useState } from "react";
import { selectedBox, paperSize, type Positions } from "./flowLayout";
import type { Destination, Point } from "./project";

type Zoom = "auto" | "fit" | number;
type View = { zoom: Zoom; point?: Point; focus?: string };

export function useFlowView(
  layout: Positions,
  ids: string[],
  reveal?: Destination,
) {
  const active = ids[0];
  const viewport = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ zoom: "auto" });
  const { w, h } = paperSize(layout);
  // Measure the outer frame, independent of any scrollbars on the paper.
  useLayoutEffect(() => {
    const element = viewport.current!;
    const measure = () =>
      resize({ w: element.clientWidth, h: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fit = size.w && size.h ? Math.min(1.2, size.w / w, size.h / h) : 1;
  const factor =
    view.zoom === "fit"
      ? fit
      : view.zoom === "auto"
        ? Math.max(0.55, fit)
        : view.zoom;

  function center(point: Point) {
    const el = frame.current!;
    el.scrollLeft = point.x * factor - el.clientWidth / 2;
    el.scrollTop = point.y * factor - el.clientHeight / 2;
  }
  function zoom(level: Zoom) {
    const el = frame.current!;
    setView({
      zoom: level,
      point:
        typeof level === "number"
          ? {
              x:
                Math.min(w / 2, el.clientWidth / (2 * factor)) +
                el.scrollLeft / factor,
              y:
                Math.min(h / 2, el.clientHeight / (2 * factor)) +
                el.scrollTop / factor,
            }
          : undefined,
    });
  }
  function locate(ids: string[], focus = false) {
    if (!ids.length) return;
    const box = selectedBox(layout, ids);
    const level =
      ids.length === 1
        ? Math.max(1, factor)
        : Math.min(
            1.2,
            (size.w || viewport.current!.clientWidth || 1) / (box.w + 60),
            (size.h || viewport.current!.clientHeight || 1) / (box.h + 80),
          );
    setView({
      zoom: level,
      point: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
      focus: focus ? ids[0] : undefined,
    });
  }
  useLayoutEffect(() => {
    if (view.point) center(view.point);
    if (view.focus) {
      const button = Array.from(
        frame.current!.querySelectorAll<HTMLButtonElement>(".graphNode"),
      ).find((el) => el.dataset.node === view.focus);
      button?.focus({ preventScroll: true });
    }
  }, [view]);
  // Only follow a changed selection. Saving a page, dragging a node or
  // inspecting a different portion of the map must not snap the view back.
  useLayoutEffect(() => {
    if (!active || !layout[active]) return;
    if (ids.length > 1) return;
    if (reveal?.node === active || factor < 0.45) {
      locate([active]);
      return;
    }
    const el = frame.current!;
    const box = selectedBox(layout, [active]);
    const x = box.x * factor - el.scrollLeft,
      y = box.y * factor - el.scrollTop;
    if (
      x < 0 ||
      y < 0 ||
      x + box.w * factor > el.clientWidth ||
      y + box.h * factor > el.clientHeight
    )
      center({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  }, [active, reveal]);
  return {
    viewport,
    frame,
    factor,
    center,
    zoom,
    locate,
    freeze: () => setView({ zoom: factor }),
  };
}
