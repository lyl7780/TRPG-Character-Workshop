import { useEffect, useRef, useMemo, useState } from "react";
import {
  FileWarning,
  FileCheck2,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  FolderOpen,
  X,
} from "lucide-react";
import { describePointer, type ImportProblem } from "./fileImport";
import type { DraftFixes } from "./projectArchive";
import type { Project } from "./project";
import { locationNames } from "../schemaProblem";
import "./importNotice.css";

export type ImportNotice =
  | { name: string; problem: ImportProblem; project?: never; fixes?: never }
  | { name: string; project: Project; fixes: DraftFixes; problem?: never };

const pageSize = 6;
function FixList({ project, fixes }: { project: Project; fixes: DraftFixes }) {
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const entries = useMemo(
    () =>
      fixes.map((path) => {
        const title = describePointer(
          path,
          locationNames({ def: project.def }, path),
        );
        const location = "project.json#" + path;
        return {
          title,
          location,
          search: (title + " " + location).toLowerCase(),
        };
      }),
    [fixes, project],
  );
  const key = filter.trim().toLowerCase();
  const matches = key ? entries.filter((e) => e.search.includes(key)) : entries;
  const visible = matches.slice(offset, offset + pageSize);
  function find(text: string) {
    setOffset(0);
    setFilter(text);
  }
  return (
    <>
      <p>
        以下设置已关闭，可以省略多余的 <code>false</code>{" "}
        标记。修复副本保留规则包标识和版本。原文件和已有工程不变。
      </p>
      {entries.length > pageSize && (
        <div className="repairBrowse">
          <input
            type="search"
            value={filter}
            aria-label="查找修复位置"
            placeholder="查找名称或文件路径"
            onChange={(e) => find(e.target.value)}
          />
          <span role="status">
            {matches.length
              ? offset +
                1 +
                "–" +
                (offset + visible.length) +
                " / " +
                matches.length
              : "没有匹配位置"}
          </span>
          {matches.length > pageSize && (
            <>
              <button
                aria-label="上一页修复位置"
                disabled={!offset}
                onClick={() => setOffset(offset - pageSize)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                aria-label="下一页修复位置"
                disabled={offset + pageSize >= matches.length}
                onClick={() => setOffset(offset + pageSize)}
              >
                <ChevronRight size={16} />
              </button>
            </>
          )}
          {key && <button onClick={() => find("")}>清除查找</button>}
        </div>
      )}
      {visible.length > 0 && (
        <>
          <ul>
            {visible.map((e) => (
              <li key={e.location}>{e.title}</li>
            ))}
          </ul>
          <details>
            <summary>
              <ChevronRight size={16} />
              查看文件位置
            </summary>
            {visible.map((e) => (
              <code key={e.location} dir="ltr">
                {e.location}
              </code>
            ))}
          </details>
        </>
      )}
      {key && <p>查找只影响预览。导入时会修复全部 {fixes.length} 处。</p>}
    </>
  );
}

export function FileNotice({
  notice,
  busy,
  accept,
  close,
  retry,
}: {
  notice: ImportNotice;
  busy: boolean;
  accept: (p: Project) => void;
  close: () => void;
  retry: () => void;
}) {
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    target.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);
  const { name, problem, project, fixes } = notice;
  return (
    <section
      ref={target}
      role={problem ? "alert" : "region"}
      aria-labelledby="importTitle"
      tabIndex={-1}
      className={"importNotice" + (problem ? "" : " recover")}
    >
      <div className="importNoticeHead">
        {problem ? <FileWarning size={23} /> : <FileCheck2 size={23} />}
        <div>
          <h2 id="importTitle">
            {problem?.title ?? "可以修复 " + fixes?.length + " 处格式问题"}
          </h2>
          <small>{name}</small>
        </div>
        <button disabled={busy} aria-label="关闭导入提示" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {problem ? (
        <>
          {problem.where && <p className="where">{problem.where}</p>}
          <p>{problem.help}</p>
          {problem.detail && (
            <details>
              <summary>
                <ChevronRight size={16} />
                查看文件位置
              </summary>
              <code dir="ltr">{problem.detail}</code>
            </details>
          )}
        </>
      ) : (
        <FixList project={project} fixes={fixes} />
      )}
      <div className="row">
        {project && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => accept(project)}
          >
            导入修复副本
            <ArrowRight size={16} />
          </button>
        )}
        {problem?.character && (
          <button
            disabled={busy}
            className="primary"
            onClick={() => (location.hash = "/characters")}
          >
            前往角色仓库
            <ArrowRight size={16} />
          </button>
        )}
        <button disabled={busy} onClick={retry}>
          <FolderOpen size={16} />
          重新选择文件
        </button>
        {project && (
          <button disabled={busy} onClick={close}>
            取消导入
          </button>
        )}
      </div>
    </section>
  );
}
