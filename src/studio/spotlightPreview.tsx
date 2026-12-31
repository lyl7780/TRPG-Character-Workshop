import { useState } from "react";
import type { VisibleSection } from "../characterSheet";

// Kept outside the card model so trying a name doesn't affect autosave,
// the last run, a full project backup or the exported rule package.
export function previewValue(
  part: VisibleSection,
  live: boolean,
  input?: string,
): VisibleSection {
  if (part.section.layout !== "spotlight" || !part.values.length) return part;
  const first = part.values[0];
  const value = input?.trim() || (!live && first.empty ? first.label : "");
  return value
    ? { ...part, values: [{ ...first, value, empty: false }] }
    : part;
}
export function useSampleText(live: boolean) {
  const [samples, setSamples] = useState(new Map<string, string>());
  function sampleText(part: VisibleSection) {
    return previewValue(part, live, samples.get(part.section.id));
  }
  function sampleInput(id: string) {
    return (
      <label className="csTrialText">
        临时试排文字
        <input
          type="text"
          maxLength={160}
          value={samples.get(id) ?? ""}
          placeholder="输入文字检查换行，只用于本次预览"
          onChange={(e) => {
            const next = new Map(samples);
            if (e.target.value) next.set(id, e.target.value);
            else next.delete(id);
            setSamples(next);
          }}
        />
      </label>
    );
  }
  const clear = samples.size > 0 && (
    <button onClick={() => setSamples(new Map())}>清除试排文字</button>
  );
  return { samples, sampleText, sampleInput, clear };
}
