import { useEffect, useRef, useState } from "react";
import type { renderPdf } from "./renderPdf";
import type { Location } from "./pdf";

type View = Awaited<ReturnType<typeof renderPdf>>;
type Rendered = {
  bytes: Uint8Array;
  page: number;
  view?: View;
  error?: string;
};

// Use PDF.js's page transform for both Studio and the player's export preview.
// Percentage coordinates follow the paper even when CSS zoom or viewport size changes.
export function widgetStyle(view: View, rect: Location["rect"]) {
  const v = view.viewport;
  const [x, y, endX, endY] = v.convertToViewportRectangle(rect);
  return {
    left: (Math.min(x, endX) / v.width) * 100 + "%",
    top: (Math.min(y, endY) / v.height) * 100 + "%",
    width: (Math.abs(endX - x) / v.width) * 100 + "%",
    height: (Math.abs(endY - y) / v.height) * 100 + "%",
  };
}

export function usePdfPage(bytes: Uint8Array | undefined, page: number) {
  const paper = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<Rendered>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setRendered(undefined);
    if (!bytes) return;
    const ctl = new AbortController();
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "第 " + page + " 页预览");
    void import("./renderPdf")
      .then(async ({ renderPdf }) => {
        if (ctl.signal.aborted) return;
        const view = await renderPdf(bytes, page, canvas, ctl.signal);
        if (ctl.signal.aborted) return;
        paper.current!.replaceChildren(canvas);
        setRendered({ bytes, page, view });
      })
      .catch(() => {
        if (!ctl.signal.aborted)
          setRendered({ bytes, page, error: "预览加载失败，请重试。" });
      });
    return () => {
      ctl.abort();
      canvas.remove();
    };
  }, [bytes, page, attempt]);
  const current =
    rendered?.bytes === bytes && rendered?.page === page ? rendered : undefined;
  return {
    paper,
    view: current?.view,
    error: current?.error,
    retry: () => retry((n) => n + 1),
  };
}
