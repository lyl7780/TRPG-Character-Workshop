import { checkExamples } from "./checks";
import type { CampaignConfig, CampaignSession } from "../../src/contracts";
import { localCampaign, appendSession, sessionLink } from "../../src/campaign";
import { beginGrowth } from "../../src/growth";
import { verifyCharacter } from "../../src/backup";

export async function campaignExamples() {
  const source = await checkExamples();
  const { role, mod, step, run } = source;
  const initial: CampaignConfig = {
    kind: "campaign",
    specVersion: "0.1.0",
    id: "tcw.trial.star.road",
    revision: 1,
    name: "返照山道",
    rule: mod.manifest.name,
    lock: mod.lock,
    brief: "登上旧观星台，沿途为迷路的旅人留下灯火。每场结束后核对灯油和补给。",
    onlySessions: true,
    admission: { record: "insight", minimum: 9, maximum: 12 },
    resources: [
      { id: "oil", label: "灯油", initial: 6, cap: 8 },
      { id: "supply", label: "补给", initial: 10, cap: 20 },
    ],
    sessions: [],
  };
  const arrival: CampaignSession = {
    id: "courtyard",
    title: "旧塔点灯",
    date: "2026-12-28",
    summary: "在山腰找到一座废弃的灯塔。修好灯罩后，远处的渡口亮起了回信。",
    allowance: 1,
    changes: [
      { resource: "oil", delta: -2 },
      { resource: "supply", delta: -1 },
    ],
  };
  const watch: CampaignSession = {
    id: "beacon",
    title: "石桥守夜",
    date: "2026-12-29",
    summary: "桥边商队分来灯油，夜里两队轮班守桥。",
    allowance: 2,
    changes: [
      { resource: "oil", delta: 3 },
      { resource: "supply", delta: -4 },
    ],
  };
  const first = appendSession(localCampaign(initial), arrival, mod);
  const second = appendSession(first, watch, mod);
  const base = beginGrowth(
    mod,
    role,
    undefined,
    sessionLink(first.config, arrival),
  );
  const pending = step(base, run("insight"), [76, 6]);
  const complete = step(pending, { action: "growth.commit", payload: {} });
  verifyCharacter(mod, pending, false);
  verifyCharacter(mod, complete, true);
  return {
    ...source,
    initial,
    first,
    second,
    arrival,
    watch,
    entry: base,
    invited: pending,
    member: complete,
  };
}
