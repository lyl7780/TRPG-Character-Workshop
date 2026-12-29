import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  Link2,
  Plus,
  Route,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import type { Definition, Page, Subflow, SubflowStep } from "../contracts";
import { controlKey, expandSubflow, stepLabel, subflowById } from "../subflows";
import { uid, type Change } from "./project";
import { controlNames } from "./components";
import {
  applyCall,
  callUsers,
  choicesForCall,
  planCall,
  removeCall,
  unlinkCall,
  orderAdvice,
} from "./subflowDesign";
import "./subflowDesign.css";

type Props = { def: Definition; page: Page; change: Change };
type Panel = { mode: "new" | "library" | "edit"; id?: string };
const typeLabel = (s: SubflowStep) =>
  s.type === "call" ? "调用子流程" : controlNames[s.type];

export function SubflowTools(props: Props) {
  const { def: d, page, change } = props;
  const [panel, show] = useState<Panel>();
  const list = d.flows.subflows ?? [];
  const active = page.subflows ?? [];
  function unlink(id: string) {
    change(({ def }) => unlinkCall(def, page.id, id));
  }
  return (
    <div className="sfTools" data-anchor="subflows" tabIndex={-1}>
      <div className="sfTop">
        <b>
          <Route size={17} />
          子流程
        </b>
        <small>
          {active.length
            ? "本页 " + active.length + " 个入口"
            : "将多个组件收进一个入口，可跨页复用"}
        </small>
        <span className="space" />
        <button type="button" onClick={() => show({ mode: "new" })}>
          <Plus size={16} />
          新建子流程
        </button>
        {list.length > 0 && (
          <button type="button" onClick={() => show({ mode: "library" })}>
            <Link2 size={16} />
            复用与管理
          </button>
        )}
      </div>
      {active.map((id, i) => {
        const f = subflowById(d, id);
        const label = f?.title || id;
        return (
          <div className="sfLink" key={id + ":" + i}>
            <div>
              <b>{label}</b>
              <small>
                {f
                  ? f.steps.map((s) => stepLabel(d, s)).join(" → ")
                  : "找不到定义，请解除调用"}
              </small>
            </div>
            {f && (
              <button
                aria-label={"编辑子流程 · " + label}
                onClick={() => show({ mode: "edit", id })}
              >
                编辑
              </button>
            )}
            <button
              aria-label={"解除调用 · " + label}
              title="解除本页调用，原组件保留在页面上"
              onClick={() => unlink(id)}
            >
              <Unlink size={15} />
              解除调用
            </button>
          </div>
        );
      })}
      {!!active.length && (
        <small>
          第一个关联组件的位置就是入口。解除调用后，所有组件恢复为平铺显示。
        </small>
      )}
      {panel && (
        <CallDialog {...props} initial={panel} close={() => show(undefined)} />
      )}
    </div>
  );
}

