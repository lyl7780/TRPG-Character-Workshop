import { useLayoutEffect, useState, type ReactNode } from "react";
import {
  BoxSelect,
  AlignStartVertical,
  AlignStartHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Columns3,
  Rows3,
  X,
} from "lucide-react";
import { arrangements, planArrangement, type Arrangement } from "./flowLayout";
import { title, type Project, type Change } from "./project";

const icons = {
  left: AlignStartVertical,
  top: AlignStartHorizontal,
  horizontal: AlignHorizontalSpaceAround,
  vertical: AlignVerticalSpaceAround,
  row: Columns3,
  column: Rows3,
};
export function GroupTools({
  membership,
  p,
  ids,
  pick,
  change,
}: {
  membership: ReactNode;
  p: Project;
  ids: string[];
  pick: (ids: string[]) => void;
  change: Change;
}) {
  const [hint, explain] = useState("");
  const nodes = p.def.flows.nodes;
  const selection = ids.join(":");
  useLayoutEffect(() => explain(""), [selection, p.layout]);
  return (
    <>
      <h3>
        <BoxSelect />
        已选 {ids.length} 个节点
      </h3>
      <small>拖动任一已选节点可一起移动。按住 Shift 点按可增减选择。</small>
      {membership}
      <h4>排列所选节点</h4>
      <div className="groupActions">
        {(Object.keys(arrangements) as Arrangement[]).map((mode) => {
          const plan = planArrangement(p.layout, ids, mode);
          const Icon = icons[mode];
          return (
            <button
              key={mode}
              title={plan.issue ?? arrangements[mode]}
              aria-disabled={!!plan.issue}
              onClick={() => {
                const layout = plan.layout;
                if (!layout) {
                  explain(plan.issue ?? "");
                  return;
                }
                explain("");
                change((next) => {
                  next.layout = layout;
                });
              }}
            >
              <Icon />
              {arrangements[mode]}
            </button>
          );
        })}
      </div>
      <small className="groupHint" role="status">
        {hint || "只移动节点，原有连线和页面顺序不变。"}
      </small>
      <div className="groupActions">
        <button
          disabled={ids.length === nodes.length}
          onClick={() =>
            pick([
              ...ids,
              ...nodes.map((n) => n.id).filter((id) => !ids.includes(id)),
            ])
          }
        >
          全选节点
        </button>
        <button onClick={() => pick([ids[0]])}>退出多选</button>
      </div>
      <h4>已选节点</h4>
      <div className="groupList">
        {ids.map((id) => {
          const n = nodes.find((n) => n.id === id)!;
          const name = title(p.def, n);
          return (
            <div key={id}>
              <button onClick={() => pick([id])} title={name}>
                <b>{name}</b>
                <small>{id}</small>
              </button>
              <button
                aria-label={"移出选择 " + name}
                onClick={() => pick(ids.filter((i) => i !== id))}
              >
                <X />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
