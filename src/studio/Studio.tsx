import { TemplatePicker } from "./TemplatePicker";
import { useProjectFinder } from "./useProjectFinder";
import { upgradeTables } from "./records";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Box,
  ChevronRight,
  Download,
  HardDriveDownload,
  FolderOpen,
  FolderPlus,
  Workflow,
  Play,
  Redo2,
  Undo2,
  CheckCircle2,
  TriangleAlert,
  Database,
  PanelsTopLeft,
  PanelsRightBottom,
  Settings2,
  FileText,
  Package,
  Trash2,
  Upload,
  Copy,
  FileDown,
  ClipboardCheck,
  Compass,
  Plus,
  Check,
} from "lucide-react";
import { saveFile } from "../Workshop";
import { filePart } from "../fileName";
import type { Workspace } from "../storage";
import { InstallDialog } from "./InstallDialog";
import {
  prepareDownload,
  reviewInstall,
  type Compiled,
  type InstallReview,
} from "./installation";
import { VersionConflict } from "./publication";
import {
  packProject,
  type Project,
  type Change,
  inspectProject,
  type Destination,
  compile,
  uid,
} from "./project";
import {
  type Entry,
  newProject,
  projects,
  readProject,
  removeProject,
  saveProject,
} from "./store";
import { Flow } from "./Flow";
import type { CanvasReview } from "./caseCoverage";
import { Rules, Data, Info, Pages } from "./Panels";
import { Mapping } from "./Mapping";
import { useTemplate } from "./mappingData";
import { Playtest } from "./Playtest";
import { SheetEditor } from "./SheetEditor";
import { CheckList, useReveal } from "./Checks";
import type { Sample } from "./trial";
import { blankProject, startPage } from "./start";
import { AuthorGuide } from "./AuthorGuide";
import { explainImport, prepareFile } from "./fileImport";
import { FileNotice, type ImportNotice } from "./FileNotice";
import "./studio.css";
import "./components.css";
import "./mapping.css";
import "./flowCanvas.css";
import "./canvasGroups.css";

