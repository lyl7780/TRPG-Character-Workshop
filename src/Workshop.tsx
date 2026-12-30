import { ReferenceButton } from "./ReferenceButton";
import { filePart } from "./fileName";
import {
  setupFor,
  setupForLayer,
  BundleDialog,
  type Setup,
} from "./BundleDialog";
import { verifyReserved } from "./growthChecks";
import { PackageSources } from "./PackageSources";
import { ExtensionInput } from "./layerArchive";
import { collision } from "./packageLocks";
import { characterName, numericRows, openTables } from "./data";
import {
  useEffect,
  useState,
  useRef,
  lazy,
  Suspense,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronRight,
  Clock3,
  Compass,
  Dices,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  House,
  Library,
  Layers3,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  backup,
  callProgress,
  organize,
  install,
  importCopy,
  installed,
  library,
  removePackage,
  restore,
  start,
  type Card,
  type Workspace,
} from "./storage";
import {
  type Backup,
  unpackCharacter,
  verifyBackup,
  verifyCharacter,
} from "./backup";
import { type Preset, presets, inspectPackage } from "./catalog";
import { DiceTool } from "./DiceTool";
import type { Draft } from "./engine";
import type { Mod } from "./contracts";
import "./workshop.css";
import { Warehouse } from "./Warehouse";

const CampaignBoard = lazy(() => import("./CampaignBoard"));
const tabs = [
  ["首页", House],
  ["角色仓库", FolderOpen],
  ["规则库", Library],
  ["战役", Compass],
  ["工具箱", Dices],
] as const;
type Tab = (typeof tabs)[number][0];
const routes: Record<Tab, string> = {
  首页: "#/home",
  角色仓库: "#/characters",
  规则库: "#/rules",
  战役: "#/campaigns",
  工具箱: "#/tools",
};
export function linkedTab() {
  return tabs.find(([t]) => routes[t] === location.hash)?.[0];
}
type Panel =
  | { type: "bundle"; initial: Setup }
  | { type: "preview"; mod: Mod; bytes?: Uint8Array }
  | { type: "remove"; mod: Mod }
  | { type: "backup" | "missing" | "organize"; card: Card }
  | { type: "import"; data: Backup; mod?: Mod };
