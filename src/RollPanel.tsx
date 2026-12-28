import { useState } from "react";
import { Dices, RotateCcw } from "lucide-react";
import {
  effectiveRoll,
  originalDice,
  replayRoll,
  type RollRecord,
  type RollRule,
} from "./mechanics";
import type { Action } from "./engine";
import { describePair } from "./dicePair";
import { PairDisplay } from "./PairDisplay";

export function RollHistory({
  rule,
  records,
}: {
  rule: RollRule;
  records: RollRecord[];
}) {
  if (
    !records.length ||
    (!rule.pair && !rule.rerolls && originalDice.test(rule.expression))
  )
    return null;
  const chosen = effectiveRoll(rule, records);
  return (
    <details className="rollHistory">
      <summary>查看掷骰明细 · {records.length} 次</summary>
      {records.map((v, i) => {
        const groups = replayRoll(rule, v).groups;
        return (
          <div key={i}>
            <span>
              {i ? "重掷 " + i : "首掷"}
              {v === chosen && <b> · 采用</b>}
            </span>
            {rule.pair ? (
              <div className="pairedHistory">{describePair(rule.pair, v)}</div>
            ) : (
              <div>
                {groups.map((g, j) => (
                  <span key={j} className="faceGroup">
                    {g.dice.map((die, k) =>
                      die.kept ? (
                        <b key={k}>{die.face}</b>
                      ) : (
                        <del key={k} title="未计入">
                          {die.face}
                        </del>
                      ),
                    )}
                  </span>
                ))}
              </div>
            )}
            <strong>{v.total}</strong>
          </div>
        );
      })}
    </details>
  );
}

export function RollPanel({
  rule,
  label,
  skill,
  total,
  rerollIssue,
  budgets,
  records,
  locked,
  editing,
  send,
}: {
  rule: RollRule;
  label: string;
  skill?: string;
  total?: string | number;
  rerollIssue: string;
  budgets: {
    id: string;
    label: string;
    value?: number;
    live: boolean;
    invalid: boolean;
  }[];
  records: RollRecord[];
  locked: boolean;
  editing: boolean;
  send: (a: Action) => void;
}) {
  const [confirming, ask] = useState(false);
  const result = effectiveRoll(rule, records);
  const left = (rule.rerolls ?? 0) + 1 - records.length;
  const payload = { target: rule.target };
  const canRetry = !!result && !editing && left > 0;
  return (
    <div className="roll rollPanel" role="group" aria-label={label}>
      <div className="row">
        <Dices />
        <strong>{label}</strong>
        <small>{rule.expression}</small>
        <span className="space" />
        {result ? (
          <strong aria-live="polite">
            {!rule.pair &&
              originalDice.test(rule.expression) &&
              result.faces.join(" + ") + " = "}
            {result.total}
          </strong>
        ) : (
          <button
            disabled={locked}
            onClick={() => send({ action: "roll", payload })}
          >
            掷骰
          </button>
        )}
        {canRetry && (!confirming || rerollIssue) && (
          <button disabled={locked || !!rerollIssue} onClick={() => ask(true)}>
            <RotateCcw />
            重掷
          </button>
        )}
      </div>
      {rule.pair && <PairDisplay pair={rule.pair} record={result} />}
      <small className="rollNote">
        {skill && (
          <span>
            结果计入「{skill}」
            {result && total !== undefined && (
              <>
                {" "}
                · 当前合计 <b>{total}</b>
              </>
            )}{" "}
            ·{" "}
          </span>
        )}
        {rule.rerolls
          ? editing && result
            ? "正式角色已锁定"
            : (rule.pair
                ? rule.keep === "highest"
                  ? "保留最高总和，同分保留较早的一组"
                  : "两枚一起重掷，使用最新一组"
                : rule.keep === "highest"
                  ? "保留最高结果"
                  : "使用最新结果") +
              " · " +
              (left > 0
                ? "可重掷 " + Math.min(left, rule.rerolls) + " 次"
                : "重掷次数已用完")
          : result
            ? "骰点已锁定"
            : "首掷后锁定"}
      </small>
      {budgets.map((pool) => (
        <small className="budgetTrace" key={pool.id}>
          {result
            ? pool.value === undefined
              ? pool.label +
                (pool.invalid ? "预算 · 超出允许范围" : "预算 · 还需其他骰点")
              : pool.label + "预算 · " + pool.value + " 点"
            : "用于计算「" + pool.label + "」预算"}
          {pool.live && " · 含数值项最终值"}
        </small>
      ))}
      {canRetry && !rerollIssue && budgets.some((p) => p.live) && (
        <small className="rollNote">
          重掷会重新计算预算。若新预算不足，原投入会保留，完成前请退回超出的点数。
        </small>
      )}
      {canRetry && rerollIssue && (
        <small className="refundNotice">{rerollIssue}</small>
      )}
      {canRetry && confirming && !rerollIssue && (
        <div
          className="rerollPrompt"
          role="group"
          aria-label={"确认重掷" + label}
        >
          <span>
            {rule.pair
              ? rule.keep === "highest"
                ? "消耗 1 次，同时重掷两枚。仅总和更高时整组替换。"
                : "消耗 1 次，同时重掷两枚并替换整组结果。"
              : rule.keep === "highest"
                ? "消耗 1 次，保留较高结果。"
                : "消耗 1 次，新结果将替代当前值。"}
          </span>
          <button disabled={locked} onClick={() => ask(false)}>
            取消
          </button>
          <button
            className="primary"
            disabled={locked}
            onClick={() => {
              ask(false);
              send({ action: "reroll", payload });
            }}
          >
            确认重掷
          </button>
        </div>
      )}
      <RollHistory rule={rule} records={records} />
    </div>
  );
}
