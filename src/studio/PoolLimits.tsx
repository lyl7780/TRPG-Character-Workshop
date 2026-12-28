import { Plus, Trash2 } from "lucide-react";
import type { Definition } from "../contracts";
import { optionEntries, numericLabel, numericRows } from "../data";
import type { PoolLimit } from "../limits";
import { eligible, type PoolRule } from "../mechanics";

type Props = {
  d: Definition;
  pool: PoolRule;
  update: (edit: (v: PoolRule) => void) => void;
};

export function RankInput({
  edge,
  value,
  label,
  disabled,
  save,
  placeholder = "不限",
}: {
  edge: "min" | "max";
  value?: number;
  label: string;
  disabled?: boolean;
  placeholder?: string;
  save: (n: number | undefined) => void;
}) {
  const caption = edge === "min" ? "下限" : "上限";
  return (
    <label className="rankEdge">
      {caption}
      <input
        type="number"
        min={0}
        max={10000}
        value={value ?? ""}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={label + caption}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          if (e.currentTarget.validity.badInput) return;
          const raw = e.target.value;
          save(
            raw === ""
              ? undefined
              : Math.min(10000, Math.max(0, Math.round(Number(raw)))),
          );
        }}
      />
    </label>
  );
}

// Selections carry both field and table. A later rebind cannot accidentally
// activate an unrelated record sharing its local row ID.
export function PoolLimits({ d, pool, update }: Props) {
  const items = numericRows(d).filter((r) => eligible(d, pool, r.id));
  const ids = new Set(items.map((i) => i.id));
  const tables =
    d.tables.collections?.filter(
      (t) => t.kind === "numbers" && t.rows.some((r) => ids.has(r.id)),
    ) ?? [];
  const options = optionEntries(d);
  const limits = pool.limits ?? [];
  if (!d.tables.collections || (!items.length && !limits.length)) return null;
  function edit(i: number, change: (l: PoolLimit) => void) {
    update((p) => change(p.limits![i]));
  }
  return (
    <div className="poolRanges">
      <div className="row">
        <b>整表与条件范围</b>
        <span className="space" />
        <button
          className="addFunding"
          disabled={!items.length || limits.length >= 500}
          onClick={() =>
            update((p) => {
              (p.limits ??= []).push(p.table ? { table: p.table } : {});
            })
          }
        >
          <Plus size={15} />
          添加分配范围
        </button>
      </div>
      <small>
        同一张表的每项可共用范围，也可按前面的选择调整。
        {pool.pricing ? "范围按本池买入等级计算。" : "范围按本池投入点数计算。"}
      </small>
      {limits.map((l, i) => {
        const title = "分配范围 " + (i + 1);
        const scope = l.record
          ? "record:" + l.record
          : l.table
            ? "table:" + l.table
            : "";
        const stale =
          (l.record && !ids.has(l.record)) ||
          (l.table && !tables.some((t) => t.id === l.table));
        const selected = l.when ? l.when.source + ":" + l.when.row : "";
        const valid = options.some(
          (o) =>
            o.key === selected &&
            d.model.fields.some(
              (f) =>
                f.type === "choice" &&
                f.id === o.field &&
                f.table === l.when?.table,
            ),
        );
        return (
          <div className="rangeRule" key={i} role="group" aria-label={title}>
            <div className="row">
              <b>{title}</b>
              <span className="space" />
              <button
                className="icon"
                aria-label={"删除" + title}
                onClick={() =>
                  update((p) => {
                    p.limits!.splice(i, 1);
                    if (!p.limits!.length) delete p.limits;
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
            <div className="rangeFields">
              <label>
                适用项目
                <select
                  value={scope}
                  onChange={(e) =>
                    edit(i, (rule) => {
                      const [type, id] = e.target.value.split(":");
                      delete rule.record;
                      delete rule.table;
                      if (type === "record") rule.record = id;
                      if (type === "table") rule.table = id;
                    })
                  }
                >
                  <option value="">本池所有可分配项</option>
                  {stale && <option value={scope}>已失效，请重新选择</option>}
                  {tables.map((t) => (
                    <option key={t.id} value={"table:" + t.id}>
                      整表 · {t.name}
                    </option>
                  ))}
                  {items.map((r) => (
                    <option key={r.id} value={"record:" + r.id}>
                      单项 · {numericLabel(d, r.id)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                前置选项
                <select
                  value={l.when && !valid ? "invalid" : selected}
                  onChange={(e) => {
                    const option = options.find(
                      (o) => o.key === e.target.value,
                    );
                    const f = d.model.fields.find(
                      (f) => f.id === option?.field,
                    );
                    edit(i, (rule) => {
                      if (!option || f?.type !== "choice" || !f.table)
                        delete rule.when;
                      else
                        rule.when = {
                          source: f.id,
                          table: f.table,
                          row: option.row,
                          expected: rule.when?.expected ?? true,
                        };
                    });
                  }}
                >
                  <option value="">始终生效</option>
                  {l.when && !valid && (
                    <option value="invalid">选项已失效，请重新选择</option>
                  )}
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              {l.when && (
                <label>
                  生效条件
                  <select
                    value={l.when.expected ? "yes" : "no"}
                    onChange={(e) =>
                      edit(i, (r) => {
                        r.when!.expected = e.target.value === "yes";
                      })
                    }
                  >
                    <option value="yes">包含该项时</option>
                    <option value="no">不包含该项时</option>
                  </select>
                </label>
              )}
              <div className="rankFields">
                {(["min", "max"] as const).map((edge) => (
                  <RankInput
                    key={edge}
                    edge={edge}
                    label={title}
                    value={l[edge]}
                    placeholder="沿用"
                    save={(n) =>
                      edit(i, (r) => {
                        if (n === undefined) delete r[edge];
                        else r[edge] = n;
                      })
                    }
                  />
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {!!limits.length && (
        <small>
          上下限分别计算。前置条件命中时优先，其次按单项、整表、全池的顺序取值。同一优先级取交集。留空沿用下一层，填
          0 表示明确设为 0。下限未满足时可继续调整，完成前必须补足。
        </small>
      )}
    </div>
  );
}
