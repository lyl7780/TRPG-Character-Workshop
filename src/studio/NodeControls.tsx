import {
  ArrowDownToLine,
  ArrowLeftRight,
  CircleDot,
  CornerRightUp,
  GitMerge,
  Plus,
  Unlink,
} from "lucide-react";
import { useState } from "react";
import type { Inputs } from "../formula";
import {
  at,
  child,
  divisor,
  literal,
  wrap,
  type Blueprint,
  type Branch,
} from "./blueprint";
import { operators, type Metric, type MetricLabels } from "./conditions";

const comparisons: Record<string, string> = { ...operators };
const binary: Record<string, string> = {
  "+": "相加 +",
  "-": "相减 −",
  "*": "相乘 ×",
  "/": "相除 ÷",
  min: "取小值",
  max: "取大值",
};
const unary: Record<string, string> = {
  floor: "向下取整",
  ceil: "向上取整",
  "-": "取相反数",
};
const logic: Record<string, string> = { and: "全部成立", or: "任一成立" };
function normal(token: string) {
  return token === "&&" ? "and" : token === "||" ? "or" : token;
}
export function labelFor(n: Branch, labels: MetricLabels) {
  if (!n.args.length)
    return literal(n) ? "常量 " + n.token : labels[n.token as Metric];
  if (n.args.length === 1)
    return n.kind === "condition" ? "条件取反" : unary[n.token];
  return comparisons[n.token] ?? binary[n.token] ?? logic[normal(n.token)];
}
export function category(n: Branch) {
  if (!n.args.length) return literal(n) ? "常量" : "读取";
  return n.kind === "number"
    ? "运算"
    : Object.hasOwn(comparisons, n.token)
      ? "比较"
      : "逻辑";
}
export function visibleValue(v: number | boolean) {
  return typeof v === "boolean"
    ? v
      ? "成立"
      : "不成立"
    : String(Number(v.toPrecision(12)));
}
type Props = {
  graph: Blueprint;
  id: string;
  labels: MetricLabels;
  available: Metric[];
  change: (n: Branch, select?: string) => void;
  errorInput: (v: string | undefined) => void;
  badInput?: string;
  startWire: () => void;
  select: (id: string) => void;
  stop: () => void;
  marked: boolean;
};
const list = (options: Record<string, string>) =>
  Object.entries(options).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ));
export function NodeControls({
  graph,
  id,
  labels,
  available,
  change,
  select,
  startWire,
  badInput,
  errorInput,
  stop,
  marked,
}: Props) {
  const n = at(graph, id);
  const constant = literal(n);
  const right = divisor(graph, id);
  const ops =
    n.args.length === 2
      ? n.kind === "number"
        ? binary
        : n.args[0].kind === "number"
          ? comparisons
          : logic
      : n.kind === "number"
        ? unary
        : undefined;
  const [wrapper, setWrapper] = useState(
    n.kind === "condition" ? "and" : "plus",
  );
  const additions: Record<string, string> =
    n.kind === "condition"
      ? { ...logic, not: "条件取反" }
      : {
          plus: "增加数值 +",
          "-": "减去数值 −",
          "*": "乘以系数 ×",
          per: "按档取整",
          min: "设定上限",
          max: "设定下限",
          floor: "向下取整",
          ceil: "向上取整",
          negate: "取相反数",
          "/": "除以常量 ÷",
        };
  function append() {
    const op = wrapper === "plus" ? "+" : wrapper;
    const node = wrap(n, op);
    let focus = id;
    if (op === "per") focus = id + ".0.1";
    else if (node.args.length === 2) focus = child(id, 1);
    change(node, focus);
  }
  const compatible = n.args.filter((arg) => arg.kind === n.kind);
  return (
    <div className="bpInspect">
      <header>
        <span>{category(n)}节点</span>
        <button className="bpMark" aria-pressed={marked} onClick={stop}>
          <CircleDot />
          {marked ? "取消断点" : "设置断点"}
        </button>
      </header>
      <h3>{labelFor(n, labels)}</h3>
      {!n.args.length && !right && (
        <label>
          输入来源
          <select
            value={constant ? "constant" : n.token}
            onChange={(e) =>
              change({
                ...n,
                token: e.target.value === "constant" ? "1" : e.target.value,
              })
            }
          >
            <option value="constant">常量</option>
            {!constant && !available.includes(n.token as keyof Inputs) && (
              <option value={n.token} disabled>
                {labels[n.token as Metric]}（未绑定）
              </option>
            )}
            {available.map((m) => (
              <option key={m} value={m}>
                {labels[m]}
              </option>
            ))}
          </select>
        </label>
      )}
      {right && !constant && (
        <button
          onClick={() => change({ token: "2", args: [], kind: "number" })}
        >
          替换为固定除数 2
        </button>
      )}
      {constant && (
        <label>
          {right ? "固定除数" : "常量数值"}
          <input
            key={id}
            aria-label={right ? "固定除数" : "常量数值"}
            value={badInput ?? n.token}
            aria-invalid={badInput !== undefined}
            inputMode="numeric"
            onChange={(e) => {
              const v = e.target.value;
              if (
                !/^\d+$/.test(v) ||
                Number(v) > 1e12 ||
                v.length > 160 ||
                (right && !/^[1-9]\d*$/.test(v))
              )
                errorInput(v);
              else change({ ...n, token: v });
            }}
          />
          {right ? (
            <small>除数须为正整数常量。</small>
          ) : (
            <small>需要负数时，可在下方添加「取相反数」。</small>
          )}
        </label>
      )}
      {ops && (
        <label>
          运算方式
          <select
            value={normal(n.token)}
            onChange={(e) => change({ ...n, token: e.target.value })}
          >
            {list(ops)}
          </select>
        </label>
      )}
      {n.args.length > 0 && (
        <div className="bpOperands">
          {n.args.map((arg, i) => (
            <button key={i} onClick={() => select(child(id, i))}>
              <small>
                {n.args.length === 1 ? "输入" : !i ? "左侧" : "右侧"}
              </small>
              <span>{labelFor(arg, labels)}</span>
              <CornerRightUp />
            </button>
          ))}
          {n.args.length === 2 && n.token !== "/" && (
            <button
              onClick={() => change({ ...n, args: [...n.args].reverse() })}
            >
              <ArrowLeftRight />
              交换左右输入
            </button>
          )}
        </div>
      )}
      {!right && (
        <div className="bpAppend">
          <label>
            在结果后添加
            <select
              value={wrapper}
              onChange={(e) => setWrapper(e.target.value)}
            >
              {list(additions)}
            </select>
          </label>
          <button onClick={append}>
            <Plus />
            添加节点
          </button>
        </div>
      )}
      <div className="bpOperations">
        <button onClick={startWire}>
          <GitMerge />
          连接到其他输入
        </button>
        {compatible.map((a, i) => (
          <button key={i} onClick={() => change(a)}>
            <Unlink />
            {compatible.length === 1
              ? "移除此运算"
              : i === 0
                ? "只保留左侧"
                : "只保留右侧"}
          </button>
        ))}
        {id.includes(".") && (
          <button onClick={() => select(id.slice(0, -2))}>
            <ArrowDownToLine />
            转到下游节点
          </button>
        )}
      </div>
    </div>
  );
}
