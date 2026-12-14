import { useEffect, useRef, useState } from "react";
import {
  AppWindow,
  BookOpen,
  ShieldCheck,
  Check,
  RotateCw,
  Plus,
  Minus,
  LayoutGrid,
  Link2,
  Trash2,
  MousePointer2,
  SquareDashedMousePointer,
} from "lucide-react";
import {
  type Project,
  type Change,
  type Point,
  type Node,
  ports,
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
const symbols = {
  page: AppWindow,
  notice: BookOpen,
  validate: ShieldCheck,
  repair: RotateCw,
  end: Check,
};
const width = 184,
  height = 88;

function wire(a: Point, b: Point, k: string) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const x = a.x + width / 2,
    y = a.y + height / 2,
    X = x + dx,
    Y = y + dy;
  const returning = ["back", "edit", "cancel"].includes(k);
  const color =
    k === "pass"
      ? "#80d6ba"
      : k === "fail"
        ? "#e6b868"
        : returning
          ? "#899db9"
          : "#85bbef";
  let points: number[][], label: number[];
  if (returning && Math.abs(dy) < 80) {
    const top = Math.min(a.y, b.y) - 36;
    points = [
      [x, a.y],
      [x, top],
      [X, top],
      [X, b.y],
    ];
    label = [(x + X) / 2, top];
  } else if (returning && Math.abs(dx) < 90) {
    const right = Math.max(a.x, b.x) + width + 40;
    points = [
      [a.x + width, y],
      [right, y],
      [right, Y],
      [b.x + width, Y],
    ];
    label = [right, (y + Y) / 2];
  } else if (Math.abs(dy) > 110) {
    const sign = Math.sign(dy);
    const off = k === "fail" ? -32 : k === "done" ? 32 : k === "edit" ? -46 : 0;
    const mid = (y + Y) / 2 + (k === "edit" ? 18 : 0);
    points = [
      [x + off, y + (sign * height) / 2],
      [x + off, mid],
      [X + off, mid],
      [X + off, Y - (sign * height) / 2],
    ];
    label = [(x + X) / 2 + off, mid];
  } else {
    const sign = Math.sign(dx) || 1;
    const mid = (x + X) / 2;
    points = [
      [x + (sign * width) / 2, y],
      [mid, y],
      [mid, Y],
      [X - (sign * width) / 2, Y],
    ];
    label = [mid, (y + Y) / 2];
  }
  const [u, v] = points[3],
    [m, n] = points[2];
  const angle = (Math.atan2(v - n, u - m) * 180) / Math.PI;
  return (
    <g>
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        stroke={color}
        strokeWidth="1.8"
        strokeDasharray={returning ? "5 5" : undefined}
        fill="none"
      />
      <circle
        cx={points[0][0]}
        cy={points[0][1]}
        r="4"
        fill="#131922"
        stroke={color}
        strokeWidth="2"
      />
      <path
        d="M 0 0 L -10 -5 L -10 5 Z"
        fill={color}
        transform={`translate(${u},${v}) rotate(${angle})`}
      />
      <text
        x={label[0]}
        y={label[1] + 5}
        textAnchor="middle"
        fill={color}
        fontSize="14"
        stroke="#11161f"
        strokeWidth="9"
        paintOrder="stroke"
      >
        {ports[k]}
      </text>
    </g>
  );
}

export function Flow({
  p,
  change,
  selectPage,
  selected,
  select,
}: {
  p: Project;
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
  const [link, setLink] = useState<{ source: string; port: string }>();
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
  const outputs =
    !active || active.type === "end" ? [] : Object.keys(active.out);
  if (
    (active?.type === "page" || active?.type === "notice") &&
    !active.out.back &&
    !active.out.edit
  )
    outputs.push("back");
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
        ?.querySelector('[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
  const palette = (
    <div className="nodePalette">
      {(Object.keys(kind) as Node["type"][]).map((type) => {
        const Icon = symbols[type];
        return (
          <button
            key={type}
            onClick={() => createNode(type)}
            disabled={nodes.length >= 120}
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
          {nodes.length ? (
            <button
              className="addNode"
              aria-expanded={menu}
              disabled={nodes.length >= 120}
              onClick={() => toggle(!menu)}
            >
              <Plus />
              添加节点
            </button>
          ) : (
            <b>空白画布</b>
          )}
          <span className="space" />
          <button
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
        {menu && !!nodes.length && palette}
        {link && (
          <button className="connectHint" onClick={() => setLink(undefined)}>
            选择或添加节点连接「{ports[link.port]}」 · 取消
          </button>
        )}
        <div className="graphScroll" ref={frame}>
          {!nodes.length ? (
            <div className="emptyCanvas">
              <h2>添加第一个节点</h2>
              <p>从任意类型开始。第一个展示页面会自动设为入口。</p>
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
                  style={{
                    width: w,
                    height: h,
                    transform: "scale(" + factor + ")",
                  }}
                >
                  <svg width={w} height={h} aria-hidden="true">
                    {nodes.map(
                      (n) =>
                        n.type !== "end" &&
                        Object.entries(n.out).map(
                          ([k, id]) =>
                            positions[n.id] &&
                            positions[id] && (
                              <g key={n.id + k}>
                                {wire(positions[n.id], positions[id], k)}
                              </g>
                            ),
                        ),
                    )}
                  </svg>
                  {nodes.map((n) => {
                    const Icon = symbols[n.type],
                      pos = positions[n.id] ?? { x: 0, y: 0 };
                    return (
                      <button
                        key={n.id}
                        aria-label={"节点 " + title(d, n)}
                        aria-pressed={n.id === active.id}
                        style={{ left: pos.x, top: pos.y, width, height }}
                        className={
                          "graphNode " +
                          n.type +
                          (link && link.source !== n.id ? " candidate" : "")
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
                            y: clamp(a.start.y + (e.clientY - a.y) / factor),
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
          <i />
          前进
          <i />
          通过
          <i />
          未通过
          <i />
          返回
          <span className="space" />
          拖动节点调整位置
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
            {active.type === "validate" && (
              <>
                <h4>通过条件</h4>
                {d.model.fields
                  .filter((f) => f.required)
                  .map((f) => (
                    <small key={f.id}>
                      <Check />
                      {f.label}已填写
                    </small>
                  ))}
                {d.rules.validation.spendAll && (
                  <small>
                    <Check />
                    {d.rules.pool.label}已用完
                  </small>
                )}
              </>
            )}
            {active.type === "end" && (
              <p>完成必填与点数检查后，玩家可以保存角色并导出 PDF。</p>
            )}
            {outputs.length > 0 && (
              <>
                <h4>流程出口</h4>
                <small>选择目标，或点连线图标后点画布上的节点。</small>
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
                        .filter((n) => n.id !== active.id)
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
