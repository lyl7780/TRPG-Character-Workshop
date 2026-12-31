import { useState } from "react";
import { Undo2 } from "lucide-react";
import type { GroupStyle } from "../contracts";
import { tones, type StyleKey } from "../cardStyles";
import { styleKeysLabel, swatches } from "./styleDesign";

const choices = {
  density: { compact: "紧凑", normal: "标准", relaxed: "宽松" },
  border: { line: "细框", stripe: "左侧色带", plain: "无框" },
  alignment: { auto: "跟随组件", left: "靠左", center: "居中", right: "靠右" },
  font: { sans: "无衬线", serif: "衬线" },
} as const;
export function propertyValue(k: StyleKey, value: GroupStyle[StyleKey]) {
  if (k === "scale") return value + "%";
  if (k === "radius") return value + " px";
  if (k === "accent" || k === "background") return value;
  return (
    Object.entries(choices[k]).find(([code]) => code === value)?.[1] ?? value
  );
}
function Scalar({
  title,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  title: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  const [draft, input] = useState<string>();
  return (
    <div className="csScalar">
      <input
        type="range"
        aria-label={title + "滑杆"}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <input
        type="number"
        aria-label={title}
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(e) => input(e.target.value)}
        onBlur={() => {
          if (draft?.trim() && Number.isFinite(Number(draft)))
            onChange(Math.max(min, Math.min(max, Math.round(Number(draft)))));
          input(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            input(undefined);
          }
        }}
      />
      <span>{unit}</span>
    </div>
  );
}
function Color({
  title,
  value,
  onChange,
}: {
  title: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [draft, input] = useState<string>();
  const valid = draft === undefined || /^#[\da-f]{6}$/i.test(draft);
  return (
    <div className="csColor">
      <input
        type="color"
        value={value}
        aria-label={title + "取色"}
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="text"
        maxLength={7}
        aria-invalid={!valid}
        spellCheck={false}
        aria-label={title}
        value={draft ?? value}
        onChange={(e) => input(e.target.value)}
        onBlur={() => {
          if (draft && valid) onChange(draft.toLowerCase());
          input(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            input(undefined);
          }
        }}
      />
      {!valid && <small>输入 # 和六位颜色值，无效时还原。</small>}
    </div>
  );
}

export function StyleFields({
  current,
  own,
  update,
  reset,
}: {
  current: GroupStyle;
  own?: Partial<GroupStyle>;
  update: (values: Partial<GroupStyle>) => void;
  reset?: (key: StyleKey) => void;
}) {
  const colors = tones(current.background, current.accent);
  function control(k: StyleKey) {
    const label = styleKeysLabel[k];
    const value = current[k];
    const paint = (v: string | number) => {
      if (v !== value) update({ [k]: v });
    };
    return (
      <div className="csProperty" key={k}>
        <span>{label}</span>
        {k === "background" || k === "accent" ? (
          <Color title={label} value={current[k]} onChange={paint} />
        ) : k === "scale" || k === "radius" ? (
          <Scalar
            title={label}
            value={current[k]}
            min={k === "scale" ? 85 : 0}
            max={k === "scale" ? 160 : 32}
            unit={k === "scale" ? "%" : "px"}
            onChange={paint}
          />
        ) : (
          <select
            value={value}
            aria-label={label}
            onChange={(e) => paint(e.target.value)}
          >
            {Object.entries(choices[k]).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        )}
        {reset && (
          <button
            aria-label={"重置" + label}
            title={own && k in own ? "撤销单独设置的" + label : "跟随基础样式"}
            disabled={!own || !(k in own)}
            onClick={() => reset(k)}
          >
            <Undo2 />
          </button>
        )}
      </div>
    );
  }
  return (
    <>
      <div className="csPalettes" role="group" aria-label="快捷配色">
        {swatches.map(([name, background, accent]) => (
          <button
            key={name}
            title={name}
            aria-label={"使用配色" + name}
            aria-pressed={
              current.background === background && current.accent === accent
            }
            onClick={() => update({ background, accent })}
          >
            <span style={{ background, color: accent }}>Aa</span>
            <small>{name}</small>
          </button>
        ))}
      </div>
      <div className="csValues">
        {control("background")}
        {control("accent")}
        {colors.adjusted && (
          <small className="csTip" role="status">
            两色接近，显示时将强调色调为 {colors.accent}{" "}
            以便阅读。保存时仍保留原色。
          </small>
        )}
        {control("scale")}
        {control("font")}
        {control("alignment")}
        {control("density")}
        {control("border")}
        {control("radius")}
      </div>
    </>
  );
}
