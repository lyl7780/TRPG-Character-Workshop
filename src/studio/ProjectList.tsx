import { useState } from "react";
import {
  Download,
  Trash2,
  FolderOpen,
  FileText,
  Copy,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { saveFile } from "../Workshop";
import { filePart } from "../fileName";
import { packSavedCases } from "./caseArchive";
import {
  type LibraryRow,
  type Entry,
  projectList,
  checkRemoval,
  removeProject,
  savedCases,
  LibraryConflict,
} from "./store";

type Props = {
  list: LibraryRow[];
  update: (list: LibraryRow[]) => void;
  busy: boolean;
  block: (b: boolean) => void;
  open: (id: string) => void;
  duplicate: (entry: Entry) => void;
  error: (text: string) => void;
};

export function ProjectList({
  list,
  update,
  busy,
  block,
  open,
  duplicate,
  error,
}: Props) {
  const [notice, say] = useState("");
  async function handle(action: () => Promise<void>) {
    block(true);
    error("");
    say("");
    try {
      await action();
    } catch (e) {
      if (e instanceof LibraryConflict) {
        try {
          update(await projectList());
          error(e.message + "本次操作已停止，列表已刷新。请核对后重试。");
        } catch {
          error(e.message + "本次操作已停止，请刷新页面后重试。");
        }
      } else
        error(
          e instanceof Error ? e.message : "操作未完成，请刷新页面后重试。",
        );
    } finally {
      block(false);
    }
  }
  async function backup(row: LibraryRow) {
    const { items, modId } = await savedCases(row);
    const file = packSavedCases(items, modId);
    const name =
      (filePart(row.name) || "未命名工程") +
      "-v" +
      (filePart(row.version) || "草稿") +
      "-" +
      row.id.slice(0, 8);
    saveFile(file.bytes, name + "-试跑案例", ".trpgtests");
    say(
      "已导出「" +
        (row.name || "未命名工程") +
        "」的 " +
        items.length +
        " 条试跑案例，文件含试填内容，请妥善保管。" +
        (file.fallback
          ? "草稿包标识无效，导出时采用最近保存案例的包标识「" +
            file.modId +
            "」。导入时请使用此标识。"
          : ""),
    );
  }
  async function remove(row: LibraryRow) {
    await checkRemoval(row);
    const what = row.caseCount ? "及其 " + row.caseCount + " 条试跑案例" : "";
    if (
      !window.confirm(
        "永久删除本机工程「" +
          (row.name || "未命名工程") +
          "」" +
          what +
          "？" +
          (row.caseCount ? "工程备份不含案例。如需保留，请先分别备份。" : "") +
          "已安装的规则和角色会保留。",
      )
    )
      return;
    await removeProject(row);
    update(list.filter((v) => v.id !== row.id));
    say("已删除本机工程「" + (row.name || "未命名工程") + "」。");
  }
  return (
    <>
      <div className="row libraryCount">
        <h2>本地工程</h2>
        <small>{list.length} 个</small>
        <span className="space" />
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void handle(async () => {
              update(await projectList());
              say("工程列表已刷新。");
            })
          }
        >
          <RefreshCw size={16} />
          刷新工程列表
        </button>
      </div>
      {list.some((item) => item.caseCount > 0) && (
        <p className="libraryCasesNote">
          工程备份和副本不含试跑案例。案例可单独导出，文件会保留试填内容。
        </p>
      )}
      {notice && (
        <p className="libraryCaseStatus" role="status">
          {notice}
        </p>
      )}
      {!list.length && (
        <p>
          {busy
            ? "正在处理工程…"
            : "暂无本地工程。导入 MOD 时会自动递增修订版本，保留原文件。"}
        </p>
      )}
      {list.map((item) => (
        <div key={item.id} className="studioEntryRow">
          <button
            className="projectOpen"
            disabled={busy}
            onClick={() => open(item.id)}
          >
            <FolderOpen />
            <span>
              {item.name || "未命名工程"}
              {item.caseRevision === null && (
                <small className="caseWarning">
                  无法读取试跑案例，已暂停删除。请先备份工程。
                </small>
              )}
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
          {!!item.caseCount && (
            <button
              className="entryCases"
              aria-label="导出案例"
              disabled={busy}
              title={"导出 " + item.caseCount + " 条试跑案例，含试填内容"}
              onClick={() => void handle(() => backup(item))}
            >
              <Download />
              <span>导出 {item.caseCount} 条案例</span>
            </button>
          )}
          <button
            aria-label="复制工程"
            title="复制为独立规则，不复制试跑案例"
            disabled={busy}
            onClick={() => duplicate(item)}
          >
            <Copy />
          </button>
          <button
            aria-label="删除工程"
            title="删除工程"
            disabled={busy || item.caseRevision === null}
            onClick={() => void handle(() => remove(item))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </>
  );
}
