import { useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { Mod } from "../contracts";
import type { Draft } from "../engine";
import { inspectProbe, proposal, probeGroups } from "./blockChecks";

type Selection = { index: number; row?: string; amount?: string };
export function useBlockEditor(
  mod: Mod,
  draft: Draft,
  enabled: boolean,
  busy: boolean,
) {
  const [selected, pick] = useState<Selection>();
  const groups = useMemo(
    () => (enabled ? probeGroups(mod, draft) : []),
    [enabled, mod, draft],
  );
  const active = selected && groups[selected.index];
  const options = useMemo(() => active?.options, [active]);
  const row = selected?.row ?? options?.[0]?.id;
  const value = selected?.amount ?? "";
  const amount = /^\d+$/.test(value) ? Number(value) : undefined;
  const test = useMemo(() => {
    if (!active) return;
    const probe = proposal(active, row, amount);
    if (probe) return { probe, inspection: inspectProbe(mod, draft, probe) };
  }, [active, row, amount, mod, draft]);
  const valid = test?.inspection.state === "blocked";
  const reset = () => pick(undefined);
  const editor = groups.length > 0 && (
    <div className="blockEditor">
      <button
        type="button"
        aria-expanded={!!active}
        disabled={busy}
        onClick={() => (active ? reset() : pick({ index: 0 }))}
      >
        <ShieldCheck aria-hidden /> {active ? "取消拦截检查" : "添加拦截检查"}
      </button>
      {active && selected && (
        <section aria-label="拦截检查">
          <small>
            复测会在路线末尾尝试此操作，核对拦截原因。检查不会扣点、消耗随机序列或改变试跑进度。
          </small>
          <div className="blockInputs">
            <label>
              要拦截的操作
              <select
                disabled={busy}
                value={selected.index}
                onChange={(e) => pick({ index: Number(e.target.value) })}
              >
                {groups.map((g, i) => (
                  <option key={i} value={i}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            {options && (
              <label>
                目标记录
                <select
                  disabled={busy || !options.length}
                  value={row ?? ""}
                  onChange={(e) => pick({ ...selected, row: e.target.value })}
                >
                  {!options.length && (
                    <option value="">没有可尝试的记录</option>
                  )}
                  {options.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {active.kind === "rank" && (
              <label>
                尝试投入至
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0 至 10000"
                  maxLength={5}
                  disabled={busy}
                  value={value}
                  onChange={(e) =>
                    pick({ ...selected, amount: e.target.value })
                  }
                />
              </label>
            )}
          </div>
          <p aria-live="polite" data-ok={valid}>
            {valid ? "预期拦截 · " : ""}
            {test?.inspection.message ??
              (options && !options.length
                ? "请选择其他操作。"
                : "填入调整后的总投入，范围为 0 至 10000。")}
          </p>
        </section>
      )}
    </div>
  );
  return {
    editor,
    checking: !!active,
    probe: valid ? test?.probe : undefined,
    reset,
  };
}
