import { useState } from "react";
import { TrendingUp } from "lucide-react";
import { type Workspace } from "./storage";
import {
  claimed,
  rangeLabel,
  reservedSessionIssue,
  type SessionChoice,
} from "./campaign";
import { numericLabel } from "./data";
import { CampaignModal } from "./CampaignForms";
import "./campaign.css";

export function MemberHint({ ws }: { ws: Workspace }) {
  const c = ws.campaign;
  if (!c) return null;
  const requirement = c.admission;
  return (
    <div className="campHint">
      <strong>战役 · {c.name}</strong>
      {c.archived && <span>已归档</span>}
      {ws.version === 0 && requirement ? (
        <span>
          成卡时 {numericLabel(ws.mod, requirement.record)} 须
          {rangeLabel(requirement)}
        </span>
      ) : (
        c.onlySessions && <span>按场次成长</span>
      )}
    </div>
  );
}

export function ChooseCampaignGrowth({
  ws,
  grow,
  disabled,
}: {
  ws: Workspace;
  grow: (choice?: SessionChoice) => void;
  disabled: boolean;
}) {
  const c = ws.campaign!;
  const [picking, pick] = useState(false);
  const [selection, select] = useState<string>();
  const round = (ws.draft.advances?.length ?? 0) + 1;
  const locked = ws.reserved?.find(
    (r) => r.round === round && r.campaign,
  )?.campaign;
  const available = c.archived
    ? []
    : c.sessions.filter(
        (s) =>
          !claimed(ws.draft, c.id, s.sessionId) &&
          !reservedSessionIssue(ws.draft, ws.reserved, s),
      );
  const current = selection ?? available[0]?.sessionId ?? "";
  const independent = !c.onlySessions && !locked;
  const canGrow = !!current || independent;
  return (
    <>
      <button disabled={disabled} onClick={() => pick(true)}>
        <TrendingUp />
        角色成长
      </button>
      {picking && (
        <CampaignModal
          title="选择成长场次"
          close={() => pick(false)}
          busy={disabled}
        >
          <div className="campGrowthPick">
            <b>{c.name}</b>
            {locked && (
              <small>
                本轮已投「{locked.title}」的成长检定，沿用当时的场次和额度。
              </small>
            )}
            {canGrow ? (
              <label>
                成长来源
                <select
                  value={current}
                  onChange={(e) => select(e.target.value)}
                >
                  {available.map((s) => (
                    <option key={s.sessionId} value={s.sessionId}>
                      {s.date} · {s.title} · {s.allowance}{" "}
                      {ws.mod.rules.growth!.label}
                    </option>
                  ))}
                  {independent && (
                    <option value="">
                      独立成长 · {ws.mod.rules.growth!.budget}{" "}
                      {ws.mod.rules.growth!.label}
                    </option>
                  )}
                </select>
              </label>
            ) : (
              <p>
                {c.archived
                  ? "此战役已归档。请恢复战役后再按场次成长。"
                  : "没有可用的成长场次。可在「战役」登记场次或导入新的战役配置。"}
              </p>
            )}
            <small>
              本角色已使用的场次不会重复列出。取消后的已投结果仍按成长轮次保留。
            </small>
            <div className="campEnd">
              <button onClick={() => pick(false)}>取消</button>
              <button
                className="primary"
                disabled={disabled || !canGrow}
                onClick={() => {
                  pick(false);
                  grow(
                    current
                      ? {
                          id: c.id,
                          localId: c.localId,
                          sessionId: current,
                          revision: c.rev,
                        }
                      : undefined,
                  );
                }}
              >
                开始成长
              </button>
            </div>
          </div>
        </CampaignModal>
      )}
    </>
  );
}
