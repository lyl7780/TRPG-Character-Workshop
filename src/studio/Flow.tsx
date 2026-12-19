import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  AppWindow,
  GitBranch,
  BookOpen,
  ShieldCheck,
  Check,
  RotateCw,
  Plus,
  Minus,
  LayoutGrid,
  Link2,
  Unlink,
  ChevronDown,
  X,
  Trash2,
  MousePointer2,
  SquareDashedMousePointer,
} from "lucide-react";
import {
  type Project,
  type Destination,
  type Change,
  type Point,
  type Node,
  ports,
  acceptsLink,
  outlets,
  kind,
  arrange,
  connect,
  addNode,
  detachNode,
  sortPages,
  addPage,
  removePage,
  title,
  uid,
} from "./project";
import { GraphLinks, width, height, type Link } from "./GraphLinks";
import { poolRules } from "../mechanics";
import { CharacterCondition } from "./CharacterCondition";
import { testLabel } from "../characterTests";
const symbols = {
  page: AppWindow,
  notice: BookOpen,
  branch: GitBranch,
  validate: ShieldCheck,
  repair: RotateCw,
  end: Check,
};
export function Flow({
  go,
  p,
  change,
  selectPage,
  selected,
  select,
}: {
  p: Project;
  go: (target: Destination) => void;
  change: Change;
  selectPage: (id: string) => void;
  selected: string;
  select: (id: string) => void;
}) {
  const { def: d } = p;
  const nodes = d.flows.nodes;
  const active = nodes.find((n) => n.id === selected) ?? nodes[0];
  const [menu, toggle] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const [scale, zoom] = useState(0);
  const [base, setBase] = useState(1);
  const [link, setLink] = useState<Link>();
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu && !link) return;
    function dismiss(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Element)) toggle(false);
    }
    function cancel(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (menu) {
        toggle(false);
        picker.current?.querySelector("button")?.focus();
      } else setLink(undefined);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", cancel);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", cancel);
    };
  }, [menu, link]);
  useEffect(() => {
    setLink(undefined);
    toggle(false);
  }, [d]);
  const [temp, preview] = useState<{ id: string; pos: Point }>();
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    start: Point;
    pos?: Point;
  }>(undefined);
  const positions = temp ? { ...p.layout, [temp.id]: temp.pos } : p.layout;
  const w = Math.max(
    850,
    ...Object.values(positions).map((v) => v.x + width + 74),
  );
  const h = Math.max(
    624,
    ...Object.values(positions).map((v) => v.y + height + 54),
  );
  useEffect(() => {
    const el = frame.current!;
    const observer = new ResizeObserver(() =>
      setBase(
        Math.max(0.55, Math.min(1.2, el.clientWidth / w, el.clientHeight / h)),
      ),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [w, h]);
  const factor = scale || base;
  const page =
    active?.type === "page"
      ? d.pages.find((pg) => pg.id === active.page)
      : null;
  const Symbol = active ? symbols[active.type] : AppWindow;
  function attach(id: string, port: string, target: string) {
    const from = nodes.find((n) => n.id === id);
    if (!from || from.type === "end") return;
    if (
      target &&
      !nodes.some(
        (n) => n.id === target && id !== target && acceptsLink(port, n.type),
      )
    )
      return;
    if (((from.out as Record<string, string>)[port] ?? "") !== target)
      change((p) => connect(p.def, id, port, target));
    setLink(undefined);
  }
  function choose(id: string) {
    if (link && link.source !== id) {
      attach(link.source, link.port, id);
      return;
    }
    select(id);
    setLink(undefined);
  }
  const dragClick = useRef(false);
  const outputs = active ? outlets(active) : [];
  const currentTarget =
    active &&
    active.type !== "end" &&
    link &&
    (active.out as Record<string, string>)[link.port];
  function insert(kind: "page" | "notice") {
    const id = uid("step");
    change((p) => addPage(p, active.id, id, kind));
    select(id);
    setLink(undefined);
    zoom(0);
  }
  function createNode(type: Node["type"]) {
    const id = uid("step");
    change((next) => {
      addNode(next, type, id);
      if (link) connect(next.def, link.source, link.port, id);
    });
    select(id);
    setLink(undefined);
    toggle(false);
    zoom(0);
    requestAnimationFrame(() =>
      frame.current
        ?.querySelector('.graphNode[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
  const palette = (
    <div className="nodePalette" role="group" aria-label="节点类型">
      {(Object.keys(kind) as Node["type"][]).map((type) => {
        const Icon = symbols[type];
        return (
          <button
            key={type}
            onClick={() => createNode(type)}
            disabled={
              nodes.length >= 120 || (!!link && !acceptsLink(link.port, type))
            }
          >
            <Icon />
            {kind[type]}
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="flowEditor">
      <div className="graphArea">
        <div className="graphBar">
          <div
            ref={picker}
            className="nodePicker"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
            }}
          >
            <button
              className="addNode"
              aria-expanded={menu}
              disabled={nodes.length >= 120}
              onClick={() => toggle(!menu)}
            >
              <Plus />
              添加节点
              <ChevronDown />
            </button>
            {menu && palette}
          </div>
          <span className="space" />
          <button
            disabled={!nodes.length}
            onClick={() => {
              change((p) => {
                p.layout = arrange(p.def);
              });
              zoom(0);
            }}
          >
            <LayoutGrid />
            自动排列
          </button>
          <button
            aria-label="缩小画布"
            onClick={() => zoom(Math.max(0.4, factor - 0.1))}
          >
            <Minus />
          </button>
          <button title="适应画布" onClick={() => zoom(0)}>
            {Math.round(factor * 100)}%
          </button>
          <button
            aria-label="放大画布"
            onClick={() => zoom(Math.min(1.8, factor + 0.1))}
          >
            <Plus />
          </button>
        </div>
        <div
          className="graphScroll"
          ref={frame}
          onPointerDown={(e) => {
            if (!(e.target as Element).closest("[data-node]"))
              setLink(undefined);
          }}
        >
          {!nodes.length ? (
            <div className="emptyCanvas" inert={menu}>
              <h2>添加第一个节点</h2>
              <p>第一个展示页面会自动设为入口。拖动节点边缘的圆点即可连线。</p>
              {palette}
            </div>
          ) : (
            <>
              <div
                style={{
                  width: w * factor,
                  height: h * factor,
                  position: "relative",
                  margin: "auto",
                }}
              >
                <div
                  className="graphPaper"
                  style={
                    {
                      width: w,
                      height: h,
                      "--hit": Math.min(42, Math.max(28, 26 / factor)) + "px",
                      transform: "scale(" + factor + ")",
                    } as CSSProperties
                  }
                >
                  <GraphLinks
                    def={d}
                    positions={positions}
                    w={w}
                    h={h}
                    link={link}
                    select={select}
                    setLink={setLink}
                    attach={attach}
                  />
                  {nodes.map((n) => {
                    const Icon = symbols[n.type],
                      pos = positions[n.id] ?? { x: 0, y: 0 };
                    return (
                      <button
                        key={n.id}
                        data-node={n.id}
                        aria-label={"节点 " + title(d, n)}
                        aria-pressed={n.id === active.id}
                        style={{ left: pos.x, top: pos.y, width, height }}
                        className={
                          "graphNode " +
                          n.type +
                          (link && link.source !== n.id
                            ? acceptsLink(link.port, n.type)
                              ? " candidate"
                              : " unavailable"
                            : "")
                        }
                        onClick={(e) => {
                          if (!dragClick.current || e.detail === 0)
                            choose(n.id);
                          dragClick.current = false;
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          dragClick.current = false;
                          if (link) return;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          drag.current = {
                            id: n.id,
                            x: e.clientX,
                            y: e.clientY,
                            start: pos,
                          };
                        }}
                        onPointerMove={(e) => {
                          const a = drag.current;
                          if (!a || a.id !== n.id) return;
                          if (
                            Math.hypot(e.clientX - a.x, e.clientY - a.y) < 5 &&
                            !a.pos
                          )
                            return;
                          const clamp = (v: number) =>
                            Math.max(
                              20,
                              Math.min(11980, Math.round(v / 4) * 4),
                            );
                          a.pos = {
                            x: clamp(a.start.x + (e.clientX - a.x) / factor),
                            y: Math.max(
                              52,
                              clamp(a.start.y + (e.clientY - a.y) / factor),
                            ),
                          };
                          preview({ id: n.id, pos: a.pos });
                          dragClick.current = true;
                        }}
                        onPointerCancel={() => {
                          drag.current = undefined;
                          preview(undefined);
                        }}
                        onPointerUp={() => {
                          const a = drag.current;
                          drag.current = undefined;
                          preview(undefined);
                          if (a?.pos) {
                            select(n.id);
                            change((p) => {
                              p.layout[n.id] = a.pos!;
                            });
                            zoom(factor);
                          }
                        }}
                      >
                        {n.id === d.flows.start && (
                          <span className="startPin">入口</span>
                        )}
                        <b>
                          <Icon />
                          <span>{title(d, n)}</span>
                        </b>
                        <small>{n.id}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
        <div className="graphGuide">
          {link ? (
            <div className="connectHint">
              <Link2 />
              <b>{ports[link.port]}</b>
              <span>
                {["back", "edit", "cancel"].includes(link.port)
                  ? "选择页面或说明"
                  : link.port === "fail"
                    ? "选择页面或修复节点"
                    : link.port === "done"
                      ? "选择校验节点"
                      : "选择或添加目标节点"}
              </span>
              <div className="space" />
              {currentTarget && (
                <button onClick={() => attach(link.source, link.port, "")}>
                  <Unlink />
                  断开连线
                </button>
              )}
              <button onClick={() => setLink(undefined)}>
                <X />
                取消
              </button>
            </div>
          ) : (
            <>
              <i />
              前进
              <i />
              {nodes.some((n) => n.type === "branch") ? "满足 / 通过" : "通过"}
              <i />
              {nodes.some((n) => n.type === "branch")
                ? "不满足 / 未通过"
                : "未通过"}
              <i />
              返回
              <span className="space" />
              <span>拖动圆点连线，点击圆点可断开</span>
            </>
          )}
        </div>
      </div>
      <div className="inspector">
        {!active ? (
          <>
            <h3>
              <MousePointer2 />
              自由搭建流程
            </h3>
            <p>
              添加展示页面后，进入页面布局新建字段。再添加创建完成节点，将页面的确认出口连到它。
            </p>
            <p>可以先试跑再添加 PDF 模板。</p>
          </>
        ) : (
          <>
            <h3>
              <Symbol />
              {title(d, active)}
            </h3>
            <small>
              {kind[active.type]} · {active.id}
            </small>
            {page && (
              <>
                {active.id !== d.flows.start && (
                  <button
                    onClick={() =>
                      change((p) => {
                        p.def.flows.start = active.id;
                        sortPages(p.def);
                      })
                    }
                  >
                    设为入口
                  </button>
                )}
                <label>
                  页面标题
                  <input
                    value={page.title}
                    maxLength={120}
                    onChange={(e) =>
                      change((p) => {
                        p.def.pages.find((x) => x.id === page.id)!.title =
                          e.target.value;
                      })
                    }
                  />
                </label>
                <button onClick={() => selectPage(page.id)}>
                  <SquareDashedMousePointer />
                  编辑页面内容
                </button>
              </>
            )}
            {active.type === "notice" && (
              <>
                <label>
                  说明标题
                  <input
                    maxLength={120}
                    value={active.title}
                    onChange={(e) =>
                      change((p) => {
                        const n = p.def.flows.nodes.find(
                          (n) => n.id === active.id,
                        );
                        if (n?.type === "notice") n.title = e.target.value;
                      })
                    }
                  />
                </label>
                <label>
                  说明正文
                  <textarea
                    rows={6}
                    maxLength={3000}
                    value={active.body}
                    onChange={(e) =>
                      change((p) => {
                        const n = p.def.flows.nodes.find(
                          (n) => n.id === active.id,
                        );
                        if (n?.type === "notice") n.body = e.target.value;
                      })
                    }
                  />
                </label>
              </>
            )}
            {active.type === "branch" && (
              <>
                <label>
                  分支标题
                  <input
                    maxLength={100}
                    value={active.title}
                    onChange={(e) =>
                      change((p) => {
                        const node = p.def.flows.nodes.find(
                          (n) => n.id === active.id,
                        );
                        if (node?.type === "branch")
                          node.title = e.target.value;
                      })
                    }
                  />
                </label>
                <CharacterCondition
                  d={d}
                  value={active.when}
                  caption="分支条件"
                  optional="选择判断项目"
                  set={(test) =>
                    change((p) => {
                      const node = p.def.flows.nodes.find(
                        (n) => n.id === active.id,
                      );
                      if (node?.type === "branch") {
                        if (test) node.when = test;
                        else delete node.when;
                      }
                    })
                  }
                />
                <small>
                  {active.when
                    ? testLabel(d, active.when) +
                      " 时走「满足」出口，其余情况走「不满足」。"
                    : "使用此前页面中的数据决定接下来显示的页面。"}
                </small>
                <small>
                  切换路线后，未经过页面的数据保留在存档中，暂停计入结果。
                </small>
              </>
            )}
            {active.type === "validate" && (
              <>
                <h4>通过条件</h4>
                {(d.rules.validation.checks ?? []).map((check) => (
                  <small key={check.id}>
                    <Check />
                    {check.when ? "当" + testLabel(d, check.when) + "时，" : ""}
                    {testLabel(d, check.test)}
                  </small>
                ))}
                <button
                  onClick={() =>
                    go({ panel: "计算与条件", anchor: "requirements" })
                  }
                >
                  设置成卡校验
                </button>
                {d.model.fields
                  .filter((f) => f.required)
                  .map((f) => (
                    <small key={f.id}>
                      <Check />
                      {f.label}已填写
                    </small>
                  ))}
                {poolRules(d.rules)
                  .filter(
                    (pool) => pool.spendAll && (pool.budget || pool.budgetRoll),
                  )
                  .map((pool) => (
                    <small key={pool.id}>
                      <Check />
                      {pool.label}已用完
                    </small>
                  ))}
              </>
            )}
            {active.type === "end" && (
              <>
                <p>
                  通过校验后，玩家可以保存角色
                  {d.pdf.mode === "editable" ? "并导出 PDF" : ""}。
                </p>
                <div className="nodeActions">
                  <small>
                    {d.model.sheet
                      ? "自定义角色卡 · " +
                        d.model.sheet.sections.length +
                        " 个分组"
                      : "使用通用总览"}
                  </small>
                  <button onClick={() => go({ panel: "成卡展示" })}>
                    <LayoutGrid />
                    编辑成卡展示
                  </button>
                  <button
                    onClick={() =>
                      go({ panel: "计算与条件", anchor: "requirements" })
                    }
                  >
                    <ShieldCheck />
                    设置成卡校验
                  </button>
                </div>
              </>
            )}
            {outputs.length > 0 && (
              <>
                <h4>流程出口</h4>
                <small>拖动画布上的圆点连线，或在这里选择目标。</small>
              </>
            )}
            {outputs.map((port) => {
              const target = (active as Exclude<Node, { type: "end" }>).out;
              return (
                <div key={port} className="portRow">
                  <label>
                    {ports[port]}
                    <select
                      aria-label={ports[port] + "目标"}
                      value={(target as Record<string, string>)[port] ?? ""}
                      onChange={(e) => attach(active.id, port, e.target.value)}
                    >
                      <option value="">
                        {["back", "edit"].includes(port) ? "无" : "未连接"}
                      </option>
                      {nodes
                        .filter(
                          (n) =>
                            n.id !== active.id && acceptsLink(port, n.type),
                        )
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {title(d, n)}
                            {nodes.filter((x) => title(d, x) === title(d, n))
                              .length > 1
                              ? " · " + n.id
                              : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    aria-label={"连接" + ports[port]}
                    aria-pressed={
                      link?.source === active.id && link.port === port
                    }
                    onClick={() =>
                      setLink(
                        link?.port === port
                          ? undefined
                          : { source: active.id, port },
                      )
                    }
                  >
                    <Link2 />
                  </button>
                </div>
              );
            })}
            {(page || active.type === "notice") && (
              <div className="nodeActions">
                <button
                  disabled={nodes.length >= 120}
                  onClick={() => insert("page")}
                >
                  <Plus />
                  在此后插入页面
                </button>
                <button
                  disabled={nodes.length >= 120}
                  onClick={() => insert("notice")}
                >
                  <BookOpen />
                  在此后插入说明
                </button>
                {active.id !== d.flows.start &&
                  !!(
                    active.type !== "end" &&
                    "confirm" in active.out &&
                    active.out.confirm
                  ) && (
                    <button
                      onClick={() => {
                        change((p) => removePage(p, active.id));
                        select(d.flows.start);
                        setLink(undefined);
                      }}
                    >
                      <Trash2 />
                      {active.type === "notice" ? "删除说明" : "删除此页"}
                    </button>
                  )}
              </div>
            )}
            <div className="nodeActions">
              <button
                onClick={() => {
                  const id = active.id;
                  change((p) => detachNode(p, id));
                  select("");
                  setLink(undefined);
                }}
              >
                <Trash2 />
                删除节点并断开连线
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
