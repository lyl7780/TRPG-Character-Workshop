import { characterName } from "./data";
import { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Clock3,
  Copy,
  Download,
  FolderOpen,
  Heart,
  LayoutGrid,
  List,
  PencilLine,
  Search,
  Trash2,
  Undo2,
  Tags,
} from "lucide-react";
import {
  type Card,
  type Entry,
  duplicate,
  organize,
  callProgress,
} from "./storage";
import "./warehouse.css";
const categories = [
  ["全部角色", LayoutGrid, (c: Card) => c.location === "current"],
  ["草稿", PencilLine, (c: Card) => !c.final && c.location === "current"],
  ["正式版", CheckCircle2, (c: Card) => c.final && c.location === "current"],
  ["我的收藏", Heart, (c: Card) => c.favorite && c.location === "current"],
  ["已归档", Archive, (c: Card) => c.location === "archive"],
  ["回收站", Trash2, (c: Card) => c.location === "trash"],
] as const;
const artwork = ["cover", "sea", "woods"];
type Props = {
  label: (card: Card) => void;
  cards: Card[];
  entries: Entry[];
  busy: boolean;
  open: (card: Card) => void;
  backup: (card: Card) => void;
  update: (action: () => Promise<unknown>, note?: string) => void;
};
export function Warehouse({
  cards,
  entries,
  busy,
  open,
  backup,
  label,
  update,
}: Props) {
  const [selection, setSelection] = useState(0);
  const [search, setSearch] = useState("");
  const [compact, setCompact] = useState(false);
  const [order, setOrder] = useState("最近使用");
  const entry = (card: Card) =>
    entries.find((e) => e.digest === card.draft.lock.digest);
  const title = (card: Card) =>
    card.alias || characterName(card.draft.snapshot);
  const items = cards
    .filter(categories[selection][2])
    .filter((c) =>
      [
        title(c),
        characterName(c.draft.snapshot),
        entry(c)?.name,
        c.draft.lock.id,
        c.draft.lock.version,
        c.migratedFrom?.rule,
        ...(c.tags ?? []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    );
  if (order === "角色名称")
    items.sort((a, b) => title(a).localeCompare(title(b), "zh-CN"));
  if (order === "收藏优先")
    items.sort((a, b) => Number(b.favorite) - Number(a.favorite));
  return (
    <div className="warehouse">
      <aside aria-label="角色分类">
        {categories.map(([label, Icon, matches], i) => (
          <button
            key={label}
            aria-pressed={selection === i}
            onClick={() => setSelection(i)}
          >
            <Icon />
            {label}
            <span className="space" />
            {cards.filter(matches).length}
          </button>
        ))}
      </aside>
      <div className="warehouseBody">
        <div className="warehouseFilters">
          <div className="search">
            <Search />
            <input
              type="search"
              aria-label="搜索角色"
              placeholder="搜索角色、别名、规则或标签"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="space" />
          <select
            aria-label="排序方式"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          >
            {["最近使用", "角色名称", "收藏优先"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button
            className="icon"
            aria-label="卡片视图"
            aria-pressed={!compact}
            onClick={() => setCompact(false)}
          >
            <LayoutGrid />
          </button>
          <button
            className="icon"
            aria-label="列表视图"
            aria-pressed={compact}
            onClick={() => setCompact(true)}
          >
            <List />
          </button>
        </div>
        {!items.length && (
          <div className="empty">
            <FolderOpen />
            {busy
              ? "正在读取…"
              : search
                ? "没有匹配的角色。"
                : "这个分类中还没有角色。"}
          </div>
        )}
        <div className={compact ? "sheets compact" : "sheets"}>
          {items.map((c) => {
            const id = c.draft.draftId;
            const rule = entry(c);
            const trashed = c.location === "trash";
            const archived = c.location === "archive";
            const badge = !rule
              ? "缺包"
              : c.final
                ? "正式版 V" + c.version
                : c.version
                  ? (c.draft.growthDraft ? "成长中 · V" : "编辑中 · V") +
                    c.version
                  : "草稿";
            const art =
              artwork[
                Array.from(id).reduce((n, x) => n + x.charCodeAt(0), 0) % 3
              ];
            return (
              <article className="person" key={id}>
                <button
                  disabled={busy || trashed}
                  className="openSheet"
                  onClick={() => open(c)}
                >
                  <img src={"./" + art + ".svg"} alt="" />
                  <span className="sheetBadge">{badge}</span>
                  <span className="sheetTitle">
                    <b>{title(c)}</b>
                    <small>
                      {rule?.name ?? c.draft.lock.id} · v{c.draft.lock.version}
                    </small>
                    {c.migratedFrom && (
                      <small>
                        来自规则 v{c.migratedFrom.rule} · V
                        {c.migratedFrom.version}
                      </small>
                    )}
                    {c.draft.subflow && (
                      <small title={callProgress(c.draft, rule)}>
                        {callProgress(c.draft, rule)}
                      </small>
                    )}
                    {!!c.tags?.length && (
                      <small style={{ color: "var(--gold)" }}>
                        {c.tags.join(" · ")}
                      </small>
                    )}
                    <small>
                      <Clock3 size={13} />
                      {c.touched
                        ? new Date(c.touched).toLocaleString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "早期存档"}
                    </small>
                  </span>
                </button>
                {!trashed && (
                  <button
                    className="fav"
                    aria-pressed={c.favorite}
                    disabled={busy}
                    aria-label={c.favorite ? "取消收藏" : "收藏角色"}
                    onClick={() =>
                      update(() => organize(id, { favorite: !c.favorite }))
                    }
                  >
                    <Heart fill={c.favorite ? "currentColor" : "none"} />
                  </button>
                )}
                <div className="sheetOps">
                  <button
                    disabled={busy}
                    onClick={() => backup(c)}
                    aria-label="备份角色"
                    title="备份角色"
                  >
                    <Download />
                    备份
                  </button>
                  {trashed ? (
                    <button
                      disabled={busy}
                      onClick={() =>
                        update(
                          () => organize(id, { location: "current" }),
                          "已还原到全部角色。",
                        )
                      }
                    >
                      <Undo2 />
                      还原角色
                    </button>
                  ) : (
                    <>
                      <button
                        disabled={busy}
                        aria-label="别名与标签"
                        title="别名与标签"
                        onClick={() => label(c)}
                      >
                        <Tags />
                      </button>
                      <button
                        disabled={busy}
                        aria-label="复制角色"
                        title="复制为独立角色"
                        onClick={() =>
                          update(
                            () => duplicate(id),
                            "已复制当前数据。副本使用独立的版本历史。",
                          )
                        }
                      >
                        <Copy />
                      </button>
                      <button
                        disabled={busy}
                        aria-label={archived ? "取消归档" : "归档角色"}
                        title={archived ? "取消归档" : "归档角色"}
                        onClick={() =>
                          update(
                            () =>
                              organize(id, {
                                location: archived ? "current" : "archive",
                              }),
                            archived
                              ? "已取消归档。"
                              : "已归档，可在已归档分类中查看。",
                          )
                        }
                      >
                        {archived ? <ArchiveRestore /> : <Archive />}
                      </button>
                      <button
                        disabled={busy}
                        aria-label="移入回收站"
                        title="移入回收站"
                        onClick={() => {
                          if (
                            window.confirm(
                              "将「" +
                                title(c) +
                                "」移入回收站？可以随时还原。",
                            )
                          )
                            update(
                              () => organize(id, { location: "trash" }),
                              "已移入回收站。",
                            );
                        }}
                      >
                        <Trash2 />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
