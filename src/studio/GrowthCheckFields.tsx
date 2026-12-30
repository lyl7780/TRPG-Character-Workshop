import type { GrowthCheck } from "../contracts";
import { compareSigns, rise } from "../growthChecks";

type Props = {
  label: string;
  spec: GrowthCheck;
  cost: number;
  change: (edit: (spec: GrowthCheck) => void) => void;
};
export function GrowthCheckFields({ label, spec, cost, change }: Props) {
  const fixed = spec.threshold !== undefined;
  const high = rise(spec);
  const cap = high ? "门槛最高值" : "门槛最低值";
  return (
    <div className="checkFields" role="group" aria-label={label + "的检定规则"}>
      <label>
        检定骰式
        <input
          aria-label={label + "的检定骰式"}
          value={spec.expression}
          maxLength={64}
          placeholder="1d100"
          onChange={(e) => change((c) => (c.expression = e.target.value))}
        />
      </label>
      <label>
        通过条件
        <select
          aria-label={label + "的通过条件"}
          value={spec.compare}
          onChange={(e) =>
            change((c) => {
              c.compare = e.target.value as GrowthCheck["compare"];
              if (high !== rise(c)) delete c.bound;
            })
          }
        >
          <option value="gt">大于 &gt;</option>
          <option value="gte">大于等于 ≥</option>
          <option value="lt">小于 &lt;</option>
          <option value="lte">小于等于 ≤</option>
        </select>
      </label>
      <label>
        对照门槛
        <select
          aria-label={label + "的对照门槛"}
          value={fixed ? "constant" : "current"}
          onChange={(e) =>
            change((c) => {
              if (e.target.value === "current") delete c.threshold;
              else {
                c.threshold = 50;
                delete c.bound;
              }
            })
          }
        >
          <option value="current">成长前数值</option>
          <option value="constant">固定数值</option>
        </select>
      </label>
      {fixed ? (
        <label>
          固定门槛
          <input
            aria-label={label + "的固定门槛"}
            type="number"
            value={spec.threshold}
            onChange={(e) =>
              change((c) => (c.threshold = Number(e.target.value)))
            }
          />
        </label>
      ) : (
        <label>
          {cap}
          <input
            aria-label={label + "的" + cap}
            type="number"
            placeholder="不限"
            value={spec.bound ?? ""}
            onChange={(e) =>
              change((c) => {
                if (e.target.value === "") delete c.bound;
                else c.bound = Number(e.target.value);
              })
            }
          />
        </label>
      )}
      <label>
        通过后提升
        <input
          aria-label={label + "的通过后提升"}
          value={spec.gain}
          maxLength={64}
          placeholder="整数或骰式"
          onChange={(e) =>
            change((c) => {
              const text = e.target.value.trim();
              c.gain = /^\d{1,5}$/.test(text) ? Number(text) : e.target.value;
            })
          }
        />
      </label>
      <small>
        当 {spec.expression || "检定结果"} {compareSigns[spec.compare]}{" "}
        {fixed ? spec.threshold : "成长前数值"}
        {!fixed && spec.bound !== undefined
          ? "（" + (high ? "最高" : "最低") + spec.bound + "）"
          : ""}{" "}
        时提升 {spec.gain || "指定"} 点。每轮限一次，
        {cost ? "未通过也收取 " + cost + " 点。" : "免费检定。"}
        超过累计上限的部分舍去。
      </small>
    </div>
  );
}