const to = (id = "") => {
  location.hash = "/studio" + (id ? "/" + id : "");
};
const message = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败，请检查文件或浏览器空间。";
function Brand() {
  return (
    <div className="studioBrand">
      <img width="38" height="38" src="./logo.png" alt="" />
      车卡工坊 <span>Studio</span>
    </div>
  );
}
function Library() {
  const [choosing, choose] = useState(false);
  const [list, setList] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, report] = useState<ImportNotice>();
  const file = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLInputElement>(null);
  useEffect(() => {
    projects()
      .then(setList)
      .catch((e) => setError(message(e)));
  }, []);
  async function saveCopy(project: Project, sourcePdf?: string) {
    setBusy(true);
    setError("");
    try {
      to((await newProject(project, sourcePdf)).id);
    } catch (e) {
      setError("工程未能保存，请检查浏览器存储空间。" + message(e));
      setBusy(false);
    }
  }
  async function create(source: File | Entry | "blank") {
    setBusy(true);
    setError("");
    report(undefined);
    try {
      let p: Project;
      if (source === "blank") p = blankProject();
      else if (source instanceof File) {
        const { project, fixes } = await prepareFile(source);
        if (fixes?.length) {
          report({ name: source.name, project, fixes });
          setBusy(false);
          return;
        }
        p = project;
      } else {
        p = (await readProject(source.id)).project;
        p.def.manifest.id = uid("local.mod");
        p.def.manifest.name = (p.def.manifest.name + " · 副本").slice(0, 100);
      }
      await saveCopy(
        p,
        source instanceof File && /\.pdf$/i.test(source.name)
          ? source.name.split(/[\\/]/).at(-1)
          : undefined,
      );
    } catch (e) {
      if (source instanceof File)
        report({ name: source.name, problem: explainImport(e, source.name) });
      else setError("无法创建工程。" + message(e));
      setBusy(false);
    }
  }
  return (
    <div className="studioLibrary">
      <div className="studioTop">
        <Brand />
        <span className="space" />
        <button onClick={() => (location.hash = "/home")}>
          <ArrowLeft />
          返回工坊
        </button>
      </div>
      {choosing && (
        <TemplatePicker projects={list} close={() => choose(false)} open={to} />
      )}
      <main>
        <div className="studioIntro">
          <small>MOD 创作工作区</small>
          <h1>我的工程</h1>
          <p>
            从空白画布开始，也可以选择样例、自备表单或导入已有规则。
            <br />
            工程自动保存在当前浏览器。打开工程后，可从侧栏「制作清单」查看下一步。
          </p>
          <div className="row">
            <button
              className="primary"
              disabled={busy}
              onClick={() => void create("blank")}
            >
              <FolderPlus />
              新建空白工程
            </button>
            <button disabled={busy} onClick={() => choose(true)}>
              <Plus />
              从模板新建
            </button>
            <button disabled={busy} onClick={() => form.current?.click()}>
              <Plus />
              用可填 PDF 新建
            </button>
            <input
              type="file"
              ref={form}
              hidden
              aria-label="选择空白 PDF"
              accept=".pdf"
              onChange={(e) => {
                const item = e.target.files?.[0];
                e.target.value = "";
                if (item) void create(item);
              }}
            />
            <button disabled={busy} onClick={() => file.current?.click()}>
              <Upload />
              导入工程或 MOD
            </button>
          </div>
          <input
            hidden
            ref={file}
            aria-label="选择工程或 MOD"
            type="file"
            accept=".trpgmod,.trpgproject"
            onChange={(e) => {
              const item = e.target.files?.[0];
              e.target.value = "";
              if (item) void create(item);
            }}
          />
        </div>
        {notice && (
          <FileNotice
            notice={notice}
            busy={busy}
            accept={saveCopy}
            close={() => report(undefined)}
            retry={() =>
              (notice.name.toLowerCase().endsWith(".pdf")
                ? form
                : file
              ).current?.click()
            }
          />
        )}
        {error && <div role="alert">{error}</div>}
        <div className="row">
          <h2>本地工程</h2>
          <small>{list.length} 个</small>
        </div>
        {!list.length && (
          <p>
            {busy
              ? "正在创建工程…"
              : "暂无本地工程。导入 MOD 时会自动递增修订版本，保留原文件。"}
          </p>
        )}
        {list.map((item) => (
          <div key={item.id} className="studioEntryRow">
            <button className="projectOpen" onClick={() => to(item.id)}>
              <FolderOpen />
              <span>
                {item.name || "未命名工程"}
                {item.sourcePdf && (
                  <small
                    className="projectSource"
                    title="创建时使用的表单，仅保存在本机列表"
                  >
                    <FileText />
                    <bdi>{item.sourcePdf}</bdi>
                  </small>
                )}
                <small>
                  v{item.version} ·{" "}
                  {new Date(item.updated).toLocaleString("zh-CN")}
                </small>
              </span>
              <span className="space" />
              <ChevronRight />
            </button>
            <button
              aria-label="复制工程"
              title="复制为独立规则"
              disabled={busy}
              onClick={() => void create(item)}
            >
              <Copy />
            </button>
            <button
              aria-label="删除工程"
              title="删除工程"
              disabled={busy}
              onClick={async () => {
                if (
                  !window.confirm(
                    "永久删除本机工程「" +
                      item.name +
                      "」及其试跑案例？如需保留，请分别备份工程和案例。",
                  )
                )
                  return;
                try {
                  await removeProject(item);
                  setList(await projects());
                } catch (e) {
                  setError(message(e));
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <footer>工程备份使用 .trpgproject　·　玩家安装包使用 .trpgmod</footer>
      </main>
    </div>
  );
}
const panels = [
  ["车卡流程", Workflow],
  ["页面布局", PanelsTopLeft],
  ["规则数据", Database],
  ["计算与条件", Settings2],
  ["成卡展示", PanelsRightBottom],
  ["PDF 映射", FileText],
  ["工程信息", Box],
] as const;
type Tab = (typeof panels)[number][0];
function Editor({
  initial,
  enter,
}: {
  initial: Awaited<ReturnType<typeof readProject>>;
  enter: (workspace: Workspace) => void;
}) {
  const [p, set] = useState(() => {
    const project = {
      ...initial.project,
      def: structuredClone(initial.project.def),
    };
    upgradeTables(project.def);
    return project;
  });
  const [tab, open] = useState<Tab>(
    p.def.pdf.mode === "none" || p.def.pdf.bindings.length
      ? "车卡流程"
      : "PDF 映射",
  );
  const [selected, select] = useState(p.def.flows.start);
  const [page, choose] = useState(p.def.pages[0]?.id ?? "");
  const [checking, check] = useState(false);
  const [guiding, guide] = useState(false);
  const [building, build] = useState(false);
  const [target, reveal] = useState<Destination>();
  const [jump, markJump] = useState(0);
  useReveal(target);
  function locate(next: Destination) {
    check(false);
    if (next.node) select(next.node);
    if (next.page) choose(next.page);
    if (next.panel === "规则数据" || next.panel === "成卡展示")
      markJump((n) => n + 1);
    reveal({ ...next });
    open(next.panel);
  }
  function switchPanel(next: Tab) {
    reveal(undefined);
    if (tab === "车卡流程" && next === "页面布局") {
      const node = p.def.flows.nodes.find((v) => v.id === selected);
      if (node?.type === "page") choose(node.page);
    } else if (tab === "页面布局" && next === "车卡流程") {
      const node = p.def.flows.nodes.find(
        (v) => v.type === "page" && v.page === page,
      );
      if (node) select(node.id);
    }
    open(next);
  }
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [suggestion, suggest] = useState("");
  const [failure, fail] = useState("");
  const [saving, mark] = useState(false);
  const [busy, lock] = useState(false);
  const [review, reviewing] = useState<{
    compiled: Compiled;
    initial: InstallReview;
    trial?: Sample;
  }>();
  const [test, run] = useState<Compiled>();
  const [sample, keep] = useState<Sample>();
  const [coverage, showCoverage] = useState<CanvasReview>();
  const session = useRef({
    entry: initial.entry,
    current: p,
    template: p.template,
    queue: Promise.resolve(),
    undo: [] as Project[],
    redo: [] as Project[],
  }).current;
  const m = p.def.manifest;
  const sheet = useTemplate(p);
  const issues = inspectProject(p.def);
  const ruleIssue = issues[0]?.message;
  if (sheet.issue && !issues.some((i) => i.message === sheet.issue))
    issues.push({ panel: "PDF 映射", message: sheet.issue });
  const issue = issues[0]?.message;
  useEffect(() => {
    if (!failure && !saving) return;
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [failure, saving]);
  function update(next: Project) {
    showCoverage(undefined);
    run(undefined);
    session.current = next;
    set(next);
    mark(true);
    setNotice("");
    suggest("");
    setError("");
    session.queue = session.queue.then(async () => {
      if (session.current !== next) return;
      try {
        session.entry = await saveProject(
          session.entry,
          next,
          session.template !== next.template,
        );
        session.template = next.template;
        fail("");
      } catch (e) {
        fail(message(e));
      } finally {
        if (session.current === next) mark(false);
      }
    });
  }
  const change: Change = (fn) => {
    const base = session.current;
    const next = {
      ...structuredClone({
        def: base.def,
        layout: base.layout,
        ...(base.canvas ? { canvas: base.canvas } : {}),
      }),
      template: base.template,
    };
    fn(next);
    session.undo.push(base);
    if (session.undo.length > 60) session.undo.shift();
    session.redo = [];
    update(next);
  };
  function travel(back: boolean) {
    const from = back ? session.undo : session.redo;
    if (!from.length) return;
    (back ? session.redo : session.undo).push(p);
    update(from.pop()!);
  }
  function start() {
    let page = "";
    change((project) => {
      page = startPage(project).id;
    });
    select(session.current.def.flows.start);
    locate({ panel: "页面布局", page });
    setNotice("已建立角色信息页并连到创建完成，可继续添加组件。");
  }
  function changeVersion(version: string, trial = review?.trial) {
    if (trial) keep(trial);
    run(undefined);
    reviewing(undefined);
    change((p) => {
      p.def.manifest.version = version;
    });
    locate({ panel: "工程信息", anchor: "info:version" });
  }
  const fileTitle =
    (filePart(m.name) || "未命名工程") + "-v" + (filePart(m.version) || "草稿");
  const backup = () => writeBackup(false);
  function writeBackup(omitCanvas: boolean) {
    try {
      const { def, layout, template } = p;
      saveFile(
        packProject(omitCanvas ? { def, layout, template } : p),
        (omitCanvas ? "Studio-无分组和备注-" : "Studio-") +
          fileTitle +
          "-" +
          initial.entry.id.slice(0, 8),
        ".trpgproject",
      );
      setNotice(
        omitCanvas
          ? "已生成工程副本，未包含流程分组和备注"
          : p.canvas
            ? "已生成工程备份，含流程分组或备注"
            : "已生成工程备份",
      );
    } catch (e) {
      setError(message(e));
    }
  }
  async function output(
    action: "trial" | "install" | "download",
    trial?: Sample,
  ) {
    lock(true);
    setError("");
    setNotice("");
    suggest("");
    try {
      await session.queue;
      const entry = session.entry;
      const compiled = test ?? (await compile(p));
      const { mod, bytes } = compiled;
      if (action === "trial") {
        if (session.current !== p)
          throw Error("工程内容已变化，请保存后重试。");
        showCoverage(undefined);
        run(compiled);
        return;
      }
      await (await import("../pdf")).checkBindings(mod);
      if (session.current !== p) throw Error("工程内容已变化，请保存后重试。");
      if (action === "install") {
        const initial = await reviewInstall(entry, mod.lock);
        if (session.current !== p)
          throw Error("工程内容已变化，请保存后重试。");
        reviewing({ compiled, initial, trial });
        return;
      }
      const { saved, unchecked } = await prepareDownload(entry, mod.lock);
      session.entry = saved;
      saveFile(bytes, fileTitle, ".trpgmod");
      setNotice(
        "已生成 " +
          fileTitle +
          ".trpgmod · " +
          mod.lock.digest.slice(0, 12) +
          (unchecked ? " · 本机规则库未能完整核对" : ""),
      );
    } catch (e) {
      if (e instanceof VersionConflict) suggest(e.suggested);
      setError(message(e));
    } finally {
      lock(false);
    }
  }
  const blocked = busy || saving || !!failure || !!issue || sheet.pending;
  const finder = useProjectFinder({
    p,
    paper: sheet.info?.fields,
    tab,
    selected,
    page,
    enabled: !busy && !review && (!test || !!coverage),
    go: locate,
  });
  const installDialog = review && (
    <InstallDialog
      compiled={review.compiled}
      initial={review.initial}
      entry={session.entry}
      returnLabel={test && !coverage ? "返回试跑" : "继续编辑"}
      enter={enter}
      close={() => reviewing(undefined)}
      changeVersion={changeVersion}
    />
  );
  // A coverage jump is a temporary view of the same compiled revision. Keep
  // the live trial in place until the first edit or an explicit dismissal.
  const playtest = test && (
    <div hidden={!!coverage}>
      <Playtest
        paused={!!coverage}
        entry={session.entry}
        mod={test.mod}
        previous={sample}
        publish={
          blocked ? undefined : (action, trial) => void output(action, trial)
        }
        publishIssue={failure || error || issue}
        published={notice}
        suggestion={suggestion}
        changeVersion={changeVersion}
        busy={busy}
        save={keep}
        close={(target) => {
          showCoverage(target?.review);
          if (target)
            locate({
              node: target.node,
              page: target.page,
              panel: target.sheet
                ? "成卡展示"
                : target.page
                  ? "页面布局"
                  : "车卡流程",
            });
          if (!target?.review) run(undefined);
        }}
      />
    </div>
  );
  if (test && !coverage)
    return (
      <>
        {playtest}
        {installDialog && (
          <div className="editor installHost">{installDialog}</div>
        )}
      </>
    );
  const props = { p, change };
  const editor = (
    <div className="editor">
      {finder.dialog}
      {installDialog}
      {guiding && (
        <AuthorGuide
          p={p}
          sheet={sheet}
          entry={session.entry}
          issues={issues}
          sample={sample}
          saving={saving}
          failure={failure}
          close={() => guide(false)}
          go={locate}
          start={start}
          batch={() => {
            locate({ panel: "PDF 映射" });
            build(true);
          }}
          check={() => check(true)}
          backup={backup}
          output={output}
          version={changeVersion}
        />
      )}
      {checking && (
        <CheckList
          def={p.def}
          issues={issues}
          pending={sheet.pending}
          close={() => check(false)}
          go={locate}
        />
      )}
      <div className="studioTop">
        <button
          className="studioBack"
          aria-label="返回工程列表"
          title="返回工程列表"
          disabled={saving || busy}
          onClick={() => {
            if (!failure || confirm("当前内容未保存，确定离开？")) to();
          }}
        >
          <ArrowLeft />
        </button>
        <Brand />
        <button
          className="fileTitle"
          title="工程信息"
          onClick={() => open("工程信息")}
        >
          {m.name || "未命名工程"}
          <small>v{m.version}</small>
        </button>
        <small className="saveState">
          {!failure && !saving && <Check size={16} />}
          {failure ? "未保存" : saving ? "保存中" : "已保存"}
        </small>
        <span className="space" />
        <button
          title="撤销"
          aria-label="撤销"
          disabled={!session.undo.length || busy}
          onClick={() => travel(true)}
        >
          <Undo2 />
        </button>
        <button
          title="重做"
          aria-label="重做"
          disabled={!session.redo.length || busy}
          onClick={() => travel(false)}
        >
          <Redo2 />
        </button>
        <div className="studioActions">
          <button
            className="studioAction"
            onClick={backup}
            title={
              p.canvas
                ? "包含流程分组和作者备注。可在工程信息中导出不含这些内容的副本。"
                : undefined
            }
          >
            <FileDown />
            备份工程
          </button>
          <button
            className="studioAction"
            disabled={busy || !!ruleIssue}
            onClick={() => void output("trial")}
          >
            <Play />
            试跑
          </button>
          <button
            className="studioAction"
            disabled={blocked}
            onClick={() => void output("install")}
          >
            <HardDriveDownload />
            安装到本机
          </button>
          <button
            className="primary"
            disabled={blocked}
            onClick={() => void output("download")}
          >
            <Download />
            导出 MOD
          </button>
        </div>
      </div>
      <div className="studioWork">
        <div className="studioRail">
          <button
            className="openGuide"
            title="制作清单"
            aria-label="制作清单"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => guide(true)}
          >
            <Compass />
            <span>制作清单</span>
          </button>
          {finder.actions}
          <h4>工程资源</h4>
          {panels.map(([t, Icon]) => (
            <button
              key={t}
              title={t}
              aria-label={t}
              aria-pressed={tab === t}
              onClick={() => switchPanel(t)}
            >
              <Icon />
              <span>{t}</span>
            </button>
          ))}
          <div className="railInfo">
            <h4>内容概览</h4>
            {[
              [p.def.flows.nodes.length, "节点"],
              [p.def.pages.length, "页面"],
              [p.def.tables.collections!.length, "数据表"],
              [
                p.def.tables.collections!.reduce(
                  (n, t) => n + t.rows.length,
                  0,
                ),
                "记录",
              ],
            ].map(([n, t]) => (
              <small key={t}>
                {t}
                <span className="space" />
                {n}
              </small>
            ))}
          </div>
          <span className="space" />
          <small>
            <Package size={16} />
            规约 {m.specVersion}
          </small>
        </div>
        <div
          className="studioCenter"
          inert={busy}
          ref={finder.area}
          onFocusCapture={finder.track}
        >
          <div className="studioTabs">
            {panels
              .filter(
                ([t]) =>
                  t === tab || ["车卡流程", "页面布局", "规则数据"].includes(t),
              )
              .map(([t, Icon]) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => switchPanel(t)}
                >
                  <Icon />
                  {t}
                </button>
              ))}
          </div>
          {tab === "车卡流程" ? (
            <Flow
              {...props}
              coverage={coverage}
              returnToReport={() => showCoverage(undefined)}
              hideCoverage={() => {
                showCoverage(undefined);
                run(undefined);
              }}
              go={locate}
              issues={issues}
              reveal={target}
              selected={selected}
              select={select}
              selectPage={(id) => {
                choose(id);
                open("页面布局");
              }}
            />
          ) : (
            <div className="panelBody" key={tab}>
              {tab === "工程信息" && (
                <Info {...props} plainCopy={() => writeBackup(true)} />
              )}
              {tab === "页面布局" && !p.def.pages.length && (
                <div className="studioForm">
                  <h2>页面布局</h2>
                  <p>先在流程画布添加一个展示页面。</p>
                  <button onClick={() => open("车卡流程")}>前往车卡流程</button>
                </div>
              )}
              {tab === "页面布局" && !!p.def.pages.length && (
                <Pages {...props} id={page} choose={choose} />
              )}
              {tab === "规则数据" && (
                <Data
                  {...props}
                  references={finder.open}
                  key={jump}
                  initial={target}
                  pageId={page}
                  go={locate}
                />
              )}
              {tab === "计算与条件" && <Rules {...props} />}
              {tab === "成卡展示" && (
                <SheetEditor
                  {...props}
                  key={jump}
                  sample={sample}
                  initial={
                    target?.anchor?.startsWith("sheet:")
                      ? target.anchor.slice(6)
                      : undefined
                  }
                  info={() => open("工程信息")}
                  ready={!ruleIssue && !busy}
                  run={() => void output("trial")}
                />
              )}
              {tab === "PDF 映射" && (
                <Mapping
                  {...props}
                  initial={target}
                  sheet={sheet}
                  building={building}
                  build={build}
                  pageId={page}
                  choose={choose}
                />
              )}
            </div>
          )}
        </div>
      </div>
      <div
        className={
          "diagnostics " + (failure || error || issue ? "warning" : "")
        }
        role="status"
      >
        {failure || error || issue ? <TriangleAlert /> : <CheckCircle2 />}
        <b>
          {failure
            ? "未保存"
            : error
              ? "操作失败"
              : issue
                ? "待修正"
                : "检查通过"}
        </b>
        <span
          title={!failure && !error ? issue : undefined}
          className={!failure && !error && issue ? "issueText" : undefined}
        >
          {failure ||
            error ||
            issue ||
            notice ||
            (sheet.pending && "正在检查 PDF 字段…") ||
            "流程与引用有效 · 可试跑当前规则"}
        </span>
        {failure && <button onClick={() => update(p)}>重试保存</button>}
        {!failure && suggestion && (
          <button
            className="versionFix"
            disabled={busy || saving}
            onClick={() => changeVersion(suggestion)}
          >
            改用 v{suggestion}
          </button>
        )}
        {!failure &&
          !error &&
          !ruleIssue &&
          sheet.issue &&
          tab !== "PDF 映射" && (
            <button onClick={() => open("PDF 映射")}>查看映射</button>
          )}
        <span className="space" />
        <small>{m.id}</small>
        <button
          className="checkButton"
          aria-label="工程检查"
          disabled={busy}
          onClick={() => check(true)}
        >
          <ClipboardCheck />
          工程检查{issues.length > 0 && " · " + issues.length}
        </button>
      </div>
    </div>
  );
  return (
    <>
      {playtest}
      {editor}
    </>
  );
}
export default function Studio({
  id,
  enter,
}: {
  id?: string;
  enter: (workspace: Workspace) => void;
}) {
  const [initial, set] = useState<Awaited<ReturnType<typeof readProject>>>();
  const [error, fail] = useState("");
  useEffect(() => {
    if (id)
      readProject(id)
        .then(set)
        .catch((e) => fail(message(e)));
  }, [id]);
  if (!id) return <Library />;
  if (!initial)
    return (
      <main>
        <p>{error || "正在读取工程…"}</p>
        <button onClick={() => to()}>返回工程列表</button>
      </main>
    );
  return <Editor initial={initial} enter={enter} />;
}
