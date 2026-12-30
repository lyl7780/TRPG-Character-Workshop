import { useEffect, useRef, useState } from "react";
import {
  Box,
  CheckCircle2,
  Files,
  LayoutTemplate,
  PackageCheck,
  X,
} from "lucide-react";
import { inspectPackage, presets, type Preset } from "../catalog";
import {
  installedTemplates,
  templateBytes,
  type Entry as Installed,
} from "../storage";
import { starters, starterProject } from "./start";
import { type Entry, readProject, newProject } from "./store";
import { fromMod, uid, type Project } from "./project";
import { upgradeTables } from "./records";

type Item = {
  id: string;
  name: string;
  version?: string;
  description: string;
  source: "通用" | "站点预设" | "已安装" | "本机工程";
  load: (signal: AbortSignal) => Promise<Project>;
};
const icons = {
  通用: LayoutTemplate,
  站点预设: Box,
  已安装: PackageCheck,
  本机工程: Files,
};
export function TemplatePicker({
  projects,
  close,
  open,
}: {
  projects: Entry[];
  close: () => void;
  open: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, set] = useState<Preset[]>([]);
  const [installed, local] = useState<Installed[]>([]);
  const [query, search] = useState("");
  const [filter, group] = useState("全部");
  const [selected, choose] = useState("");
  const reading = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<"idle" | "loading" | "saving">("idle");
  const busy = phase !== "idle";
  const saving = phase === "saving";
  const [error, fail] = useState("");
  const [catalogWarning, warn] = useState("");
  const [localWarning, warnLocal] = useState("");
  const warning = [catalogWarning, localWarning].filter(Boolean).join("。");
  const [pending, wait] = useState(true);
  useEffect(() => {
    ref.current?.showModal();
    let stale = false;
    // A slow or unavailable catalog must not hold up local templates.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 10000);
    const catalog = presets(abort.signal)
      .then(({ list, skipped }) => {
        if (stale) return;
        set(list.filter((m) => !m.kind || m.kind === "base"));
        if (skipped) warn("目录跳过 " + skipped + " 个无效文件");
      })
      .catch(() => {
        if (!stale) warn("站点预设暂时不可用");
      })
      .finally(() => clearTimeout(timer));
    const packages = installedTemplates()
      .then((items) => {
        if (!stale) local(items);
      })
      .catch(() => {
        if (!stale) warnLocal("已安装的规则暂时不可用");
      });
    Promise.all([catalog, packages]).then(() => {
      if (!stale) wait(false);
    });
    return () => {
      stale = true;
      abort.abort();
      reading.current?.abort();
      clearTimeout(timer);
    };
  }, []);
  const items: Item[] = [
    ...starters.map((item, i) => ({
      id: "starter" + i,
      name: item.name,
      description: item.description,
      source: "通用" as const,
      load: async () => starterProject(item),
    })),
    ...list.map((item) => ({
      ...item,
      id: "preset" + item.file,
      source: "站点预设" as const,
      load: async (signal: AbortSignal) =>
        fromMod((await inspectPackage(item, signal)).bytes),
    })),
    ...installed.map((item) => ({
      ...item,
      id: "package" + item.digest,
      source: "已安装" as const,
      load: async () => fromMod(await templateBytes(item.digest)),
    })),
    ...projects.map((item) => ({
      id: "local" + item.id,
      name: item.name || "未命名工程",
      version: item.version,
      source: "本机工程" as const,
      description:
        "最近编辑于 " + new Date(item.updated).toLocaleString("zh-CN"),
      load: async () => (await readProject(item.id)).project,
    })),
  ];
  const term = query.trim().toLowerCase();
  const shown = items.filter(
    (item) =>
      (filter === "全部" || item.source === filter) &&
      (!term ||
        [item.name, item.description, item.version]
          .join(" ")
          .toLowerCase()
          .includes(term)),
  );
  const current = shown.find((item) => item.id === selected);
  function dismiss() {
    if (saving) return;
    reading.current?.abort();
    close();
  }
  async function create(item: Item) {
    if (busy) return;
    const abort = new AbortController();
    reading.current = abort;
    setPhase("loading");
    fail("");
    const timer = setTimeout(() => {
      if (abort.signal.aborted) return;
      abort.abort();
      fail("读取模板超时。请重试或选择其他模板。");
      setPhase("idle");
    }, 30000);
    try {
      const p = await item.load(abort.signal);
      if (abort.signal.aborted) return;
      clearTimeout(timer);
      setPhase("saving");
      upgradeTables(p.def);
      p.def.manifest.id = uid("local.mod");
      p.def.manifest.name = item.name.slice(0, 90) + " · 副本";
      p.def.manifest.version = "1.0.0";
      open((await newProject(p)).id);
    } catch (e) {
      if (abort.signal.aborted) return;
      fail(
        "无法使用此模板。" + (e instanceof Error ? e.message : "请重新选择。"),
      );
      setPhase("idle");
    } finally {
      clearTimeout(timer);
      if (reading.current === abort) reading.current = null;
    }
  }
  return (
    <dialog
      className="rollBatch templatePicker"
      ref={ref}
      aria-labelledby="pickerName"
      onCancel={(e) => {
        if (saving) e.preventDefault();
        else reading.current?.abort();
      }}
      onClose={close}
    >
      <div className="row">
        <h2 id="pickerName">选择模板</h2>
        <span className="space" />
        <button aria-label="关闭模板选择" disabled={saving} onClick={dismiss}>
          <X />
        </button>
      </div>
      <p>
        选定后会生成独立的包标识和 1.0.0 版本。原工程、规则包和角色均保持不变。
      </p>
      <div className="templateSearch">
        <input
          type="search"
          value={query}
          autoFocus
          placeholder="查找名称、说明或版本"
          aria-label="搜索模板"
          onChange={(e) => {
            search(e.target.value);
            choose("");
          }}
          disabled={busy}
        />
        <select
          value={filter}
          aria-label="模板来源"
          disabled={busy}
          onChange={(e) => {
            group(e.target.value);
            choose("");
          }}
        >
          {["全部", ...Object.keys(icons)].map((s) => (
            <option key={s} value={s}>
              {s === "全部" ? "全部来源" : s}
            </option>
          ))}
        </select>
      </div>
      {warning && <small>{warning}</small>}
      <div className="templateList">
        {shown.map((item) => {
          const Icon = icons[item.source];
          const active = current === item;
          return (
            <button
              key={item.id}
              disabled={busy}
              aria-label={"选择" + item.source + " · " + item.name}
              aria-pressed={active}
              onClick={() => {
                choose(item.id);
                fail("");
              }}
            >
              <span className="row">
                <Icon />
                {item.source}
                {item.version && " · v" + item.version}
                <span className="space" />
                {active && <CheckCircle2 />}
              </span>
              <b>{item.name}</b>
              <small>{item.description}</small>
            </button>
          );
        })}
        {!shown.length && (
          <small>
            {pending
              ? "正在读取模板…"
              : "没有匹配的模板，可切换来源或更换关键词。"}
          </small>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="row templateFooter">
        <small>{current ? "已选 · " + current.name : "请选择一个模板"}</small>
        <span className="space" />
        <button disabled={saving} onClick={dismiss}>
          取消
        </button>
        <button
          className="primary"
          disabled={!current || busy}
          onClick={() => current && void create(current)}
        >
          {saving ? "正在创建…" : busy ? "正在读取…" : "用此模板创建"}
        </button>
      </div>
    </dialog>
  );
}
