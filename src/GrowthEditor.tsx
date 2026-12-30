import { useEffect, useMemo, useRef, useState } from "react";
import { ReferenceButton } from "./ReferenceButton";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { type Action, previewGrowth, dispatch, type Draft } from "./engine";
import { type Mod } from "./contracts";
import { beginGrowth, growthBill, growthCost, growthTotals } from "./growth";
import { type Workspace } from "./storage";
import { characterName, numericLabel } from "./data";
import { migrationChanges } from "./migrationChanges";
import { account } from "./mechanics";
import { growthPools } from "./growthFunding";
import { CardReader } from "./CardReader";
import { visibleSections } from "./characterSheet";
import { Allocation } from "./Allocation";
import { PointsInput } from "./PointsInput";
import { ExportDialog } from "./ExportDialog";
import { GrowthCheckRow, entryOutcome, checkText } from "./GrowthCheckRow";
import { randomFace } from "./dice";
import "./growth.css";

export function GrowthLog({ mod, draft }: { mod: Mod; draft: Draft }) {
  if (!draft.advances?.length) return null;
  return (
    <details className="growthLog">
      <summary>成长记录 · {draft.advances.length} 次</summary>
      {[...draft.advances].reverse().map((turn) => (
        <div key={turn.revision}>
          <b>{turn.session}</b>
          {turn.campaign && (
            <small>
              {turn.campaign.name} · {turn.campaign.date} ·{" "}
              {turn.campaign.title} · 额度 {turn.campaign.allowance}
            </small>
          )}
          <small>
            {mod.rules.growth!.label} · 花费 {growthCost(turn)}
          </small>
          {turn.entries.map((row) => (
            <span key={row.record}>
              {numericLabel(mod, row.record)} {entryOutcome(row)} · 消耗{" "}
              {row.paid}
              {"check" in row && (
                <small>{checkText(row.check, row.amount, row.declined)}</small>
              )}
            </span>
          ))}
        </div>
      ))}
    </details>
  );
}

