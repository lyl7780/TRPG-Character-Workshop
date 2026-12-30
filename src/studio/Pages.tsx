import { useState, useRef } from "react";
import { fieldRoom, remainingRuleFields } from "../contracts";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  GripVertical,
  Dices,
  Coins,
  TextCursorInput,
  ListChecks,
  ScrollText,
  Link2,
} from "lucide-react";
import type { Page } from "../contracts";
import { poolRules } from "../mechanics";
import { budgetLinks } from "../settlement";
import { type Project, type Change, requireSpec } from "./project";
import { optionUses } from "./records";
import { cardUses } from "./cardDesign";
import { PageLayout } from "./PageLayout";
import { SubflowTools } from "./SubflowTools";
import { controlKey, pageCalls, usesParameter } from "../subflows";
import { RollBatch } from "./RollBatch";
import { ChoiceSettings, RollSettings, PoolSettings } from "./RuleSettings";
import {
  binding,
  controlNames,
  contains,
  createControl,
  changeFieldType,
  definitions,
  placed,
  removeDefinition,
  label,
  type Component,
} from "./components";
type Props = { p: Project; change: Change };
const icons = {
  input: TextCursorInput,
  choice: ListChecks,
  pool: Coins,
  summary: ScrollText,
  roll: Dices,
};
function numberValue(v: string, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(Number(v) || 0)));
}
export function Pages({
  p,
  change,
  id,
  choose,
}: Props & { id: string; choose: (id: string) => void }) {
  const d = p.def;
  const i = Math.max(
    0,
    d.pages.findIndex((x) => x.id === id),
  );
  const page = d.pages[i];
  const owners = pageCalls(d, page);
  const [dragged, drag] = useState<number>();
  const [available, setAvailable] = useState("");
  const [creating, startCreate] = useState<Component["type"]>();
  const tray = useRef<HTMLDivElement>(null);
  const options = definitions(d);
  const choiceFull = remainingRuleFields(d) <= 0;
  const current = options.find((c) => c.type + ":" + binding(c) === available);
  const unplaced = options.filter((c) => !placed(d, c));
  const cardReferences = (c: Component) =>
    cardUses(d, { kind: c.type === "pool" ? "pool" : "field", id: binding(c) });
  const budgetUsers = (target: string) =>
    poolRules(d.rules).filter((pool) =>
      budgetLinks(pool).some((link) => link.target === target),
    );
  const canCreate = (type: Component["type"]) =>
    page.components.length < 120 &&
    (type === "summary" ||
      (type === "pool"
        ? poolRules(d.rules).length < 120
        : fieldRoom(d, type) > 0));
  function reveal(index: number) {
    requestAnimationFrame(() => {
      const entry =
        tray.current?.querySelectorAll<HTMLElement>(".componentCard")[index];
      if (entry) {
        entry.focus({ preventScroll: true });
        entry.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  }
  function insert(type: Component["type"], index = page.components.length) {
    if (!canCreate(type)) return;
    change(({ def }) => {
      def.pages[i].components.splice(index, 0, createControl(def, type));
    });
    startCreate(undefined);
    reveal(index);
  }
  function reuse(item: Component) {
    if (contains(page, item) || page.components.length >= 120) return;
    change(({ def }) => {
      def.pages[i].components.push(item);
    });
    setAvailable("");
    reveal(page.components.length);
  }
  function accepts(pg: Page, index: number) {
    const c = page.components[index];
    return (
      c &&
      !owners.has(controlKey(c)) &&
      pg.id !== page.id &&
      pg.components.length < 120 &&
      (c.type === "summary" || !contains(pg, c))
    );
  }
  function transfer(index: number, target: string) {
    const pg = d.pages.find((pg) => pg.id === target);
    if (!pg || !accepts(pg, index)) return;
    change((next) => {
      const [entry] = next.def.pages[i].components.splice(index, 1);
      next.def.pages.find((v) => v.id === target)!.components.push(entry);
    });
    drag(undefined);
    choose(target);
  }
  function move(from: number, to: number) {
    if (from === to || !page.components[from] || !page.components[to]) return;
    change((p) => {
      const list = p.def.pages[i].components;
      list.splice(to, 0, list.splice(from, 1)[0]);
    });
  }
  return (
    <div className="studioForm pagesForm">
      <h2>页面布局</h2>
      <div className="panelTabs pageTabs">
        {d.pages.map((pg) => (
          <button
            key={pg.id}
            aria-pressed={pg.id === page.id}
            className={
              dragged !== undefined && accepts(pg, dragged) ? "dropPage" : ""
            }
            onDragOver={(e) => {
              if (dragged !== undefined && accepts(pg, dragged))
                e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== undefined) transfer(dragged, pg.id);
            }}
            onClick={() => choose(pg.id)}
          >
            {pg.title || pg.id}
          </button>
        ))}
      </div>
      <label>
        页面标题
        <input
          value={page.title}
          maxLength={120}
          onChange={(e) =>
            change((p) => {
              p.def.pages[i].title = e.target.value;
            })
          }
        />
      </label>
      <label className="studioCheck">
        <input
          type="checkbox"
          checked={page.columns === 2}
          onChange={(e) =>
            change((next) => {
              const pg = next.def.pages[i];
              if (e.target.checked) {
                requireSpec(next.def, "0.2.0");
                pg.columns = 2;
              } else delete pg.columns;
            })
          }
        />
        相邻文本字段分两栏显示
      </label>
      <PageLayout
        key={page.id}
        page={page}
        change={change}
        def={d}
        labels={page.components.map((c) => label(d, c))}
      />
      <SubflowTools
        key={"calls:" + page.id}
        def={d}
        page={page}
        change={change}
      />
      <div className="pageBuilder">
        <div className="componentShelf">
          <h3>组件库</h3>
          <small>点击添加，或拖到指定位置</small>
          <div className="controlTypes">
            {(Object.keys(controlNames) as Component["type"][]).map((type) => {
              const Symbol = icons[type];
              return (
                <button
                  key={type}
                  disabled={!canCreate(type)}
                  draggable={canCreate(type)}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("application/x-tcw-control", type);
                    startCreate(type);
                  }}
                  onDragEnd={() => startCreate(undefined)}
                  aria-label={
                    type === "input" ? "新建文本字段" : controlNames[type]
                  }
                  title={
                    type === "input"
                      ? "新建文本字段"
                      : "添加" + controlNames[type]
                  }
                  onClick={() => insert(type)}
                >
                  <Symbol />
                  {controlNames[type]}
                  <Plus />
                </button>
              );
            })}
          </div>
          <RollBatch p={p} page={page} change={change} reveal={reveal} />
          <div className="sharedBindings">
            <label>
              复用已有数据
              <select
                value={current ? available : ""}
                disabled={!options.length}
                onChange={(e) => setAvailable(e.target.value)}
              >
                <option value="">
                  {options.length ? "选择字段或点数池" : "暂无可复用数据"}
                </option>
                {options.map((c) => {
                  const key = c.type + ":" + binding(c);
                  const used = contains(page, c);
                  return (
                    <option key={key} value={key} disabled={used}>
                      {label(d, c)} · {controlNames[c.type]}
                      {used ? "（已在本页）" : ""}
                    </option>
                  );
                })}
              </select>
            </label>
            <button
              disabled={
                !current ||
                contains(page, current) ||
                page.components.length >= 120
              }
              onClick={() => current && reuse(current)}
            >
              <Link2 />
              复用到本页
            </button>
            <small>复用后各页共享同一份数值和设置。</small>
          </div>
        </div>
        <div
          ref={tray}
          className={"componentTray" + (creating ? " creating" : "")}
        >
          <small>
            本页组件 · {page.components.length}
            　拖动手柄排序，拖至页签可跨页移动。
          </small>
          {page.components.map((c, j) => {
            const owner = owners.get(controlKey(c));
            const f = d.model.fields.findIndex((x) => x.id === binding(c)),
              field = d.model.fields[f];
            return (
              <div
                className="formCard componentCard"
                data-anchor={
                  c.type === "summary"
                    ? undefined
                    : (c.type === "pool" ? "pool:" : "field:") + binding(c)
                }
                data-control={c.type}
                role="group"
                aria-label={
                  c.type === "summary"
                    ? controlNames.summary
                    : controlNames[c.type] + " · " + label(d, c)
                }
                tabIndex={-1}
                key={
                  page.id +
                  ":" +
                  c.type +
                  ":" +
                  binding(c) +
                  (c.type === "summary" ? j : "")
                }
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (creating) insert(creating, j);
                  else if (dragged !== undefined) move(dragged, j);
                  drag(undefined);
                }}
              >
                <div className="row cardToolbar">
                  <span
                    title="拖动排序或移至其他页面"
                    className="grip"
                    draggable
                    onDragEnd={() => drag(undefined)}
                    onDragStart={(e) => {
                      drag(j);
                      e.dataTransfer.setData(
                        "application/x-tcw-component",
                        String(j),
                      );
                    }}
                  >
                    <GripVertical />
                  </span>
                  <b>{controlNames[c.type]}</b>
                  <small title={binding(c)}>{binding(c)}</small>
                  <span className="space" />
                  <select
                    className="movePage"
                    disabled={!!owner}
                    aria-label={"移动" + label(d, c) + "到页面"}
                    value=""
                    onChange={(e) => transfer(j, e.target.value)}
                  >
                    <option value="" disabled>
                      移至页面…
                    </option>
                    {d.pages
                      .filter((pg) => accepts(pg, j))
                      .map((pg) => (
                        <option key={pg.id} value={pg.id}>
                          {pg.title || pg.id}
                        </option>
                      ))}
                  </select>
                  <button
                    aria-label={"上移" + label(d, c)}
                    disabled={!j}
                    onClick={() => move(j, j - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label={"下移" + label(d, c)}
                    disabled={j === page.components.length - 1}
                    onClick={() => move(j, j + 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    aria-label={"移除" + label(d, c)}
                    disabled={!!owner}
                    title={
                      owner
                        ? "请先编辑子流程「" + owner.title + "」或解除调用"
                        : undefined
                    }
                    onClick={() =>
                      change((p) => {
                        p.def.pages[i].components.splice(j, 1);
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
                {owner && (
                  <small className="sfBadge">
                    子流程 · {owner.title}　移除或跨页移动前请先解除调用
                  </small>
                )}
                {c.type === "pool" && (
                  <PoolSettings p={p} change={change} id={c.bind} />
                )}
                {c.type === "summary" && (
                  <small>
                    自动展示已填写的字段和数值项总值，随角色数据更新。
                  </small>
                )}
                {field && c.type !== "summary" && c.type !== "pool" && (
                  <>
                    <div
                      className={
                        "formPair " + (field.type === "text" ? "textProps" : "")
                      }
                    >
                      <label>
                        字段名称
                        <input
                          maxLength={100}
                          value={field.label}
                          onChange={(e) =>
                            change((p) => {
                              p.def.model.fields[f].label = e.target.value;
                            })
                          }
                        />
                      </label>
                      {field.type !== "roll" && (
                        <label>
                          字段类型
                          <select
                            value={field.type}
                            title={
                              usesParameter(d, field.id)
                                ? "此字段已绑定在子流程中，请先调整关联入口。"
                                : field.type === "text" && choiceFull
                                  ? "掷骰与选项列表合计最多 120 个"
                                  : undefined
                            }
                            disabled={
                              usesParameter(d, field.id) ||
                              (field.type === "text" && choiceFull) ||
                              (field.type === "choice" &&
                                !!(field.lookup || field.deck)) ||
                              !!cardUses(d, { kind: "choice", id: field.id })
                                .length
                            }
                            aria-label={"字段类型 · " + field.label}
                            onChange={(e) => {
                              const affected = optionUses(d, field.id);
                              const warnings = [];
                              if (affected.length)
                                warnings.push(
                                  "解除 " +
                                    affected.length +
                                    " 项关联（" +
                                    affected.join("、") +
                                    "），原数据表保留",
                                );
                              if (field.id === d.model.nameField)
                                warnings.push(
                                  "取消当前角色名来源，可到工程信息重新指定",
                                );
                              if (
                                d.pages.filter((pg) =>
                                  pg.components.some(
                                    (c) =>
                                      c.type !== "summary" &&
                                      c.bind === field.id,
                                  ),
                                ).length > 1
                              )
                                warnings.push("同步更新复用此字段的所有页面");
                              if (
                                warnings.length &&
                                !window.confirm(
                                  "切换类型将" +
                                    warnings.join("。") +
                                    "。普通文本 PDF 绑定保留。继续吗？",
                                )
                              )
                                return;
                              const type = e.target.value as "text" | "choice";
                              change(({ def }) =>
                                changeFieldType(def, field.id, type),
                              );
                              reveal(j);
                            }}
                          >
                            <option value="text">文本输入</option>
                            <option value="choice">选项列表</option>
                          </select>
                          {usesParameter(d, field.id) && (
                            <small>
                              此字段用于子流程绑定。请先在「复用与管理」中调整关联入口，再更换类型。
                            </small>
                          )}
                        </label>
                      )}
                      {field.type === "text" && (
                        <label>
                          字符上限
                          <input
                            type="number"
                            value={field.limit}
                            min="1"
                            max="500"
                            onChange={(e) =>
                              change((p) => {
                                const a = p.def.model.fields[f];
                                if (a.type === "text")
                                  a.limit = numberValue(e.target.value, 1, 500);
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                    {c.type === "choice" && (
                      <ChoiceSettings p={p} change={change} id={c.bind} />
                    )}
                    {c.type === "roll" && (
                      <RollSettings
                        p={p}
                        change={change}
                        id={c.bind}
                        pageId={page.id}
                      />
                    )}
                    {page.columns === 2 && c.type === "input" && (
                      <label className="studioCheck">
                        <input
                          type="checkbox"
                          aria-label={label(d, c) + "独占一行"}
                          checked={!!c.wide}
                          onChange={(e) =>
                            change((next) => {
                              const item = next.def.pages[i].components[j];
                              if (item.type !== "input") return;
                              if (e.target.checked) {
                                requireSpec(next.def, "0.2.1");
                                item.wide = true;
                              } else delete item.wide;
                            })
                          }
                        />
                        独占一行
                      </label>
                    )}
                    <label className="studioCheck">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) =>
                          change((p) => {
                            const current = p.def.model.fields[f];
                            current.required = e.target.checked;
                            if (
                              !current.required &&
                              current.type === "choice"
                            ) {
                              delete current.minSelections;
                              if (current.groupBy) {
                                delete current.groupBy.min;
                                for (const item of current.groupBy.limits ?? [])
                                  item.min = 0;
                              }
                            }
                          })
                        }
                      />
                      {field.type === "choice" && field.deck
                        ? "必须抽取或确认空堆"
                        : "必填"}
                    </label>
                  </>
                )}
              </div>
            );
          })}
          <div
            className="componentDrop"
            onDragOver={(e) => {
              if (creating || dragged !== undefined) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (creating) insert(creating);
              else if (dragged !== undefined)
                move(dragged, page.components.length - 1);
              drag(undefined);
            }}
          >
            <Plus />
            {page.components.length
              ? "拖到这里添加至页尾"
              : "从组件库点击或拖入第一个组件"}
          </div>
          {unplaced.length > 0 && (
            <div className="unplaced">
              <b>未放置 · {unplaced.length}</b>
              <small>移除组件会保留原数据。重新放置可继续编辑。</small>
              {unplaced.map((c) => (
                <div
                  className="row"
                  key={c.type + ":" + binding(c)}
                  data-anchor={
                    (c.type === "pool" ? "pool:" : "field:") + binding(c)
                  }
                >
                  <span>{label(d, c)}</span>
                  <span className="space" />
                  <button
                    disabled={page.components.length >= 120}
                    onClick={() => reuse(c)}
                  >
                    放到本页
                  </button>
                  <button
                    aria-label={"彻底删除" + label(d, c)}
                    disabled={
                      !!cardReferences(c).length ||
                      (c.type === "roll" && !!budgetUsers(c.bind).length)
                    }
                    onClick={() => {
                      if (
                        window.confirm(
                          "彻底删除「" +
                            label(d, c) +
                            "」及相关映射、选项加值和条件？数据表会保留。相关公式将改用首项。可撤销。",
                        )
                      )
                        change(({ def }) => removeDefinition(def, c));
                    }}
                  >
                    <Trash2 />
                  </button>
                  {cardReferences(c).length > 0 && (
                    <small>
                      删除前，请先解除 {cardReferences(c).join("、")} 中的引用。
                    </small>
                  )}
                  {c.type === "roll" && budgetUsers(c.bind).length > 0 && (
                    <small>
                      删除前，请先更换「
                      {budgetUsers(c.bind)
                        .map((pool) => pool.label)
                        .join("、")}
                      」的预算骰点来源。
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
