import { subflowById } from "../subflows";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookMarked,
  Save,
  Check,
  Download,
  Upload,
  FileCheck2,
  X,
  Play,
  RotateCw,
  RefreshCw,
  Trash2,
  Pencil,
  LocateFixed,
  StopCircle,
  ArrowLeft,
  ArrowRight,
  ChartNoAxesCombined,
} from "lucide-react";
import { saveFile } from "../Workshop";
import { filePart } from "../fileName";
import type { Mod } from "../contracts";
import { title } from "./project";
import { readCases, writeCases, type Entry } from "./store";
import { addBlockCheck, type Replay, type Trial } from "./trial";
import { explainBlock, probeLabel } from "./blockChecks";
import { useBlockEditor } from "./BlockCheckEditor";
import {
  capture,
  blockSteps,
  caseReport,
  classify,
  mergeCases,
  nameIssue,
  nameLimit,
  playCase,
  playSuite,
  updateExpected,
  verdict,
  type CaseBookData,
  type TrialCase,
  type Verdict,
} from "./trialCases";
import { packCases, unpackCases } from "./caseArchive";
import { CoveragePanel } from "./CoveragePanel";
import type { CanvasReview } from "./caseCoverage";
import "./caseBook.css";

type Props = {
  mod: Mod;
  paused: boolean;
  entry: Entry;
  trial: Trial;
  partial: boolean;
  apply: (result: Replay) => void;
  locate: (node: string, review?: CanvasReview) => void;
};
type Status = "idle" | "reading" | "saving" | "testing";
const display = (v?: number | string) =>
  v === undefined ? "未填写" : v === "" ? "空文本" : v;
const date = (timestamp: number) =>
  new Date(timestamp).toLocaleString("zh-CN", { hour12: false });
const badge = (result?: Verdict) => (result ? classify(result) : "未复测");
function stepName(mod: Mod, id: string) {
  const node = mod.flows.nodes.find((n) => n.id === id);
  return node ? title(mod, node) : "原节点已移除";
}
function recordedSteps(mod: Mod, item: TrialCase) {
  const hands = new Map<string, string[]>();
  return item.recording.steps.map((step, i) => {
    const { action, hand, draws } = step;
    let label: string = actionLabels[action.action];
    if (action.action === "trial.block")
      label +=
        " · " +
        probeLabel(mod, action.payload.probe) +
        " · " +
        explainBlock(action.payload.reason);
    const flowName = (id: string) => subflowById(mod, id)?.title ?? id;
    if (action.action === "subflow.open")
      label += " · " + flowName(action.payload.target);
    if (action.action === "subflow.jump")
      label =
        flowName(action.payload.flow) +
        " · 跳到第 " +
        (action.payload.to + 1) +
        " 步";
    if (action.action === "subflow.move") {
      const { flow, port } = action.payload;
      label =
        {
          next: "下一步",
          back: "上一步",
          confirm: "确认返回",
          cancel: "取消返回",
        }[port] +
        " · " +
        flowName(flow);
    }
    if (action.action === "deck.swap") {
      const { target, row } = action.payload;
      const slot = hands.get(target)?.indexOf(row) ?? -1;
      if (slot >= 0 && hand?.rows[slot]) {
        const table = mod.tables.collections?.find((t) => t.id === step.table);
        const name = (id: string) =>
          table?.rows.find((r) => r.id === id)?.name ?? id;
        label +=
          " · 第 " +
          (slot + 1) +
          " 张 · " +
          name(row) +
          " → " +
          name(hand.rows[slot]);
      }
    }
    if (
      hand &&
      (action.action === "deck.draw" ||
        action.action === "deck.redraw" ||
        action.action === "deck.swap")
    )
      hands.set(action.payload.target, hand.rows);
    return (
      <li key={i}>
        <b>{stepName(mod, step.node)}</b>
        <ArrowRight />
        {label}
        {step.callPath && (
          <small>
            {step.callPath
              .map((key) => {
                const [flow, index] = key.split(":");
                return flowName(flow) + " · " + (Number(index) + 1);
              })
              .join(" / ")}
          </small>
        )}
        {step.generated?.map((g) => (
          <small key={g.field}>
            {mod.model.fields.find((f) => f.id === g.field)?.label ?? g.field} ·{" "}
            {g.steps
              .map((s) => {
                const t = mod.tables.collections?.find((t) => t.id === s.table);
                return s.row
                  ? (t?.rows.find((r) => r.id === s.row)?.name ?? s.row)
                  : "无候选";
              })
              .join(" → ")}
          </small>
        ))}
        {draws.length > 0 && (
          <small>{draws.map((d) => d.face).join("、")}</small>
        )}
        {!draws.length && action.action === "deck.swap" && (
          <small>自动补牌</small>
        )}
      </li>
    );
  });
}
function fileName(mod: Mod) {
  return filePart(mod.manifest.name) + "-v" + filePart(mod.manifest.version);
}
function message(error: unknown) {
  if (error instanceof Error && error.name === "QuotaExceededError")
    return "本机存储空间不足，未保存本次更改。请先导出案例。";
  return error instanceof Error
    ? error.message
    : "操作未完成。请刷新案例列表后重试。";
}

