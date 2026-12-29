import {
  Check,
  ChevronRight,
  ChevronLeft,
  CornerUpLeft,
  Route,
  X,
} from "lucide-react";
import type { Subflow, Page } from "./contracts";
import type { Workspace } from "./storage";
import { callReview, type Action } from "./engine";
import { callMove, type CurrentCall } from "./subflowState";
import { expandSubflow, stepLabel, subflowById } from "./subflows";
import { inspectBudget, visibleDraft } from "./sourceReport";
import { poolRules } from "./mechanics";
import "./subflow.css";

type Props = {
  ws: Workspace;
  disabled: boolean;
  send: (action: Action) => void;
};

export function CallEntry({
  ws,
  flow,
  disabled,
  send,
}: Props & { flow: Subflow }) {
  const { mod: m, draft: d } = ws;
  const { controls } = expandSubflow(m, flow);
  const { required, later } = callReview(m, d, flow);
  const issues = required.length ? required : later;
  const details = controls.slice(0, 4).map((step) => {
    const name = stepLabel(m, step);
    if (step.type === "pool") {
      const pool = poolRules(m.rules).find((p) => p.id === step.bind)!;
      if (d.snapshot.suspended?.includes(step.bind)) return name + " · 已暂停";
      const report = inspectBudget(m, visibleDraft(m, d), pool);
      return (
        name +
        (report.issue || report.missing.length
          ? " · 待核对"
          : " · 剩余 " + report.remaining)
      );
    }
    const value = String(d.snapshot.values[step.bind] ?? "").trim();
    return value ? name + " · " + value : name;
  });
  return (
    <button
      type="button"
      className="callEntry"
      aria-label={"打开子流程 · " + flow.title}
      data-call={flow.id}
      disabled={disabled}
      onClick={() =>
        send({ action: "subflow.open", payload: { target: flow.id } })
      }
    >
      <span className="callIcon">
        <Route size={19} />
      </span>
      <span className="callText">
        <span>
          <b>{flow.title}</b>
          <small>{flow.steps.length} 步</small>
        </span>
        <span className="callDetail">
          {details.join("　/　")}
          {controls.length > 4 ? " 等" : ""}
        </span>
        {issues.length > 0 && (
          <span className="callMissing">
            {!required.length && "成卡前需处理 · "}
            {issues[0].message}
            {issues.length > 1 && " 等 " + issues.length + " 项"}
          </span>
        )}
      </span>
      <ChevronRight size={18} />
    </button>
  );
}
type ActiveProps = Props & { call: CurrentCall; page: Page };
function trail({ ws, page }: ActiveProps) {
  const path = ws.draft
    .subflow!.frames.slice(0, -1)
    .map((f) => subflowById(ws.mod, f.flow)!.title);
  return [page.title, ...path];
}
export function CallHeader(props: ActiveProps) {
  const { call, ws, send, disabled } = props;
  const { frame, flow } = call;
  const path = trail(props);
  const cancel = () => {
    const text =
      "取消「" +
      flow.title +
      "」并返回「" +
      path.at(-1) +
      "」？本次进入后的填写、选择和点数改动都会撤回。";
    if (window.confirm(text)) send(callMove(call, "cancel"));
  };
  return (
    <div className="callHeader">
      <div className="callTrail">
        <small>
          <CornerUpLeft size={15} />
          {path.join(" / ")}
        </small>
        <button
          type="button"
          onClick={cancel}
          disabled={disabled}
          aria-label={"取消子流程 · " + flow.title}
        >
          <X size={15} />
          取消并返回
        </button>
      </div>
      <div className="callHeading">
        <h2>{flow.title}</h2>
        <small>
          第 {frame.index + 1} / {flow.steps.length} 步
        </small>
      </div>
      {flow.steps.length > 1 && (
        <ol className="callTrack" aria-label="子流程进度">
          {flow.steps.map((s, i) => {
            const title = stepLabel(ws.mod, s);
            const past = !flow.free && i < frame.index;
            const state = i === frame.index ? "step" : undefined;
            const body = (
              <>
                <span>{past ? <Check size={13} /> : i + 1}</span>
                {title}
              </>
            );
            return (
              <li
                key={i}
                aria-current={state}
                className={past ? "past" : undefined}
              >
                {flow.free ? (
                  <button
                    type="button"
                    disabled={!!state || disabled}
                    aria-label={"跳到子流程步骤 · " + title}
                    onClick={() =>
                      send({
                        action: "subflow.jump",
                        payload: { flow: flow.id, from: frame.index, to: i },
                      })
                    }
                  >
                    {body}
                  </button>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
export function CallFooter(props: ActiveProps) {
  const { call, ws, send, disabled } = props;
  const { frame, flow } = call;
  const last = frame.index === flow.steps.length - 1;
  const { required, later } = callReview(
    ws.mod,
    ws.draft,
    last ? flow : call.step,
  );
  const pending = required[0] ?? (last ? later[0] : undefined);
  const earlier = last && pending && pending.index < frame.index;
  const name = earlier ? stepLabel(ws.mod, flow.steps[pending.index]) : "";
  const target = trail(props).at(-1);
  return (
    <>
      {pending && (
        <div className="callReminder">
          <small className="callPending" role="status">
            {earlier && "第 " + (pending.index + 1) + " 步 · " + name + "　"}
            {!required.length && "可稍后处理，成卡前需完成。"}
            {pending.message}
          </small>
          {earlier && flow.free && (
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                send({
                  action: "subflow.jump",
                  payload: {
                    flow: flow.id,
                    from: frame.index,
                    to: pending.index,
                  },
                })
              }
            >
              返回第 {pending.index + 1} 步
            </button>
          )}
        </div>
      )}
      <div className="callActions">
        <small>
          {last
            ? "确认后返回「" + target + "」"
            : flow.free
              ? "点选上方步骤可跳转，最后一步统一确认。"
              : "取消可还原本次填写。"}
        </small>
        <div>
          {frame.index > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => send(callMove(call, "back"))}
            >
              <ChevronLeft size={16} />
              上一步
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={disabled || ((last || !flow.free) && !!required.length)}
            onClick={() => send(callMove(call, last ? "confirm" : "next"))}
          >
            {last ? (
              <>
                <Check size={16} />
                确认并返回
              </>
            ) : (
              <>
                下一步
                <ChevronRight size={16} />
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
