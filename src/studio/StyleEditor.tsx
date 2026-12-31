import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Link2,
  Link2Off,
  Paintbrush,
  Palette,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  maxStyles,
  type CardLayout,
  type CardSection,
  type Definition,
  type GroupStyle,
} from "../contracts";
import { CharacterCard } from "../CharacterCard";
import { cardSources, sectionName, visibleSections } from "../characterSheet";
import { styleIssue, groupStyle, styleId, type StyleKey } from "../cardStyles";
import type { Draft } from "../engine";
import { uid } from "./project";
import {
  clearOverrides,
  createTemplate,
  detachStyle,
  pinStyle,
  removeTemplate,
  setLocal,
  styleChanges,
  styleKeysLabel,
  useTemplate,
} from "./styleDesign";
import { StyleFields, propertyValue } from "./StyleFields";
import "./styleEditor.css";

type Props = {
  definition: Definition;
  sheet: CardLayout;
  selected: number;
  live?: Draft;
  finish: (updated?: CardLayout, id?: string) => void;
};
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const keys = (ks: StyleKey[]) => ks.map((k) => styleKeysLabel[k]).join("、");
function templateName(sheet: CardLayout, id?: string) {
  return sheet.styles?.find((t) => t.id === id)?.name ?? "工坊默认";
}
export function StyleEditor({
  definition,
  sheet,
  selected,
  live,
  finish,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [work, setWork] = useState(sheet);
  const [samples, setSamples] = useState(new Map<string, string>());
  const [position, pick] = useState(selected);
  const [tab, view] = useState<"section" | "library">("section");
  const [chosen, choose] = useState<string | undefined>(
    styleId(sheet, sheet.sections[selected]),
  );
  const [preview, show] = useState<"single" | "all" | "impact">("single");
  const undo = useRef<CardLayout[]>([]),
    redo = useRef<CardLayout[]>([]);
  const index = useMemo(() => cardSources(definition), [definition]);
  const label = (s: CardSection) => sectionName(s, index);
  const current = work.sections[position];
  const appearance = current.appearance;
  const linked = styleId(work, current);
  const pinned = !!(appearance?.template && appearance.snapshot);
  const local = !!(appearance?.snapshot && !appearance.template);
  const selectedTemplate =
    work.styles?.find((t) => t.id === chosen) ?? work.styles?.[0];
  const editing = tab === "library" ? selectedTemplate : undefined;
  const linkedGroups = editing
    ? work.sections.filter((s) => styleId(work, s) === editing.id)
    : [];
  const values = editing?.settings ?? groupStyle(work, current);
  const own = appearance?.overrides;
  const changed = !equal(work, sheet);
  const issue = styleIssue(work);
  const impacts = styleChanges(sheet, work).filter((x) => x.affected);
  function sampleText(part: ReturnType<typeof visibleSections>[number]) {
    if (part.section.layout !== "spotlight" || !part.values.length) return part;
    const first = part.values[0];
    const input =
      samples.get(part.section.id)?.trim() ||
      (first.empty && !live ? first.label : "");
    if (!input) return part;
    return { ...part, values: [{ ...first, value: input, empty: false }] };
  }
  // Preview text never enters the layout or the trial snapshot.
  const full = visibleSections(definition, work, live).map(sampleText);
  const sample = full.find((s) => s.section.id === current.id);
  const one = sample ?? sampleText(visibleSections(definition, work)[position]);
  const demo = editing
    ? { ...one, section: { ...current, appearance: { template: editing.id } } }
    : one;
  const demoLabel = editing ? "模板原样 · " + editing.name : label(current);
  const canAdd = (work.styles?.length ?? 0) < maxStyles;
  const templateList = work.styles?.map((t) => (
    <option key={t.id} value={t.id}>
      {t.name.trim() || "未命名模板"}
    </option>
  ));
  useEffect(() => {
    const element = modal.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function change(fn: (layout: CardLayout, group: CardSection) => void) {
    const next = structuredClone(work);
    fn(next, next.sections[position]);
    if (equal(work, next)) return;
    undo.current.push(work);
    if (undo.current.length > 60) undo.current.shift();
    redo.current = [];
    setWork(next);
  }
  function travel(forward: boolean) {
    const source = forward ? redo : undo;
    const next = source.current.pop();
    if (!next) return;
    (forward ? undo : redo).current.push(work);
    setWork(next);
  }
  function create() {
    if (!canAdd) return;
    const id = uid("style");
    change((layout, s) => {
      createTemplate(layout, s, id);
    });
    choose(id);
    view("library");
    show("single");
  }
  function drop() {
    if (!editing) return;
    if (
      !window.confirm(
        "删除模板「" +
          editing.name +
          "」？关联的 " +
          linkedGroups.length +
          " 个分组会保留当前外观并解除关联。",
      )
    )
      return;
    change((layout) => removeTemplate(layout, editing.id));
    choose(undefined);
    view("section");
    show("impact");
  }
  function discard() {
    if (!changed || window.confirm("放弃这次样式修改？原工程不会改变。"))
      finish();
  }
  function update(patch: Partial<GroupStyle>) {
    change((layout, s) => {
      if (editing) {
        const template = layout.styles!.find((t) => t.id === editing.id)!;
        Object.assign(template.settings, patch);
      } else {
        for (const k of Object.keys(patch) as StyleKey[])
          setLocal(s, k, patch[k]);
      }
    });
  }
  function selectKind(source: string) {
    change((layout, s) => {
      if (source === "own") detachStyle(layout, s);
      else useTemplate(s, source === "inherit" ? undefined : source.slice(2));
    });
  }
  const impactPreview = (
    <div className="csReport">
      <h3>应用前核对</h3>
      <p>
        外观改变 {impacts.filter((i) => i.changes.length).length}{" "}
        组，保留单独设置 {impacts.filter((i) => i.retained.length).length}{" "}
        组，固定版本 {impacts.filter((i) => i.pinned).length} 组。
      </p>
      {work.defaultStyle !== sheet.defaultStyle && (
        <p>
          全卡默认从「{templateName(sheet, sheet.defaultStyle)}」改为「
          {templateName(work, work.defaultStyle)}」。
        </p>
      )}
      {!impacts.length && (
        <small>当前没有分组受影响。未关联的模板可以保留待用。</small>
      )}
      {impacts.map(({ group, changes, retained, pinned }) => {
        const n = work.sections.indexOf(group);
        const was = groupStyle(sheet, sheet.sections[n]),
          now = groupStyle(work, group);
        return (
          <article key={group.id}>
            <div>
              <strong>{label(group)}</strong>
              <button
                onClick={() => {
                  pick(n);
                  view("section");
                  show("single");
                }}
              >
                查看分组
              </button>
            </div>
            {pinned && <p>固定版本，继续使用原样式。</p>}
            {!!retained.length && <p>保留单独设置 · {keys(retained)}</p>}
            {!changes.length && !pinned && !retained.length && <p>外观不变</p>}
            {changes.map((k) => (
              <div key={k} className="csCompare">
                <span>{styleKeysLabel[k]}</span>
                <span>{propertyValue(k, was[k])}</span>
                <span>→</span>
                <strong>{propertyValue(k, now[k])}</strong>
              </div>
            ))}
          </article>
        );
      })}
    </div>
  );
  return createPortal(
    <dialog
      className="styleEditor"
      aria-label="成卡样式"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        discard();
      }}
    >
      <div className="csTop">
        <b>
          <Palette />
          分组样式
        </b>
        <button
          disabled={!undo.current.length}
          onClick={() => travel(false)}
          aria-label="撤销样式"
          title="撤销样式"
        >
          <Undo2 />
        </button>
        <button
          disabled={!redo.current.length}
          onClick={() => travel(true)}
          aria-label="重做样式"
          title="重做样式"
        >
          <Redo2 />
        </button>
        <span className="space" />
        <button onClick={discard} aria-label="取消样式修改">
          <X />
          <span>取消</span>
        </button>
        <button
          className="primary"
          disabled={!changed || !!issue}
          onClick={() => finish(work, current.id)}
        >
          <Check />
          应用样式
        </button>
      </div>
      <div className="csLayout">
        <div className="csOptions">
          <div className="csGroup">
            <label>
              当前分组
              <select
                aria-label="当前分组"
                value={position}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  pick(n);
                  choose(styleId(work, work.sections[n]));
                  view("section");
                  show("single");
                }}
              >
                {work.sections.map((s, n) => (
                  <option key={s.id} value={n}>
                    {n + 1} · {label(s)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="csTabs">
            <button
              aria-pressed={tab === "section"}
              onClick={() => view("section")}
            >
              <Paintbrush />
              本组样式
            </button>
            <button
              aria-pressed={tab === "library"}
              onClick={() => {
                choose(linked ?? chosen);
                view("library");
              }}
            >
              <Palette />
              模板库 · {work.styles?.length ?? 0}
            </button>
          </div>
          {tab === "section" ? (
            <>
              <label>
                样式来源
                <select
                  aria-label="样式来源"
                  value={
                    appearance?.template
                      ? "t:" + appearance.template
                      : local
                        ? "own"
                        : "inherit"
                  }
                  onChange={(e) => selectKind(e.target.value)}
                >
                  <option value="inherit">
                    全卡默认 · {templateName(work, work.defaultStyle)}
                  </option>
                  {work.styles?.map((t) => (
                    <option key={t.id} value={"t:" + t.id}>
                      {t.name.trim() || "未命名模板"}
                    </option>
                  ))}
                  <option value="own">独立样式</option>
                </select>
              </label>
              <div className="csActions">
                {linked && (
                  <>
                    <button
                      onClick={() => {
                        choose(linked);
                        view("library");
                      }}
                    >
                      <Link2 />
                      编辑模板
                    </button>
                    {pinned ? (
                      <button
                        onClick={() => change((_, s) => useTemplate(s, linked))}
                      >
                        <PinOff />
                        恢复跟随
                      </button>
                    ) : (
                      <button onClick={() => change(pinStyle)}>
                        <Pin />
                        固定当前版
                      </button>
                    )}
                    <button onClick={() => change(detachStyle)}>
                      <Link2Off />
                      解除关联
                    </button>
                  </>
                )}
                <button onClick={create} disabled={!canAdd}>
                  <Plus />
                  新建样式模板
                </button>
              </div>
              <small>
                {pinned
                  ? "保留当前版本。以后可恢复跟随同一模板。"
                  : local
                    ? "当前独立于模板。选择来源可重新关联。"
                    : "只改本组。单独设置的属性会在模板更新时保留。"}
              </small>
              <div className="csGroup">
                <small>
                  {own
                    ? "单独设置 · " + keys(Object.keys(own) as StyleKey[])
                    : "尚无单独设置"}
                </small>
                <button
                  disabled={!own}
                  onClick={() => change((_, s) => clearOverrides(s))}
                >
                  全部重置
                </button>
              </div>
            </>
          ) : editing ? (
            <>
              <label>
                选择模板
                <select
                  aria-label="选择模板"
                  value={editing.id}
                  onChange={(e) => choose(e.target.value)}
                >
                  {templateList}
                </select>
              </label>
              <label>
                模板名称
                <input
                  type="text"
                  maxLength={48}
                  value={editing.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    change((w) => {
                      w.styles!.find((t) => t.id === editing.id)!.name = name;
                    });
                  }}
                />
              </label>
              <div className="csActions">
                <button
                  aria-pressed={work.defaultStyle === editing.id}
                  onClick={() =>
                    change((w) => {
                      if (w.defaultStyle === editing.id) delete w.defaultStyle;
                      else w.defaultStyle = editing.id;
                    })
                  }
                >
                  {work.defaultStyle === editing.id
                    ? "取消全卡默认"
                    : "设为全卡默认"}
                </button>
                <button onClick={drop}>
                  <Trash2 />
                  删除模板
                </button>
              </div>
              <details className="csLinks">
                <summary>
                  关联分组 · {linkedGroups.length} / {work.sections.length}
                </summary>
                <small>
                  勾选以跟随此模板，保留已单独设置的属性。取消勾选将保留当前外观。
                </small>
                {work.sections.map((s, i) => {
                  const on = styleId(work, s) === editing.id;
                  return (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        checked={on}
                        aria-label={"关联分组" + label(s)}
                        onChange={() =>
                          change((w) => {
                            const group = w.sections[i];
                            if (on) detachStyle(w, group);
                            else useTemplate(group, editing.id);
                          })
                        }
                      />
                      <span>{label(s)}</span>
                      {on && s.appearance?.snapshot && <small>固定</small>}
                      {s.appearance?.overrides && <small>有单独设置</small>}
                    </label>
                  );
                })}
              </details>
              <small>
                正在编辑公共模板。「单组」预览模板原样，「整卡」显示各组单独调整后的效果。
              </small>
            </>
          ) : (
            <>
              <small>
                将当前分组的配色、文字和边框保存为模板，再让其他组跟随。各组显示的内容互相独立。
              </small>
              <button onClick={create}>
                <Plus />
                新建样式模板
              </button>
            </>
          )}
          {issue && <p role="alert">{issue.message}</p>}
          {(tab === "section" || editing) && (
            <StyleFields
              key={editing?.id ?? current.id}
              current={values}
              own={editing ? undefined : own}
              update={update}
              reset={
                editing
                  ? undefined
                  : (k) => change((_, s) => setLocal(s, k, undefined))
              }
            />
          )}
          {!canAdd && <small>已使用全部 {maxStyles} 个模板。</small>}
        </div>
        <div className="csPreview">
          <div className="csViewTabs">
            <button
              aria-pressed={preview === "single"}
              onClick={() => show("single")}
            >
              单组
            </button>
            <button
              aria-pressed={preview === "all"}
              onClick={() => show("all")}
            >
              整卡
            </button>
            <button
              aria-pressed={preview === "impact"}
              onClick={() => show("impact")}
            >
              查看改动 · {impacts.length}
            </button>
          </div>
          <div className="csViewport" key={preview}>
            {preview === "impact" ? (
              impactPreview
            ) : preview === "all" ? (
              <>
                {!full.length ? (
                  <p>这份角色没有可见分组。</p>
                ) : (
                  <CharacterCard sheet={work} sections={full} />
                )}
              </>
            ) : (
              <div className="csSingle">
                <div className="csSampleName">
                  <b>{demoLabel}</b>
                  <small>
                    {samples.get(current.id)?.trim()
                      ? "试排文字"
                      : live
                        ? sample
                          ? "试跑结果"
                          : "该组本次隐藏，显示示例值"
                        : "示例值"}
                  </small>
                </div>
                <CharacterCard
                  sheet={{ ...work, canvas: undefined, columns: 1 }}
                  sections={[demo]}
                />
                {current.layout === "spotlight" && !!one.values.length && (
                  <label className="csTrialText">
                    临时试排文字
                    <input
                      type="text"
                      maxLength={160}
                      value={samples.get(current.id) ?? ""}
                      placeholder="输入文字检查换行，只用于本次预览"
                      onChange={(e) => {
                        const next = new Map(samples);
                        if (e.target.value)
                          next.set(current.id, e.target.value);
                        else next.delete(current.id);
                        setSamples(next);
                      }}
                    />
                  </label>
                )}
              </div>
            )}
          </div>
          <div className="csSummary" role="status">
            {preview === "all" && samples.size > 0 && (
              <button onClick={() => setSamples(new Map())}>
                清除试排文字
              </button>
            )}
            {issue
              ? issue.message
              : changed
                ? "外观改变 " +
                  impacts.filter((i) => i.changes.length).length +
                  " 组 · 可在「查看改动」核对差异"
                : "样式与数据分开保存 · 应用后需要规约 0.2.31"}
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
