import { Shuffle, ChevronsRight } from "lucide-react";
import type { Mod, GeneratedChoice } from "./contracts";
import type { Action, Draft } from "./engine";
import { currentCall } from "./subflowState";
import { pickedRow } from "./generation";
import { selection, selectedIds, type Selection } from "./data";
import "./generationPanel.css";

function GenerationTrail({ m, item }: { m: Mod; item: GeneratedChoice }) {
  const outcome = pickedRow(item);
  const f = selection(m, item.field);
  const table = (id: string) => m.tables.collections?.find((t) => t.id === id);
  const row = table(f!.table!)?.rows.find((r) => r.id === outcome);
  return (
    <details className="generationTrail">
      <summary>
        {f?.label} ·{" "}
        {row?.name ??
          (item.result === "limit" ? "达到重试上限" : "没有可用结果")}
        <small>{item.steps.length} 步</small>
      </summary>
      <ol>
        {item.steps.map((s, i) => {
          const source = table(s.table);
          const value = source?.rows.find((r) => r.id === s.row);
          const retry = i > 0 && !item.steps[i - 1].row;
          return (
            <li key={i}>
              <span>
                {retry && <em>重试</em>}
                {source?.name} · <b>{value?.name ?? "无候选"}</b>
              </span>
              <small>
                {s.ticket
                  ? "位置 " + s.ticket + " / " + s.total
                  : s.total
                    ? "唯一候选"
                    : "本层为空"}
              </small>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

export function GenerationControls({
  m,
  d,
  field,
  locked,
  send,
}: {
  m: Mod;
  d: Draft;
  field: Selection;
  locked: boolean;
  send: (action: Action) => void;
}) {
  const target = field.id;
  const prior = d.generated?.find((g) => g.field === target);
  const call = currentCall(m, d);
  const filled = !!selectedIds(d, target).length;
  const further = !!call && call.frame.index < call.flow.steps.length - 1;
  const tables = (field.generator!.parents?.length ?? 0) + 1;
  if (filled && !prior)
    return (
      <small className="generationManual">
        已有选择。清空后可按表随机填写。
      </small>
    );
  return (
    <div className="generationControls">
      {!filled && (
        <>
          <div className="row">
            <button
              disabled={locked}
              onClick={() =>
                send({ action: "choice.generate", payload: { target } })
              }
            >
              <Shuffle size={16} />
              {prior ? "重新随机填写" : "随机填写"}
            </button>
            {further && (
              <button
                disabled={locked}
                onClick={() =>
                  send({
                    action: "choice.generate",
                    payload: { target, onward: true },
                  })
                }
              >
                <ChevronsRight size={16} />
                连续填写
              </button>
            )}
          </div>
          <small>
            {tables > 1
              ? "从 " + tables + " 层表格中抽取。"
              : "按当前条件抽取。"}
            {further
              ? "连续填写遇到手填项、已有选择或空表时会停下。"
              : "也可以从下方手选。"}
          </small>
        </>
      )}
      {prior && (
        <>
          <GenerationTrail m={m} item={prior} />
          {prior.result !== "picked" && (
            <small role="status">
              本次未填入内容。请手动选择，或调整前面的条件后再试。
            </small>
          )}
        </>
      )}
    </div>
  );
}

export function GeneratedSummary({
  m,
  d,
  withinCall = false,
}: {
  m: Mod;
  d: Draft;
  withinCall?: boolean;
}) {
  if (!d.generated?.length) return null;
  const call = withinCall ? currentCall(m, d) : undefined;
  const active = d.generated.filter(
    (g) =>
      (!d.snapshot.route || d.snapshot.route.fields.includes(g.field)) &&
      (!withinCall ||
        (call &&
          g.revision > call.frame.opened &&
          call.step.bind !== g.field &&
          call.flow.steps.some(
            (s) => s.type === "choice" && s.bind === g.field,
          ))),
  );
  if (!active.length) return null;
  const manual =
    call &&
    (call.step.type !== "choice" || !selection(m, call.step.bind)?.generator);
  return (
    <div className="generatedSummary">
      <b>{withinCall ? "本段随机填写" : "随机填写记录"}</b>
      {active.map((g) => (
        <GenerationTrail key={g.field} item={g} m={m} />
      ))}
      {manual && <small>请手动完成当前步骤。</small>}
    </div>
  );
}
