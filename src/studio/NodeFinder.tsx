import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  BookOpen,
  GitBranch,
  ShieldCheck,
  RotateCw,
  Check,
  X,
  Search,
  ChevronRight,
  Link2,
  TriangleAlert,
} from "lucide-react";
import type { Definition } from "../contracts";
import { findNodes, flowIndex, type NodeFilter } from "./flowIndex";
import {
  acceptsLink,
  kind,
  ports,
  title,
  type Node,
  type ProjectIssue,
} from "./project";
import type { Link } from "./GraphLinks";
import type { CanvasMeta } from "./canvasMeta";

export const symbols = {
  page: AppWindow,
  notice: BookOpen,
  branch: GitBranch,
  validate: ShieldCheck,
  repair: RotateCw,
  end: Check,
};

export function NodeFinder({
  def,
  canvas,
  issues,
  link,
  pick,
  close,
}: {
  def: Definition;
  canvas?: CanvasMeta;
  issues: ProjectIssue[];
  link?: Link;
  pick: (id: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [term, search] = useState("");
  const [filter, filterBy] = useState<NodeFilter>("all");
  const [index, highlight] = useState(0);
  const entries = useMemo(
    () =>
      flowIndex(def, issues, canvas).filter(
        (item) =>
          !link ||
          (item.id !== link.source && acceptsLink(link.port, item.type)),
      ),
    [def, issues, link, canvas],
  );
  const results = findNodes(entries, term, filter);
  const current = results[index];
  const source = link && def.flows.nodes.find((n) => n.id === link.source);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.focus();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [index, term, filter]);

  return (
    <dialog
      ref={dialog}
      className="nodeFinder"
      aria-label={link ? "选择连线目标" : "查找节点"}
      onCancel={close}
    >
      <header>
        {link ? <Link2 /> : <Search />}
        <h3>{link ? "选择连线目标" : "查找节点"}</h3>
        <button onClick={close} aria-label="关闭查找">
          <X />
        </button>
      </header>
      {link && source && (
        <p className="finderSource">
          从「{title(def, source)}」的{ports[link.port]}
          出口连线，仅列出可用目标。
        </p>
      )}
      <div className="finderForm">
        <input
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-label="搜索节点"
          aria-controls="flowResults"
          aria-activedescendant={current ? "result-" + index : undefined}
          type="text"
          autoComplete="off"
          placeholder="标题、编号、字段、数据表、分组或备注"
          value={term}
          onChange={(e) => {
            search(e.target.value);
            highlight(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && current) {
              e.preventDefault();
              pick(current.entry.id);
            }
            if (
              (e.key === "ArrowDown" || e.key === "ArrowUp") &&
              results.length
            ) {
              e.preventDefault();
              highlight(
                (index + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                  results.length,
              );
            }
          }}
        />
        <select
          value={filter}
          aria-label="筛选节点"
          onChange={(e) => {
            filterBy(e.target.value as NodeFilter);
            highlight(0);
            input.current?.focus();
          }}
        >
          <option value="all">全部节点</option>
          <option value="issues">待修正</option>
          <option value="missing">缺少连线</option>
          {(Object.keys(kind) as Node["type"][])
            .filter((key) => !link || acceptsLink(link.port, key))
            .map((key) => (
              <option key={key} value={key}>
                {kind[key]}
              </option>
            ))}
        </select>
      </div>
      <div className="finderSummary">
        <span role="status">
          {results.length} / {entries.length} 个节点
        </span>
        <span>↑ ↓ 选择 · 回车{link ? "连线" : "定位"} · Esc 关闭</span>
      </div>
      <div
        id="flowResults"
        role="listbox"
        aria-label="节点列表"
        className="finderResults"
      >
        {results.map(({ entry, match }, i) => {
          const Icon = symbols[entry.type],
            problem = entry.links[0] || entry.notes[0];
          return (
            <button
              key={entry.id}
              id={"result-" + i}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              onClick={() => pick(entry.id)}
            >
              <Icon />
              <span>
                <strong>{entry.name}</strong>
                <small>
                  {entry.start ? "入口 · " : ""}
                  {kind[entry.type]} · {entry.id}
                </small>
                {match && match !== problem && <small>{match}</small>}
                {problem && (
                  <small className="finderIssue">
                    <TriangleAlert />
                    {problem}
                  </small>
                )}
              </span>
              {link ? <Link2 /> : <ChevronRight />}
            </button>
          );
        })}
      </div>
      {!results.length && (
        <p className="finderEmpty">
          {entries.length
            ? "没有匹配的节点，请调整关键词或筛选条件。"
            : "暂无可连接的目标，可以先添加节点。"}
        </p>
      )}
    </dialog>
  );
}
