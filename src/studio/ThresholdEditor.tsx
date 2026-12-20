import { useEffect, useRef, useState } from "react";
import { Gauge, Plus, Trash2, X } from "lucide-react";
import { optionsFor, selection, type Selection } from "../data";
import { testLabel } from "../conditionValues";
import type { Threshold } from "../thresholds";
import { thresholdProblem, thresholdRange } from "../thresholdChecks";
import { requireSpec, type Change, type Project } from "./project";
import { ChoiceRows } from "./ChoiceRows";
import { CharacterCondition, firstNumericTest } from "./CharacterCondition";
import "./rollSet.css";
import "./prerequisiteEditor.css";

type Props = { p: Project; field: Selection; change: Change };
export function ThresholdButton(props: Props) {
  const [open, setOpen] = useState(false);
  const rules = props.field.thresholds;
  return (
    <>
      <button className="batchAdd" onClick={() => setOpen(true)}>
        <Gauge />
        {rules ? "编辑数值门槛" : "数值门槛"}
      </button>
      {rules && (
        <small className="prerequisiteSummary">
          {rules.length} 条数值门槛 · 限制{" "}
          {new Set(rules.flatMap((r) => r.rows)).size} 项
        </small>
      )}
      {open && <ThresholdEditor {...props} close={() => setOpen(false)} />}
    </>
  );
}

function ThresholdEditor({
  p,
  field,
  change,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const d = p.def;
  const targets = optionsFor(d, field.id);
  const names = new Map(targets.map((r) => [r.id, r.name]));
  const first = firstNumericTest(d);
  const canAdd = !!first && !!targets.length;
  const [rules, setRules] = useState<Threshold[]>(
    () =>
      field.thresholds ?? (first && canAdd ? [{ rows: [], test: first }] : []),
  );
  const [index, choose] = useState(0);
  const current = rules[index];
  const range = current && thresholdRange(d, field, current.test);
  const problem = rules.length
    ? thresholdProblem(d, { ...field, thresholds: rules })
    : field.thresholds
      ? ""
      : "请先添加一条数值门槛";
  const edit = (patch: Partial<Threshold>) =>
    setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  function summary(r: Threshold) {
    const title = r.rows.length
      ? (names.get(r.rows[0]) || "未命名记录") +
        (r.rows.length > 1 ? "等 " + r.rows.length + " 项" : "")
      : "未选受限项";
    return (
      title +
      " · " +
      (Number.isFinite(r.test.value) ? testLabel(d, r.test) : "请填写比较值")
    );
  }
  function apply() {
    if (problem) return;
    change(({ def }) => {
      const f = selection(def, field.id)!;
      if (!rules.length) delete f.thresholds;
      else {
        requireSpec(def, "0.2.14");
        f.thresholds = rules.map(({ rows, test, hint }) => {
          const selected = new Set(rows);
          return {
            test,
            rows: targets
              .filter((row) => selected.has(row.id))
              .map((row) => row.id),
            ...(hint?.trim() ? { hint: hint.trim() } : {}),
          };
        });
      }
    });
    close();
  }
  return (
    <dialog
      ref={dialog}
      className="rollBatch rollSet exclusiveEditor prerequisiteEditor thresholdEditor"
      aria-labelledby="thresholdTitle"
      onClose={close}
    >
      <header className="row">
        <Gauge />
        <h2 id="thresholdTitle">数值门槛</h2>
        <span className="space" />
        <button aria-label="关闭数值门槛" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="exclusiveIntro">
          <b>{field.label}</b>
          <small>
            数值项按选择前的结果判断，不计本列表的加值。同一选项的多条门槛需全部满足。
          </small>
        </div>
        {!canAdd && (
          <p className="prerequisiteHelp">
            {targets.length
              ? "请先添加数值项、掷骰或点数池，再设置门槛。"
              : "请先为当前列表添加可用的记录。"}
          </p>
        )}
        <div className="exclusiveSelect">
          <select
            aria-label="选择数值门槛"
            value={index}
            disabled={!current}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {rules.map((r, i) => (
              <option key={i} value={i}>
                第 {i + 1} 条 · {summary(r)}
              </option>
            ))}
            {!current && <option value={0}>无数值门槛</option>}
          </select>
          <button
            disabled={!canAdd || rules.length >= 120}
            onClick={() => {
              if (!first) return;
              setRules([...rules, { rows: [], test: first }]);
              choose(rules.length);
            }}
          >
            <Plus />
            新增门槛
          </button>
        </div>
        {current ? (
          <>
            <CharacterCondition
              d={d}
              caption="门槛依据"
              value={current.test}
              numericOnly
              set={(test) => {
                if (test && "op" in test) edit({ test });
              }}
            />
            <small className="thresholdRange">
              {range
                ? range.low === range.high
                  ? "按现有设置，成卡时该值为 " + range.low
                  : "参考范围 " +
                    range.low +
                    " 至 " +
                    range.high +
                    " · 实际可取值取决于规则"
                : "此项含公式或尚未配置完整，请在试跑中核对结果。"}
            </small>
            <div className="row thresholdTargets">
              <b>受限选项</b>
              <span className="space" />
              <button
                onClick={() => {
                  setRules(rules.filter((_, i) => i !== index));
                  choose(Math.max(0, index - 1));
                }}
              >
                <Trash2 />
                移除此条
              </button>
            </div>
            <ChoiceRows
              key={rules.length + "-" + index}
              d={d}
              field={field}
              caption="门槛项"
              values={current.rows}
              onChange={(rows) => edit({ rows })}
            />
            <label>
              给玩家的补充提示（选填）
              <input
                maxLength={100}
                placeholder="未满足时与门槛一起显示"
                value={current.hint ?? ""}
                onChange={(e) => edit({ hint: e.target.value || undefined })}
              />
            </label>
          </>
        ) : (
          field.thresholds && (
            <small>
              应用后解除本列表的全部数值门槛，保留原数据与其他限制。
            </small>
          )
        )}
      </div>
      <footer>
        {problem && canAdd && <div role="alert">{problem}</div>}
        <div className="row batchActions">
          <small>
            共 {rules.length} 条 · 涉及{" "}
            {new Set(rules.flatMap((r) => r.rows)).size} 项
          </small>
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!problem} onClick={apply}>
            应用数值门槛
          </button>
        </div>
      </footer>
    </dialog>
  );
}
