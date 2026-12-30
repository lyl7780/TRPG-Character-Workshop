import { ArrowRight, Dice5 } from "lucide-react";
import type { Advancement, GrowthAttempt } from "./contracts";
import type { Action } from "./engine";
import {
  checkThreshold,
  compareSigns,
  type GrowthTarget,
} from "./growthChecks";

type Entry = Advancement["entries"][number];

export function entryOutcome(entry: Entry) {
  if (!("check" in entry)) return "+" + entry.amount;
  if (!entry.check.reward) return "未通过";
  if (entry.declined) return "已放弃提升";
  return entry.amount ? "通过 +" + entry.amount : "通过 · 已达上限";
}

function rollText(expression: string | number, result: GrowthAttempt["test"]) {
  if (typeof expression === "number") return String(result.total);
  return expression + " [" + result.faces.join("、") + "] = " + result.total;
}
export function checkText(
  attempt: GrowthAttempt,
  amount: number,
  declined?: boolean,
) {
  const { rule, before, threshold, test, reward } = attempt;
  const receipt = [
    "检定前 " + before,
    "条件 " + compareSigns[rule.compare] + " " + threshold,
    rollText(rule.expression, test),
  ];
  if (reward) {
    receipt.push("奖励 " + rollText(rule.gain, reward));
    if (!declined && reward.total > amount)
      receipt.push("受上限限制，实际 +" + amount);
  }
  return receipt.join(" · ");
}

type Props = {
  item: GrowthTarget & { label: string };
  before: number;
  after: number;
  prior: number;
  entry?: Entry;
  balance: number;
  locked: boolean;
  send: (a: Action) => void;
};
export function GrowthCheckRow({
  item,
  before,
  after,
  prior,
  entry,
  balance,
  locked,
  send,
}: Props) {
  const rule = item.check!;
  const check = entry && "check" in entry ? entry.check : undefined;
  const declined = !!(entry && "declined" in entry && entry.declined);
  const target = item.record;
  const capped =
    prior >= Math.min(item.limit ?? Infinity, check?.limit ?? Infinity);
  const short = balance < item.cost;
  const amount = entry?.amount ?? 0;
  return (
    <div
      className="growthItem growthCheck"
      role="group"
      aria-label={item.label}
      data-selected={!!check}
    >
      <div>
        <b>{item.label}</b>
        <div className="growthScores">
          <span>{before}</span>
          <ArrowRight size={16} />
          <strong>{after}</strong>
          {check && entry && (
            <em data-muted={!amount}>{entryOutcome(entry)}</em>
          )}
        </div>
        <small>
          {check
            ? checkText(check, amount, declined)
            : rule.expression +
              " " +
              compareSigns[rule.compare] +
              " " +
              checkThreshold(rule, before) +
              " 时提升 " +
              rule.gain +
              " 点"}
        </small>
        <small>
          {item.cost
            ? "每次检定花费 " + item.cost + " 点，未通过也扣点"
            : "免费检定"}{" "}
          · {amount ? "本次后累计" : "已成长"} {prior + amount}
          {item.limit !== undefined ? " / " + item.limit : ""}
        </small>
      </div>
      <div>
        {check ? (
          <>
            {check.reward && !capped && (
              <button
                disabled={locked}
                onClick={() =>
                  send({
                    action: "growth.decline",
                    payload: { target, decline: !declined },
                  })
                }
              >
                {declined ? "恢复提升" : "放弃提升"}
              </button>
            )}
            <small>{item.cost ? "费用已计入" : "已记录"} · 本次不可重掷</small>
          </>
        ) : (
          <>
            <button
              aria-label={"检定 · " + item.label}
              disabled={locked || capped || short}
              onClick={() =>
                send({ action: "growth.check", payload: { target } })
              }
            >
              <Dice5 size={17} />
              检定
            </button>
            {(capped || short) && (
              <small>{capped ? "已达累计上限" : "当前余额不足"}</small>
            )}
          </>
        )}
      </div>
    </div>
  );
}
