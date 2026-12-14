import { getDocument, GlobalWorkerOptions, AnnotationMode } from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
GlobalWorkerOptions.workerSrc = worker;

export async function renderPdf(
  bytes: Uint8Array,
  number: number,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  // PDF.js transfers ownership to the worker. Preserve the download buffer.
  const task = getDocument({ data: bytes.slice(), stopAtErrors: true });
  const destroy = () => {
    void task.destroy();
  };
  signal.addEventListener("abort", destroy, { once: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(number);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(1440 / base.width, 2048 / base.height),
    });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const drawing = page.render({
      canvas,
      viewport,
      annotationMode: AnnotationMode.ENABLE,
    });
    signal.addEventListener("abort", () => drawing.cancel(), { once: true });
    await drawing.promise;
    return { viewport, count: doc.numPages };
  } finally {
    signal.removeEventListener("abort", destroy);
    if (!signal.aborted) await task.destroy();
  }
}
