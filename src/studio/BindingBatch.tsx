import { useEffect, useRef, useState } from "react";
import { ListOrdered, Undo2, X } from "lucide-react";
import type { TemplateField, TemplateInfo } from "../pdf";
import {
  bindingLabels,
  bindField,
  bindingLimit,
  mappingSources,
  sourceId,
  type Spot,
} from "./mappingData";
import type { Change, Project } from "./project";
import { MappingPaper } from "./MappingPaper";

type Props = {
  p: Project;
  info: TemplateInfo;
  change: Change;
  close: () => void;
};

export function BindingBatch({ p, info, change, close }: Props) {
  const d = p.def;
  const dialog = useRef<HTMLDialogElement>(null);
  const nextRow = useRef<HTMLDivElement>(null);
  const [picking, start] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [chosen, mark] = useState<Spot[]>([]);
  const [error, warn] = useState("");
  const [page, turn] = useState(1);
  const [selected, select] = useState<Spot>();
  const sources = mappingSources(d);
  const labels = bindingLabels(d, sources);
  const usedText = new Set(
    d.pdf.bindings.filter((b) => b.type !== "checkbox").map(sourceId),
  );
  const usedChecks = new Set(
    d.pdf.bindings.filter((b) => b.type === "checkbox").map(sourceId),
  );
  const groups = ["掷骰", "文本", "数值项", "选择结果", "选项", "点数池"].map(
    (kind) => ({
      kind,
      rows:
        kind === "选项"
          ? sources.checks.filter((s) => !usedChecks.has(s.id))
          : sources.texts.filter((s) => s.kind === kind && !usedText.has(s.id)),
    }),
  );
  const [group, setGroup] = useState(
    groups.find((g) => g.rows.length)?.kind ?? "文本",
  );
  const checks = group === "选项";
  const rows = groups.find((g) => g.kind === group)!.rows;
  const fields = info.fields.filter(
    (f) => f.checkbox === checks && !labels.has(f.name) && !bindingLimit(d, f),
  );
  const capacity = Math.min(fields.length, 1024 - d.pdf.bindings.length);
  const steps = order.map((id) => rows.find((s) => s.id === id)!);
  const index = chosen.length;
  const next = steps[index];
  const done = index === steps.length && index > 0;
  const available = fields.filter((f) => !chosen.some((s) => s.field === f));
  chosen.forEach(({ field }, i) =>
    labels.set(field.name, "待应用 · " + steps[i].name),
  );
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    nextRow.current?.scrollIntoView({ block: "nearest" });
  }, [index, picking]);
  function pick(field: TemplateField, position: number) {
    if (!next) return;
    if (!available.includes(field)) {
      warn(
        labels.has(field.name)
          ? "这个字段已有绑定，请选另一个。"
          : bindingLimit(d, field) ||
              "请选择" + (checks ? "复选框" : "文本框") + "。",
      );
      return;
    }
    warn("");
    const spot: Spot = { field, index: position, from: "paper" };
    mark([...chosen, spot]);
    turn(field.locations[position].page);
    select(spot);
  }
  function apply() {
    if (!done) return;
    change(({ def }) =>
      chosen.forEach(({ field }, i) => bindField(def, field, order[i])),
    );
    close();
  }
  return (
    <dialog
      className={"rollBatch mapBatch" + (picking ? " picking" : "")}
      ref={dialog}
      onClose={close}
      aria-labelledby="mapBatchTitle"
    >
      <div className="row mapBatchHead">
        <ListOrdered />
        <h2 id="mapBatchTitle">连续绑定</h2>
        <span className="space" />
        <button aria-label="关闭连续绑定" onClick={close}>
          <X />
        </button>
      </div>
      {!picking ? (
        <div className="mapBatchChoose">
          <small>
            按勾选顺序依次点选纸面字段。这里只列出尚未绑定的数据，已绑定的格子会保留原样。
          </small>
          <div className="row">
            <select
              aria-label="数据类别"
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setOrder([]);
              }}
            >
              {groups.map((g) => (
                <option key={g.kind} value={g.kind}>
                  {g.kind} · {g.rows.length} 项
                </option>
              ))}
            </select>
            <button
              disabled={!rows.length || !capacity}
              onClick={() =>
                setOrder(
                  order.length ? [] : rows.slice(0, capacity).map((r) => r.id),
                )
              }
            >
              {order.length
                ? "清空选择"
                : rows.length > capacity
                  ? "选择前 " + capacity + " 项"
                  : "全选"}
            </button>
          </div>
          <div className="batchSkills">
            {rows.map((r) => {
              const n = order.indexOf(r.id);
              return (
                <label key={r.id} className="studioCheck" title={r.id}>
                  <input
                    type="checkbox"
                    checked={n >= 0}
                    disabled={n < 0 && order.length >= capacity}
                    onChange={() =>
                      setOrder(
                        n < 0
                          ? [...order, r.id]
                          : order.filter((id) => id !== r.id),
                      )
                    }
                  />
                  {n >= 0 && <b>{n + 1}</b>}
                  {checks ? r.kind + " · " + r.name : r.name}
                </label>
              );
            })}
          </div>
          {!rows.length && (
            <small>
              这类数据没有待绑定项。可在页面布局中添加，或回到字段列表复用已有数据。
            </small>
          )}
          <div className="row batchActions">
            <small>
              已选 {order.length} 项 · 可用{checks ? "复选框" : "文本框"}{" "}
              {capacity} 个
            </small>
            <span className="space" />
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={!order.length}
              onClick={() => {
                turn(fields[0].locations[0].page);
                start(true);
              }}
            >
              开始点选
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mapBatchBody">
            <MappingPaper
              bytes={p.template}
              info={info}
              page={page}
              turn={(n) => {
                turn(n);
                select(undefined);
              }}
              pick={pick}
              selected={selected}
              labels={labels}
            />
            <div className="mapQueue">
              <div aria-live="polite">
                <b>
                  {done
                    ? "请核对后应用"
                    : "请点选 · " +
                      (checks ? next.kind + " · " : "") +
                      next.name}
                </b>
                {error && <small role="alert">{error}</small>}
              </div>
              {!done && (
                <select
                  aria-label="按字段名点选"
                  value=""
                  onChange={(e) => {
                    const field = available.find(
                      (f) => f.name === e.target.value,
                    );
                    if (field)
                      pick(
                        field,
                        Math.max(
                          0,
                          field.locations.findIndex((l) => l.page === page),
                        ),
                      );
                  }}
                >
                  <option value="">或按字段名选择…</option>
                  {available.map((f) => (
                    <option key={f.name} value={f.name}>
                      {f.name} · 第 {f.pages.join("、")} 页
                    </option>
                  ))}
                </select>
              )}
              <div className="mapPairs">
                {steps.map((s, i) => {
                  const spot = chosen[i];
                  return (
                    <div
                      key={s.id}
                      ref={
                        i === Math.min(index, steps.length - 1)
                          ? nextRow
                          : undefined
                      }
                      data-next={i === index}
                    >
                      <span>
                        {i + 1}. {checks ? s.kind + " · " : ""}
                        {s.name}
                      </span>
                      {spot ? (
                        <button
                          title="查看已选位置"
                          onClick={() => {
                            select(spot);
                            turn(spot.field.locations[spot.index].page);
                          }}
                        >
                          {spot.field.name}
                        </button>
                      ) : (
                        <small>待点选</small>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="row mapBatchFoot">
            <small>
              {index} / {order.length} 项
            </small>
            <span className="space" />
            <button onClick={close}>取消</button>
            <button
              disabled={!index}
              onClick={() => {
                const last = chosen.at(-1)!;
                mark(chosen.slice(0, -1));
                warn("");
                select(undefined);
                turn(last.field.locations[last.index].page);
              }}
            >
              <Undo2 />
              退一步
            </button>
            <button className="primary" disabled={!done} onClick={apply}>
              应用绑定
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
