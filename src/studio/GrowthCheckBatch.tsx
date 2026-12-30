import { useState } from "react";
import type { GrowthRules } from "../contracts";
import { checkProblem, compareSigns, sameRule } from "../growthChecks";

type Props = {
  plan: GrowthRules;
  visible: { id: string; label: string }[];
  name: (id: string) => string;
  update: (edit: (rules: GrowthRules) => void) => void;
};

export function GrowthCheckBatch({ plan, visible, name, update }: Props) {
  const [id, pick] = useState("");
  const sources = plan.targets.filter((t) => t.check);
  const source = sources.find((t) => t.record === id) ?? sources[0];
  if (!source || plan.targets.length < 2) return null;
  const check = source.check!;
  const targets = new Map(plan.targets.map((t) => [t.record, t]));
  const affected = visible.filter(({ id }) => {
    const item = targets.get(id);
    return (
      item &&
      item.record !== source.record &&
      (!item.check || item.cost !== source.cost || !sameRule(item.check, check))
    );
  });
  const labels = affected.map((t) => t.label);
  const invalid = checkProblem(check) || source.cost > plan.budget;
  const run = () => {
    if (!affected.length || invalid) return;
    const message =
      "将「" +
      name(source.record) +
      "」的检定条件、奖励和每次费用复制给 " +
      affected.length +
      " 项，保留各自的累计上限。\n" +
      labels.slice(0, 8).join("、") +
      (labels.length > 8 ? " 等" : "") +
      "\n确认套用？";
    if (!window.confirm(message)) return;
    const ids = new Set(affected.map((t) => t.id));
    update((rules) => {
      for (const item of rules.targets)
        if (ids.has(item.record)) {
          item.check = structuredClone(check);
          item.cost = source.cost;
        }
    });
  };
  return (
    <details className="growthBatch">
      <summary>批量套用检定规则</summary>
      <div>
        <label>
          已有检定
          <select
            aria-label="套用哪项检定"
            value={source.record}
            onChange={(e) => pick(e.target.value)}
          >
            {sources.map((s) => (
              <option key={s.record} value={s.record}>
                {name(s.record)}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!!invalid || !affected.length} onClick={run}>
          套用至 {affected.length} 项
        </button>
        <small>
          {invalid
            ? "请先修正此项的检定规则和费用。"
            : check.expression +
              " " +
              compareSigns[check.compare] +
              " " +
              (check.threshold ?? "成长前数值") +
              (check.bound === undefined
                ? ""
                : "（门槛限制 " + check.bound + "）") +
              "，通过后提升 " +
              check.gain +
              "，每次花费 " +
              source.cost +
              " 点。"}
          只改动筛选结果中已勾选且设置不同的项目，包括尚未展开的行。保留各自的累计上限。
        </small>
        {labels.length > 0 && (
          <small>
            将修改 {labels.slice(0, 6).join("、")}
            {labels.length > 6 ? " 等 " + labels.length + " 项" : ""}
          </small>
        )}
      </div>
    </details>
  );
}
