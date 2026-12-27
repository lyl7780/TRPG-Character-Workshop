import { useLayoutEffect, useRef, useState } from "react";
import {
  Blocks,
  ChevronDown,
  LocateFixed,
  NotebookPen,
  Pencil,
  Plus,
  Scan,
  Trash2,
  X,
} from "lucide-react";
import {
  disband,
  findGroup,
  freeMembers,
  groupIssue,
  labelLimit,
  noteLimit,
  saveGroup,
  setNote,
  tones,
  type FlowGroup,
} from "./canvasMeta";
import { kind, title, uid, type Change, type Project } from "./project";
export type Organizer = { mode: "list" | "add" } | { mode: "edit"; id: string };

type Controls = {
  p: Project;
  change: Change;
  ids: string[];
  organize: (target: Organizer) => void;
  focus: (ids: string[]) => void;
  overview: () => void;
};

export function CanvasMembership({
  p,
  change,
  ids,
  organize,
  focus,
  overview,
}: Controls) {
  const single = ids.length === 1;
  const owner = findGroup(p, ids[0]);
  const group =
    owner && ids.every((id) => owner.nodes.includes(id)) ? owner : undefined;
  const note = p.canvas?.notes.find((n) => n.node === ids[0])?.text ?? "";
  return (
    <div className="canvasMembership">
      {group && (
        <div className="memberName" data-tone={group.color}>
          <i />
          {group.label} · {group.nodes.length}
        </div>
      )}
      <div className="memberActions">
        {group ? (
          <>
            {group.nodes.length > ids.length && (
              <button onClick={() => focus(group.nodes)}>选择整组</button>
            )}
            <button onClick={() => organize({ mode: "edit", id: group.id })}>
              <Pencil />
              编辑分组
            </button>
            {!single && group.nodes.length === ids.length && (
              <button onClick={overview}>
                <Scan />
                折叠总览
              </button>
            )}
          </>
        ) : ids.some((id) => !!findGroup(p, id)) ||
          (p.canvas?.groups.length && freeMembers(p) < 2) ? (
          <button onClick={() => organize({ mode: "list" })}>
            <Blocks />
            管理分组
          </button>
        ) : (
          <button
            disabled={p.def.flows.nodes.length < 2}
            onClick={() => organize({ mode: "add" })}
          >
            <Plus />
            新建分组
          </button>
        )}
      </div>
      {!!group?.note && (
        <details>
          <summary>分组备注</summary>
          <p>{group.note}</p>
        </details>
      )}
      {single && (
        <details>
          <summary>
            <NotebookPen />
            作者备注{note ? " · 已填写" : ""}
            <ChevronDown />
          </summary>
          <textarea
            rows={3}
            maxLength={noteLimit}
            aria-label="节点作者备注"
            placeholder="给作者的提示或待办"
            value={note}
            onChange={(e) =>
              change((next) => setNote(next, ids[0], e.target.value))
            }
          />
          <small>随工程备份，玩家看不到。可在工程信息里导出无备注副本。</small>
        </details>
      )}
    </div>
  );
}

