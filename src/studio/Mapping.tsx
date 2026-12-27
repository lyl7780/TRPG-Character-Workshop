import { numericRows } from "../data";
import { useEffect, useRef, useState } from "react";
import {
  FilePlus2,
  List,
  PanelsLeftBottom,
  Upload,
  X,
  ListOrdered,
  ListPlus,
} from "lucide-react";
import { reviewBindings, type Binding } from "../pdfPlan";
import type { Change, Project, Destination } from "./project";
import type { useTemplate } from "./mappingData";
import { MappingDesk } from "./MappingDesk";
import { BindingBatch } from "./BindingBatch";
import { FormBuilder } from "./FormBuilder";

type Props = {
  initial?: Destination;
  p: Project;
  change: Change;
  pageId: string;
  choose: (page: string) => void;
  sheet: ReturnType<typeof useTemplate>;
  building: boolean;
  build: (value: boolean) => void;
};

function replacementMessage(
  before: Binding[],
  review: ReturnType<typeof reviewBindings>,
  keep: boolean,
) {
  const lines = keep
    ? [
        "更换模板并保留 " + review.matched.length + " 个同名、同类型绑定？",
        "请核对新表单中这些字段的实际含义。",
      ]
    : ["更换 PDF 模板并清空原有 " + before.length + " 个绑定？"];
  const discarded = keep ? review.unmatched : before;
  if (discarded.length)
    lines.push(
      "将移除 " +
        discarded.length +
        " 项 · " +
        discarded
          .slice(0, 6)
          .map((b) => b.field)
          .join("、") +
        (discarded.length > 6 ? "…" : ""),
    );
  if (keep && review.locked.length)
    lines.push("按新模板改为只读 " + review.locked.length + " 项。");
  if (review.missing.length)
    lines.push("还有 " + review.missing.length + " 个必填字段需绑定。");
  lines.push("更换后可撤销。");
  return lines.join("\n");
}

export function Mapping({ sheet, building, build, ...props }: Props) {
  const { p, change } = props;
  const { info, review } = sheet;
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const [list, setList] = useState(false);
  const [batch, openBatch] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef<Project | null>(p);
  useEffect(() => {
    latest.current = p;
    return () => {
      latest.current = null;
    };
  }, [p]);
  useEffect(() => {
    setKeep(false);
    setList(false);
    openBatch(false);
    warn("");
  }, [p.template]);
  const hasFile = !!p.template.length;
  const bindings = p.def.pdf.bindings;
  async function replace(upload: File) {
    setBusy(true);
    warn("");
    try {
      if (upload.size > 11000000) throw Error("模板超过 11 MB");
      const lib = await import("../pdf");
      const bytes = await lib.importTemplate(
        new Uint8Array(await upload.arrayBuffer()),
      );
      const next = await lib.templateInfo(bytes);
      if (!latest.current) return;
      if (latest.current !== p) throw Error("工程已改变，请重新选择模板。");
      const summary = reviewBindings(next.fields, keep ? bindings : []);
      if (
        hasFile &&
        !window.confirm(replacementMessage(bindings, summary, keep))
      )
        return;
      change((next) => {
        next.template = bytes;
        next.def.pdf.mode = "editable";
        next.def.pdf.bindings = summary.matched;
      });
    } catch (e) {
      const msg = (e as Error).message;
      warn(
        "无法替换模板 · " +
          (/[\u4e00-\u9fff]/.test(msg)
            ? msg
            : "请检查 PDF 文件是否完整且未加密。"),
      );
    } finally {
      setBusy(false);
    }
  }
  const buttonLabel = hasFile ? "更换模板" : "添加 PDF 模板";
  const uploader = (
    <>
      <input
        ref={file}
        hidden
        type="file"
        aria-label={buttonLabel}
        accept=".pdf"
        disabled={busy}
        onChange={(e) => {
          const upload = e.target.files?.[0];
          e.target.value = "";
          if (upload) void replace(upload);
        }}
      />
      <button disabled={busy} onClick={() => file.current?.click()}>
        <Upload />
        {busy ? "检查中…" : buttonLabel}
      </button>
    </>
  );
  const failure = error || (!info && sheet.issue);
  if (!info || !review)
    return (
      <div className="studioForm">
        <h2>PDF 字段映射</h2>
        <div className="formCard">
          <div className="row">
            <FilePlus2 />
            <b>
              {sheet.pending
                ? "正在读取模板…"
                : hasFile
                  ? "需要更换模板"
                  : "尚未添加模板"}
            </b>
          </div>
          {!hasFile && (
            <p>
              选择带文本框或复选框的空白可填
              PDF，在纸面上点选字段并绑定角色数据。也可以先试跑并导出不含 PDF 的
              MOD。
            </p>
          )}
          {failure && <p role="alert">{failure}</p>}
          {!sheet.pending && uploader}
        </div>
      </div>
    );
  const invalid = review.unmatched.length + review.locked.length;
  return (
    <div className="mappingWorkbench">
      <div className="mapHeader">
        <h2>PDF 映射</h2>
        <div className="mapProgress" aria-live="polite">
          <b>{review.matched.length}</b> / {info.fields.length} 已绑定
          <progress
            value={review.matched.length}
            max={info.fields.length}
            aria-label="绑定进度"
          />
        </div>
        <span className="space" />
        {bindings.length > 0 && (
          <label
            className="studioCheck"
            title="下次更换模板时，仅保留同名、同类型的字段绑定"
          >
            <input
              type="checkbox"
              checked={keep}
              disabled={busy}
              onChange={(e) => setKeep(e.target.checked)}
            />
            保留匹配绑定
          </label>
        )}
        <button
          className="mapBatchStart"
          disabled={
            busy ||
            info.fields.every((f) => bindings.some((b) => b.field === f.name))
          }
          onClick={() => build(true)}
          title="从未绑定的 PDF 字段创建组件和数据表"
        >
          <ListPlus />
          批量新建
        </button>
        <button
          className="mapBatchStart"
          disabled={
            busy || (!p.def.model.fields.length && !numericRows(p.def).length)
          }
          onClick={() => openBatch(true)}
        >
          <ListOrdered />
          连续绑定
        </button>
        {uploader}
        <button aria-pressed={list} onClick={() => setList(!list)}>
          {list ? (
            <>
              <PanelsLeftBottom />
              纸面视图
            </>
          ) : (
            <>
              <List />
              列表视图
            </>
          )}
        </button>
      </div>
      {(error || invalid > 0) && (
        <div className="mapAlert" role="alert">
          {error ? (
            <>
              {error}
              <button aria-label="关闭提示" onClick={() => warn("")}>
                <X />
              </button>
            </>
          ) : (
            <>
              {review.issue}
              <button
                onClick={() => {
                  if (
                    confirm(
                      "移除 " +
                        review.unmatched.length +
                        " 个失效绑定并更新 " +
                        review.locked.length +
                        " 个只读标记？可撤销此操作。",
                    )
                  )
                    change((next) => {
                      next.def.pdf.bindings = review.matched;
                    });
                }}
              >
                修复 {invalid} 项
              </button>
            </>
          )}
        </div>
      )}
      <MappingDesk
        {...props}
        info={info}
        missing={review.missing}
        conflicts={review.conflicts}
        list={list}
        setList={setList}
      />
      {building && (
        <FormBuilder {...props} info={info} close={() => build(false)} />
      )}
      {batch && (
        <BindingBatch
          p={p}
          info={info}
          change={change}
          close={() => openBatch(false)}
        />
      )}
    </div>
  );
}
