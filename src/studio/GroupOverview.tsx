import { useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  Blocks,
  ChevronsDownUp,
  ChevronsUpDown,
  Minus,
  Plus,
} from "lucide-react";
import { type Project, title, ports } from "./project";
import { foldedGraph, findGroup, groupConnections } from "./canvasMeta";
import { width, height, paperSize } from "./flowLayout";
import { OverviewLines } from "./GraphLinks";
import { symbols } from "./NodeFinder";
import { useFlowView } from "./useFlowView";
import { useFlowGestures } from "./useFlowGestures";

export function GroupOverview({
  p,
  back,
  edit,
}: {
  p: Project;
  back: () => void;
  edit: (id: string) => void;
}) {
  const groups = p.canvas!.groups;
  const all = () => new Set(groups.map((g) => g.id));
  const [closed, fold] = useState(all);
  const [focus, mark] = useState("");
  const graph = useMemo(() => foldedGraph(p, closed), [p, closed]);
  const { layout } = graph;
  const { w, h } = paperSize(layout);
  const { frame, viewport, zoom, factor, locate } = useFlowView(layout, []);
  const { paper, events, pan } = useFlowGestures({ layout, factor });
  const crossings = useMemo(() => groupConnections(p), [p]);
  const nodes = new Map(p.def.flows.nodes.map((n) => [n.id, n]));
  const start = graph.aliases.get(p.def.flows.start) ?? p.def.flows.start;
  useLayoutEffect(() => {
    const group = groups.find((g) => g.id === focus);
    if (group) locate(closed.has(group.id) ? ["#" + group.id] : group.nodes);
    else zoom("fit");
  }, [closed]);
  function toggle(id: string) {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    mark(id);
    fold(next);
  }
  return (
    <div className="flowEditor foldedView">
      <div className="graphArea">
        <div className="graphBar" role="group" aria-label="折叠总览工具">
          <button aria-label="返回编辑" title="返回编辑" onClick={back}>
            <ArrowLeft />
            返回编辑
          </button>
          <button
            disabled={closed.size === groups.length}
            aria-label="折叠全部"
            title="折叠全部"
            onClick={() => {
              mark("");
              fold(all());
            }}
          >
            <ChevronsDownUp />
            <span>折叠全部</span>
          </button>
          <button
            disabled={!closed.size}
            aria-label="展开全部"
            title="展开全部"
            onClick={() => {
              mark("");
              fold(new Set());
            }}
          >
            <ChevronsUpDown />
            <span>展开全部</span>
          </button>
          <div className="space" />
          <div className="zoomTools">
            <button
              aria-label="缩小总览"
              disabled={factor <= 0.4}
              onClick={() => zoom(Math.max(0.4, factor - 0.1))}
            >
              <Minus />
            </button>
            <button
              aria-label="适应总览"
              title="适应总览"
              onClick={() => zoom("fit")}
            >
              {Math.round(factor * 100)}%
            </button>
            <button
              aria-label="放大总览"
              disabled={factor >= 1.8}
              onClick={() => zoom(Math.min(1.8, Math.max(0.55, factor + 0.1)))}
            >
              <Plus />
            </button>
          </div>
        </div>
        <div ref={viewport} className="graphViewport">
          <div
            ref={frame}
            className={"graphScroll" + (pan ? " panning" : "")}
            {...events}
            aria-label="分组总览画布"
            role="region"
            tabIndex={0}
          >
            <div
              style={{
                width: w * factor,
                height: h * factor,
                position: "relative",
                margin: "auto",
              }}
            >
              <div
                ref={paper}
                className={"graphPaper" + (factor < 0.45 ? " tiny" : "")}
                style={
                  {
                    width: w,
                    height: h,
                    transform: "scale(" + factor + ")",
                    "--frameLine": 2 / factor + "px",
                  } as CSSProperties
                }
              >
                <OverviewLines w={w} h={h} data={graph} />
                {Object.entries(layout).map(([id, pos]) => {
                  const group = graph.groups.get(id);
                  const node = nodes.get(id);
                  const name = group?.label ?? title(p.def, node!);
                  const label = group
                    ? "展开分组 " + name
                    : "编辑节点 " + name + " · " + id;
                  const Icon = group ? Blocks : symbols[node!.type];
                  const owner = group ?? findGroup(p, id);
                  return (
                    <button
                      key={id}
                      aria-label={label}
                      title={label}
                      className={
                        "graphNode " + (group ? "foldedGroup" : node!.type)
                      }
                      data-tone={owner?.color}
                      style={{ left: pos.x, top: pos.y, width, height }}
                      onClick={() => (group ? toggle(group.id) : edit(id))}
                    >
                      {id === start && <span className="startPin">入口</span>}
                      <b>
                        <Icon />
                        <span>{name}</span>
                      </b>
                      <small>
                        {group
                          ? group.nodes.length +
                            " 个节点 · 组内 " +
                            (graph.internal.get(id) ?? 0) +
                            " 条线"
                          : (owner?.label ?? id)}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
        <div className="graphGuide">
          只读总览 · 点击分组展开，点击节点返回编辑
        </div>
      </div>
      <div className="inspector groupOutline">
        <h3>
          <Blocks />
          折叠总览
        </h3>
        <small>
          {groups.length} 个分组 · 已折叠 {closed.size} 个
        </small>
        <p>折叠时合并同向连线。打开跨组连线可逐条查看，点按可编辑对应出口。</p>
        {groups.map((g) => (
          <div key={g.id} data-tone={g.color}>
            <div className="outlineTitle">
              <i />
              <b>{g.label}</b>
              <button
                aria-label={
                  (closed.has(g.id) ? "在总览展开 " : "在总览折叠 ") + g.label
                }
                onClick={() => toggle(g.id)}
              >
                {closed.has(g.id) ? "展开" : "折叠"}
              </button>
            </div>
            {g.note && <p className="outlineNote">{g.note}</p>}
            <details>
              <summary>查看 {g.nodes.length} 个节点</summary>
              {g.nodes.map((id) => (
                <button key={id} onClick={() => edit(id)}>
                  <b>{title(p.def, nodes.get(id)!)}</b>
                  <small>{id}</small>
                </button>
              ))}
            </details>
            {!!crossings.get(g.id)?.length && (
              <details className="outlineEdges">
                <summary>跨组连线 · {crossings.get(g.id)!.length} 条</summary>
                {crossings.get(g.id)!.map(({ source, port, target }) => (
                  <button
                    key={source + ":" + port}
                    onClick={() => edit(source)}
                    title={"前往编辑 " + source + " · " + ports[port]}
                  >
                    <b>
                      {g.nodes.includes(source) ? "出" : "入"} · {ports[port]}
                    </b>
                    <span>
                      {title(p.def, nodes.get(source)!)} →{" "}
                      {title(p.def, nodes.get(target)!)}
                    </span>
                    <small>
                      {source} → {target}
                    </small>
                  </button>
                ))}
              </details>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
