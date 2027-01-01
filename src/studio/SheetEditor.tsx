import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  LayoutGrid,
  Table2,
  List,
  Plus,
  Trash2,
  Monitor,
  Smartphone,
  MonitorSmartphone,
  Columns2,
  PanelTop,
  Palette,
  Layers3,
  Undo2,
  PanelsTopLeft,
  Eye,
  ChevronRight,
  Type,
} from "lucide-react";
import type { CardLayout, CardSection, CardItem } from "../contracts";
import { titleField } from "../data";
import {
  cardSources,
  visibleSections,
  sectionName,
  itemKey,
} from "../characterSheet";
import { CharacterCard } from "../CharacterCard";
import { CardReader } from "../CardReader";
import { testLabel, minimumCardSpec } from "../characterTests";
import { type Project, type Change, requireSpec, uid } from "./project";
import {
  blankSection,
  suggestedSheet,
  sheetFromPages,
  missingSources,
  sectionKeys,
  setSpotlight,
} from "./cardDesign";
import { CardPicker } from "./CardPicker";
import { CharacterCondition } from "./CharacterCondition";
import { CardEntries } from "./CardEntries";
import { previewDraft, type Sample } from "./trial";
import "./sheetEditor.css";
import { StyleEditor } from "./StyleEditor";
import { GridEditor } from "./GridEditor";
import { gridTables, gridInPlace } from "./gridDesign";
import { gridSource } from "../cardGrid";
import { ProfileEditor } from "./ProfileEditor";
import { syncProfiles } from "./profileDesign";
import { CanvasEditor } from "./CanvasEditor";
import { syncCanvas } from "./canvasDesign";

