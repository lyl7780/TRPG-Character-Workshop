import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import {
  Plus,
  Minus,
  Search,
  LayoutGrid,
  Link2,
  Unlink,
  ChevronDown,
  X,
  LocateFixed,
  Map as MapIcon,
  BoxSelect,
  Blocks,
  NotebookPen,
} from "lucide-react";
import {
  ports,
  acceptsLink,
  kind,
  arrange,
  connect,
  addNode,
  title,
  uid,
  type Project,
  type ProjectIssue,
  type Destination,
  type Change,
  type Node,
} from "./project";
import { GraphLinks, type Link } from "./GraphLinks";
import { width, height, paperSize } from "./flowLayout";
import { NodeFinder, symbols } from "./NodeFinder";
import { FlowMap } from "./FlowMap";
import { findGroup } from "./canvasMeta";
import { useFlowView } from "./useFlowView";
import { useFlowGestures } from "./useFlowGestures";
import type { CanvasReview } from "./caseCoverage";

type Props = {
  organize: () => void;
  focusRequest?: string[];
  p: Project;
  change: Change;
  ids: string[];
  pick: (ids: string[]) => void;
  issues: ProjectIssue[];
  coverage?: CanvasReview;
  hideCoverage: () => void;
  returnToReport: () => void;
  reveal?: Destination;
  link?: Link;
  setLink: (link?: Link) => void;
  attach: (from: string, port: string, to: string) => void;
};
export function FlowCanvas({
  organize,
  focusRequest,
  p,
  change,
  ids,
  pick,
  issues,
  coverage,
  hideCoverage,
  returnToReport,
  reveal,
  link,
  setLink,
  attach,
}: Props) {
  const d = p.def,
    nodes = d.flows.nodes;
  const [menu, toggle] = useState(false);
  const [boxing, boxMode] = useState(false);
  const [finder, find] = useState(false);
  const [map, mapMode] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const { w, h } = paperSize(p.layout);
  const { viewport, frame, factor, zoom, center, locate, freeze } = useFlowView(
    p.layout,
    ids,
    reveal,
  );
  const tiny = factor < 0.45;
  useLayoutEffect(() => {
    if (focusRequest?.every((id) => Object.hasOwn(p.layout, id)))
      locate(focusRequest, true);
  }, [focusRequest]);
  const gaps = coverage
    ? [...coverage.nodes]
        .filter(([, item]) => !item.count || item.missing.length)
        .map(([id]) => id)
    : [];
  const source = link && nodes.find((n) => n.id === link.source);
  const currentTarget =
    source &&
    source.type !== "end" &&
    link &&
    (source.out as Record<string, string>)[link.port];
  const { paper, positions, box, highlight, pan, cancel, skipClick, events } =
    useFlowGestures({
      layout: p.layout,
      ids,
      factor,
      pick,
      linking: !!link,
      boxing,
      clearLink: () => setLink(),
      endBox: () => boxMode(false),
      save: (layout) => {
        freeze();
        change((next) => {
          next.layout = layout;
        });
      },
    });
  useEffect(() => {
    if (link) boxMode(false);
  }, [link]);
  useEffect(() => {
    setLink();
    toggle(false);
    boxMode(false);
  }, [d, reveal]);
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Element)) toggle(false);
    }
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        nodes.length
      ) {
        if (
          (e.target as HTMLElement).closest(
            "input,textarea,select,[contenteditable]",
          )
        )
          return;
        e.preventDefault();
        cancel();
        toggle(false);
        find(true);
        return;
      }
      if (e.key !== "Escape") return;
      if (cancel()) return;
      if (menu) {
        toggle(false);
        picker.current?.querySelector("button")?.focus();
      } else if (link) setLink();
      else if (boxing) boxMode(false);
      else if (ids.length > 1) pick([ids[0]]);
      else if (map) mapMode(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", shortcut);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", shortcut);
    };
  });
  function select(id: string) {
    pick([id]);
    boxMode(false);
  }
  function createNode(type: Node["type"]) {
    const id = uid("step");
    change((next) => {
      addNode(next, type, id);
      if (link) connect(next.def, link.source, link.port, id);
    });
    select(id);
    setLink();
    toggle(false);
  }
  function choose(e: MouseEvent, id: string) {
    if (e.detail && skipClick.current) {
      skipClick.current = false;
      return;
    }
    if (link && link.source !== id) {
      attach(link.source, link.port, id);
      return;
    }
    setLink();
    if (boxing || e.shiftKey || e.ctrlKey || e.metaKey) {
      const next = ids.includes(id)
        ? ids.filter((key) => key !== id)
        : [...ids, id];
      if (next.length) pick(next);
      return;
    }
    select(id);
    if (tiny) locate([id], true);
  }
  function openResult(id: string) {
    find(false);
    if (link) {
      attach(link.source, link.port, id);
      return;
    }
    select(id);
    locate([id], true);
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
    <div className="graphArea">
      <div className="graphBar" role="group" aria-label="流程画布工具">
        <div
          ref={picker}
          className="nodePicker"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
          }}
        >
          <button
            className="addNode"
            aria-label="添加节点"
            title="添加节点"
            aria-expanded={menu}
            disabled={nodes.length >= 120}
            onClick={() => toggle(!menu)}
          >
            <Plus />
            <span>添加节点</span>
            <ChevronDown />
          </button>
          {menu && palette}
        </div>

        <button
          aria-label={link ? "查找连线目标" : "查找节点"}
          title={link ? "查找连线目标 (Ctrl+K)" : "查找节点 (Ctrl+K)"}
          disabled={!nodes.length}
          onClick={() => find(true)}
        >
          <Search />
          <span>{link ? "连线目标" : "查找"}</span>
        </button>
        <button
          aria-label="框选节点"
          title="框选节点，或按住 Shift 拖动空白处"
          aria-pressed={boxing}
          disabled={nodes.length < 2}
          onClick={() => {
            setLink();
            boxMode(!boxing);
          }}
        >
          <BoxSelect />
          <span>框选</span>
        </button>
        <button
          aria-label="流程分组"
          title="流程分组与折叠总览"
          disabled={nodes.length < 2 && !p.canvas?.groups.length}
          onClick={() => {
            boxMode(false);
            organize();
          }}
        >
          <Blocks />
          <span>分组</span>
        </button>
        <button
          aria-label="自动排列"
          title="自动排列全部节点"
          disabled={!nodes.length}
          onClick={() => {
            const ordered = arrange(d);
            if (
              nodes.some(
                ({ id }) =>
                  ordered[id].x !== p.layout[id].x ||
                  ordered[id].y !== p.layout[id].y,
              )
            )
              change((next) => {
                next.layout = ordered;
              });
            zoom("fit");
          }}
        >
          <LayoutGrid />
          <span>自动排列</span>
        </button>
        <div className="space" />
        <button
          aria-label="定位所选节点"
          title="定位所选节点"
          className="locate"
          disabled={!ids.length}
          onClick={() => locate(ids, true)}
        >
          <LocateFixed />
        </button>
        <button
          aria-label="流程小地图"
          title="流程小地图"
          aria-pressed={map}
          disabled={!nodes.length}
          onClick={() => mapMode(!map)}
        >
          <MapIcon />
        </button>
        <div className="zoomTools">
          <button
            aria-label="缩小画布"
            disabled={factor <= 0.4}
            onClick={() => zoom(Math.max(0.4, factor - 0.1))}
          >
            <Minus />
          </button>
          <button
            title="适应画布"
            aria-label="适应画布"
            onClick={() => zoom("fit")}
          >
            {Math.round(factor * 100)}%
          </button>
          <button
            aria-label="放大画布"
            disabled={factor >= 1.8}
            onClick={() => zoom(Math.min(1.8, Math.max(0.55, factor + 0.1)))}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className="graphViewport" ref={viewport}>
        <div
          className={
            "graphScroll" + (boxing ? " boxing" : pan ? " panning" : "")
          }
          ref={frame}
          role="region"
          aria-label="流程画布"
          tabIndex={0}
          {...events}
        >
          {!nodes.length ? (
            <div className="emptyCanvas" inert={menu}>
              <h2>添加第一个节点</h2>
              <p>第一个展示页面会自动设为入口。拖动节点边缘的圆点即可连线。</p>
              {palette}
            </div>
          ) : (
            <div
              style={{
                width: w * factor,
                height: h * factor,
                position: "relative",
                margin: "auto",
              }}
            >
              <div
                className={"graphPaper" + (tiny ? " tiny" : "")}
                ref={paper}
                style={
                  {
                    width: w,
                    height: h,
                    "--hit": Math.min(42, Math.max(28, 26 / factor)) + "px",
                    "--frameLine": 2 / factor + "px",
                    transform: "scale(" + factor + ")",
                  } as CSSProperties
                }
              >
                <GraphLinks
                  def={d}
                  coverage={coverage}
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
                  const name = title(d, n);
                  const owner = findGroup(p, n.id);
                  const noted = p.canvas?.notes.some(
                    (item) => item.node === n.id,
                  );
                  const hit = coverage?.nodes.get(n.id);
                  const badge =
                    hit &&
                    (!hit.count
                      ? "未到达"
                      : hit.missing.length
                        ? hit.missing.length + " 项待测"
                        : hit.count + " 条");
                  return (
                    <button
                      key={n.id}
                      data-node={n.id}
                      data-tone={owner?.color}
                      aria-label={"节点 " + name}
                      aria-pressed={highlight.includes(n.id)}
                      title={
                        name +
                        " · " +
                        n.id +
                        (owner ? " · " + owner.label : "") +
                        (noted ? " · 有作者备注" : "") +
                        (badge ? " · " + badge : "")
                      }
                      data-tested={
                        hit &&
                        (!hit.count
                          ? "none"
                          : hit.missing.length
                            ? "partial"
                            : "visited")
                      }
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
                      onClick={(e) => choose(e, n.id)}
                    >
                      {n.id === d.flows.start && (
                        <span className="startPin">入口</span>
                      )}
                      {hit && <span className="coveragePin">{badge}</span>}
                      <b>
                        <Icon />
                        <span>{name}</span>
                      </b>
                      <small>
                        {noted && <NotebookPen className="noteIcon" />}
                        {owner?.label ?? n.id}
                      </small>
                    </button>
                  );
                })}
                {box && (
                  <div
                    className="selectionBox"
                    aria-hidden="true"
                    style={{
                      left: box.x,
                      top: box.y,
                      width: box.w,
                      height: box.h,
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>
        {!!nodes.length && map && (
          <FlowMap
            frame={frame}
            layout={positions}
            nodes={nodes}
            ids={highlight}
            factor={factor}
            center={center}
            close={() => mapMode(false)}
          />
        )}
      </div>
      <div className="graphGuide">
        {boxing || box ? (
          <div className="connectHint">
            <BoxSelect />
            <b>框选节点</b>空白处拖动，点按增减
            <div className="space" />
            <button onClick={() => boxMode(false)}>
              <X />
              退出
            </button>
          </div>
        ) : link ? (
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
        ) : coverage ? (
          <div className="coverageGuide">
            <b>
              复测 {coverage.tested}/{coverage.total}
            </b>
            <span>
              {gaps.length
                ? "待补测 " + gaps.length + " 个节点"
                : "全部出口已走过"}
            </span>
            {gaps.length > 0 && (
              <button
                onClick={() =>
                  openResult(gaps[(gaps.indexOf(ids[0]) + 1) % gaps.length])
                }
              >
                下一待测节点
              </button>
            )}
            <button onClick={returnToReport}>返回报告</button>
            <button
              aria-label="关闭覆盖标记"
              title="关闭覆盖标记"
              onClick={hideCoverage}
            >
              <X />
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
            <span>
              {tiny ? "点击节点放大定位" : "拖动圆点连线 · Shift 多选"}
            </span>
          </>
        )}
      </div>

      {finder && (
        <NodeFinder
          def={d}
          canvas={p.canvas}
          issues={issues}
          link={link}
          pick={openResult}
          close={() => find(false)}
        />
      )}
    </div>
  );
}
