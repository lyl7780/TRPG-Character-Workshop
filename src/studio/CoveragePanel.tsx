import { useMemo, useState } from "react";
import {
  ChartNoAxesCombined,
  ChevronRight,
  CornerDownRight,
  LocateFixed,
  Search,
  TriangleAlert,
} from "lucide-react";
import type { Mod } from "../contracts";
import { canvasReview, caseCoverage, type CanvasReview } from "./caseCoverage";
import { classify, type TrialCase, type Verdict } from "./trialCases";
import { kind, ports, title } from "./project";
import "./caseCoverage.css";

const tabs = { missing: "待补测", decisions: "分支与校验", all: "全部节点" };
function Meter({
  label,
  data,
}: {
  label: string;
  data: { hit: number; total: number };
}) {
  return (
    <div className="coverageMeter">
      <div>
        <span>{label}</span>
        <b>{data.total ? data.hit + " / " + data.total : "无此类出口"}</b>
      </div>
      <div className="coverageTrack" aria-hidden="true">
        <i
          style={{
            width: (data.total ? (100 * data.hit) / data.total : 0) + "%",
          }}
        />
      </div>
    </div>
  );
}

type Props = {
  mod: Mod;
  items: TrialCase[];
  results: Map<string, Verdict>;
  busy: boolean;
  locate: (id: string, review: CanvasReview) => void;
  open: (id: string) => void;
};
export function CoveragePanel({
  mod,
  items,
  results,
  busy,
  locate,
  open,
}: Props) {
  const [tab, filter] = useState<keyof typeof tabs>("missing");
  const [query, search] = useState("");
  const [detail, expand] = useState("");
  const report = useMemo(
    () => caseCoverage(mod, items, results),
    [mod, items, results],
  );
  const nodes = new Map(mod.flows.nodes.map((n) => [n.id, n]));
  const name = (id: string) => title(mod, nodes.get(id)!);
  const match = query.trim().normalize("NFKC").toLowerCase();
  const rows = report.byNode.filter((n) => {
    if (tab === "decisions" && n.type !== "branch" && n.type !== "validate")
      return false;
    if (
      tab === "missing" &&
      n.cases.length &&
      n.exits.every((e) => e.cases.length)
    )
      return false;
    return [name(n.id), n.id, kind[n.type]].some((s) =>
      s.normalize("NFKC").toLowerCase().includes(match),
    );
  });
  function toggle(id: string) {
    expand(id === detail ? "" : id);
  }
  function showCases(indices: number[]) {
    return (
      <div className="coveredBy" aria-label="经过的案例">
        {indices.map((index) => {
          const item = items[index - 1];
          const status = classify(results.get(item.id)!);
          return (
            <button key={index} onClick={() => open(item.id)}>
              <span>{item.name}</span>
              <b data-state={status}>{status}</b>
              <ChevronRight />
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <section className="caseCoverage" aria-label="流程覆盖明细">
      <div className="coverageOverview">
        <div className="coverageCaption">
          <ChartNoAxesCombined />
          已复测 {report.tested} / {items.length} 条
          {!!report.interrupted && <span>含 {report.interrupted} 条中断</span>}
        </div>
        <div className="coverageMeters">
          <Meter label="到达节点" data={report.nodes} />
          <Meter label="走过出口" data={report.exits} />
          <Meter label="分支与校验出口" data={report.decisions} />
        </div>
        <p>
          {report.tested
            ? "每条案例只计一次。中断只计成功的步骤。经过节点不代表数值或页面已核对。"
            : "请先点「全部复测」。这里统计本轮实际经过的节点和出口，不计入未重放的案例。"}
        </p>
      </div>
      {report.tested > 0 && (
        <>
          <div className="coverageFilter">
            {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
              <button
                key={key}
                aria-pressed={key === tab}
                onClick={() => {
                  filter(key);
                  expand("");
                }}
              >
                {tabs[key]}
              </button>
            ))}
            <label>
              <Search />
              <input
                type="search"
                aria-label="筛选覆盖节点"
                placeholder="节点名或编号"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
          </div>
          <div className="coverageRows">
            {rows.length === 0 && (
              <p>
                {match
                  ? "没有匹配的节点。"
                  : tab === "missing"
                    ? "当前流程的全部节点和已配置出口都已走过。"
                    : "当前流程没有条件分支或完成校验节点。"}
              </p>
            )}
            {rows.map((n) => {
              const nodeKey = n.id + ":visited";
              const selected = n.exits.find(
                (exit) => n.id + ":" + exit.port === detail,
              );
              const titleText = name(n.id);
              return (
                <div
                  key={n.id}
                  className="coverageRow"
                  data-coverage-node={n.id}
                >
                  <div className="coverageTitle">
                    <div>
                      <b>{titleText}</b>
                      <small>
                        {kind[n.type]} · {n.id}
                      </small>
                    </div>
                    {n.cases.length ? (
                      <button
                        aria-expanded={detail === nodeKey}
                        onClick={() => toggle(nodeKey)}
                      >
                        到达 {n.cases.length} 条
                      </button>
                    ) : (
                      <span>
                        <TriangleAlert />
                        未到达
                      </span>
                    )}
                    <button
                      className="coverageJump"
                      disabled={busy}
                      aria-label={"定位覆盖节点 " + titleText + " · " + n.id}
                      title="返回画布查看本次覆盖情况"
                      onClick={() =>
                        locate(n.id, canvasReview(report, items.length))
                      }
                    >
                      <LocateFixed />
                      定位
                    </button>
                  </div>
                  {n.exits.length > 0 && (
                    <div className="coveragePorts">
                      {n.exits.map((exit) => {
                        const key = n.id + ":" + exit.port;
                        return (
                          <button
                            key={key}
                            aria-expanded={detail === key}
                            onClick={() => toggle(key)}
                            data-missed={!exit.cases.length}
                          >
                            <span>{ports[exit.port]}</span>
                            <b>
                              {exit.cases.length
                                ? exit.cases.length + " 条"
                                : "未走过"}
                            </b>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {detail === nodeKey && showCases(n.cases)}
                  {selected && (
                    <>
                      <p className="coverageTarget">
                        <CornerDownRight />
                        配置目标　{name(selected.target)} · {selected.target}
                      </p>
                      {selected.redirected.map((r) => (
                        <p key={r.target} className="coverageReturn">
                          按已走路线返回「{name(r.target)}」 · {r.cases.length}{" "}
                          条
                        </p>
                      ))}
                      {selected.cases.length > 0 && showCases(selected.cases)}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <small>
            点出口查看目标和案例。定位后可从画布返回报告，编辑工程前请先导出报告。
          </small>
        </>
      )}
    </section>
  );
}
