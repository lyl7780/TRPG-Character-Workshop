import coverage from "./formCoverage.json";
import type { ExportField } from "./pdfPlan";

// scripts/font.py generates the exact difference between the two font cmaps.
// Keep this small index local. No field text is sent to a font service.
const bits = atob(coverage.bits);

export function pdfFontFile(
  rows: readonly Pick<ExportField, "included" | "skipped" | "value">[],
) {
  for (const { included, skipped, value } of rows) {
    if (!included || skipped || typeof value !== "string") continue;
    for (const char of value) {
      const offset = char.codePointAt(0)! - coverage.start;
      if (
        offset >= 0 &&
        offset < bits.length * 8 &&
        bits.charCodeAt(offset >> 3) & (1 << (offset & 7))
      )
        return "form-wide.ttf";
    }
  }
  return "form.ttf";
}
