import { useEffect, useRef, useState } from "react";
import { ListChecks, Plus, Trash2, X } from "lucide-react";
import { optionsFor, selection, type Selection } from "../data";
import {
  type Prerequisite,
  describeRequirement,
  requirementModes,
  wouldCycle,
} from "../prerequisites";
import { prerequisiteProblem } from "../prerequisiteChecks";
import { requireSpec, type Change, type Project } from "./project";
import { ChoiceRows } from "./ChoiceRows";
import "./rollSet.css";
import "./prerequisiteEditor.css";

type Props = { p: Project; field: Selection; change: Change };
export function PrerequisiteButton(props: Props) {
  const [open, set] = useState(false);
  const rules = props.field.prerequisites;
  return (
    <>
      <button className="batchAdd" onClick={() => set(true)}>
        <ListChecks />
        {rules ? "编辑前置条件" : "前置条件"}
      </button>
      {rules && (
        <small className="prerequisiteSummary">
          {rules.length} 条前置条件 · 限制{" "}
          {new Set(rules.flatMap((r) => r.rows)).size} 项
        </small>
      )}
      {open && <PrerequisiteEditor {...props} close={() => set(false)} />}
    </>
  );
}

function PrerequisiteEditor({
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
  const titles = new Map(targets.map((r) => [r.id, r.name]));
  const candidates = d.model.fields.filter(
    (f): f is Selection =>
      f.type === "choice" &&
      !!f.table &&
      !!optionsFor(d, f.id).length &&
      !wouldCycle(d, field.id, f.id),
  );
  function fresh(): Prerequisite {
    return {
      source: candidates[0].id,
      table: candidates[0].table!,
      match: "any",
      rows: [],
      options: [],
    };
  }
  const [rules, setRules] = useState<Prerequisite[]>(
    () => field.prerequisites ?? (candidates.length ? [fresh()] : []),
  );
  const [index, setIndex] = useState(0);
  const [tab, switchTab] = useState<"rows" | "options">("rows");
  const current = rules[index];
  const source = candidates.find(
    (f) => f.id === current?.source && f.table === current.table,
  );
  const problem = rules.length
    ? prerequisiteProblem(d, { ...field, prerequisites: rules })
    : field.prerequisites
      ? ""
      : "请先添加一个前置条件";
  function choose(i: number) {
    setIndex(i);
    switchTab("rows");
  }
  function edit(patch: Partial<Prerequisite>) {
    setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  function switchSource(id: string) {
    const next = candidates.find((f) => f.id === id)!;
    if (
      current.options.length &&
      next.table !== current.table &&
      !window.confirm(
        "更换来源表会清空本条条件中的前置选项，受限选项保持不变。继续吗？",
      )
    )
      return;
    edit({
      source: id,
      table: next.table!,
      options: next.table === current.table ? current.options : [],
    });
    switchTab("options");
  }
  function label(keys: string[]) {
    return keys.length
      ? keys
          .slice(0, 2)
          .map((id) => titles.get(id) ?? "已失效")
          .join("、") + (keys.length > 2 ? "等 " + keys.length + " 项" : "")
      : "未选受限项";
  }
  function apply() {
    if (problem) return;
    change(({ def }) => {
      const f = selection(def, field.id)!;
      if (!rules.length) delete f.prerequisites;
      else {
        f.prerequisites = rules.map((r) => {
          const { hint, ...rest } = r;
          const ids = new Set(r.rows);
          const options = new Set(r.options);
          return {
            ...rest,
            rows: targets.filter((row) => ids.has(row.id)).map((row) => row.id),
            options: optionsFor(def, r.source)
              .filter((row) => options.has(row.id))
              .map((row) => row.id),
            ...(hint?.trim() ? { hint: hint.trim() } : {}),
          };
        });
        requireSpec(def, "0.2.13");
      }
    });
    close();
  }
  const picker = tab === "rows" ? field : source;
  const canAdd = !!candidates.length && !!targets.length;
  return (
    <dialog
      ref={dialog}
      className="rollBatch rollSet exclusiveEditor prerequisiteEditor"
      aria-labelledby="prerequisiteTitle"
      onClose={close}
    >
      <header className="row">
        <ListChecks />
        <h2 id="prerequisiteTitle">选择前置条件</h2>
        <span className="space" />
        <button aria-label="关闭前置条件" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="exclusiveIntro">
          <b>{field.label}</b>
          <small>
            同一选项有多条条件时需全部满足。来源放在同页或之前，不能互相依赖。
          </small>
        </div>
        {!canAdd && (
          <p className="prerequisiteHelp">
            {targets.length
              ? "请在页面布局中添加另一张选项列表，并为它绑定有记录的数据表。会形成循环依赖的列表不作为来源。"
              : "请先为当前列表添加可用的记录。"}
          </p>
        )}
        <div className="exclusiveSelect">
          <select
            aria-label="选择条件"
            value={index}
            disabled={!current}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {rules.map((r, i) => (
              <option key={i} value={i}>
                第 {i + 1} 条 · {label(r.rows)} · {requirementModes[r.match]}
              </option>
            ))}
            {!current && <option value={0}>无前置条件</option>}
          </select>
          <button
            disabled={!canAdd || rules.length >= 120}
            onClick={() => {
              setRules([...rules, fresh()]);
              choose(rules.length);
            }}
          >
            <Plus />
            新增条件
          </button>
        </div>
        {current ? (
          <>
            <div className="prerequisiteControls">
              <label>
                来源列表
                <select
                  aria-label="前置来源"
                  value={source?.id ?? ""}
                  onChange={(e) => switchSource(e.target.value)}
                >
                  {!source && (
                    <option value="" disabled>
                      请重新选择
                    </option>
                  )}
                  {candidates.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                      {candidates.some((o) => o !== f && o.label === f.label)
                        ? " · " + f.id
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                匹配方式
                <select
                  aria-label="前置匹配方式"
                  value={current.match}
                  onChange={(e) =>
                    edit({ match: e.target.value as Prerequisite["match"] })
                  }
                >
                  {Object.entries(requirementModes).map(([key, title]) => (
                    <option key={key} value={key}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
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
            <div className="prerequisiteTabs">
              <button
                aria-pressed={tab === "rows"}
                onClick={() => switchTab("rows")}
              >
                受限选项 · {current.rows.length}
              </button>
              <button
                aria-pressed={tab === "options"}
                onClick={() => switchTab("options")}
              >
                前置选项 · {current.options.length}
              </button>
            </div>
            <small>
              {tab === "rows"
                ? "勾选「" + field.label + "」里需要限制的记录。"
                : source
                  ? "勾选「" + source.label + "」里用作判断的记录。"
                  : "请重新选择前置来源。"}
            </small>
            {picker && (
              <ChoiceRows
                key={[rules.length, index, tab, picker.id].join("-")}
                d={d}
                field={picker}
                caption={tab === "rows" ? "受限项" : "前置项"}
                values={current[tab]}
                onChange={(ids) => edit({ [tab]: ids })}
              />
            )}
            <div className="requirementExample" aria-live="polite">
              <b>{label(current.rows)}</b>
              {current.options.length && source ? (
                <span>{describeRequirement(d, current)}</span>
              ) : (
                <span>切到「前置选项」勾选判断依据。</span>
              )}
            </div>
            <label>
              给玩家的补充提示（选填）
              <input
                maxLength={100}
                placeholder="未满足时与条件一起显示"
                value={current.hint ?? ""}
                onChange={(e) => edit({ hint: e.target.value || undefined })}
              />
            </label>
          </>
        ) : field.prerequisites ? (
          <small>应用后解除本字段的全部前置条件，保留原数据与其他限制。</small>
        ) : null}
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
            应用前置条件
          </button>
        </div>
      </footer>
    </dialog>
  );
}
