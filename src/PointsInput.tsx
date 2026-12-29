import { useState } from "react";
import { Minus, Plus } from "lucide-react";

export function PointsInput({
  name,
  value,
  max,
  min = 0,
  supplemental = false,
  apply,
  priced = false,
  locked = false,
  failed = false,
}: {
  name: string;
  value: number;
  max: number;
  min?: number;
  supplemental?: boolean;
  apply: (n: number) => void;
  priced?: boolean;
  locked?: boolean;
  failed?: boolean;
}) {
  // Let a player replace several digits while IndexedDB is committing a prior edit.
  const [text, setText] = useState<string>();
  // An earlier choice may have reduced the budget or cap. In this state
  // editing downwards is still legal, including a partial refund.
  const editableMaximum = Math.max(value, max);
  const invalid =
    text !== undefined &&
    text !== "" &&
    (!/^\d+$/.test(text) ||
      Number(text) < min ||
      Number(text) > editableMaximum);
  return (
    <div className="pointsInput">
      <div>
        <button
          className="icon"
          aria-label={"减少" + name}
          disabled={locked || failed || value <= min}
          onClick={() => apply(value - 1)}
        >
          <Minus />
        </button>
        <input
          type="number"
          min={min}
          max={editableMaximum}
          step={1}
          inputMode="numeric"
          aria-label={"给" + name + (priced ? "购买等级" : "分配点数")}
          value={text ?? String(value)}
          aria-invalid={invalid}
          disabled={failed}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const raw = e.currentTarget.value;
            setText(raw);
            if (e.currentTarget.validity.badInput) return;
            if ((priced || supplemental) && raw === "") return;
            if (raw !== "" && !/^\d+$/.test(raw)) return;
            const n = Number(raw);
            if (n >= min && n <= editableMaximum && (n !== value || locked))
              apply(n);
          }}
          onBlur={() => setText(undefined)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
        <button
          className="icon"
          aria-label={"增加" + name}
          disabled={locked || failed || value >= max}
          onClick={() => apply(value + 1)}
        >
          <Plus />
        </button>
        <button
          aria-label={"给" + name + "分配至上限"}
          title={"分配至 " + max + (priced ? " 级" : " 点")}
          disabled={locked || failed || value >= max}
          onClick={() => apply(max)}
        >
          最大
        </button>
        <button
          aria-label={
            supplemental ? "撤回" + name + "的补分" : "清零" + name + "的投入"
          }
          disabled={locked || failed || value <= min}
          onClick={() => apply(min)}
        >
          {supplemental ? "撤回" : "清零"}
        </button>
      </div>
      {invalid && (
        <small role="alert">
          请填 {min} 至 {editableMaximum} 的整数，已保留 {value}{" "}
          {priced ? "级" : "点"}
        </small>
      )}
    </div>
  );
}
