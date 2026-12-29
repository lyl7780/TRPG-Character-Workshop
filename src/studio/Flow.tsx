import { useLayoutEffect, useState } from "react";
import {
  AppWindow,
  BookOpen,
  ShieldCheck,
  Check,
  Plus,
  LayoutGrid,
  Link2,
  Trash2,
  MousePointer2,
  SquareDashedMousePointer,
} from "lucide-react";
import {
  type Project,
  type Destination,
  type Change,
  type Node,
  type ProjectIssue,
  ports,
  acceptsLink,
  outlets,
  kind,
  connect,
  detachNode,
  sortPages,
  addPage,
  removePage,
  title,
  uid,
} from "./project";
import type { Link } from "./GraphLinks";
import { FlowCanvas } from "./FlowCanvas";
import { GroupTools } from "./GroupTools";
import {
  CanvasMembership,
  GroupOrganizer,
  type Organizer,
} from "./CanvasGroups";
import { GroupOverview } from "./GroupOverview";
import type { CanvasReview } from "./caseCoverage";
import { symbols } from "./NodeFinder";
import { poolRules } from "../mechanics";
import { CharacterCondition } from "./CharacterCondition";
import { testLabel } from "../characterTests";

export function Flow({
  go,
  p,
  change,
  selectPage,
  selected,
  select: activate,
  issues,
  reveal,
  coverage,
  hideCoverage,
  returnToReport,
}: {
  coverage?: CanvasReview;
  hideCoverage: () => void;
  returnToReport: () => void;
  issues: ProjectIssue[];
  reveal?: Destination;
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
  const covered = active && coverage?.nodes.get(active.id);
  const [link, setLink] = useState<Link>();
  const [group, setGroup] = useState<string[]>([]);
  const [organizer, setOrganizer] = useState<Organizer>();
  const [overview, setOverview] = useState<Project>();
  const [focusRequest, setFocusRequest] = useState<string[]>();
  useLayoutEffect(() => {
    setGroup([]);
    setFocusRequest(undefined);
    setOrganizer(undefined);
    setOverview(undefined);
  }, [reveal]);
  useLayoutEffect(() => {
    setOverview(undefined);
  }, [p]);
  const ids = !active
    ? []
    : group[0] === active.id
      ? group.filter((id) => !!p.layout[id])
      : [active.id];
  function pick(next: string[]) {
    setFocusRequest(undefined);
    setGroup(next.length > 1 ? next : []);
    activate(next[0] ?? "");
  }
  function select(id: string) {
    pick([id]);
  }
  const labels = new Map<string, number>();
  for (const n of nodes) {
    const name = title(d, n);
    labels.set(name, (labels.get(name) ?? 0) + 1);
  }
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
  const outputs = active ? outlets(active) : [];
  function insert(kind: "page" | "notice") {
    const id = uid("step");
    change((p) => addPage(p, active.id, id, kind));
    select(id);
    setLink(undefined);
  }
  const controls = {
    p,
    change,
    ids,
    organize: (target: Organizer) => {
      setLink(undefined);
      setOrganizer(target);
    },
    focus: (nodes: string[]) => {
      pick(nodes);
      setOrganizer(undefined);
      setFocusRequest([...nodes]);
    },
    overview: () => {
      setOrganizer(undefined);
      setOverview(p);
    },
  };
  const membership = <CanvasMembership {...controls} />;
  if (overview === p && p.canvas?.groups.length)
    return (
      <GroupOverview
        p={p}
        back={() => setOverview(undefined)}
        edit={(id) => {
          setOverview(undefined);
          go({ panel: "车卡流程", node: id });
        }}
      />
    );
  return (
    <div className="flowEditor">
      {organizer && (
        <GroupOrganizer
          {...controls}
          target={organizer}
          key={organizer.mode}
          close={() => setOrganizer(undefined)}
        />
      )}
      <FlowCanvas
        p={p}
        organize={() => controls.organize({ mode: "list" })}
        focusRequest={focusRequest}
        coverage={coverage}
        returnToReport={returnToReport}
        hideCoverage={hideCoverage}
        change={change}
        issues={issues}
        reveal={reveal}
        ids={ids}
        pick={pick}
        link={link}
        setLink={setLink}
        attach={attach}
      />
      <div className="inspector" key={ids.length > 1 ? "group" : active?.id}>
        {ids.length > 1 ? (
          <GroupTools
            p={p}
            membership={membership}
            ids={ids}
            pick={(next) => {
              if (next.length === 1) go({ panel: "车卡流程", node: next[0] });
              else pick(next);
            }}
            change={change}
          />
        ) : !active ? (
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
            {membership}
            {covered && (
              <div
                className="coverageNote"
                data-gap={!covered.count || !!covered.missing.length}
              >
                <b>
                  {covered.count
                    ? "本轮 " + covered.count + " 条案例到达"
                    : "本轮尚无案例到达"}
                </b>
                {!!covered.missing.length && (
                  <p>
                    尚未测试「
                    {covered.missing.map((key) => ports[key]).join("」「")}
                    」出口
                  </p>
                )}
                <small>修改工程后清除本轮标记。</small>
              </div>
            )}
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
                {page.subflows?.map((id) => (
                  <small key={id}>
                    子流程 ·{" "}
                    {d.flows.subflows?.find((f) => f.id === id)?.title || id}
                  </small>
                ))}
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
                    (pool) =>
                      pool.spendAll &&
                      (pool.budget || pool.budgetRoll || pool.budgetRecords),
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
                <div
                  key={port}
                  className="portRow"
                  data-missed={covered?.missing.includes(port)}
                >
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
                            {(labels.get(title(d, n)) ?? 0) > 1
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