type Props = {
  p: Project;
  change: Change;
  sample?: Sample;
  initial?: string;
  run: () => void;
  ready: boolean;
  info: () => void;
};
export function SheetEditor({
  p,
  change,
  sample,
  initial,
  run,
  ready,
  info,
}: Props) {
  const d = p.def;
  const sheet = d.model.sheet;
  const [current, select] = useState(initial);
  const [phone, narrow] = useState(false);
  const [preview, showPreview] = useState(false);
  const [arranging, arrange] = useState<CardLayout>();
  const [styling, openStyle] = useState(false);
  const [profiling, openProfiles] = useState(false);
  const [gridMode, showGrid] = useState<"insert" | "edit">();
  const canvas = sheet?.canvas;
  const free = !!canvas && !canvas.flow;
  const [picking, chooseSource] = useState<"split" | "single">();
  const [demo, placeholder] = useState(false);
  const [dragged, drag] = useState<number>();
  const editArea = useRef<HTMLDivElement>(null);
  const compactMode = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const position = Math.max(
    0,
    sheet?.sections.findIndex((s) => s.id === current) ?? 0,
  );
  const section = sheet?.sections[position];
  const example = sheet ?? suggestedSheet(d);
  const trial = previewDraft(d, sample);
  const live = !demo && sheet ? trial : undefined;
  const sources = live ? { def: d, draft: live } : undefined;
  const parts = visibleSections(d, example, live);
  const index = cardSources(d);
  const unused = sheet ? missingSources(d, sheet) : [];
  const hasData = index.sources.size > 0;
  const single = section?.layout === "spotlight";
  const tableView = section?.layout === "table";
  const hasNumbers = gridTables(d).length > 0;
  const full = !!sheet && sheet.sections.length >= 32;
  const split =
    !single &&
    !!section &&
    (section.items.length > 1 || section.items[0]?.kind === "table");
  const value = single ? section?.items[0] : undefined;
  const nameId = titleField(d)?.id;
  const nameSource = nameId && index.sources.get("field:" + nameId)?.item;
  function spotlight(item?: CardItem) {
    const id = uid("section");
    change(({ def }) => {
      setSpotlight(def, position, item, id);
    });
    chooseSource(undefined);
    if (split) pick(id);
  }
  function format(layout: "list" | "tiles") {
    if (
      tableView &&
      !window.confirm(
        "改为" +
          (layout === "tiles" ? "卡片" : "列表") +
          "将移除表格列设置，保留原表数据和最终值。可以撤销。",
      )
    )
      return;
    update((s) => {
      if (s.grid?.columns.some((c) => c.kind === "description"))
        s.details = true;
      delete s.grid;
      if (!s.title?.trim()) s.title = sectionName(s, index).slice(0, 100);
      s.layout = layout;
    });
  }
  function replace(next?: CardLayout) {
    if (
      !next &&
      !window.confirm(
        "恢复通用展示会移除自定义布局。角色数据、成卡校验和 PDF 映射保留，可用撤销恢复布局。",
      )
    )
      return;
    change(({ def }) => {
      if (next) {
        def.model.sheet = next;
        requireSpec(def, minimumCardSpec(def));
      } else delete def.model.sheet;
    });
    select(next?.sections[0].id);
  }
  function patch(fn: (sheet: CardLayout) => void) {
    change(({ def }) => {
      fn(def.model.sheet!);
      syncCanvas(def.model.sheet!);
      syncProfiles(def.model.sheet!);
    });
  }
  function update(fn: (value: CardSection) => void) {
    patch((layout) => fn(layout.sections[position]));
  }
  function move(from: number, to: number) {
    if (from === to || !sheet?.sections[to] || !sheet.sections[from]) return;
    select(sheet.sections[from].id);
    patch((layout) =>
      layout.sections.splice(to, 0, layout.sections.splice(from, 1)[0]),
    );
  }
  function pick(id: string) {
    showPreview(false);
    select(id);
    requestAnimationFrame(() =>
      editArea.current?.scrollIntoView({ block: "nearest" }),
    );
  }
  function insert() {
    const next = blankSection(uid("section"));
    patch((s) => s.sections.push(next));
    pick(next.id);
  }
  useEffect(() => {
    if (initial) {
      showPreview(false);
      select(initial);
    }
  }, [initial]);
  useEffect(() => {
    const part = card.current?.querySelector(".selectedSection");
    if (!part || !card.current) return;
    const view = card.current.getBoundingClientRect();
    const rect = part.getBoundingClientRect();
    if (rect.top < view.top || rect.bottom > view.bottom)
      card.current.scrollTop += rect.top - view.top - 12;
  }, [section?.id]);
  function toggle(key: "wide" | "details" | "hideEmpty", name: string) {
    return (
      <label className="studioCheck">
        <input
          type="checkbox"
          checked={!!section?.[key]}
          onChange={(e) =>
            update((s) => {
              if (e.target.checked) s[key] = true;
              else delete s[key];
            })
          }
        />
        {name}
      </label>
    );
  }
  return (
    <div className="cardBuilder">
      {gridMode && sheet && section && hasNumbers && (
        <GridEditor
          definition={d}
          sheet={sheet}
          section={section}
          live={live}
          insert={gridMode === "insert"}
          finish={(value) => {
            if (value) {
              change(({ def }) => {
                const layout = def.model.sheet!;
                if (value.id === section.id) layout.sections[position] = value;
                else layout.sections.push(value);
                syncCanvas(layout);
                syncProfiles(layout);
                requireSpec(def, minimumCardSpec(def));
              });
              pick(value.id);
            }
            showGrid(undefined);
          }}
        />
      )}
      {profiling && sheet && section && (
        <ProfileEditor
          definition={d}
          sheet={sheet}
          selected={section.id}
          parts={parts}
          live={!!live}
          finish={(updated, id) => {
            if (updated)
              change(({ def }) => {
                def.model.sheet = updated;
                requireSpec(def, minimumCardSpec(def));
              });
            if (id) select(id);
            openProfiles(false);
          }}
        />
      )}
      {styling && sheet && section && (
        <StyleEditor
          definition={d}
          sheet={sheet}
          selected={position}
          live={live}
          finish={(updated, id) => {
            if (updated)
              change(({ def }) => {
                def.model.sheet = updated;
                requireSpec(def, minimumCardSpec(def));
              });
            if (id) select(id);
            openStyle(false);
          }}
        />
      )}
      {arranging && (
        <CanvasEditor
          def={d}
          sheet={arranging}
          live={live ? parts : undefined}
          selected={section?.id}
          finish={(board, id, edit) => {
            if (board && JSON.stringify(board) !== JSON.stringify(canvas))
              change(({ def }) => {
                if (!def.model.sheet)
                  def.model.sheet = structuredClone(arranging);
                def.model.sheet.canvas = board;
                requireSpec(def, "0.2.30");
              });
            arrange(undefined);
            if (id) {
              if (edit) pick(id);
              else select(id);
            }
          }}
        />
      )}
      <div className="cardBuilderTitle row">
        <h2>成卡展示</h2>
        <span className="tag">
          {free ? "自由排版" : sheet ? "自定义角色卡" : "通用总览"}
        </span>
        <span className="space" />
        <button onClick={info} title="在工程信息中设置角色名与副标题">
          名称与副标题
          <ChevronRight />
        </button>
        {sheet && (
          <button onClick={() => replace()}>
            <Undo2 />
            恢复通用展示
          </button>
        )}
      </div>
      <div
        className="sheetSwitch sheetMode"
        ref={compactMode}
        role="group"
        aria-label="成卡工作区"
      >
        <button aria-pressed={!preview} onClick={() => showPreview(false)}>
          <PanelsTopLeft />
          布局设置
        </button>
        <button aria-pressed={preview} onClick={() => showPreview(true)}>
          <Eye />
          成卡预览
        </button>
      </div>
      <div className="sheetDesk" data-preview={preview}>
        <div className="sheetSettings">
          {sheet && section ? (
            <>
              <div className="sheetBlock">
                <div className="ceLaunch">
                  <button onClick={() => openStyle(true)}>
                    <Palette />
                    分组样式
                  </button>
                  <button onClick={() => openProfiles(true)}>
                    <MonitorSmartphone />
                    窄屏排版
                  </button>
                  <button className="primary" onClick={() => arrange(sheet)}>
                    <PanelsTopLeft />
                    {canvas ? "编辑自由画布" : "自由画布"}
                  </button>
                  {canvas && (
                    <button
                      onClick={() =>
                        patch((s) => {
                          if (free) s.canvas!.flow = true;
                          else delete s.canvas!.flow;
                        })
                      }
                    >
                      {free ? "改用自动分栏" : "启用自由画布"}
                    </button>
                  )}
                </div>
                <small>
                  {free
                    ? "当前画布 " +
                      canvas!.width +
                      " × " +
                      canvas!.height +
                      "。下方设置决定基础阅读顺序。手机和平板可另设窄屏排版。"
                    : canvas
                      ? "自由画布已保留，可随时启用。"
                      : "拖动分组、调整尺寸与图层。应用后使用规约 0.2.30。"}
                </small>
                <div className="row">
                  <b>{free ? "顺序阅读" : "布局"}</b>
                  <span className="space" />
                  <div
                    className="sheetSwitch"
                    role="group"
                    aria-label="成卡列数"
                  >
                    <button
                      aria-pressed={sheet.columns === 1}
                      onClick={() => patch((s) => (s.columns = 1))}
                    >
                      <PanelTop />
                      单栏
                    </button>
                    <button
                      aria-pressed={sheet.columns === 2}
                      onClick={() => patch((s) => (s.columns = 2))}
                    >
                      <Columns2 />
                      双栏
                    </button>
                  </div>
                </div>
                <div className="row sheetSectionsHeading">
                  <b>展示分组 · {sheet.sections.length}</b>
                  <span className="space" />
                  {hasNumbers && (
                    <button
                      aria-label="添加数值表格"
                      disabled={full}
                      onClick={() => showGrid("insert")}
                    >
                      <Table2 />
                      添加表格
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={sheet.sections.length >= 32}
                    onClick={insert}
                  >
                    <Plus />
                    添加分组
                  </button>
                </div>
                <div className="sectionList">
                  {sheet.sections.map((s, i) => (
                    <button
                      key={s.id + ":" + i}
                      data-anchor={"sheet:" + s.id}
                      aria-label={"选择分组" + sectionName(s, index)}
                      aria-pressed={i === position}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", s.id);
                        drag(i);
                      }}
                      onDragEnd={() => drag(undefined)}
                      onDragOver={(e) => {
                        if (dragged !== undefined) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        if (dragged !== undefined) {
                          e.preventDefault();
                          move(dragged, i);
                          drag(undefined);
                        }
                      }}
                      onClick={() => select(s.id)}
                    >
                      {s.layout === "table" ? (
                        <Table2 />
                      ) : s.layout === "list" ? (
                        <List />
                      ) : s.layout === "spotlight" ? (
                        <Type />
                      ) : (
                        <LayoutGrid />
                      )}
                      <span>{sectionName(s, index)}</span>
                      {s.when && <small>条件</small>}
                      <small>{sectionKeys(index, s.items).size}</small>
                    </button>
                  ))}
                </div>
              </div>
              <div className="sheetBlock sheetEdit" ref={editArea}>
                <div className="row">
                  <b>分组设置</b>
                  <span className="space" />
                  <button
                    aria-label="上移分组"
                    title="上移分组"
                    disabled={!position}
                    onClick={() => move(position, position - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label="下移分组"
                    title="下移分组"
                    disabled={position === sheet.sections.length - 1}
                    onClick={() => move(position, position + 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    aria-label="删除分组"
                    title="删除分组"
                    onClick={() => {
                      if (sheet.sections.length === 1) return replace();
                      patch((s) => s.sections.splice(position, 1));
                      select(
                        sheet.sections[position - 1]?.id ??
                          sheet.sections[1].id,
                      );
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
                <div
                  className="sheetSwitch sheetFormat"
                  role="group"
                  aria-label="分组样式"
                >
                  <button
                    aria-pressed={section.layout === "list"}
                    onClick={() => format("list")}
                  >
                    <List />
                    列表
                  </button>
                  <button
                    aria-pressed={section.layout === "tiles"}
                    onClick={() => format("tiles")}
                  >
                    <LayoutGrid />
                    卡片
                  </button>
                  <button
                    aria-pressed={tableView}
                    disabled={!hasNumbers || (full && !gridInPlace(d, section))}
                    onClick={() => showGrid("edit")}
                    title={
                      hasNumbers
                        ? "用数值表显示多列数据"
                        : "先在规则数据中添加含可用记录的数值表"
                    }
                  >
                    <Table2 />
                    表格
                  </button>
                  <button
                    aria-pressed={single}
                    disabled={split && sheet.sections.length >= 32}
                    onClick={() => {
                      if (single) return;
                      if (split) chooseSource("split");
                      else spotlight(section.items[0]);
                    }}
                  >
                    <Type />
                    单项特写
                  </button>
                </div>
                {single ? (
                  <small className="spotlightHint">
                    只放大显示一项的值，隐藏分组标题、字段名与说明。
                    {value?.kind === "pool" && "点数池只显示剩余点数。"}
                  </small>
                ) : (
                  <label>
                    分组标题
                    <input
                      maxLength={100}
                      value={section.title ?? ""}
                      onChange={(e) =>
                        update((s) => (s.title = e.target.value))
                      }
                    />
                  </label>
                )}
                {split && sheet.sections.length >= 32 && (
                  <small>分组已满，请先腾出一个分组再拆出特写。</small>
                )}
                <div className="sheetOptions">
                  {sheet.columns === 2 && toggle("wide", "占满一行")}
                  {toggle("hideEmpty", "隐藏空值")}
                  {!single && !tableView && toggle("details", "显示记录说明")}
                </div>
                {picking && (
                  <CardPicker
                    section={section}
                    idx={index}
                    mode={picking}
                    close={() => chooseSource(undefined)}
                    add={(items) => spotlight(items[0])}
                  />
                )}
                {single ? (
                  <div className="cardEntries spotlightSource">
                    <div className="row">
                      <b>特写内容</b>
                      <span className="space" />
                      <button
                        disabled={!hasData}
                        onClick={() => chooseSource("single")}
                      >
                        {value ? "更换内容" : "选择内容"}
                      </button>
                    </div>
                    {value ? (
                      <div className="spotlightSelected">
                        <Type size={17} />
                        <span>
                          <b>
                            {index.sources.get(itemKey(value))?.name ??
                              value.source}
                          </b>
                          <small>
                            {index.sources.get(itemKey(value))?.group ??
                              "来源失效"}
                          </small>
                        </span>
                        <button
                          aria-label="移除特写内容"
                          onClick={() => spotlight()}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ) : (
                      <small>
                        {hasData
                          ? "选择角色字段、骰点、数值项或点数池。"
                          : "请先在页面布局或规则数据里添加内容。"}
                      </small>
                    )}
                    {nameSource && !value && (
                      <button onClick={() => spotlight(nameSource)}>
                        使用角色名
                      </button>
                    )}
                    {value?.kind === "record" && (
                      <label className="studioCheck">
                        <input
                          type="checkbox"
                          checked={!!value.signed}
                          onChange={(e) =>
                            update((s) => {
                              const entry = s.items[0];
                              if (entry.kind === "record") {
                                if (e.target.checked) entry.signed = true;
                                else delete entry.signed;
                              }
                            })
                          }
                        />
                        正数前显示加号
                      </label>
                    )}
                  </div>
                ) : (
                  <>
                    {tableView ? (
                      <div className="cgBound">
                        <small>
                          {gridSource(d, section)?.name || "数据来源失效"} ·{" "}
                          {(section.grid?.columns.length ?? 0) + 1} 列 · 每页{" "}
                          {section.grid?.pageSize} 行
                        </small>
                        <button
                          onClick={() => showGrid("edit")}
                          disabled={!hasNumbers}
                        >
                          <Table2 />
                          编辑表格
                        </button>
                      </div>
                    ) : (
                      <CardEntries
                        key={section.id}
                        section={section}
                        idx={index}
                        edit={update}
                      />
                    )}
                    <label>
                      分组说明
                      <textarea
                        maxLength={1000}
                        placeholder="选填，可单独作为说明分组"
                        rows={2}
                        value={section.note ?? ""}
                        onChange={(e) =>
                          update((s) => {
                            if (e.target.value) s.note = e.target.value;
                            else delete s.note;
                          })
                        }
                      />
                    </label>
                  </>
                )}
                <CharacterCondition
                  caption="显示条件"
                  d={d}
                  value={section.when}
                  optional="始终显示"
                  set={(when) =>
                    update((s) => {
                      if (when) s.when = when;
                      else delete s.when;
                    })
                  }
                />
                {section.when && (
                  <small className="requirementInfo">
                    {testLabel(d, section.when)} 时显示本组
                  </small>
                )}
              </div>
              {unused.length > 0 && (
                <small className="sheetUnused">
                  还有 {unused.length}{" "}
                  项内容未放入布局，可在「添加内容」中选择。
                </small>
              )}
              <small>
                这里仅改变角色卡的显示。玩家仍能从通用总览和角色资料查看完整数据。
              </small>
            </>
          ) : (
            <div className="sheetBlock sheetStart">
              <div className="sheetStartIcon">
                <PanelsTopLeft size={25} />
              </div>
              <h3>设计保存后的角色卡</h3>
              <p>
                当前使用通用总览。可以按数据类型或车卡页面生成分组，也可以从空白布局或自由画布开始。
              </p>
              <button
                className="primary"
                disabled={!hasData}
                onClick={() => replace(example)}
              >
                <Layers3 />
                按现有数据生成
              </button>
              <button
                disabled={!hasData || !d.pages.length}
                onClick={() => replace(sheetFromPages(d))}
              >
                <PanelsTopLeft />
                按车卡页面生成
              </button>
              <button
                onClick={() =>
                  replace({
                    columns: 2,
                    sections: [blankSection(uid("section"))],
                  })
                }
              >
                <Plus />
                从空白布局开始
              </button>
              <button onClick={() => arrange(sheetFromPages(d))}>
                <PanelsTopLeft />
                从自由画布开始
              </button>
              <small>
                画布先按页面放入已有内容，可移动和调整大小。应用前可取消，原展示不变。
              </small>
              {!hasData && (
                <small>
                  先在页面布局添加字段，或在规则数据新建数值表，就能自动生成。
                </small>
              )}
              {hasData && !!d.pages.length && (
                <small>
                  按页面生成时，角色名使用单项特写，复用的字段只放一次。成卡后隐藏空项和空分组。分组超过
                  32 个时，末尾内容会合并展示。
                </small>
              )}
              <small>
                编辑、导出和版本历史由工坊保留。成卡布局与 PDF 映射分别设置。
              </small>
            </div>
          )}
          <button
            className="sheetJump"
            onClick={() => {
              showPreview(true);
              requestAnimationFrame(() => {
                compactMode.current?.scrollIntoView({ block: "start" });
                compactMode.current
                  ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
                  ?.focus({ preventScroll: true });
              });
            }}
          >
            <Eye />
            查看成卡预览
          </button>
        </div>
        <div className="sheetPreview">
          <div className="row sheetPreviewTop">
            <Eye />
            <b>{sheet ? "成卡预览" : "建议布局"}</b>
            <span className="space" />
            <CardReader
              preview
              phone={phone}
              live={!!live}
              sources={sources}
              sheet={example}
              sections={parts}
            />
            <div className="sheetSwitch" role="group" aria-label="成卡预览宽度">
              <button aria-pressed={!phone} onClick={() => narrow(false)}>
                <Monitor />
                自适应
              </button>
              <button aria-pressed={phone} onClick={() => narrow(true)}>
                <Smartphone />
                手机
              </button>
            </div>
          </div>
          <div className="row sheetExample">
            {trial && sheet ? (
              <label className="studioCheck">
                <input
                  type="checkbox"
                  checked={!!live}
                  onChange={(e) => placeholder(!e.target.checked)}
                />
                使用上次试跑结果
              </label>
            ) : (
              <small>
                {sample?.cardData && !trial
                  ? "规则已修改，请重新试跑。"
                  : "预览显示基础值和占位符。试跑完成后可查看实际结果。"}
              </small>
            )}
            <span className="space" />
            <button disabled={!ready} onClick={run}>
              开始试跑
            </button>
          </div>
          <div className="sheetScroll" ref={card}>
            <div className={"sheetFrame" + (phone ? " phone" : "")}>
              {parts.length ? (
                <CharacterCard
                  sheet={example}
                  sources={sources}
                  sections={parts}
                  design={
                    sheet ? { selected: section?.id, select: pick } : undefined
                  }
                />
              ) : (
                <p>本次试跑的角色没有可见分组，将使用通用总览。</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
