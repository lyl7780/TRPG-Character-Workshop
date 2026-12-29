import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronRight, Layers3, Wallet, X } from "lucide-react";
import type { Definition } from "./contracts";
import type { Draft } from "./engine";
import { legacyOption, numericLabel } from "./data";
import {
  eligible,
  account,
  sourceName,
  rollRules,
  type Pool,
} from "./mechanics";
import { activeChoices } from "./choiceGroups";
import { boundsText, poolBounds, conditionText } from "./limits";
import { incoming, paidFrom, hasLimits } from "./settlement";
import { PurchaseHistory } from "./PriceDetails";
import {
  activePools,
  inspectBudget,
  formulaRoll,
  visibleDraft,
  limitText,
} from "./sourceReport";
import "./valueSources.css";

export type SourceData = { def: Definition; draft: Draft };
type Target = { kind: "record" | "pool"; id: string };
type Jump = (record: string) => void;
type Skill = Draft["snapshot"]["skills"][number];

function RollRead({ def, draft, id }: SourceData & { id: string }) {
  const read = formulaRoll(def, draft, id);
  return read ? (
    <small className="traceHint">
      采用「{read.label}」{read.total ?? "未掷，按 0 计算"}
    </small>
  ) : null;
}

export function ValueBreakdown({
  def: m,
  draft: d,
  skill,
  pools,
  jump,
}: SourceData & { skill: Skill; pools: Pool[]; jump: Jump }) {
  const stats = rollRules(m.rules);
  const paused = new Set(d.snapshot.suspended);
  const spent = (p: Pool) => paidFrom(m.rules, d, p, skill.id, paused);
  return (
    <>
      <h2 tabIndex={-1}>
        <Layers3 size={19} />
        {numericLabel(m, skill.id)}的数值来源
      </h2>
      <dl>
        <div>
          <dt>基础值</dt>
          <dd>{skill.base}</dd>
        </div>
        {skill.growth !== undefined && (
          <div>
            <dt>累计成长</dt>
            <dd>+{skill.growth}</dd>
          </div>
        )}
        {skill.sources.map((source, i) => (
          <div key={i}>
            <dt>
              {sourceName(m, source.source, source.field, source.target)} ·{" "}
              {source.field || legacyOption(m, source.source)
                ? "选项修正"
                : stats.some(
                      (r) => (r.skill || r.pair) && r.id === source.source,
                    )
                  ? "骰点"
                  : "条件加值"}
              {!source.field && !legacyOption(m, source.source) && (
                <RollRead def={m} draft={d} id={source.source} />
              )}
              {source.read && (
                <button
                  className="sourceJump"
                  onClick={() => jump(source.read!.record)}
                  aria-label={
                    "查看" + numericLabel(m, source.read.record) + "的数值来源"
                  }
                >
                  <span>
                    {numericLabel(m, source.read.record)} · {source.read.value}
                  </span>
                  <ChevronRight size={15} />
                </button>
              )}
            </dt>
            <dd>
              {source.add > 0 ? "+" : ""}
              {source.add}
            </dd>
          </div>
        ))}
        {pools
          .filter((pool) => eligible(m, pool, skill.id) || spent(pool) > 0)
          .map((pool) => (
            <div key={pool.id}>
              <dt>
                {pool.label}
                {pool.pricing ||
                pool.jointCosts ||
                incoming(m.rules, pool.id).length
                  ? " · 花费 " + spent(pool) + " 点"
                  : "投入"}
                {eligible(m, pool, skill.id) && hasLimits(pool) && (
                  <small className="traceHint">
                    {boundsText(
                      m,
                      pool,
                      poolBounds(m, pool, activeChoices(m, d))(skill.id),
                    )}
                  </small>
                )}
                {eligible(m, pool, skill.id) &&
                  !hasLimits(pool) &&
                  pool.targets?.some(
                    (t) => t.skill === skill.id && t.max !== undefined,
                  ) && (
                    <small className="traceHint">
                      {limitText(pool, skill.id, 0)}
                    </small>
                  )}
              </dt>
              <dd>
                {eligible(m, pool, skill.id)
                  ? "+" + (account(m.rules, d, pool.id)[skill.id] ?? 0)
                  : "联合扣费"}
              </dd>
            </div>
          ))}
        <div>
          <dt>最终值</dt>
          <dd>{skill.total}</dd>
        </div>
      </dl>
      <small>{skill.id}</small>
      {pools.map((pool) => (
        <PurchaseHistory
          key={pool.id + ":" + skill.id}
          m={m}
          d={d}
          pool={pool}
          target={skill.id}
        />
      ))}
    </>
  );
}