export function CaseBook({
  mod,
  entry,
  trial,
  partial,
  apply,
  locate,
  paused,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const [visible, show] = useState(false);
  const [book, setBook] = useState<CaseBookData>();
  const [selected, select] = useState("");
  const [results, report] = useState(new Map<string, Verdict>());
  const [status, setStatus] = useState<Status>("idle");
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const [name, setName] = useState("");
  const [renaming, rename] = useState(false);
  const [changed, setChanged] = useState(false);
  const [coverage, showCoverage] = useState(false);
  const [search, query] = useState("");
  const busy = status !== "idle";
  const items = book?.items ?? [];
  const flagged = (result?: Verdict) =>
    !!(result?.issue || result?.differences.length);
  const shown = items.filter(
    (c) =>
      (!changed || flagged(results.get(c.id))) &&
      c.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const item = shown.find((c) => c.id === selected) ?? shown[0];
  const current = item && results.get(item.id);
  const issue = nameIssue(name, items);
  const count = (s: string) =>
    items.filter((c) => badge(results.get(c.id)) === s).length;
  const finished = mod.flows.nodes.some(
    (n) => n.id === trial.draft.node && n.type === "end",
  );
  const block = useBlockEditor(
    mod,
    trial.draft,
    visible && !partial && !finished,
    busy,
  );
  const hasTrial = (!!trial.steps.length || block.checking) && !partial;
  const checks = item ? blockSteps(item) : [];
  useLayoutEffect(() => {
    if (!visible) return;
    if (paused) dialog.current?.close();
    else dialog.current?.showModal();
  }, [visible, paused]);
  const wasPaused = useRef(false);
  useEffect(() => {
    const returning = wasPaused.current && !paused;
    wasPaused.current = paused;
    if (!returning) return;
    // Another tab may have changed the book while the canvas was open.
    void run("reading", async (signal) => {
      const latest = await readCases(entry.id);
      if (signal.aborted || latest.revision === book?.revision) return;
      report(new Map());
      setBook(latest);
      focus("");
      notify("其他窗口已修改案例，已刷新列表。请重新复测。");
    });
  }, [paused]);
  useEffect(
    () => () => {
      task.current?.abort();
    },
    [],
  );
  function focus(id: string) {
    showCoverage(false);
    select(id);
    rename(false);
    setChanged(false);
    query("");
  }
  function reveal(part: "list" | "detail") {
    if (!window.matchMedia("(max-width: 730px)").matches) return;
    requestAnimationFrame(() => {
      const target = dialog.current?.querySelector<HTMLElement>(
        part === "list" ? "aside" : "article",
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
  }
  function close() {
    if (status === "saving") return;
    task.current?.abort();
    block.reset();
    show(false);
  }
  async function run(
    state: Status,
    job: (signal: AbortSignal) => Promise<void>,
  ) {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setStatus(state);
    fail("");
    notify("");
    try {
      await job(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) fail(message(e));
    } finally {
      task.current = null;
      setStatus("idle");
    }
  }
  function refresh() {
    void run("reading", async (signal) => {
      const latest = await readCases(entry.id);
      if (signal.aborted) return;
      if (latest.revision !== book?.revision) report(new Map());
      setBook(latest);
      focus(selected);
    });
  }
  async function save(items: TrialCase[], text: string) {
    if (!book) throw Error("请先读取案例列表。");
    const next = await writeCases(entry, book.revision, items);
    setBook(next);
    notify(text);
  }
  function add() {
    if (!hasTrial || issue || (block.checking && !block.probe)) return;
    void run("saving", async () => {
      const next = capture(
        mod,
        block.probe ? addBlockCheck(mod, trial, block.probe) : trial,
        name,
      );
      await save([next, ...items], "已在本机保存「" + next.name + "」。");
      focus(next.id);
      setName("");
      block.reset();
    });
  }
  function remove(c: TrialCase) {
    if (
      !window.confirm(
        "删除本机案例「" + c.name + "」？此操作不会更改工程规则和当前试跑。",
      )
    )
      return;
    void run("saving", async () => {
      await save(
        items.filter((v) => v.id !== c.id),
        "已删除案例。",
      );
      report((r) => {
        const next = new Map(r);
        next.delete(c.id);
        return next;
      });
      rename(false);
    });
  }
  function editName(c: TrialCase, input: string) {
    void run("saving", async () => {
      const problem = nameIssue(input, items, c.id);
      if (problem) throw Error(problem);
      await save(
        items.map((v) => (v.id === c.id ? { ...v, name: input.trim() } : v)),
        "已保存案例名称。",
      );
      select(c.id);
      rename(false);
    });
  }
  function runAll() {
    void run("testing", async (signal) => {
      report(new Map());
      setChanged(false);
      query("");
      rename(false);
      await playSuite(mod, items, signal, (c, r) =>
        report((before) => new Map(before).set(c.id, r)),
      );
      notify("已复测 " + items.length + " 个案例。");
    });
  }
  function single(c: TrialCase, mode: "run" | "open" | "accept") {
    if (
      mode === "open" &&
      (trial.steps.length || trial.pending.trim()) &&
      !window.confirm(
        "用「" +
          c.name +
          "」的复测结果替换当前试跑？尚未保存为案例的进度和待用序列会被替换。",
      )
    )
      return;
    if (
      mode === "accept" &&
      !window.confirm(
        "用本次复测结果更新「" + c.name + "」的预期值？原预期值将被替换。",
      )
    )
      return;
    void run(mode === "accept" ? "saving" : "testing", async (signal) => {
      const result = await playCase(mod, c, signal);
      if (signal.aborted) return;
      if (mode === "accept") {
        const updated = updateExpected(mod, c, result);
        await save(
          items.map((v) => (v.id === c.id ? updated : v)),
          "已更新预期值。请重新复测。",
        );
        report((before) => {
          const next = new Map(before);
          next.delete(c.id);
          return next;
        });
        focus(c.id);
        return;
      }
      report((before) => new Map(before).set(c.id, verdict(result)));
      if (mode === "open") {
        block.reset();
        show(false);
        apply(result);
      }
    });
  }
  function importFile(source: File) {
    void run("saving", async () => {
      if (source.size > 12_000_000) throw Error("案例文件超过 12 MB。");
      const imported = unpackCases(
        new Uint8Array(await source.arrayBuffer()),
        mod.lock.id,
      );
      const {
        items: merged,
        skipped,
        renamed,
        added,
      } = mergeCases(items, imported);
      if (!added) {
        notify("案例均已存在，未重复导入。");
        return;
      }
      if (
        !window.confirm(
          "导入 " +
            added +
            " 个案例？同名另存 " +
            renamed +
            " 个，跳过重复 " +
            skipped +
            " 个。已有案例保持原样，导入后由你启动复测。",
        )
      )
        return;
      await save(merged, "已导入 " + added + " 个案例。");
      focus(merged[items.length].id);
    });
  }
  function download(summary: boolean) {
    try {
      fail("");
      if (summary)
        saveFile(
          caseReport(mod, items, results),
          fileName(mod) + "-复测报告",
          ".json",
          "application/json",
        );
      else
        saveFile(
          packCases(items, mod.lock.id),
          fileName(mod) + "-试跑案例",
          ".trpgtests",
        );
      notify(
        summary
          ? "已导出报告，包含流程覆盖、差异值和规则版本。"
          : "已导出本工程的全部案例，文件含试填内容，请妥善保管。",
      );
    } catch (e) {
      fail(message(e));
    }
  }
  return (
    <>
      <button
        aria-label="试跑案例"
        onClick={() => {
          show(true);
          refresh();
        }}
      >
        <BookMarked />
        试跑案例{items.length > 0 ? " · " + items.length : ""}
      </button>
      {visible &&
        createPortal(
          <dialog
            ref={dialog}
            className="trialCases"
            aria-labelledby="casesTitle"
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
          >
            <header>
              <BookMarked />
              <h2 id="casesTitle">试跑案例</h2>
              <small title={mod.lock.digest}>v{mod.lock.version}</small>
              <span className="space" />
              <button
                aria-label="刷新案例列表"
                title="刷新案例列表"
                disabled={busy}
                onClick={refresh}
              >
                <RefreshCw />
              </button>
              <button
                aria-label="关闭试跑案例"
                disabled={status === "saving"}
                onClick={close}
              >
                <X />
              </button>
            </header>
            <div className="caseScroll">
              <div className="caseIntro" hidden={coverage}>
                <div className="caseHint">
                  <p>
                    案例含试填内容、操作、随机结果和预期值。保存在本机，可单独导出。
                  </p>
                  {block.editor}
                </div>
                {hasTrial ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      add();
                    }}
                  >
                    <label>
                      当前试跑 · {finished ? "已完成" : "进行中"} ·{" "}
                      {trial.steps.length} 步
                      {block.checking ? " + 1 次检查" : ""}
                      <input
                        aria-label="案例名称"
                        disabled={status === "saving"}
                        placeholder="给这条路线起个名字"
                        value={name}
                        maxLength={nameLimit}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <button
                      disabled={
                        busy ||
                        !!issue ||
                        !book ||
                        (block.checking && !block.probe)
                      }
                    >
                      <Save />
                      保存为案例
                    </button>
                    {name && issue && (
                      <small className="caseWarn">{issue}</small>
                    )}
                  </form>
                ) : (
                  <small>
                    {partial
                      ? "复测中断，请回到试跑完成一次有效操作后再保存。"
                      : "可直接检查必填项，或在试跑中填写、掷骰或前进后再保存路线。"}
                  </small>
                )}
              </div>
              <div className="caseTools">
                {status === "testing" ? (
                  <button
                    onClick={() => {
                      task.current?.abort();
                      notify("已停止复测。");
                    }}
                  >
                    <StopCircle />
                    停止复测
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={busy || !items.length}
                    onClick={runAll}
                  >
                    <RotateCw />
                    全部复测
                  </button>
                )}
                <div aria-live="polite" className="caseCounts">
                  <b>共 {items.length} 条</b>
                  {["一致", "变化", "中断", "未复测"].map((s) => (
                    <span key={s} data-state={s}>
                      {s} {count(s)}
                    </span>
                  ))}
                </div>
                {!!items.length && (
                  <button
                    className="coverageSwitch"
                    aria-pressed={coverage}
                    onClick={() => {
                      showCoverage(!coverage);
                      rename(false);
                    }}
                  >
                    <ChartNoAxesCombined />
                    {coverage ? "返回案例" : "流程覆盖"}
                  </button>
                )}
              </div>
              {error ? (
                <p className="caseWarn" role="alert">
                  {error}
                </p>
              ) : notice ? (
                <p className="caseNotice" role="status">
                  {notice}
                </p>
              ) : null}
              {!items.length ? (
                <div className="caseEmpty">
                  <FileCheck2 />
                  <h3>
                    {status === "reading"
                      ? "正在读取案例…"
                      : "为不同路线各留一份预期结果"}
                  </h3>
                  <p>
                    保存后可一起复测，检查改动影响了哪些数值、点数花费或流程。也可从本工程的案例文件导入。
                  </p>
                </div>
              ) : coverage ? (
                <CoveragePanel
                  mod={mod}
                  items={items}
                  results={results}
                  busy={busy}
                  locate={locate}
                  open={(id) => {
                    focus(id);
                    reveal("detail");
                  }}
                />
              ) : (
                <div className="caseColumns">
                  <aside aria-label="案例列表" tabIndex={-1}>
                    <div className="caseFilter">
                      <input
                        type="search"
                        aria-label="搜索试跑案例"
                        placeholder="搜索案例"
                        value={search}
                        onChange={(e) => {
                          query(e.target.value);
                          rename(false);
                        }}
                      />
                      <label>
                        <input
                          type="checkbox"
                          disabled={!changed && !results.size}
                          checked={changed}
                          onChange={(e) => {
                            setChanged(e.target.checked);
                            rename(false);
                          }}
                        />
                        仅变化和中断
                      </label>
                    </div>
                    <div className="caseList">
                      {shown.map((c) => (
                        <button
                          key={c.id}
                          aria-label={c.name}
                          aria-pressed={item === c}
                          onClick={() => {
                            select(c.id);
                            rename(false);
                            reveal("detail");
                          }}
                        >
                          <b>{c.name}</b>
                          <span data-state={badge(results.get(c.id))}>
                            {badge(results.get(c.id))}
                          </span>
                          <small>
                            {c.recording.finished ? "已完成" : "中途"} ·{" "}
                            {c.recording.steps.length} 步 · v{c.lock.version}
                            {blockSteps(c).length > 0 && " · 含拦截检查"}
                          </small>
                        </button>
                      ))}
                      {!shown.length && <p>没有匹配的案例。</p>}
                    </div>
                  </aside>
                  {item && (
                    <article key={item.id} aria-label="案例详情" tabIndex={-1}>
                      <button
                        className="caseReturn"
                        onClick={() => reveal("list")}
                      >
                        <ArrowLeft />
                        返回案例列表
                      </button>
                      {renaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            editName(
                              item,
                              new FormData(e.currentTarget).get(
                                "name",
                              ) as string,
                            );
                          }}
                        >
                          <input
                            autoFocus
                            name="name"
                            aria-label="修改案例名称"
                            maxLength={nameLimit}
                            defaultValue={item.name}
                          />
                          <button disabled={busy}>
                            <Check />
                            保存名称
                          </button>
                          <button type="button" onClick={() => rename(false)}>
                            取消
                          </button>
                        </form>
                      ) : (
                        <div className="caseHeading">
                          <h3>{item.name}</h3>
                          <button
                            aria-label="重命名案例"
                            title="重命名"
                            disabled={busy}
                            onClick={() => rename(true)}
                          >
                            <Pencil />
                          </button>
                          <button
                            aria-label="删除案例"
                            title="删除"
                            disabled={busy}
                            onClick={() => remove(item)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )}
                      <small title={"原规则 " + item.lock.digest}>
                        {date(item.saved)} ·{" "}
                        {item.lock.digest === mod.lock.digest
                          ? "当前规则"
                          : "原规则 v" + item.lock.version + " · 内容已更改"}
                        {item.lock.id !== mod.lock.id &&
                          " · 原包标识 " + item.lock.id}
                      </small>
                      <div className="caseActions">
                        <button
                          disabled={busy}
                          onClick={() => single(item, "run")}
                        >
                          <RotateCw />
                          复测本条
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => single(item, "open")}
                        >
                          <Play />
                          {current?.issue ? "从停点继续" : "带入试跑"}
                        </button>
                        {current?.issue && (
                          <button
                            disabled={busy}
                            onClick={() => locate(current.node)}
                          >
                            <LocateFixed />
                            定位停点
                          </button>
                        )}
                      </div>
                      {current ? (
                        <div className="caseReview" data-state={badge(current)}>
                          {current.issue ? (
                            <>
                              <b>中断 · {stepName(mod, current.node)}</b>
                              <p>{current.issue}</p>
                            </>
                          ) : current.differences.length ? (
                            <>
                              <b>{current.differences.length} 项变化</b>
                              <table aria-label="复测结果变化">
                                <thead>
                                  <tr>
                                    <th>项目</th>
                                    <th>预期</th>
                                    <th>本次</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {current.differences.map((d, i) => (
                                    <tr key={i}>
                                      <th scope="row">{d.label}</th>
                                      <td>{display(d.before)}</td>
                                      <td>{display(d.after)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              <button
                                disabled={busy}
                                onClick={() => single(item, "accept")}
                              >
                                以本次结果更新预期
                              </button>
                            </>
                          ) : (
                            <>
                              <b>结果一致 · {current.reached} 步</b>
                              <p>
                                {checks.length
                                  ? "拦截原因和角色数据都符合预期。"
                                  : "字段值、数值项和点数收支均符合预期。"}
                              </p>
                            </>
                          )}
                        </div>
                      ) : (
                        <p>
                          复测会从头重放已记录的步骤，不消耗当前试跑的骰面或抽牌位置。
                        </p>
                      )}
                      {checks.length > 0 && (
                        <ul className="blockSummary" aria-label="预期拦截">
                          {checks.map(({ number, check }) => (
                            <li key={number}>
                              <b>
                                第 {number} 步 ·{" "}
                                {current && current.reached >= number
                                  ? "已拦截"
                                  : "预期拦截"}{" "}
                                · {probeLabel(mod, check.probe)}
                              </b>{" "}
                              · {explainBlock(check.reason)}
                            </li>
                          ))}
                        </ul>
                      )}
                      <details>
                        <summary>
                          查看预期值 · {item.recording.expected.length} 项
                        </summary>
                        {item.recording.expected.length ? (
                          <dl>
                            {item.recording.expected.map((v) => (
                              <div key={v.key}>
                                <dt>{v.label}</dt>
                                <dd>{display(v.value)}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : (
                          <p>此时还没有可对照的字段值。</p>
                        )}
                      </details>
                      <details>
                        <summary>
                          步骤与随机结果 · {item.recording.steps.length} 步
                        </summary>
                        <ol>{recordedSteps(mod, item)}</ol>
                      </details>
                    </article>
                  )}
                </div>
              )}
            </div>
            <footer>
              <input
                ref={file}
                hidden
                type="file"
                aria-label="选择案例文件"
                accept=".trpgtests"
                onChange={(e) => {
                  const selected = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (selected) importFile(selected);
                }}
              />
              <button
                disabled={busy || !book}
                onClick={() => file.current?.click()}
              >
                <Upload />
                导入案例
              </button>
              <button
                disabled={busy || !items.length}
                onClick={() => download(false)}
              >
                <Download />
                导出案例
              </button>
              <span className="space" />
              <button
                disabled={busy || !results.size}
                onClick={() => download(true)}
              >
                <FileCheck2 />
                导出报告
              </button>
            </footer>
          </dialog>,
          document.body,
        )}
    </>
  );
}
const actionLabels = {
  "trial.block": "拦截检查",
  "input.set": "填写内容",
  "choice.set": "选择记录",
  "choice.clear": "清除选项",
  "choice.generate": "随机填写",
  roll: "掷骰",
  reroll: "重掷",
  "roll.page": "批量掷骰",
  "deck.draw": "抽牌",
  "deck.redraw": "重抽",
  "deck.swap": "单张换牌",
  "allocation.set": "调整点数",
  "allocation.release": "退回暂停的投入",
  "subflow.open": "打开子流程",
  "subflow.jump": "跳转子流程步骤",
  "subflow.move": "子流程导航",
  exit: "切换步骤",
  "check.return": "返回调整",
  "edit.jump": "跳转",
  "growth.set": "分配成长点数",
  "growth.check": "进行成长检定",
  "growth.decline": "调整检定奖励",
  "growth.session": "记录成长场次",
  "growth.allocate": "补充分配",
  "growth.reset": "撤回补分",
  "growth.commit": "确认成长",
};
