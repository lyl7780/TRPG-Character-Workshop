import { CirclePause, Undo2 } from "lucide-react";
import type { Workspace } from "./storage";
import type { Action } from "./engine";
import { numericLabel } from "./data";
import { conditionText, rankUnit } from "./limits";
import type { Pool, PoolRule } from "./mechanics";
import { account } from "./settlement";
import { costTo } from "./pricing";
import { activePools, pausedSpending } from "./sourceReport";
import { PurchaseHistory } from "./PriceDetails";

// The raw ledger stays intact until the player commits one explicit release.
// Never infer the refund from the current (possibly lower) funding amount.
export function PausedAllocation({
  ws,
  reason,
  pool,
  disabled,
  send,
}: {
  ws: Workspace;
  reason?: PoolRule;
  pool: Pool;
  disabled: boolean;
  send: (action: Action) => void;
}) {
  const { mod: m, draft: d } = ws;
  const { ledger, items, total, charges } = pausedSpending(m, d, pool);
  const pools = activePools(m, d);
  const summary =
    "退回「" +
    pool.label +
    "」的 " +
    items.length +
    " 项投入，共 " +
    total +
    " 点" +
    (charges.length ? "，同时释放" + charges.join("、") : "");
  const release = () => {
    if (
      window.confirm(
        "确定" +
          summary +
          "？\n其他点数池的独立投入会保留。改回原选项时，需要重新分配本池。",
      )
    )
      send({ action: "allocation.release", payload: { pool: pool.id } });
  };
  return (
    <div
      role="group"
      aria-label={pool.label}
      className={
        "allocation pausedAllocation" + (items.length ? " pending" : "")
      }
    >
      <div className="row">
        <CirclePause size={18} />
        <b>{pool.label}</b>
        <span>已暂停</span>
      </div>
      {reason?.activeWhen && (
        <small>
          {reason.id !== pool.id
            ? "联合扣费需要「" + reason.label + "」。"
            : ""}
          {conditionText(m, reason.activeWhen)}时启用
        </small>
      )}
      {items.length > 0 && (
        <>
          <p>
            以下投入暂不计入角色数值。条件重新满足时自动恢复。若保留当前选择，请在成卡前退回本池投入。
          </p>
          <ul>
            {items.map((row) => {
              const retained = pools.flatMap((other) => {
                const n = account(m.rules, d, other.id)[row.id];
                return n ? [other.label + " " + n + rankUnit(other)] : [];
              });
              return (
                <li key={row.id}>
                  <div>
                    <b>{numericLabel(m, row.id)}</b>
                    <span>
                      暂停 {ledger[row.id]}
                      {rankUnit(pool)}
                      {pool.pricing
                        ? " · 花费 " + costTo(pool, ledger[row.id]) + " 点"
                        : ""}
                    </span>
                  </div>
                  <small>
                    {retained.length > 0
                      ? "保留" + retained.join("、") + " · "
                      : ""}
                    当前值 {row.total}
                  </small>
                </li>
              );
            })}
          </ul>
          {!!charges.length && (
            <small>联合扣费暂留{charges.join("、")}，退回时一并释放。</small>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={release}
            aria-label={"退回「" + pool.label + "」全部投入"}
          >
            <Undo2 size={16} />
            退回本池 {total} 点
          </button>
        </>
      )}
      <PurchaseHistory m={m} d={d} pool={pool} />
    </div>
  );
}
