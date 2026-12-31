import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleDot,
  Code2,
  GitBranch,
  Play,
  Redo2,
  RotateCcw,
  SkipForward,
  Undo2,
  Workflow,
  X,
} from "lucide-react";
import { conditionKey } from "../data";
import { usesSource, type Inputs, type Modifier } from "../formula";
import type { ConditionProps as Common } from "./ConditionEditor";
import { simpleRule } from "./conditions";
import {
  at,
  blueprintText,
  metrics,
  nextPause,
  problemNode,
  put,
  readBlueprint,
  sideOf,
  traceRule,
  wire,
  writeBlueprint,
  type Blueprint,
  type Branch,
  type Visit,
} from "./blueprint";
import { NodeControls, labelFor, visibleValue } from "./NodeControls";
import { BlueprintCanvas } from "./BlueprintCanvas";
import "./blueprint.css";

type Props = Common & {
  close: () => void;
  apply: (patch: Pick<Modifier, "when" | "amount">) => void;
};
type State = { graph: Blueprint; focus: string };
const message = (err: unknown) =>
  err instanceof Error ? err.message : "请检查当前节点";
const addition = (n: number) => (n >= 0 ? "+" : "") + n;
export function BlueprintEditor(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [initial] = useState(() => {
    try {
      return { graph: readBlueprint(props.rule) };
    } catch (e) {
      return { error: message(e) };
    }
  });
  return createPortal(
    <dialog
      ref={ref}
      className="blueprint"
      aria-labelledby="bpTitle"
      onClose={props.close}
    >
      <header className="bpTop">
        <Workflow />
        <div>
          <h2 id="bpTitle">逻辑蓝图</h2>
          <small>
            {props.rule.label} · {props.target}
          </small>
        </div>
        <button aria-label="关闭逻辑蓝图" onClick={props.close}>
          <X />
        </button>
      </header>
      {initial.graph ? (
        <Workbench {...props} initial={initial.graph} />
      ) : (
        <div className="bpProblem">
          <p role="alert">{initial.error}</p>
          <p>原公式已保留。请先在手写公式里修正这一处，再打开蓝图。</p>
          <code>{props.rule.when}</code>
          <code>{props.rule.amount}</code>
          <button onClick={props.close}>返回手写公式</button>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
function Workbench({
  rule,
  choice,
  initial,
  labels,
  inputs,
  options,
  paused,
  available,
  checkLinks,
  target,
  close,
  apply,
}: Props & { initial: Blueprint }) {
  const [{ graph, focus }, set] = useState<State>({
    graph: initial,
    focus: "when",
  });
  const [past, remember] = useState<State[]>([]);
  const [future, redoStack] = useState<State[]>([]);
  const [from, connect] = useState<string>();
  const [error, warn] = useState("");
  const [badInput, errorInput] = useState<string>();
  const [point, mark] = useState<string>();
  const [shown, reveal] = useState<number>();
  const [simulation, setSimulation] = useState<
    Partial<Record<keyof Inputs, string>>
  >({});
  const gate = conditionKey(rule);
  const [active, activate] = useState(!gate || options.has(gate));
  const side = sideOf(focus);
  const used = metrics(graph);
  const text = blueprintText(graph, rule);
  const sample = { ...inputs };
  let problem = "",
    sampleError = "",
    trace: ReturnType<typeof traceRule> | undefined,
    patch: typeof text | undefined;
  try {
    patch = writeBlueprint(graph, rule);
    if (usesSource({ ...rule, ...patch }) && !available.includes("source"))
      throw Error("请先在条件加值中选择其他数值项作为引用来源。");
    if (patch.when !== rule.when || patch.amount !== rule.amount)
      checkLinks({ ...rule, ...patch });
    if (badInput !== undefined)
      throw Error(
        "请输入 0 至 1 万亿之间的整数。固定除数须大于零且不带前导零。",
      );
  } catch (e) {
    problem = message(e);
  }
  if (!problem && patch) {
    try {
      for (const key of used) {
        const raw = simulation[key];
        if (raw !== undefined) {
          if (
            !/^-?\d+$/.test(raw) ||
            !Number.isSafeInteger(Number(raw)) ||
            Math.abs(Number(raw)) > 1e12
          )
            throw Error("请检查模拟输入「" + labels[key] + "」");
          sample[key] = Number(raw);
        }
        if (!Number.isSafeInteger(sample[key]))
          throw Error("请检查模拟输入「" + labels[key] + "」");
      }
      trace = traceRule(
        { ...rule, ...patch },
        sample,
        gate ? new Set(active ? [gate] : []) : options,
        paused,
      );
    } catch (e) {
      sampleError = message(e);
    }
  }
  const issueId =
    badInput !== undefined ? focus : problemNode(graph, problem, focus);
  const visits: Visit[] = trace?.visits ?? [];
  const finished = shown === undefined || shown >= visits.length;
  const simple = !!patch && !problem && !!simpleRule({ ...rule, ...patch });
  const changed = rule.when !== text.when || rule.amount !== text.amount;
  function jump(id: string) {
    warn("");
    errorInput(undefined);
    set({ graph, focus: id });
  }
  function clear() {
    connect(undefined);
    errorInput(undefined);
    warn("");
    reveal(undefined);
  }
  function change(next: Blueprint, id: string) {
    remember([...past.slice(-59), { graph, focus }]);
    redoStack([]);
    set({ graph: next, focus: id });
    clear();
    mark(undefined);
  }
  function update(n: Branch, id = focus) {
    try {
      change(put(graph, focus, n), id);
    } catch (e) {
      warn(message(e));
    }
  }
  function swapHistory(back: boolean) {
    const source = back ? past : future;
    if (!source.length) return;
    (back ? remember : redoStack)(source.slice(0, -1));
    (back ? redoStack : remember)([
      ...(back ? future : past),
      { graph, focus },
    ]);
    set(source.at(-1)!);
    clear();
    mark(undefined);
  }
  function pick(id: string) {
    if (!from) {
      jump(id);
      return;
    }
    try {
      change(wire(graph, from, id), id);
    } catch (e) {
      warn(message(e));
    }
  }
  function advance(count: number) {
    if (count < 1 || count > visits.length) return;
    connect(undefined);
    jump(visits[count - 1].id);
    reveal(count);
  }
  const current = shown ? visits[shown - 1] : undefined;
  function resetSamples() {
    setSimulation({});
    activate(!gate || options.has(gate));
    reveal(undefined);
  }
  const output = !trace
    ? "待检查"
    : !finished
      ? "试算中"
      : trace.delta === undefined
        ? "未触发"
        : addition(trace.delta);
  return (
    <>
      <div className="bpToolbar">
        <div className="bpTabs">
          <button aria-pressed={side === "when"} onClick={() => jump("when")}>
            <GitBranch />
            触发条件
          </button>
          <ChevronRight />
          <button
            aria-pressed={side === "amount"}
            onClick={() => jump("amount")}
          >
            加值计算
          </button>
        </div>
        <div className="bpHistory">
          <button
            aria-label="撤销节点修改"
            disabled={!past.length}
            onClick={() => swapHistory(true)}
          >
            <Undo2 />
          </button>
          <button
            aria-label="重做节点修改"
            disabled={!future.length}
            onClick={() => swapHistory(false)}
          >
            <Redo2 />
          </button>
        </div>
      </div>
      <div className="bpMain">
        <div className="bpLeft">
          <div className="bpChain">
            <span>{choice ?? (gate ? "已绑定的选项" : "每次重算")}</span>
            <ArrowRight />
            <span>
              {trace && finished ? trace.reason || "条件成立" : "条件判断"}
            </span>
            <ArrowRight />
            <strong>
              {target} <b>{output}</b>
            </strong>
          </div>
          {from && (
            <div className="bpWire">
              <span>
                已选「{labelFor(at(graph, from), labels)}
                」。点亮色节点以接入副本，替换原输入。两处可分别修改。
              </span>
              <button
                onClick={() => {
                  connect(undefined);
                  warn("");
                }}
              >
                取消连线
              </button>
            </div>
          )}
          {error && (
            <p className="bpWarn" role="alert">
              {error}
            </p>
          )}
          <BlueprintCanvas
            graph={graph}
            labels={labels}
            focus={focus}
            point={point}
            issueId={issueId}
            from={from}
            visits={visits}
            shown={shown}
            ready={!!trace}
            pick={pick}
          />
          <div className="bpDebug">
            <div className="bpActions">
              <button
                disabled={!visits.length || shown === visits.length}
                onClick={() => advance((shown ?? 0) + 1)}
              >
                <SkipForward />
                {shown === undefined ? "开始单步" : "下一步"}
              </button>
              <button
                disabled={!visits.length || shown === visits.length}
                onClick={() => advance(nextPause(visits, shown ?? 0, point))}
              >
                <Play />
                {point &&
                visits.findIndex((s) => s.id === point) >= (shown ?? 0)
                  ? "运行到断点"
                  : "运行到底"}
              </button>
              <button
                aria-label="重置单步"
                disabled={shown === undefined}
                onClick={() => reveal(undefined)}
              >
                <RotateCcw />
              </button>
              {point && (
                <button className="bpMark" onClick={() => jump(point)}>
                  <CircleDot />
                  {labelFor(at(graph, point), labels)}
                </button>
              )}
            </div>
            <div className="bpTrace" aria-live="polite">
              {sampleError ||
                (!trace
                  ? "修改节点后自动试算"
                  : current
                    ? "第 " +
                      shown +
                      " / " +
                      visits.length +
                      " 步 · " +
                      labelFor(at(graph, current.id), labels) +
                      " → " +
                      visibleValue(current.value) +
                      (current.id === point ? " · 到达断点" : "")
                    : !visits.length
                      ? trace.reason
                      : "按单条试算的输入执行，共 " +
                        visits.length +
                        " 步。灰色结果表示本次跳过。")}
            </div>
          </div>
        </div>
        <aside>
          <NodeControls
            key={focus}
            graph={graph}
            id={focus}
            labels={labels}
            available={available}
            change={update}
            errorInput={errorInput}
            badInput={badInput}
            startWire={() => {
              warn("");
              connect(focus);
            }}
            select={jump}
            stop={() => {
              mark(point === focus ? undefined : focus);
              reveal(undefined);
            }}
            marked={point === focus}
          />
          {(used.length > 0 || !!gate) && (
            <details className="bpSample">
              <summary>临时试算输入</summary>
              <small>
                只试算这条加值。临时输入彼此独立，不会写入工程或角色。
              </small>
              {gate && (
                <label className="bpGate">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => {
                      activate(e.target.checked);
                      reveal(undefined);
                    }}
                  />
                  {choice ?? "指定选项"}已生效
                </label>
              )}
              {used.map((k) => (
                <label key={k}>
                  {labels[k]}
                  <input
                    inputMode="numeric"
                    value={simulation[k] ?? String(inputs[k])}
                    aria-label={"临时输入 · " + labels[k]}
                    onChange={(e) => {
                      setSimulation({ ...simulation, [k]: e.target.value });
                      reveal(undefined);
                    }}
                  />
                </label>
              ))}
              <button onClick={resetSamples}>恢复单条试算输入</button>
            </details>
          )}
        </aside>
      </div>
      <footer>
        <div className="bpFormula">
          <div>
            <Code2 />
            <b>条件</b>
            <code>{text.when}</code>
          </div>
          <div>
            <Code2 />
            <b>加值</b>
            <code>{text.amount}</code>
          </div>
          {problem ? (
            <p role="alert" className="bpWarn">
              {problem}
              {issueId && (
                <button
                  onClick={() => {
                    if (issueId !== focus) jump(issueId);
                    connect(undefined);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLElement>(
                          ".blueprint .bpNode[aria-pressed=true]",
                        )
                        ?.focus(),
                    );
                  }}
                >
                  定位问题节点
                </button>
              )}
            </p>
          ) : (
            <small>
              {simple
                ? "可返回简单配置，也可继续手写。"
                : "当前组合超出简单配置范围，应用后可继续用蓝图或手写公式编辑。"}
            </small>
          )}
        </div>
        <div className="bpSave">
          <button onClick={close}>取消</button>
          <button
            className="primary"
            onClick={() => {
              if (patch && !problem) apply(patch);
            }}
            disabled={!patch || !!problem}
          >
            <Check />
            {changed ? "应用蓝图" : "完成查看"}
          </button>
        </div>
      </footer>
    </>
  );
}
