import { useEffect, useRef, useState } from "react";
import { ArrowRight, Calculator, X } from "lucide-react";
import type { Table } from "../data";
import {
  conversionPreview,
  createConversions,
  type Conversion,
} from "./derive";
import type { Change, Project } from "./project";

function initial(table: Table) {
  return {
    table: table.id,
    name: table.name.trim().slice(0, 98) + "换算",
    rows: table.rows.filter((r) => !r.archived).map((r) => r.id),
  };
}

export function DerivedBatch({
  p,
  change,
  close,
  created,
}: {
  p: Project;
  change: Change;
  close: () => void;
  created: (id: string) => void;
}) {
  const tables = p.def.tables.collections!.filter(
    (t) => t.kind === "numbers" && t.rows.some((r) => !r.archived),
  );
  const [draft, update] = useState<Conversion>(() => ({
    ...initial(tables[0]),
    suffix: "换算值",
    baseline: "0",
    every: "1",
    rate: "1",
  }));
  const [error, warn] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function patch(values: Partial<Conversion>) {
    update({ ...draft, ...values });
    warn("");
  }
  const table = tables.find((t) => t.id === draft.table)!;
  const rows = table.rows.filter((row) => !row.archived);
  const count = draft.rows.length;
  let problem = error;
  let preview: ReturnType<typeof conversionPreview> | undefined;
  try {
    preview = conversionPreview(p.def, draft);
  } catch (e) {
    problem = (e as Error).message;
  }
  const samples = new Map(preview?.items.map((item) => [item.id, item]));
  function apply() {
    if (problem) return;
    try {
      let id = "";
      change(({ def }) => {
        id = createConversions(def, draft);
      });
      close();
      created(id);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="rollBatch conditionBuilder conversionEditor"
      aria-labelledby="convertTitle"
      onClose={close}
    >
      <div className="row">
        <Calculator />
        <h2 id="convertTitle">批量换算</h2>
        <span className="space" />
        <button aria-label="关闭批量换算" onClick={close}>
          <X />
        </button>
      </div>
      <div className="conditionBody">
        <div className="conversionFields">
          <label>
            来源数值表
            <select
              value={draft.table}
              onChange={(e) => {
                const next = tables.find((t) => t.id === e.target.value)!;
                const settings = initial(next);
                if (draft.name !== initial(table).name)
                  settings.name = draft.name;
                patch(settings);
              }}
            >
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            新数值表名称
            <input
              maxLength={100}
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            记录名后缀
            <input
              maxLength={100}
              placeholder="可留空"
              value={draft.suffix}
              onChange={(e) => patch({ suffix: e.target.value })}
            />
          </label>
          <label>
            基准值
            <input
              type="number"
              min={0}
              step={1}
              value={draft.baseline}
              onChange={(e) => patch({ baseline: e.target.value })}
            />
          </label>
          <label>
            每档点数
            <input
              type="number"
              min={1}
              step={1}
              value={draft.every}
              onChange={(e) => patch({ every: e.target.value })}
            />
          </label>
          <label>
            每档增加
            <input
              type="number"
              min={1}
              step={1}
              value={draft.rate}
              onChange={(e) => patch({ rate: e.target.value })}
            />
          </label>
        </div>
        <div className="conditionReview">
          来源最终值减去基准值，除以每档点数后向下取整，再乘每档增加值。
          <small>
            下方按基础值预览。玩家的选择、掷骰和加点会实时更新结果。
          </small>
        </div>
        <div className="row conditionHeading">
          <b>
            换算项 · {count} / {rows.length}
          </b>
          <span className="space" />
          <button
            onClick={() =>
              patch({
                rows: count === rows.length ? [] : rows.map((r) => r.id),
              })
            }
          >
            {count === rows.length ? "清空选择" : "全选"}
          </button>
        </div>
        <div className="conversionList">
          {rows.map((row) => {
            const sample = samples.get(row.id);
            return (
              <label key={row.id}>
                <input
                  aria-label={"换算 " + row.name}
                  type="checkbox"
                  checked={draft.rows.includes(row.id)}
                  onChange={(e) =>
                    patch({
                      rows: e.target.checked
                        ? [...draft.rows, row.id]
                        : draft.rows.filter((id) => id !== row.id),
                    })
                  }
                />
                <span>
                  {row.name} <b>{row.base}</b>
                </span>
                {sample && (
                  <>
                    <ArrowRight />
                    <span>
                      {sample.label} <b>{sample.sample}</b>
                    </span>
                  </>
                )}
              </label>
            );
          })}
        </div>
        <small>
          每项生成一条可单独编辑的条件加值。新表默认关闭点数分配，可在「规则数据」中开启。
        </small>
      </div>
      <div className="row conditionFooter">
        {problem && <span role="alert">{problem}</span>}
        <button onClick={close}>取消</button>
        <button className="primary" disabled={!!problem} onClick={apply}>
          生成 {count} 项
        </button>
      </div>
    </dialog>
  );
}
