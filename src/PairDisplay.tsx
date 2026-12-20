import { compareFaces, comparisonLabel, type DicePair } from "./dicePair";
import type { RollRecord } from "./mechanics";
import "./pairDisplay.css";

export function PairDisplay({
  pair,
  record,
}: {
  pair: DicePair;
  record?: Pick<RollRecord, "faces">;
}) {
  const [a, b] = record?.faces ?? [];
  const result = record ? compareFaces(a, b) : undefined;
  return (
    <div className="pairDisplay" aria-live="polite">
      <div className="pairFaces">
        <div data-winner={result === "first"}>
          <span>{pair.first.label}</span>
          <b>{a ?? "—"}</b>
        </div>
        <b aria-hidden>
          {!result
            ? "·"
            : result === "tie"
              ? "="
              : result === "first"
                ? ">"
                : "<"}
        </b>
        <div data-winner={result === "second"}>
          <span>{pair.second.label}</span>
          <b>{b ?? "—"}</b>
        </div>
      </div>
      {result && (
        <small>
          {comparisonLabel(pair, result)} · 合计 {a + b}
        </small>
      )}
    </div>
  );
}