function CallDialog({
  def: d,
  page,
  change,
  initial,
  close,
}: Props & { initial: Panel; close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [panel, open] = useState(initial);
  const [query, search] = useState("");
  const all = d.flows.subflows ?? [];
  const [selected, select] = useState(
    () => all.find((f) => !page.subflows?.includes(f.id))?.id ?? all[0]?.id,
  );
  const fresh = panel.mode === "new",
    library = panel.mode === "library";
  const [draft, write] = useState<Subflow>(() =>
    initial.id
      ? structuredClone(subflowById(d, initial.id)!)
      : { id: uid("sub"), title: "", steps: [] },
  );
  const [attach, place] = useState(true);
  const flow = library ? subflowById(d, selected)! : draft;
  const original = subflowById(d, flow.id);
  const users = callUsers(d, flow.id);
  const here = page.subflows?.includes(flow.id);
  const options = useMemo(
    () => choicesForCall(d, page, flow.id),
    [d, page, flow.id],
  );
  const plan = {
    flow,
    place: library || (fresh && attach) ? page.id : undefined,
  };
  const { error, impacts } = planCall(d, plan);
  const current = expandSubflow(d, flow);
  const advice = orderAdvice(d, flow);
  const used = new Set(current.controls.map(controlKey));
  const term = query.trim().toLocaleLowerCase();
  const matching = options.filter(
    ({ step: s }) =>
      !term ||
      [stepLabel(d, s), s.bind, typeLabel(s)]
        .join(" ")
        .toLocaleLowerCase()
        .includes(term),
  );
  const title = library
    ? "复用与管理子流程"
    : fresh
      ? "新建子流程"
      : "编辑子流程";
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function done() {
    if (error) return;
    change(({ def }) => applyCall(def, plan));
    close();
  }
  function shift(i: number, to: number) {
    write((f) => {
      const steps = f.steps.slice();
      const [s] = steps.splice(i, 1);
      if (to >= 0) steps.splice(to, 0, s);
      return { ...f, steps };
    });
  }
  function erase() {
    if (
      !window.confirm(
        "删除未使用的子流程「" + flow.title + "」？已有字段和页面内容会保留。",
      )
    )
      return;
    change(({ def }) => removeCall(def, flow.id));
    close();
  }
  return (
    <dialog
      className="rollBatch sfEditor"
      ref={modal}
      aria-labelledby="sfTitle"
      onCancel={close}
    >
      <div className="sfHead">
        <h2 id="sfTitle">
          <Route size={21} />
          {title}
        </h2>
        <span className="space" />
        <button aria-label="关闭子流程编辑器" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="sfScroll">
        {library ? (
          <div className="sfPick">
            <label>
              选择子流程
              <select value={selected} onChange={(e) => select(e.target.value)}>
                {all.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                    {page.subflows?.includes(f.id) ? " · 本页已调用" : ""}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                write(structuredClone(flow));
                open({ mode: "edit", id: flow.id });
              }}
            >
              编辑步骤
            </button>
            {!users.pages.length && !users.parents.length && (
              <button aria-label={"删除子流程 · " + flow.title} onClick={erase}>
                <Trash2 size={16} />
                删除
              </button>
            )}
          </div>
        ) : (
          <div className="sfPick">
            <label>
              子流程名称
              <input
                placeholder="例如，行前准备"
                maxLength={100}
                value={draft.title}
                onChange={(e) => write({ ...draft, title: e.target.value })}
              />
            </label>
            {fresh && (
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
        )}
        {original && (
          <small className="sfUsage">
            {users.pages.length
              ? "页面入口 · " + users.pages.map((p) => p.title).join("、")
              : "暂无直接入口"}
            {!!users.parents.length &&
              "　上层子流程 · " + users.parents.map((f) => f.title).join("、")}
          </small>
        )}
        <div className={"sfColumns" + (library ? " sfRead" : "")}>
          {!library && (
            <div>
              <b>可用步骤</b>
              <input
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="搜索组件或子流程"
                aria-label="搜索可用步骤"
              />
              <div className="sfPalette">
                {!matching.length && (
                  <small>
                    {term
                      ? "没有匹配的步骤"
                      : "先在页面布局添加文本、选项或点数分配。"}
                  </small>
                )}
                {["本页组件", "已有子流程", "工程组件"].map((group) => {
                  const items = matching.filter(
                    (option) => option.group === group,
                  );
                  if (!items.length) return null;
                  return (
                    <div key={group}>
                      <small>{group}</small>
                      {items.map(({ step: s, reason }) => {
                        const name = stepLabel(d, s);
                        const child =
                          s.type === "call"
                            ? subflowById(d, s.bind)
                            : undefined;
                        const occupied = child
                          ? current.entered.has(child.id)
                          : used.has(controlKey(s));
                        const childInUse =
                          child &&
                          !occupied &&
                          expandSubflow(d, child).controls.some((c) =>
                            used.has(controlKey(c)),
                          );
                        const why =
                          reason ||
                          (occupied
                            ? "已添加"
                            : childInUse
                              ? "组件已在当前步骤中"
                              : "");
                        return (
                          <button
                            key={controlKey(s)}
                            disabled={!!why || draft.steps.length >= 120}
                            aria-label={"添加步骤 · " + name}
                            title={why || s.bind}
                            onClick={() =>
                              write({ ...draft, steps: [...draft.steps, s] })
                            }
                          >
                            <span>
                              {name}
                              <small>{why || typeLabel(s)}</small>
                            </span>
                            {occupied ? (
                              <Check size={16} />
                            ) : (
                              <Plus size={16} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              <small>
                掷骰、查表和抽牌保留在主页面。子流程可以使用它们产生的数值。
              </small>
            </div>
          )}
          <div>
            <b>步骤顺序 · {flow.steps.length}</b>
            <div className="sfSequence">
              <small>
                <ChevronRight size={15} />
                {plan.place ? "从「" + page.title + "」打开" : "从调用位置打开"}
              </small>
              {!flow.steps.length && (
                <span className="sfEmpty">
                  选择组件后按顺序排列。每一步显示一个组件或一个子流程入口。
                </span>
              )}
              {flow.steps.map((s, i) => {
                const label = stepLabel(d, s);
                return (
                  <div className="sfStep" key={controlKey(s) + i}>
                    <i>{i + 1}</i>
                    <span>
                      {label}
                      <small>{typeLabel(s)}</small>
                    </span>
                    {!library && (
                      <div>
                        <button
                          aria-label={"提前步骤 · " + label}
                          disabled={!i}
                          onClick={() => shift(i, i - 1)}
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          aria-label={"推后步骤 · " + label}
                          disabled={i === flow.steps.length - 1}
                          onClick={() => shift(i, i + 1)}
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button
                          aria-label={"移除步骤 · " + label}
                          onClick={() => shift(i, -1)}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              <small>
                <ArrowRight size={15} />
                确认保留改动，取消恢复进入时的值
              </small>
            </div>
            {library ? (
              <small>{flow.free ? "可自由跳转" : "按顺序填写"}</small>
            ) : (
              <label className="studioCheck sfJump">
                <input
                  type="checkbox"
                  checked={!!flow.free}
                  onChange={(e) => {
                    const updated = { ...draft };
                    if (e.target.checked) updated.free = true;
                    else delete updated.free;
                    write(updated);
                  }}
                />
                允许玩家自由跳转步骤
              </label>
            )}
            {advice && (
              <div className="sfAdvice">
                <small>{advice.message}</small>
                {!library && (
                  <button
                    type="button"
                    onClick={() => shift(advice.from, advice.to)}
                  >
                    <ArrowUp size={14} />
                    将来源移至第 {advice.to + 1} 步
                  </button>
                )}
              </div>
            )}
            <small>各页共享同一份填写和投入。最后一步统一检查必填项。</small>
          </div>
        </div>
        {impacts.length > 0 && (
          <div className="sfImpact">
            <b>涉及 {impacts.length} 个页面</b>
            {impacts.map((impact, i) => (
              <small key={i}>
                {impact.title} ·{" "}
                {impact.added
                  ? "补齐 " + impact.added + " 个组件"
                  : "沿用现有组件"}
                {impact.released > 0 &&
                  " · " + impact.released + " 个组件恢复平铺"}
                {!!impact.folded.length &&
                  " · 入口「" + impact.folded.join("、") + "」移到子流程内"}
              </small>
            ))}
          </div>
        )}
      </div>
      <div className="sfFoot">
        <small role="status">
          {error ||
            (fresh && !attach
              ? "保存在工程内，可从其他子流程调用。"
              : "保存后可整体撤销。")}
        </small>
        <button onClick={close}>取消</button>
        {library && here ? (
          <button
            onClick={() => {
              change(({ def }) => unlinkCall(def, page.id, flow.id));
              close();
            }}
          >
            解除本页调用
          </button>
        ) : (
          <button className="primary" disabled={!!error} onClick={done}>
            {library
              ? "复用到当前页"
              : fresh
                ? "创建子流程"
                : impacts.length > 1
                  ? "同步更新 " + impacts.length + " 页"
                  : "保存子流程"}
          </button>
        )}
      </div>
    </dialog>
  );
}