type Props = {
  ws: Workspace;
  send: (action: Action) => void;
  disabled: boolean;
  failed?: boolean;
  back: () => void;
  cancel: () => void;
  simulation?: boolean;
};
export function GrowthEditor({
  ws,
  disabled,
  failed = false,
  send,
  back,
  cancel,
  simulation = false,
}: Props) {
  const { mod, draft, version } = ws;
  const rules = mod.rules.growth!,
    pending = draft.growthDraft!;
  const [session, rename] = useState(pending.session);
  const [filter, search] = useState("");
  const [onlySelected, toggle] = useState(false);
  const [count, show] = useState(24);
  const [exporting, pdf] = useState(false);
  const bill = growthBill(mod, draft);
  const budget = pending.campaign?.allowance ?? rules.budget;
  const totals = growthTotals(draft.advances);
  const entries = new Map(bill.entries.map((e) => [e.record, e]));
  const checked = rules.targets.some((t) => t.check);
  const result = useMemo(() => {
    if (
      !Object.keys(draft.growthDraft!.amounts).length &&
      !draft.growthDraft!.checks?.length
    )
      return { issues: [], changes: [] };
    try {
      const next = previewGrowth(mod, draft);
      return {
        ...next,
        changes: migrationChanges(mod, draft, mod, next.draft),
      };
    } catch (e) {
      return {
        issues: [
          e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : "本次提升无法通过成卡校验，请调整分配。",
        ],
        changes: [],
      };
    }
  }, [draft, mod]);
  const preview = "draft" in result ? result.draft : undefined;
  const term = filter.trim().toLowerCase();
  const rows = rules.targets
    .map((target) => ({ ...target, label: numericLabel(mod, target.record) }))
    .filter(
      (t) =>
        (!onlySelected || entries.has(t.record)) &&
        (!term ||
          t.label.toLowerCase().includes(term) ||
          t.record.toLowerCase().includes(term)),
    );
  const sheet = mod.model.sheet;
  const sections = preview && sheet ? visibleSections(mod, sheet, preview) : [];
  const blocked = disabled || failed || !preview || !!result.issues.length;
  const extra = preview ? growthPools(mod, draft, preview) : [];
  const topping = !!pending.topUps;
  const undo = (
    <button
      type="button"
      disabled={disabled || failed}
      onClick={() => send({ action: "growth.reset", payload: {} })}
    >
      撤回全部补分
    </button>
  );
  const values = result.changes.filter(
    (r) => r.group !== "数值" || !r.label.endsWith(" · 累计成长"),
  );
  return (
    <div className="growthPage">
      <div className="growthNav">
        <button type="button" disabled={disabled} onClick={back}>
          <ArrowLeft size={17} />
          {simulation ? "结束试算" : "返回工作区"}
        </button>
        <small>
          {simulation
            ? "试算只在当前窗口显示，不会修改案例或正式角色。"
            : "成长草稿 · 基于正式版 V" + version}
        </small>
        {!simulation && (
          <ReferenceButton source={mod} draft={draft} disabled={disabled} />
        )}
      </div>
      <section className="growthBanner">
        <div>
          <small>
            <TrendingUp size={17} />
            {simulation ? "试算成长" : "角色成长"}
          </small>
          <h1>{characterName(draft.snapshot)}</h1>
          {pending.campaign && (
            <p>
              {pending.campaign.name} · {pending.campaign.date} ·{" "}
              {pending.campaign.title}
            </p>
          )}
          <p>
            {mod.manifest.name} · v{mod.lock.version}
          </p>
        </div>
        {budget ? (
          <div className="growthFunds">
            <div>
              <b>{rules.label}</b>
              <span>
                剩余 <strong>{bill.remaining}</strong> / {budget}
              </span>
            </div>
            <progress
              value={bill.spent}
              max={budget}
              aria-label="本次成长已花费"
            />
            <small>已用 {bill.spent} 点 · 剩余点数不结转</small>
          </div>
        ) : (
          <div className="growthFunds">
            <b>免费检定</b>
            <small>本次已检定 {bill.entries.length} 项</small>
          </div>
        )}
      </section>
      <div className="growthLayout">
        <section>
          <div className="growthTitle">
            <h2>选择提升项目</h2>
            <span>{bill.entries.length} 项已选</span>
          </div>
          {checked && (
            <p className="checkNotice">
              每次成长，每项只能检定一次。
              {simulation
                ? "重置试算后可重新投掷。"
                : "取消成长或恢复旧版都会保留已投结果。"}
              放弃提升不会返还费用。
            </p>
          )}
          {topping && (
            <div className="growthLocked">
              <small>已开始补分。撤回补分后，可重新选择成长项目。</small>
              {undo}
            </div>
          )}
          {rules.targets.length > 6 && (
            <div className="growthSearch">
              <Search size={17} />
              <input
                aria-label="查找成长项目"
                type="search"
                value={filter}
                placeholder="查找数值项或表名"
                onChange={(e) => {
                  search(e.target.value);
                  show(24);
                }}
              />
              <button
                aria-pressed={onlySelected}
                onClick={() => {
                  toggle(!onlySelected);
                  show(24);
                }}
              >
                只看已选
              </button>
            </div>
          )}
          {!rows.length && (
            <p>没有匹配的项目。可清空搜索或取消「只看已选」。</p>
          )}
          {rows.slice(0, count).map((item) => {
            const id = item.record,
              value = pending.amounts[id] ?? 0,
              prior = totals.get(id) ?? 0;
            if (item.check)
              return (
                <GrowthCheckRow
                  key={id}
                  item={item}
                  prior={prior}
                  before={Number(draft.snapshot.values[id])}
                  after={Number(
                    preview?.snapshot.values[id] ?? draft.snapshot.values[id],
                  )}
                  entry={entries.get(id)}
                  balance={bill.remaining}
                  locked={disabled || failed || topping}
                  send={send}
                />
              );
            const max = Math.min(
              value + Math.floor(bill.remaining / item.cost),
              item.limit === undefined ? Infinity : item.limit - prior,
            );
            const before = draft.snapshot.values[id];
            const after = preview?.snapshot.values[id] ?? before;
            return (
              <div
                key={id}
                className="growthItem"
                data-selected={value > 0}
                role="group"
                aria-label={item.label}
              >
                <div>
                  <b>{item.label}</b>
                  <div className="growthScores">
                    <span>{before}</span>
                    <ArrowRight size={16} />
                    <strong>{after}</strong>
                    {!!value && <em>成长 +{value}</em>}
                  </div>
                  <small>
                    每提升 1 点花费 {item.cost} ·{" "}
                    {value ? "本次后累计" : "已成长"} {prior + value}
                    {item.limit !== undefined ? " / " + item.limit : ""}
                  </small>
                </div>
                <div>
                  <PointsInput
                    name={item.label}
                    value={value}
                    max={max}
                    locked={disabled}
                    failed={failed || topping}
                    apply={(amount) =>
                      send({
                        action: "growth.set",
                        payload: { target: id, amount },
                      })
                    }
                  />
                  <small>
                    {item.limit !== undefined && prior + value >= item.limit
                      ? "已达累计上限"
                      : max === value
                        ? "当前余额不足以继续提升"
                        : "还能提升 " + (max - value) + " 点"}
                  </small>
                </div>
              </div>
            );
          })}
          {rows.length > count && (
            <button onClick={() => show(count + 24)}>
              再显示 {Math.min(rows.length - count, 24)} 项
            </button>
          )}
          {preview && extra.length > 0 && (
            <div className="growthExtras">
              <h2>分配新增预算</h2>
              <p>
                以下数字包含原有投入，只能追加。补分和成长一起保存，撤回补分会保留原有投入。
              </p>
              {extra.map((pool) => (
                <Allocation
                  key={pool.id}
                  pool={pool}
                  ws={{ ...ws, draft: preview }}
                  minimum={account(mod.rules, draft, pool.id)}
                  locked={disabled}
                  failed={failed}
                  send={(a) => {
                    if (a.action === "allocation.set")
                      send({ action: "growth.allocate", payload: a.payload });
                  }}
                />
              ))}
              {topping && <div className="growthReset">{undo}</div>}
            </div>
          )}
        </section>
        <section className="growthReview">
          <h2>核对本次成长</h2>
          <label>
            场次或备注（选填）
            <input
              maxLength={80}
              disabled={failed}
              placeholder={
                pending.campaign?.title ??
                "第 " + ((draft.advances?.length ?? 0) + 1) + " 次成长"
              }
              value={session}
              onChange={(e) => {
                rename(e.target.value);
                send({
                  action: "growth.session",
                  payload: { value: e.target.value },
                });
              }}
            />
          </label>
          {bill.entries.length ? (
            <div className="growthReceipt">
              {bill.entries.map((e) => (
                <div key={e.record}>
                  <b>
                    {numericLabel(mod, e.record)} {entryOutcome(e)}
                  </b>
                  <span>花费 {e.paid}</span>
                </div>
              ))}
            </div>
          ) : (
            <p>分配后可在这里核对数值和点数池变化。</p>
          )}
          {values.length > 0 && (
            <div className="growthDiff">
              {values.map((row, i) => (
                <div key={i}>
                  <span>{row.label}</span>
                  <b>
                    {row.before ?? "—"} <ArrowRight size={13} />{" "}
                    {row.after ?? "—"}
                  </b>
                </div>
              ))}
            </div>
          )}
          {topping && (
            <div className="growthReceipt">
              {pending.topUps!.map((row) => (
                <div key={row.pool + ":" + row.target}>
                  <b>
                    {extra.find((p) => p.id === row.pool)?.label} ·{" "}
                    {numericLabel(mod, row.target)}
                  </b>
                  <span>
                    补分 +
                    {row.amount -
                      (account(mod.rules, draft, row.pool)[row.target] ?? 0)}
                  </span>
                </div>
              ))}
            </div>
          )}
          {!!result.issues.length && (
            <ul role="alert">
              {result.issues.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          )}
          {preview && sheet && sections.length > 0 && (
            <div className="growthCard">
              <CardReader
                preview
                growth
                sheet={sheet}
                sections={sections}
                sources={{ def: mod, draft: preview }}
              />
            </div>
          )}
          <div className="growthActions">
            {simulation && mod.pdf.mode === "editable" && (
              <button disabled={blocked} onClick={() => pdf(true)}>
                <Download size={16} />
                试算后导出 PDF
              </button>
            )}
            {!simulation && (
              <button
                className="primary"
                disabled={blocked}
                onClick={() => send({ action: "growth.commit", payload: {} })}
              >
                <CheckCircle2 size={16} />
                确认成长为 V{version + 1}
              </button>
            )}
            <button disabled={disabled || failed} onClick={cancel}>
              <X size={16} />
              {simulation ? "重置试算" : "取消成长"}
            </button>
          </div>
          <small>
            {simulation
              ? "关闭试算后可继续试跑。"
              : "确认后会保留 V" +
                version +
                " 和原来的骰点、选择及投入。" +
                (pending.checks?.length
                  ? "取消后仍会保留本次检定与费用，其他分配将丢弃。"
                  : "取消将放弃本次分配。")}
          </small>
          <GrowthLog mod={mod} draft={draft} />
        </section>
      </div>
      {exporting && preview && (
        <ExportDialog
          ws={{ mod, draft: preview, version: version + 1 }}
          close={() => pdf(false)}
        />
      )}
    </div>
  );
}

export function GrowthTrial({ ws }: { ws: Workspace }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [trial, set] = useState<Draft>();
  const [error, fail] = useState("");
  const [generation, resetForm] = useState(0);
  const [faces, supply] = useState("");
  const [fixed, useFixed] = useState(false);
  const reset = () => {
    resetForm((n) => n + 1);
    supply("");
    fail("");
    set(beginGrowth(ws.mod, ws.draft));
  };
  function send(action: Action) {
    if (!trial) return;
    const sequence = faces
      .trim()
      .split(/[\s,，、]+/)
      .filter(Boolean);
    let used = 0;
    try {
      set(
        dispatch(
          ws.mod,
          trial,
          {
            ...action,
            actionId: crypto.randomUUID(),
            draftId: trial.draftId,
            expectedRevision: trial.revision,
          },
          (sides) => {
            if (!fixed) return randomFace(sides);
            const value = sequence[used++];
            if (
              !value ||
              !/^\d+$/.test(value) ||
              Number(value) < 1 ||
              Number(value) > sides
            )
              throw Error(
                "请补全试算骰面，第 " +
                  used +
                  " 枚应为 1 至 " +
                  sides +
                  " 的整数。",
              );
            return Number(value);
          },
          true,
        ).draft,
      );
      if (used) supply(sequence.slice(used).join(" "));
      fail("");
    } catch (e) {
      fail(e instanceof Error ? e.message : "无法完成试算");
    }
  }
  useEffect(() => {
    if (trial && !dialog.current?.open) dialog.current?.showModal();
  }, [trial]);
  return (
    <>
      <button onClick={reset}>
        <TrendingUp size={17} />
        试算成长
      </button>
      <dialog
        className="growthTrial"
        aria-label="试算成长"
        ref={dialog}
        onClose={(event) => {
          if (event.target === event.currentTarget) set(undefined);
        }}
      >
        {ws.mod.rules.growth?.targets.some((t) => t.check) && (
          <div className="trialFaces">
            <label>
              <input
                type="checkbox"
                checked={fixed}
                onChange={(e) => {
                  useFixed(e.target.checked);
                  fail("");
                }}
              />
              指定试算骰面
            </label>
            {fixed ? (
              <>
                <input
                  aria-label="试算骰面序列"
                  placeholder="例如 80 6"
                  value={faces}
                  onChange={(e) => {
                    supply(e.target.value);
                    fail("");
                  }}
                />
                <small>
                  按检定、奖励的顺序填写，空格分隔。未通过不消耗奖励骰面。
                </small>
              </>
            ) : (
              <small>当前使用随机骰面，仅影响此次试算。</small>
            )}
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        {trial && (
          <GrowthEditor
            key={generation}
            ws={{ ...ws, draft: trial }}
            disabled={false}
            back={() => dialog.current?.close()}
            cancel={reset}
            simulation
            send={send}
          />
        )}
      </dialog>
    </>
  );
}