type Props = Controls & { target: Organizer; close: () => void };
function defaultGroup(p: Project, ids: string[]): FlowGroup {
  const groups = p.canvas?.groups ?? [];
  let i = groups.length + 1;
  while (groups.some((g) => g.label === "分组 " + i)) i++;
  const palette = Object.keys(tones) as FlowGroup["color"][];
  return {
    id: uid("group"),
    label: "分组 " + i,
    color: palette[groups.length % palette.length],
    note: "",
    nodes: ids.filter((id) => !findGroup(p, id)),
  };
}
export function GroupOrganizer({
  target,
  p,
  change,
  ids,
  close,
  organize,
  overview,
  focus,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const groups = p.canvas?.groups ?? [];
  const nodes = p.def.flows.nodes;
  const free = freeMembers(p);
  const existing =
    target.mode === "edit" ? groups.find((g) => g.id === target.id) : undefined;
  const [item, set] = useState<FlowGroup>(
    () => existing ?? defaultGroup(p, ids),
  );
  const [filter, search] = useState("");
  const term = filter.normalize("NFKC").toLowerCase().trim();
  const matches = (value: string) =>
    value.normalize("NFKC").toLowerCase().includes(term);
  const issue = groupIssue(p, item);
  const list = target.mode === "list";
  const shown = groups.filter((g) => matches(g.label + " " + g.note));
  const choices = nodes.filter((n) =>
    matches([title(p.def, n), kind[n.type], n.id].join(" ")),
  );
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    if (!list) el.querySelector<HTMLInputElement>("[name=label]")?.select();
    return () => el.close();
  }, [list]);
  function submit() {
    if (issue) return;
    change((next) => saveGroup(next, item));
    focus(item.nodes);
  }
  function remove(g: FlowGroup) {
    if (
      !window.confirm(
        "解散「" +
          g.label +
          "」并清除分组备注？全部节点、节点备注和连线都会保留。",
      )
    )
      return;
    change((next) => disband(next, g.id));
    close();
  }
  const caption = list ? "流程分组" : existing ? "编辑分组" : "新建分组";
  return (
    <dialog
      ref={modal}
      aria-label={caption}
      className="groupOrganizer"
      onCancel={close}
    >
      <header>
        <Blocks />
        <h3>{caption}</h3>
        <button aria-label="关闭分组窗口" onClick={close}>
          <X />
        </button>
      </header>
      {list ? (
        <>
          <div className="organizerBody">
            <p>
              分组名称和备注随工程备份，玩家安装的 MOD 不包含这些内容。
              {free < 2
                ? "新建分组需要两个未分组节点，可以先编辑现有分组，移出部分成员。"
                : "当前有 " + free + " 个未分组节点。"}
            </p>
            {groups.length > 0 && (
              <input
                type="search"
                aria-label="搜索流程分组"
                placeholder="搜索分组或备注"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            )}
            <div className="groupLibrary">
              {shown.map((g) => (
                <div key={g.id} data-tone={g.color}>
                  <button
                    className="findMembers"
                    onClick={() => focus(g.nodes)}
                    title="选择全部成员并定位"
                  >
                    <i />
                    <span>
                      <b>{g.label}</b>
                      <small>
                        {g.nodes.length} 个节点{g.note ? " · " + g.note : ""}
                      </small>
                    </span>
                    <LocateFixed />
                  </button>
                  <button
                    aria-label={"编辑分组 " + g.label}
                    title="编辑分组"
                    onClick={() => organize({ mode: "edit", id: g.id })}
                  >
                    <Pencil />
                  </button>
                  <button
                    aria-label={"解散分组 " + g.label}
                    title="解散分组"
                    onClick={() => remove(g)}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              {!shown.length && (
                <p>
                  {groups.length
                    ? "没有匹配的分组"
                    : "尚未分组。可以先框选，或在新建分组时选择节点。"}
                </p>
              )}
            </div>
          </div>
          <footer>
            <button onClick={overview} disabled={!groups.length}>
              <Scan />
              折叠总览
            </button>
            <button
              className="primary"
              disabled={free < 2}
              onClick={() => organize({ mode: "add" })}
            >
              <Plus />
              新建分组
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className="organizerBody">
            <label>
              分组名称
              <input
                name="label"
                maxLength={labelLimit}
                value={item.label}
                onChange={(e) => set({ ...item, label: e.target.value })}
              />
            </label>
            <div role="group" aria-label="分组颜色" className="groupTones">
              {(Object.keys(tones) as FlowGroup["color"][]).map((color) => (
                <button
                  key={color}
                  data-tone={color}
                  aria-pressed={color === item.color}
                  onClick={() => set({ ...item, color })}
                >
                  <i />
                  {tones[color]}
                </button>
              ))}
            </div>
            <label>
              分组备注
              <textarea
                rows={2}
                placeholder="仅作者可见，随工程一起备份"
                maxLength={noteLimit}
                value={item.note}
                onChange={(e) => set({ ...item, note: e.target.value })}
              />
            </label>
            <div className="memberFilter">
              <b>包含 {item.nodes.length} 个节点</b>
              <input
                type="search"
                aria-label="筛选分组成员"
                placeholder="节点名或编号"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <div className="groupChoices">
              {choices.map((n) => {
                const owner = findGroup(p, n.id);
                const taken = owner && owner.id !== item.id;
                return (
                  <label key={n.id}>
                    <input
                      type="checkbox"
                      checked={item.nodes.includes(n.id)}
                      disabled={!!taken}
                      onChange={(e) =>
                        set({
                          ...item,
                          nodes: e.target.checked
                            ? [...item.nodes, n.id]
                            : item.nodes.filter((id) => id !== n.id),
                        })
                      }
                    />
                    <span>
                      <b>{title(p.def, n)}</b>
                      <small>
                        {kind[n.type]} · {n.id}
                        {taken ? " · 已加入「" + owner.label + "」" : ""}
                      </small>
                    </span>
                  </label>
                );
              })}
              {!choices.length && <p>没有匹配的节点</p>}
            </div>
            <small role="status">
              {issue ||
                "每个节点只能加入一个分组。取消勾选不会删除节点或连线。"}
            </small>
          </div>
          <footer>
            <button onClick={close}>取消</button>
            <button className="primary" disabled={!!issue} onClick={submit}>
              {existing ? "保存分组" : "创建分组"}
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}
