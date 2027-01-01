import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Smartphone,
  Tablet,
  MonitorSmartphone,
  Check,
  ArrowDown,
  ArrowUp,
  X,
  RotateCcw,
  Copy,
  Redo2,
  Undo2,
  Settings2,
  ChevronsDown,
  EyeOff,
  Columns2,
} from "lucide-react";
import {
  profileLimits,
  type CardLayout,
  type Definition,
  type ProfileGroup,
  type ProfileKind,
  type ReadingProfile,
} from "../contracts";
import type { VisibleSection } from "../characterSheet";
import { cardSources, sectionName } from "../characterSheet";
import { useSampleText } from "./spotlightPreview";
import { CharacterCard } from "../CharacterCard";
import { devices, deviceName, profileIssue, profileAt } from "../cardProfiles";
import { newProfile } from "./profileDesign";
import "./styleEditor.css";
import "./profileEditor.css";
type Props = {
  definition: Definition;
  sheet: CardLayout;
  selected: string;
  parts: VisibleSection[];
  live: boolean;
  finish: (updated?: CardLayout, id?: string) => void;
};
const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);
const regular = { phone: 360, tablet: 768 };
function Size({
  name,
  value,
  limit,
  onChange,
}: {
  name: string;
  value: number;
  limit: { min: number; max: number };
  onChange: (n: number) => void;
}) {
  const [draft, enter] = useState<string>();
  return (
    <span className="cpNumber">
      <input
        type="number"
        aria-label={name}
        min={limit.min}
        max={limit.max}
        value={draft ?? value}
        onChange={(e) => enter(e.target.value)}
        onBlur={() => {
          if (draft?.trim() && Number.isFinite(Number(draft)))
            onChange(
              Math.max(
                limit.min,
                Math.min(limit.max, Math.round(Number(draft))),
              ),
            );
          enter(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            enter(undefined);
          }
        }}
      />
      px
    </span>
  );
}
export function ProfileEditor({
  definition,
  sheet,
  selected,
  live,
  parts,
  finish,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [work, set] = useState(sheet);
  const { samples, sampleText, sampleInput, clear } = useSampleText(live);
  const undo = useRef<CardLayout[]>([]),
    redo = useRef<CardLayout[]>([]);
  const first =
    sheet.responsive?.tablet && !sheet.responsive.phone ? "tablet" : "phone";
  const [kind, choose] = useState<ProfileKind>(first);
  const [width, setWidth] = useState(
    Math.min(regular[first], sheet.responsive?.[first]?.maxWidth ?? Infinity),
  );
  const [available, measure] = useState(0);
  const [selectedId, pick] = useState(selected);
  const [fit, autoFit] = useState(true);
  const [resetPreview, reset] = useState(0);
  const index = useMemo(() => cardSources(definition), [definition]);
  const settings = work.responsive?.[kind];
  const match = profileAt(work.responsive, width);
  const other = kind === "phone" ? "tablet" : "phone";
  const peer = work.responsive?.[other];
  const label = deviceName[kind],
    limit = profileLimits[kind];
  const changed = !same(sheet, work);
  const section =
    work.sections.find((s) => s.id === selectedId) ?? work.sections[0];
  const entry = settings?.groups.find((g) => g.section === section.id);
  const byId = new Map(work.sections.map((s) => [s.id, s]));
  const visible = new Set(parts.map((p) => p.section.id));
  const problem = profileIssue(work);
  const scale = fit && available ? Math.min(1, available / width) : 1;
  const display = parts.map(sampleText);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useLayoutEffect(() => {
    const el = holder.current!;
    const observer = new ResizeObserver(([e]) => measure(e.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  function discard() {
    if (!changed || window.confirm("舍弃这次窄屏排版修改？原工程不会改变。"))
      finish();
  }
  function mutate(fn: (w: CardLayout) => void) {
    const next = structuredClone(work);
    fn(next);
    if (same(next, work)) return;
    undo.current.push(work);
    if (undo.current.length > 60) undo.current.shift();
    redo.current = [];
    set(next);
    reset((n) => n + 1);
  }
  function travel(forward: boolean) {
    const prev = (forward ? redo : undo).current.pop();
    if (!prev) return;
    (forward ? undo : redo).current.push(work);
    set(prev);
    reset((n) => n + 1);
  }
  function edit(fn: (config: ReadingProfile) => void) {
    mutate((w) => fn(w.responsive![kind]!));
  }
  function update(fn: (g: ProfileGroup) => void) {
    edit((config) => fn(config.groups.find((g) => g.section === section.id)!));
  }
  function switchTo(k: ProfileKind) {
    choose(k);
    setWidth(Math.min(regular[k], work.responsive?.[k]?.maxWidth ?? Infinity));
    reset((n) => n + 1);
  }
  function enable(copy = false) {
    if (
      settings &&
      copy &&
      !window.confirm(
        "将" +
          otherLabel +
          "排版复制到" +
          label +
          "，覆盖当前顺序和分组设置？宽度上限保持不变。",
      )
    )
      return;
    const next = newProfile(work, kind);
    if (copy && peer) {
      next.groups = structuredClone(peer.groups);
      next.columns = peer.columns;
      next.maxWidth = settings?.maxWidth ?? next.maxWidth;
    }
    mutate((w) => {
      (w.responsive ??= {})[kind] = next;
    });
    setWidth(Math.min(regular[kind], next.maxWidth));
  }
  function disable() {
    if (
      !window.confirm("移除" + label + "排版？其他排版和全部角色内容都会保留。")
    )
      return;
    mutate((w) => {
      delete w.responsive![kind];
      if (!w.responsive?.[other]) delete w.responsive;
    });
  }
  function move(i: number, offset: number) {
    if (!settings?.groups[i + offset]) return;
    pick(settings.groups[i].section);
    edit((config) =>
      config.groups.splice(i + offset, 0, config.groups.splice(i, 1)[0]),
    );
  }
  const otherLabel = deviceName[other];
  return createPortal(
    <dialog
      className="styleEditor cpEditor"
      aria-label="窄屏排版"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        discard();
      }}
    >
      <div className="csTop">
        <b>
          <MonitorSmartphone />
          窄屏排版
        </b>
        <button
          disabled={!undo.current.length}
          onClick={() => travel(false)}
          aria-label="撤销窄屏修改"
          title="撤销窄屏修改"
        >
          <Undo2 />
        </button>
        <button
          disabled={!redo.current.length}
          onClick={() => travel(true)}
          aria-label="重做窄屏修改"
          title="重做窄屏修改"
        >
          <Redo2 />
        </button>
        <span className="space" />
        <button onClick={discard} aria-label="取消窄屏修改">
          <X />
          <span>取消</span>
        </button>
        <button
          className="primary"
          disabled={!changed || !!problem}
          onClick={() => finish(work, section.id)}
        >
          <Check />
          应用排版
        </button>
      </div>
      <div className="csLayout">
        <div className="csOptions">
          <div className="csTabs">
            {devices.map((k) => (
              <button
                key={k}
                aria-label={"编辑" + deviceName[k] + "排版"}
                aria-pressed={kind === k}
                onClick={() => switchTo(k)}
              >
                {k === "phone" ? <Smartphone /> : <Tablet />}
                {deviceName[k]}
                <small>
                  {work.responsive?.[k]
                    ? work.responsive[k]!.maxWidth + " px"
                    : "未启用"}
                </small>
              </button>
            ))}
          </div>
          {!settings ? (
            <div className="cpIntro">
              <MonitorSmartphone />
              <h3>单独设计{label}阅读顺序</h3>
              <p>
                把常用分组移到前面，长内容可以先收起。共用原有数据、条件和样式，随时可切回原排版。
              </p>
              <button className="primary" onClick={() => enable()}>
                启用{label}排版
              </button>
              {peer && (
                <button onClick={() => enable(true)}>
                  <Copy />从{otherLabel}复制
                </button>
              )}
              <small>
                按角色卡的实际可用宽度生效。同时符合两种设置时优先使用手机排版。
              </small>
            </div>
          ) : (
            <>
              <div className="cpLimits">
                <label>
                  宽度上限
                  <Size
                    name="宽度上限"
                    key={kind}
                    value={settings.maxWidth}
                    limit={limit}
                    onChange={(n) => {
                      edit((c) => (c.maxWidth = n));
                      if (width > n) setWidth(n);
                    }}
                  />
                </label>
                <label>
                  栏数
                  <select
                    aria-label="窄屏栏数"
                    value={settings.columns}
                    onChange={(e) =>
                      edit((c) => (c.columns = Number(e.target.value) as 1 | 2))
                    }
                  >
                    <option value="1">单栏</option>
                    <option value="2">双栏</option>
                  </select>
                </label>
              </div>
              <small>
                卡片宽度
                {kind === "tablet" && work.responsive?.phone
                  ? "大于 " + work.responsive.phone.maxWidth + " 且"
                  : ""}
                不超过 {settings.maxWidth} px 时生效。低于 340 px 自动单栏。
              </small>
              <div className="cpHeader">
                <b>分组顺序</b>
                <button
                  onClick={() =>
                    edit((c) => {
                      const rows = new Map(c.groups.map((g) => [g.section, g]));
                      c.groups = work.sections.map((s) => rows.get(s.id)!);
                    })
                  }
                >
                  <RotateCcw />
                  恢复原顺序
                </button>
              </div>
              <div className="cpOrder">
                {settings.groups.map((row, i) => {
                  const s = byId.get(row.section)!;
                  const name = sectionName(s, index);
                  return (
                    <div key={s.id} data-current={s.id === section.id}>
                      <button
                        aria-pressed={s.id === section.id}
                        aria-label={"设置分组" + name}
                        onClick={() => pick(s.id)}
                      >
                        <span>{i + 1}</span>
                        <b>{name}</b>
                        {row.folded && <ChevronsDown aria-label="初始收起" />}
                        {(row.wide ?? s.wide) && settings.columns === 2 && (
                          <Columns2 aria-label="跨栏" />
                        )}
                        {!visible.has(s.id) && (
                          <EyeOff aria-label="本次试跑隐藏" />
                        )}
                      </button>
                      <button
                        aria-label={"上移" + name}
                        title={"上移" + name}
                        disabled={!i}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        aria-label={"下移" + name}
                        title={"下移" + name}
                        disabled={i === settings.groups.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown />
                      </button>
                    </div>
                  );
                })}
              </div>
              {entry && (
                <>
                  <div className="cpHeader">
                    <b>
                      <Settings2 />
                      {sectionName(section, index)}
                    </b>
                    <button
                      disabled={Object.keys(entry).length === 1}
                      onClick={() =>
                        update((g) => {
                          delete g.layout;
                          delete g.wide;
                          delete g.folded;
                        })
                      }
                    >
                      重置本组
                    </button>
                  </div>
                  {!visible.has(section.id) && (
                    <small className="csTip">
                      当前试跑未显示这一组。排版不会改变显示条件。
                    </small>
                  )}
                  {settings.columns === 2 && (
                    <label>
                      占宽
                      <select
                        aria-label="本组占宽"
                        value={
                          entry.wide === undefined
                            ? "auto"
                            : entry.wide
                              ? "wide"
                              : "narrow"
                        }
                        onChange={(e) =>
                          update((g) => {
                            if (e.target.value === "auto") delete g.wide;
                            else g.wide = e.target.value === "wide";
                          })
                        }
                      >
                        <option value="auto">
                          跟随原版 · {section.wide ? "跨栏" : "单栏"}
                        </option>
                        <option value="wide">跨栏</option>
                        <option value="narrow">单栏</option>
                      </select>
                    </label>
                  )}
                  {section.layout === "spotlight" ? (
                    <>
                      <small>单项特写始终展开，使用原来的特写样式。</small>
                      {visible.has(section.id) && sampleInput(section.id)}
                    </>
                  ) : (
                    <>
                      {section.layout === "table" ? (
                        <small>表格会随宽度换行，所有列都会保留。</small>
                      ) : (
                        <label>
                          展示方式
                          <select
                            aria-label="本组展示方式"
                            value={entry.layout ?? "auto"}
                            onChange={(e) =>
                              update((g) => {
                                const x = e.target.value;
                                if (x === "auto") delete g.layout;
                                else g.layout = x as "tiles" | "list";
                              })
                            }
                          >
                            <option value="auto">
                              跟随原版 ·{" "}
                              {section.layout === "tiles" ? "卡片" : "列表"}
                            </option>
                            <option value="tiles">卡片</option>
                            <option value="list">列表</option>
                          </select>
                        </label>
                      )}
                      <label className="cpFold">
                        <input
                          type="checkbox"
                          checked={!!entry.folded}
                          onChange={(e) =>
                            update((g) => {
                              if (e.target.checked) g.folded = true;
                              else delete g.folded;
                            })
                          }
                        />
                        初始收起
                      </label>
                    </>
                  )}
                </>
              )}
              {problem && <p role="alert">{problem.message}</p>}
              <div className="csActions">
                {peer && (
                  <button onClick={() => enable(true)}>
                    <Copy />从{otherLabel}复制
                  </button>
                )}
                <button onClick={disable}>移除{label}排版</button>
              </div>
            </>
          )}
        </div>
        <div className="csPreview">
          <div className="csViewTabs cpControls">
            <b>试读宽度</b>
            <Size
              name="试读宽度"
              value={width}
              limit={{ min: 260, max: 1440 }}
              onChange={setWidth}
            />
            <input
              type="range"
              min="260"
              max="1440"
              aria-label="试读宽度滑杆"
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
            />
            {[320, 390, 768, 1024].map((w) => (
              <button
                key={w}
                aria-label={"试读" + w + "像素"}
                aria-pressed={width === w}
                onClick={() => setWidth(w)}
              >
                {w}
              </button>
            ))}
            <button aria-pressed={fit} onClick={() => autoFit(!fit)}>
              适应窗口
            </button>
          </div>
          <div className="csViewport" ref={holder}>
            <div className="cpPaper" style={{ width, zoom: scale }}>
              {display.length ? (
                <CharacterCard
                  key={resetPreview}
                  sheet={work}
                  sections={display}
                />
              ) : (
                <p>当前试跑没有可见分组。</p>
              )}
            </div>
          </div>
          <div className="csSummary" role="status">
            {clear}
            <b>
              {width} px · {match ? deviceName[match] + "排版" : "原排版"}
            </b>
            {" · " +
              (samples.size ? "试排文字" : live ? "试跑结果" : "示例值") +
              " · 显示 " +
              Math.round(scale * 100) +
              "%"}
            {settings && kind !== match && (
              <span>
                {" "}
                当前宽度不在{label}设置范围内。
                <button onClick={() => switchTo(kind)}>回到{label}宽度</button>
              </span>
            )}
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
