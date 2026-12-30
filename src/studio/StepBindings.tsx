import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Link2, Unlink, X } from "lucide-react";
import type {
  Definition,
  Page,
  SubflowInstance,
  SubflowStep,
  Subflow,
} from "../contracts";
import {
  bindSubflow,
  controlKey,
  instanceById,
  stepLabel,
  templateById,
} from "../subflows";
import { uid, type Change } from "./project";
import { controlNames } from "./components";
import {
  applyCall,
  callUsers,
  choicesForCall,
  orderAdvice,
  planCall,
  independentFlow,
  sourceEdits,
  changeTarget,
} from "./subflowDesign";
import "./bindings.css";

type Props = {
  def: Definition;
  page: Page;
  id: string;
  change: Change;
  close: () => void;
};

type Rows = {
  d: Definition;
  steps: SubflowStep[];
  options: ReturnType<typeof choicesForCall>;
  bindings: SubflowInstance["bindings"];
  match?: string;
  update: (step: SubflowStep, value: string) => void;
  prefix?: string;
};
function BindingRows({
  d,
  steps,
  options,
  bindings,
  update,
  match = "",
  prefix = "",
}: Rows) {
  const amended = (step: SubflowStep) =>
    bindings.find((b) => b.type === step.type && b.from === step.bind);
  return (
    <div className="sfBindingRows">
      {steps.map((s, index) => {
        const changed = amended(s),
          label = stepLabel(d, s);
        const choices = options.filter((c) => {
          if (c.step.type !== s.type || c.step.bind === s.bind) return false;
          const family = (key: string) => instanceById(d, key)?.template ?? key;
          if (s.type === "call" && family(s.bind) !== family(c.step.bind))
            return false;
          return (
            !match ||
            changed?.to === c.step.bind ||
            [stepLabel(d, c.step), c.step.bind]
              .join(" ")
              .toLowerCase()
              .includes(match)
          );
        });
        return (
          <div
            className="sfBindingRow"
            data-changed={!!changed}
            key={controlKey(s)}
          >
            <div>
              <small>
                {index + 1} ·{" "}
                {s.type === "call" ? "子流程" : controlNames[s.type]}
              </small>
              <b>{label}</b>
            </div>
            <ArrowRight size={16} />
            <div>
              <select
                aria-label={prefix + "替换第 " + (index + 1) + " 步 · " + label}
                value={changed?.to ?? s.bind}
                onChange={(e) => update(s, e.target.value)}
              >
                <option value={s.bind}>共用 · {label}</option>
                {changed &&
                  !choices.some((c) => c.step.bind === changed.to) && (
                    <option disabled value={changed.to}>
                      失效 · {changed.to}
                    </option>
                  )}
                {choices.map(({ step, reason, group }) => (
                  <option key={step.bind} value={step.bind} disabled={!!reason}>
                    {stepLabel(d, step)} · {step.bind}
                    {reason
                      ? " · " + reason
                      : group === "本页组件"
                        ? " · 本页"
                        : ""}
                  </option>
                ))}
              </select>
              {!choices.length && (
                <small>
                  {match
                    ? "没有匹配的候选项"
                    : s.type === "call"
                      ? "先为下层子流程创建关联入口。"
                      : "先在页面布局添加同类型的组件。"}
                </small>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Let authors select independent targets before the new step and its
// inherited copies appear together on one page.
export function RelatedBindings({
  d,
  flow,
  changes,
  options,
  update,
}: {
  d: Definition;
  flow: Subflow;
  changes: ReturnType<typeof sourceEdits>;
  options: Rows["options"];
  update: (entry: SubflowInstance, step: SubflowStep, value: string) => void;
}) {
  const [active, select] = useState(changes[0].entry.id);
  const { entry, removed, added, bindings } =
    changes.find((c) => c.entry.id === active) ?? changes[0];
  const selectEntry = changes.length > 1;
  const candidates = options.filter(
    (c) => c.step.type !== "call" || c.step.bind !== entry.id,
  );
  const labels = (items: SubflowStep[]) =>
    items.map((s) => stepLabel(d, s)).join("、");
  return (
    <div className="sfBinding sfRelated" tabIndex={-1}>
      <div className="bindHead">
        <b>同步关联入口 · {changes.length}</b>
        {selectEntry ? (
          <select
            aria-label="同步的关联入口"
            value={entry.id}
            onChange={(e) => select(e.target.value)}
          >
            {changes.map((c) => (
              <option key={c.entry.id} value={c.entry.id}>
                {c.entry.title} · 已更换 {c.bindings.length} /{" "}
                {flow.steps.length}
              </option>
            ))}
          </select>
        ) : (
          <b>{entry.title}</b>
        )}
      </div>
      {!!removed.length && (
        <small>
          移出「{entry.title}」的步骤 · {labels(removed)}。原组件保留在页面上。
        </small>
      )}
      {!!added.length && (
        <small>
          新增步骤 · {labels(added)}。同页入口请选用不同内容，跨页可保留共用。
        </small>
      )}
      {!!flow.steps.length && (
        <BindingRows
          d={d}
          steps={flow.steps}
          options={candidates}
          bindings={bindings}
          prefix={entry.title + " · "}
          update={(step, value) => update(entry, step, value)}
        />
      )}
    </div>
  );
}

export function StepBindings({ def: d, page, id, change, close }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const existing = instanceById(d, id);
  const [draft, write] = useState<SubflowInstance>(() =>
    existing
      ? structuredClone(existing)
      : {
          id: uid("sub"),
          template: id,
          title: "",
          bindings: [],
        },
  );
  const [attach, place] = useState(true);
  const [filter, search] = useState("");
  const source = templateById(d, draft.template);
  const steps = source?.steps ?? [];
  const options = useMemo(
    () => choicesForCall(d, page, draft.id),
    [d, page, draft.id],
  );
  const bound = bindSubflow(d, draft);
  const plan = {
    flow: bound,
    instance: draft,
    place: attach && !existing ? page.id : undefined,
  };
  const { impacts, error } = planCall(d, plan);
  const advice = orderAdvice(d, bound);
  const separate = existing && independentFlow(d, id);
  const users = existing && callUsers(d, id);
  const match = filter.trim().toLowerCase();
  const stale = draft.bindings.filter(
    (b) => !steps.some((s) => s.type === b.type && s.bind === b.from),
  );
  const update = (step: SubflowStep, target: string) => {
    write({ ...draft, bindings: changeTarget(draft.bindings, step, target) });
  };
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function save() {
    if (error) return;
    change(({ def }) => applyCall(def, plan));
    close();
  }
  function detach() {
    if (
      !separate ||
      separate.error ||
      !window.confirm(
        "按已保存的绑定转为独立子流程？各页面保留原入口，未保存的修改会放弃。",
      )
    )
      return;
    change(({ def }) => {
      const result = independentFlow(def, id);
      if (!result.flows) throw Error(result.error);
      def.flows = result.flows;
    });
    close();
  }
  return (
    <dialog
      className="rollBatch sfEditor sfBinding"
      ref={modal}
      aria-labelledby="bindingTitle"
      onCancel={close}
    >
      <div className="sfHead">
        <h2 id="bindingTitle">
          <Link2 size={20} />
          {existing ? "编辑绑定" : "改用其他字段"}
        </h2>
        <span className="space" />
        <button aria-label="关闭绑定设置" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="sfScroll">
        <div className="sfPick">
          <label>
            入口名称
            <input
              value={draft.title}
              placeholder="例如，第二站登记"
              maxLength={100}
              onChange={(e) => write({ ...draft, title: e.target.value })}
            />
          </label>
          {!existing && (
            <label className="studioCheck">
              <input
                type="checkbox"
                checked={attach}
                onChange={(e) => place(e.target.checked)}
              />
              在「{page.title}」放置入口
            </label>
          )}
        </div>
        <p className="bindInfo">
          沿用「{source?.title ?? draft.template}
          」的步骤顺序和跳转设置。选用不同的字段或点数池可分别保存。保留原内容的步骤会共用同一份数据。
        </p>
        {users && !!users.parents.length && (
          <small>
            上层子流程 · {users.parents.map((x) => x.title).join("、")}
          </small>
        )}
        {stale.map((b) => (
          <div key={b.type + ":" + b.from} className="bindStale">
            <small>
              来源已移除 · {b.from} → {b.to}
            </small>
            <button
              onClick={() => update({ type: b.type, bind: b.from }, b.from)}
            >
              撤回这项绑定
            </button>
          </div>
        ))}
        <div className="bindHead">
          <b>步骤绑定</b>
          <small>
            已更换 {draft.bindings.length} / {steps.length}
          </small>
          {options.length > 12 && (
            <input
              type="search"
              placeholder="筛选候选名称或编号"
              aria-label="筛选候选内容"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          )}
        </div>
        <BindingRows
          d={d}
          steps={steps}
          bindings={draft.bindings}
          options={options}
          match={match}
          update={update}
        />
        {advice && (
          <small className="bindWarning">
            {advice.message} 可在来源子流程中调整顺序。
          </small>
        )}
        {!!impacts.length && (
          <div className="sfImpact">
            <b>涉及 {impacts.length} 个页面</b>
            {impacts.map((impact, i) => (
              <small key={i}>
                {impact.title} ·{" "}
                {impact.added
                  ? "补齐 " + impact.added + " 个组件"
                  : "沿用现有组件"}
                {impact.released > 0 && " · " + impact.released + " 个恢复平铺"}
                {!!impact.folded.length &&
                  " · 入口「" + impact.folded.join("、") + "」移到子流程内"}
              </small>
            ))}
          </div>
        )}
        {separate && (
          <div className="bindDetach">
            <small>
              {separate.error ||
                "转为独立子流程后，将保留当前已保存的步骤和绑定，后续可单独编辑。"}
            </small>
            <button type="button" onClick={detach} disabled={!!separate.error}>
              <Unlink size={15} />
              转为独立子流程
            </button>
          </div>
        )}
      </div>
      <div className="sfFoot">
        <small role="status">
          {error ||
            (!existing && !attach
              ? "仅保存在工程中，可由其他子流程调用。"
              : "保存后可整体撤销。")}
        </small>
        <button onClick={close}>取消</button>
        <button className="primary" disabled={!!error} onClick={save}>
          {existing ? "保存绑定" : "创建关联入口"}
        </button>
      </div>
    </dialog>
  );
}