type Data = Awaited<ReturnType<typeof library>>;
function nameOf(d: Draft) {
  return characterName(d.snapshot);
}
function time(at: number) {
  return at
    ? new Date(at).toLocaleString("zh-CN", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "早期存档";
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modalTitle"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="row">
        <h2 id="modalTitle">{title}</h2>
        <span className="space" />
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Snapshot({ draft }: { draft: Draft }) {
  return (
    <>
      <p>
        {draft.lock.id} · v{draft.lock.version}
      </p>
      <dl>
        {draft.snapshot.fields
          .filter((f) => !f.hidden)
          .map((f, i) => (
            <div key={i}>
              <dt>{f.label}</dt>
              <dd>{f.value ?? "—"}</dd>
            </div>
          ))}
        {draft.snapshot.skills.map((s) => (
          <div key={s.id}>
            <dt>{s.name}</dt>
            <dd>{s.total}</dd>
          </div>
        ))}
      </dl>
      <small>规则摘要　{draft.lock.digest}</small>
    </>
  );
}
export function saveFile(
  bytes: Uint8Array,
  name: string,
  extension = ".trpgchar",
  mime = "application/zip",
) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: mime }),
  );
  a.download = name + extension;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function Workshop({
  initialCampaign,
  initialError,
  enter,
}: {
  initialError: string;
  initialCampaign?: string;
  enter: (w: Workspace) => void;
}) {
  const [tab, setTab] = useState<Tab>(() => linkedTab() ?? "首页");
  const [{ cards, entries, warnings, campaignCount }, setData] = useState<Data>(
    {
      campaignCount: 0,
      cards: [],
      entries: [],
      warnings: [],
    },
  );
  const [available, setAvailable] = useState<Preset[]>([]);
  const [dirError, setDirError] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState("");
  const [panel, setPanel] = useState<Panel>();
  const [query, setQuery] = useState("");

  const rulesInput = useRef<HTMLInputElement>(null);
  const charInput = useRef<HTMLInputElement>(null);
  const find = (d: Draft) => entries.find((m) => m.digest === d.lock.digest);
  const currentCards = cards.filter((c) => c.location === "current");
  const pending = currentCards.find((c) => !c.final && find(c.draft));
  const presetRules = available.filter(
    (p) => !entries.some((e) => e.digest === p.digest),
  );
  const activeHome = tab === "首页";
  const warehouse = tab === "角色仓库";
  const catalog = tab === "规则库";
  function change(t: Tab) {
    history.replaceState(null, "", routes[t]);
    setTab(t);
    setQuery("");

    setNotice("");
    setError("");
    window.scrollTo(0, 0);
  }
  async function task(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      setError("操作未完成。请检查文件或本地存储后重试。" + detail);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void library()
      .then(setData)
      .catch(() =>
        setError("无法打开本地数据库，请确认浏览器允许使用站点存储。"),
      )
      .finally(() => setBusy(false));
    void presets()
      .then(({ list, skipped }) => {
        setAvailable(list);
        if (skipped > 0)
          setDirError(
            "mods 目录中有 " +
              skipped +
              " 项无法读取。请检查文件，或通过「导入规则包」查看具体原因。",
          );
      })
      .catch(() => setDirError("无法读取预设目录，仍可导入本地规则包。"));
    const follow = () => {
      const t = linkedTab();
      if (t) change(t);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  function openCard(c: Card) {
    if (!find(c.draft)) {
      setPanel({ type: "missing", card: c });
      return;
    }
    void task(async () => {
      const ws = await restore(c.draft.draftId);
      if (ws) enter(ws);
    });
  }
  function preview(source: File | Preset) {
    void task(async () => {
      try {
        setPanel({ type: "preview", ...(await inspectPackage(source)) });
      } catch (e) {
        if (!(e instanceof ExtensionInput)) throw e;
        setPanel({
          type: "bundle",
          initial: await setupForLayer(e.layer, entries),
        });
      }
    });
  }
  function readCharacter(file: File) {
    void task(async () => {
      if (file.size > 16_000_000) throw Error("角色档超过 16 MB");
      const data = unpackCharacter(new Uint8Array(await file.arrayBuffer()));
      const mod = data.bytes
        ? await verifyBackup(data, data.bytes)
        : find(data.draft)
          ? await installed(data.draft.lock.digest)
          : undefined;
      if (mod && !data.bytes) {
        verifyCharacter(mod, data.draft, data.final);
        verifyReserved(mod, data.draft, data.reserved);
      }
      setPanel({ type: "import", data, mod });
    });
  }
  const matches = (...parts: string[]) =>
    parts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const tiles = currentCards.slice(0, 3);
  const draft = pending?.draft;
  const featured = draft && find(draft);
  const route = draft?.snapshot.route;
  const steps = route
    ? route.nodes.flatMap(
        (node) => featured?.steps.filter((s) => s.node === node) ?? [],
      )
    : (featured?.steps ?? []);
  const step = steps.findIndex((x) => x.node === draft?.node);
  const pct =
    featured && step >= 0 ? Math.round(((step + 1) / steps.length) * 100) : 0;
  const importRules = (
    <button disabled={busy} onClick={() => rulesInput.current?.click()}>
      <Upload />
      导入规则包
    </button>
  );
  const create = (
    <button
      className="primary"
      disabled={busy}
      onClick={() => change("规则库")}
    >
      <Plus />
      创建角色
    </button>
  );
  const importChar = (
    <button disabled={busy} onClick={() => charInput.current?.click()}>
      <FileUp />
      导入角色
    </button>
  );
  const alert = error && <p role="alert">{error}</p>;
  const close = () => {
    if (!busy) {
      setPanel(undefined);
      setError("");
    }
  };
  function detail(digest: string) {
    void task(async () =>
      setPanel({ type: "preview", mod: await installed(digest) }),
    );
  }
  const previewMod = panel?.type === "preview" ? panel.mod : undefined;
  const already =
    previewMod && entries.some((e) => e.digest === previewMod.lock.digest);
  const inUse =
    previewMod &&
    cards.filter((c) => c.draft.lock.digest === previewMod.lock.digest).length;
  const conflict =
    previewMod && !already && collision(previewMod.lock, entries);
  const sections = [
    { title: "已安装", items: entries },
    {
      title: "可用预设",
      items: presetRules.filter((p) => p.kind !== "extension"),
    },
    ...(presetRules.some((p) => p.kind === "extension")
      ? [
          {
            title: "可用扩展",
            items: presetRules.filter((p) => p.kind === "extension"),
          },
        ]
      : []),
  ];
  function drop(e: React.DragEvent) {
    e.preventDefault();
    if (busy || panel) return;
    const f = e.dataTransfer.files[0];
    if (!f || e.dataTransfer.files.length !== 1) {
      setError("请一次拖入一个规则包或角色档。");
      return;
    }
    if (f.name.endsWith(".trpgmod")) preview(f);
    else if (f.name.endsWith(".trpgchar")) readCharacter(f);
    else setError("请使用 .trpgmod 规则包或 .trpgchar 角色档。");
  }
  return (
    <div
      className="workshop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={drop}
    >
      <header>
        <div>
          <img src="./logo.png" alt="" width="44" height="44" />
          TRPG 车卡工坊
          <div role="navigation" aria-label="工坊导航">
            {tabs.map(([t, Icon]) => (
              <button
                key={t}
                aria-current={tab === t ? "page" : undefined}
                disabled={busy}
                onClick={() => change(t)}
              >
                <Icon />
                {t}
              </button>
            ))}
          </div>
          <span className="space" />
          <button
            className="studioEntry"
            onClick={() => {
              location.hash = "/studio";
            }}
          >
            <Box size={16} />
            Studio
          </button>
        </div>
      </header>
      <main>
        <input
          ref={rulesInput}
          hidden
          aria-label="规则包文件"
          type="file"
          accept=".trpgmod"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) preview(f);
          }}
        />
        <input
          ref={charInput}
          hidden
          aria-label="角色档文件"
          type="file"
          accept=".trpgchar"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) readCharacter(f);
          }}
        />
        {tab !== "战役" && (
          <div className="headRow">
            <h1>{activeHome ? "我的工坊" : tab}</h1>
            <span className="space" />
            {(activeHome || warehouse) && (
              <>
                {importChar}
                {create}
              </>
            )}
            {catalog && (
              <>
                <button
                  disabled={busy}
                  onClick={() =>
                    setPanel({
                      type: "bundle",
                      initial: { extensions: [], decisions: [] },
                    })
                  }
                >
                  <Layers3 />
                  组合扩展
                </button>
                {importRules}
              </>
            )}
          </div>
        )}
        {!panel && alert}
        {notice && (
          <p role="status" className="notice">
            <Check size={18} />
            {notice}
          </p>
        )}
        {warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
        {activeHome && (
          <>
            <article className="hero">
              <div className="kicker">
                <Sparkles size={19} />
                {pending
                  ? "继续车卡"
                  : entries.length
                    ? "开始新旅程"
                    : "初次使用"}
              </div>
              {pending && draft && featured ? (
                <>
                  <h2>{pending.alias || nameOf(draft)}</h2>
                  <p>
                    {featured.name} · v{featured.version}
                    {" · "}
                    {steps[step]?.label ??
                      featured.steps.find((x) => x.node === draft.node)
                        ?.label ??
                      "返回调整"}
                    {draft.subflow && " / " + callProgress(draft, featured)}
                  </p>
                  <progress aria-label="当前步骤" max={100} value={pct} />
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => openCard(pending)}
                  >
                    继续车卡
                    <ArrowRight />
                  </button>
                </>
              ) : (
                <>
                  <h2>
                    {entries.length
                      ? "新的冒险，从这里开始"
                      : "创建你的第一张角色卡"}
                  </h2>
                  <p>
                    {entries.length
                      ? "挑选已安装的规则，开始新的角色故事。"
                      : "导入自己的规则包，或从工坊预设开始。"}
                  </p>
                  <div className="row">
                    {!entries.length && importRules}
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => change("规则库")}
                    >
                      {entries.length ? "选择规则" : "查看可用规则"}
                      <ArrowRight />
                    </button>
                  </div>
                </>
              )}
            </article>
            {campaignCount > 0 && (
              <button
                className="campaignShortcut"
                onClick={() => change("战役")}
              >
                <Compass />
                我的战役<span>{campaignCount} 个本地战役</span>
                <ChevronRight />
              </button>
            )}
            <div className="shelf">
              <h2>最近使用的角色</h2>
              <span className="space" />
              <button className="link" onClick={() => change("角色仓库")}>
                查看全部
                <ChevronRight />
              </button>
            </div>
          </>
        )}
        {catalog && (
          <div className="controls">
            <div className="search">
              <Search />
              <input
                type="search"
                aria-label="搜索规则"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索规则名称、ID 或版本"
              />
            </div>
          </div>
        )}
        {warehouse && (
          <Warehouse
            cards={cards}
            entries={entries}
            busy={busy}
            open={openCard}
            backup={(card) => setPanel({ type: "backup", card })}
            label={(card) => setPanel({ type: "organize", card })}
            update={(fn, note) =>
              task(async () => {
                await fn();
                setData(await library());
                if (note) setNotice(note);
              })
            }
          />
        )}
        {activeHome && (
          <>
            {tiles.length ? (
              <div className="tileGrid">
                {tiles.map((c) => {
                  const d = c.draft,
                    m = find(d);
                  return (
                    <article className="person" key={d.draftId}>
                      <button
                        disabled={busy}
                        className="character"
                        onClick={() => openCard(c)}
                      >
                        <span
                          className={
                            "portrait hue" + (d.draftId.charCodeAt(0) % 3)
                          }
                        >
                          <Sparkles />
                        </span>
                        <span className="characterBody">
                          <b>{c.alias || nameOf(d)}</b>
                          <small>
                            {m?.name ?? d.lock.id} · v{d.lock.version}
                          </small>
                          <small>
                            <Clock3 size={14} />
                            {time(c.touched)}
                          </small>
                        </span>
                        <span className="badge">
                          {!m
                            ? "缺包"
                            : c.final
                              ? "V" + c.version
                              : c.version
                                ? c.draft.growthDraft
                                  ? "成长中"
                                  : "编辑中"
                                : "草稿"}
                        </span>
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                <FolderOpen />
                {busy
                  ? "正在读取…"
                  : cards.length
                    ? "暂无活跃角色。可在角色仓库查看归档和回收站。"
                    : "还没有角色。创建角色后，进度会自动保存在当前浏览器。"}
              </div>
            )}
          </>
        )}
        {activeHome && (
          <>
            <div className="shelf">
              <h2>{entries.length ? "已安装的规则" : "工坊预设"}</h2>
              <span className="space" />
              <button className="link" onClick={() => change("规则库")}>
                管理规则
                <ChevronRight />
              </button>
            </div>
            <div className="tileGrid">
              {(entries.length
                ? entries
                : presetRules.filter((p) => p.kind !== "extension")
              )
                .slice(0, 3)
                .map((m) => (
                  <button
                    className="shortcut"
                    disabled={busy}
                    key={m.digest}
                    onClick={() =>
                      "file" in m ? preview(m as Preset) : detail(m.digest)
                    }
                  >
                    <BookOpen />
                    {m.name}
                    <small>v{m.version}</small>
                    <span className="space" />
                    <ChevronRight />
                  </button>
                ))}
              <button className="shortcut" onClick={() => change("工具箱")}>
                <Dices />
                独立骰点
                <span className="space" />
                <ChevronRight />
              </button>
            </div>
          </>
        )}
        {catalog &&
          sections.map(({ title, items }) => {
            const filtered = items.filter((m) =>
              matches(m.id, m.name, m.version),
            );
            return (
              <div key={title}>
                <div className="shelf">
                  <h2>{title}</h2>
                  <small>{filtered.length} 个版本</small>
                </div>
                {filtered.length ? (
                  <div className="tileGrid">
                    {filtered.map((m) => {
                      const preset = available.find(
                        (p) => p.digest === m.digest,
                      );
                      const local = "license" in m;
                      return (
                        <article className="ruleTile" key={m.digest}>
                          {preset?.cover ? (
                            <img src={"./" + preset.cover} alt="" />
                          ) : (
                            <div className="genericArt">
                              <Box size={48} />
                            </div>
                          )}
                          <div className="ruleBody">
                            <div className="row">
                              <h2>{m.name}</h2>
                              <span className="space" />
                              <small>v{m.version}</small>
                            </div>
                            <p>{m.description}</p>
                            <small>
                              {local && m.recipe
                                ? "组合 · " +
                                  m.recipe.layers.length +
                                  " 个扩展 · " +
                                  m.digest.slice(0, 8)
                                : m.id}
                            </small>
                            <div className="row ruleCommands">
                              {local ? (
                                <>
                                  <button
                                    className="link"
                                    disabled={busy}
                                    onClick={() => detail(m.digest)}
                                  >
                                    版本详情
                                  </button>
                                  <ReferenceButton
                                    source={m.digest}
                                    disabled={busy}
                                    className="link"
                                  />
                                  <span className="space" />
                                  <button
                                    className="primary"
                                    disabled={busy}
                                    onClick={() =>
                                      task(async () =>
                                        enter(await start(m.digest)),
                                      )
                                    }
                                  >
                                    开始车卡
                                    <ArrowRight />
                                  </button>
                                </>
                              ) : (
                                <button
                                  disabled={busy}
                                  onClick={() => preview(m as Preset)}
                                >
                                  {preset?.kind === "extension" ? (
                                    <>
                                      <Layers3 />
                                      加入组合
                                    </>
                                  ) : (
                                    <>
                                      <Download />
                                      查看并安装
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <small>
                    {query
                      ? "未找到匹配的规则。"
                      : title === "已安装"
                        ? "尚未安装。可从下方预设选择，也可以手动导入。"
                        : "暂无其他预设。"}
                  </small>
                )}
              </div>
            );
          })}
        {(catalog || activeHome) && dirError && <p>{dirError}</p>}
        {tab === "战役" && (
          <Suspense fallback={<p>正在打开战役…</p>}>
            <CampaignBoard
              initial={initialCampaign}
              entries={entries}
              cards={cards}
              open={openCard}
              goRules={() => change("规则库")}
              enter={enter}
              refresh={async () => setData(await library())}
              save={saveFile}
            />
          </Suspense>
        )}
        {tab === "工具箱" && <DiceTool />}
        <footer>
          <HardDrive />
          <details className="storageHelp">
            <summary>角色仅存于当前浏览器 · 备份与迁移</summary>
            <p>
              当前存档地址为 <b>{location.origin}</b>
              。换浏览器、用户配置或地址后，角色库会分开保存。清理站点数据会删除此处的角色。
            </p>
            <p>
              在原地址打开「角色仓库」，逐个点「备份角色」并选「完整备份」。到新地址点「导入角色」，确认导入副本，再核对版本和掷骰记录。
            </p>
            <p>
              完整备份未加密，包含规则包及版本历史。请妥善保管。复制程序目录或导出
              PDF 无法迁移角色。
            </p>
            {location.origin === "http://127.0.0.1:17321" && (
              <p>
                从开发版迁移时，请先在原浏览器打开 http://127.0.0.1:5173/
                导出备份。原预览服务需要保持运行。
              </p>
            )}
          </details>
        </footer>
      </main>
      {panel?.type === "bundle" && (
        <BundleDialog
          presets={available}
          entries={entries}
          initial={panel.initial}
          close={close}
          save={saveFile}
          commit={async ({ mod, bytes }) => {
            await install(bytes);
            setData(await library());
            setPanel(undefined);
            change("规则库");
            setNotice(
              "已安装组合 · " + mod.manifest.name + " v" + mod.lock.version,
            );
          }}
        />
      )}
      {panel && panel.type !== "bundle" && (
        <Modal
          title={
            panel.type === "preview"
              ? already
                ? "版本详情"
                : "安装规则包"
              : panel.type === "organize"
                ? "本机别名与标签"
                : panel.type === "backup"
                  ? "备份角色"
                  : panel.type === "missing"
                    ? "只读快照"
                    : panel.type === "remove"
                      ? "卸载规则包"
                      : "导入角色副本"
          }
          close={close}
        >
          {alert}
          {panel.type === "preview" && (
            <>
              <h3>
                {panel.mod.manifest.name} · v{panel.mod.lock.version}
              </h3>
              <p>{panel.mod.manifest.description}</p>
              <dl>
                <div>
                  <dt>规则 ID</dt>
                  <dd>{panel.mod.lock.id}</dd>
                </div>
                <div>
                  <dt>作者</dt>
                  <dd>{panel.mod.manifest.author ?? "未注明"}</dd>
                </div>
                <div>
                  <dt>依赖</dt>
                  <dd>
                    {panel.mod.lock.recipe
                      ? "基础包和 " +
                        panel.mod.lock.recipe.layers.length +
                        " 个扩展已随包锁定"
                      : "独立基础包 · 无外部依赖"}
                  </dd>
                </div>
                <div>
                  <dt>许可</dt>
                  <dd>{panel.mod.manifest.license}</dd>
                </div>
                <div>
                  <dt>内容</dt>
                  <dd>
                    {panel.mod.pages.length} 个页面 ·{" "}
                    {numericRows(panel.mod).length} 个数值项
                  </dd>
                </div>
              </dl>
              <small>SHA-256　{panel.mod.lock.digest}</small>
              {panel.mod.lock.recipe && (
                <PackageSources
                  recipe={panel.mod.lock.recipe}
                  mod={panel.mod}
                />
              )}
              {(panel.mod.lock.recipe ||
                (already && openTables(panel.mod).length > 0)) && (
                <button
                  className="bundleLink"
                  disabled={busy}
                  onClick={() =>
                    task(async () =>
                      setPanel({
                        type: "bundle",
                        initial: await setupFor(panel.mod, panel.bytes),
                      }),
                    )
                  }
                >
                  <Layers3 />
                  {panel.mod.lock.recipe ? "查看来源与调整组合" : "组合扩展"}
                </button>
              )}
              {conflict ? (
                <p role="alert">
                  同一 ID 和版本已有不同内容。请使用新的版本号，原规则已保留。
                  {conflict.id} v{conflict.version}
                </p>
              ) : already ? (
                <>
                  <p>
                    此版本已安装，当前有 {inUse} 个角色使用。
                    {inUse ? "使用中的版本无法卸载。" : ""}
                  </p>
                  <div className="row">
                    <button
                      disabled={busy || !!inUse}
                      onClick={() =>
                        setPanel({ type: "remove", mod: panel.mod })
                      }
                    >
                      <Trash2 />
                      卸载
                    </button>
                    <span className="space" />
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        task(async () =>
                          enter(await start(panel.mod.lock.digest)),
                        )
                      }
                    >
                      开始车卡
                      <ArrowRight />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    安装到本机规则库。已有角色将继续使用原版本。安装同一规则的更高版本后，可在原角色的成卡页预览变化。
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      task(async () => {
                        await install(panel.bytes!);
                        setData(await library());
                        setPanel(undefined);
                        change("规则库");
                        setNotice(
                          "已安装 " +
                            panel.mod.manifest.name +
                            " v" +
                            panel.mod.lock.version,
                        );
                      })
                    }
                  >
                    确认安装
                  </button>
                </>
              )}
            </>
          )}
          {panel.type === "remove" && (
            <>
              <p>
                从本机卸载 {panel.mod.manifest.name} v{panel.mod.lock.version}？
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  task(async () => {
                    await removePackage(panel.mod.lock.digest);
                    setData(await library());
                    setPanel(undefined);
                    setNotice("此版本已卸载。");
                  })
                }
              >
                确认卸载
              </button>
            </>
          )}
          {panel.type === "missing" && (
            <>
              <Snapshot draft={panel.card.draft} />
              {panel.card.draft.lock.recipe && (
                <PackageSources recipe={panel.card.draft.lock.recipe} />
              )}
              <p>
                当前缺少完全一致的规则包。请安装上方
                ID、版本和内容摘要对应的原包，再继续车卡。
              </p>
              <button
                onClick={() => {
                  close();
                  change("规则库");
                }}
              >
                前往规则库
              </button>
            </>
          )}
          {panel.type === "organize" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const alias = String(form.get("alias") ?? "").trim();
                const tags = [
                  ...new Set(
                    String(form.get("tags") ?? "")
                      .split(/[,，、]/)
                      .map((x) => x.trim())
                      .filter(Boolean),
                  ),
                ];
                void task(async () => {
                  await organize(panel.card.draft.draftId, { alias, tags });
                  setData(await library());
                  setPanel(undefined);
                  setNotice("已保存本机别名和标签。");
                });
              }}
            >
              <p>
                角色姓名为「{nameOf(panel.card.draft)}
                」。别名和标签只在本机显示，不写入角色版本、备份或 PDF。
              </p>
              <label>
                本机别名
                <input
                  name="alias"
                  maxLength={48}
                  defaultValue={panel.card.alias}
                  placeholder="留空显示角色姓名"
                />
              </label>
              <label>
                标签
                <input
                  name="tags"
                  maxLength={160}
                  defaultValue={panel.card.tags?.join("，")}
                  placeholder="用逗号分隔，如周五团，长期团"
                />
              </label>
              <button className="primary" disabled={busy}>
                保存标记
              </button>
            </form>
          )}
          {panel.type === "backup" && (
            <>
              <h3>{panel.card.alias || nameOf(panel.card.draft)}</h3>
              <p>
                备份未加密，包含角色资料、流程和骰点。快照只保存当前状态。完整备份还包含历史版本与编辑草稿，请确认有权保存和分发规则包。
              </p>
              {panel.card.draft.lock.recipe && (
                <PackageSources recipe={panel.card.draft.lock.recipe} />
              )}
              {panel.card.draft.subflow && (
                <p>
                  子流程还未确认。备份会保留当前步骤和本次进入前的值，换浏览器后可继续填写或取消返回。
                </p>
              )}
              <div className="backupActions">
                {[false, true].map((full) => (
                  <button
                    key={String(full)}
                    className={full ? "primary" : ""}
                    disabled={busy || (full && !find(panel.card.draft))}
                    onClick={() =>
                      task(async () => {
                        const license = find(panel.card.draft)?.license;
                        if (
                          full &&
                          license !== "Apache-2.0" &&
                          !window.confirm(
                            "此包声明的许可为「" +
                              license +
                              "」。请确认你有权将该规则包保存到备份中，否则请选择快照备份。",
                          )
                        )
                          return;
                        const { draft, version, final } = panel.card;
                        const distinguish = entries.some(
                          (r) =>
                            r.id === draft.lock.id &&
                            r.digest !== draft.lock.digest,
                        );
                        const suffix = distinguish
                          ? "-v" +
                            filePart(draft.lock.version) +
                            "-" +
                            (final ? "V" + version : "草稿")
                          : "";
                        saveFile(
                          await backup(draft.draftId, full),
                          (filePart(nameOf(draft)) || "角色") + suffix,
                        );
                        setPanel(undefined);
                      })
                    }
                  >
                    <Download />
                    {full ? "完整备份（含规则包）" : "快照备份（不含规则包）"}
                  </button>
                ))}
              </div>
            </>
          )}
          {panel.type === "import" && (
            <>
              <Snapshot draft={panel.data.draft} />
              {panel.data.draft.lock.recipe && (
                <PackageSources
                  recipe={panel.data.draft.lock.recipe}
                  mod={panel.mod}
                />
              )}
              <p>
                {panel.data.final
                  ? "正式版 V" +
                    (1 + (panel.data.history?.ancestors.length ?? 0))
                  : panel.data.draft.growthDraft
                    ? "成长草稿 · 基于 V" +
                      (panel.data.history?.ancestors.length ?? 1)
                    : panel.data.history
                      ? "编辑草稿 · 基于 V" +
                        panel.data.history.ancestors.length
                      : "草稿"}{" "}
                ·{" "}
                {panel.data.bytes
                  ? "将同时安装随附规则包 " + panel.mod?.manifest.name
                  : panel.mod
                    ? "已匹配本机规则包"
                    : "缺少对应规则包，将先保存只读快照。"}
              </p>
              {!!panel.data.reserved?.length && (
                <p>
                  含 {panel.data.reserved.length}{" "}
                  条待用成长检定。再次进入对应轮次时沿用原骰点。
                </p>
              )}
              {panel.data.draft.growthDraft && (
                <p>
                  本次成长尚未提交。可继续分配或取消回到原正式数据。
                  {!panel.data.history && "快照导入后以独立 V1 为起点。"}
                </p>
              )}
              {panel.data.draft.subflow && (
                <p>含未确认的子流程。打开草稿时将回到原步骤。</p>
              )}
              <p>作为新副本保存，保留已有角色。请只导入来源可信的文件。</p>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  task(async () => {
                    await importCopy(panel.data);
                    setData(await library());
                    setPanel(undefined);
                    change("角色仓库");
                    setNotice("已导入角色副本。");
                  })
                }
              >
                确认导入副本
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