function BudgetBreakdown({
  def,
  draft,
  pool,
  jump,
}: SourceData & { pool: Pool; jump: Jump }) {
  const { inputs, records, budget, paid, held, remaining, issue, missing } =
    inspectBudget(def, draft, pool);
  const unavailable = missing.length ? "待掷骰" : "预算异常";
  return (
    <>
      <h2 tabIndex={-1}>
        <Wallet size={19} />
        {pool.label}的预算来源
      </h2>
      <dl>
        <div>
          <dt>固定点数</dt>
          <dd>{pool.budget}</dd>
        </div>
        {inputs.map(({ target, label, total, multiplier }) => (
          <div key={target}>
            <dt>
              {label}
              <small className="traceHint">采用的骰点 × {multiplier}</small>
            </dt>
            <dd>
              {total === undefined
                ? "待掷骰"
                : total + " × " + multiplier + " ＝ " + total * multiplier}
            </dd>
          </div>
        ))}
        {records.map(({ record, label, total, multiplier }) => (
          <div key={"final-" + record}>
            <dt>
              <button
                type="button"
                className="sourceJump"
                aria-label={"查看" + label + "的数值来源"}
                onClick={() => jump(record)}
              >
                <span>{label}</span>
                <ChevronRight size={15} />
              </button>
              <small className="traceHint">最终值 × {multiplier}</small>
            </dt>
            <dd>
              {total === undefined || missing.length
                ? unavailable
                : total + " × " + multiplier + " ＝ " + total * multiplier}
            </dd>
          </div>
        ))}
        <div>
          <dt>可用预算</dt>
          <dd>{budget ?? unavailable}</dd>
        </div>
        <div>
          <dt>已花费</dt>
          <dd>{paid}</dd>
        </div>
        {held > 0 && (
          <div>
            <dt>暂停投入暂留</dt>
            <dd>{held}</dd>
          </div>
        )}
        <div>
          <dt>剩余点数</dt>
          <dd>{remaining ?? unavailable}</dd>
        </div>
      </dl>
      {pool.activeWhen && (
        <small className="traceHint">
          启用条件 · {conditionText(def, pool.activeWhen)}
        </small>
      )}
      {issue && <small className="refundNotice">{issue}</small>}
      {records.length > 0 && (
        <div className="budgetNote">
          <small>
            按数值项最终值计入预算。基础值、骰点、投入和加值发生变化时同步重算。
          </small>
        </div>
      )}
      {inputs.length > 0 && (
        <div className="budgetNote">
          <small>
            {records.length ? "骰点部分" : "预算"}
            取自已采用的骰点。数值项的基础值、投入和加值不计入骰点预算。
          </small>
          {inputs.map(
            ({ target, label, total, comparison: c }) =>
              c && (
                <button
                  key={target}
                  className="sourceJump"
                  onClick={() => jump(c.record)}
                  aria-label={"查看" + c.label + "的数值来源"}
                >
                  <span>
                    {label} {total} → {c.label}最终值 {c.value}
                  </span>
                  <ChevronRight size={15} />
                </button>
              ),
          )}
        </div>
      )}
      <PurchaseHistory m={def} d={draft} pool={pool} />
    </>
  );
}

// Keep the card reader, search and scroll position mounted under the detail
// dialog. Navigation follows actual source reads, never reevaluates formulas.
function SourceDialog({
  def,
  draft,
  first,
  close,
}: SourceData & { first: Target; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<Target[]>([first]);
  const here = steps.at(-1)!;
  const d = visibleDraft(def, draft);
  const pools = activePools(def, d);
  const skill =
    here.kind === "record" && d.snapshot.skills.find((s) => s.id === here.id);
  const pool = here.kind === "pool" && pools.find((p) => p.id === here.id);
  const jump: Jump = (id) =>
    setSteps((prev) => [...prev, { kind: "record", id }]);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  useLayoutEffect(() => {
    const section = body.current;
    if (!section) return;
    section.scrollTop = 0;
    section.querySelector("h2")?.focus({ preventScroll: true });
  }, [here]);
  return (
    <dialog
      className="sourceDialog"
      ref={dialog}
      aria-label={pool ? "点数池预算明细" : "数值来源明细"}
      onClose={(event) => {
        // React portals still bubble close events to the card reader.
        event.stopPropagation();
        close();
      }}
    >
      <div className="sourceHeader">
        {steps.length > 1 ? (
          <button
            type="button"
            onClick={() => setSteps((state) => state.slice(0, -1))}
          >
            <ArrowLeft size={16} />
            返回上一级
          </button>
        ) : (
          <b>{pool ? "点数池" : "数值"}明细</b>
        )}
        <button
          type="button"
          aria-label="关闭明细"
          onClick={() => dialog.current?.close()}
        >
          <X size={18} />
        </button>
      </div>
      <div className="breakdown" ref={body} key={here.kind + ":" + here.id}>
        {skill ? (
          <ValueBreakdown
            def={def}
            draft={d}
            pools={pools}
            skill={skill}
            jump={jump}
          />
        ) : pool ? (
          <BudgetBreakdown def={def} draft={d} pool={pool} jump={jump} />
        ) : (
          <p>这项内容不在当前路线中。</p>
        )}
      </div>
    </dialog>
  );
}

export function useSourceDialog(data?: SourceData) {
  const [target, show] = useState<Target>();
  return {
    open: data ? show : undefined,
    dialog:
      target && data
        ? createPortal(
            <SourceDialog
              {...data}
              first={target}
              close={() => show(undefined)}
            />,
            document.body,
          )
        : null,
  };
}
