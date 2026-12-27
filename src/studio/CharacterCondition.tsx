import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { type CharacterTest, type Definition } from "../contracts";
import { numericLabel, numericRows, optionsFor, selection } from "../data";
import { poolRules } from "../mechanics";
import { operators, testLabel, type Requirement } from "../characterTests";
import { type Project, type Change, requireSpec, uid } from "./project";
import "./characterCondition.css";

const titles = {
  record: "数值项的最终值",
  option: "选项记录",
  filled: "字段是否填写",
  roll: "采用的骰点",
  remaining: "点数池余额",
};
type Kind = keyof typeof titles;
const kinds = Object.keys(titles) as Kind[];
function choices(d: Definition, kind: Kind) {
  if (kind === "record")
    return numericRows(d).map((row) => ({
      id: row.id,
      label: numericLabel(d, row.id),
    }));
  if (kind === "remaining") return poolRules(d.rules);
  return d.model.fields.filter(
    (f) =>
      kind === "filled" ||
      (kind === "roll"
        ? f.type === "roll"
        : f.type === "choice" && optionsFor(d, f.id).length > 0),
  );
}
function initial(d: Definition, type: Kind, source: string): CharacterTest {
  if (type === "filled") return { type, source, expected: true };
  if (type === "option")
    return {
      type,
      source,
      table: selection(d, source)!.table!,
      row: optionsFor(d, source)[0].id,
      expected: true,
    };
  return {
    type,
    source,
    op: type === "remaining" ? "eq" : "gte",
    value: type === "remaining" ? 0 : 1,
  };
}
function firstTest(d: Definition) {
  for (const type of kinds) {
    const first = choices(d, type)[0];
    if (first) return initial(d, type, first.id);
  }
}
export function firstNumericTest(d: Definition) {
  for (const type of ["record", "roll", "remaining"] as const) {
    const first = choices(d, type)[0];
    if (first) {
      const test = initial(d, type, first.id);
      if ("op" in test) return test;
    }
  }
}
export function CharacterCondition({
  d,
  value,
  set,
  optional,
  caption,
  numericOnly,
}: {
  d: Definition;
  value?: CharacterTest;
  set: (t?: CharacterTest) => void;
  optional?: string;
  caption: string;
  numericOnly?: boolean;
}) {
  const type = value?.type;
  const visible = numericOnly
    ? kinds.filter((k) => k !== "option" && k !== "filled")
    : kinds;
  const available = new Map(visible.map((k) => [k, choices(d, k)]));
  const rows = type ? available.get(type)! : [];
  const valid = value && rows.some((row) => row.id === value.source);
  const options = value?.type === "option" ? optionsFor(d, value.source) : [];
  const optionProblem =
    value?.type === "option" &&
    (!options.some((r) => r.id === value.row) ||
      selection(d, value.source)?.table !== value.table);
  return (
    <div className="characterCondition" role="group" aria-label={caption}>
      <label>
        {caption}
        <select
          value={type ?? ""}
          onChange={(e) => {
            const kind = e.target.value as Kind;
            set(
              kind ? initial(d, kind, available.get(kind)![0].id) : undefined,
            );
          }}
        >
          {optional && <option value="">{optional}</option>}
          {visible.map((k) => (
            <option key={k} value={k} disabled={!available.get(k)?.length}>
              {numericOnly && k === "record" ? "数值项（选前）" : titles[k]}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <>
          <label>
            条件来源
            <select
              value={valid ? value.source : ""}
              onChange={(e) => {
                const id = e.target.value;
                set(
                  value.type === "option"
                    ? initial(d, "option", id)
                    : { ...value, source: id },
                );
              }}
            >
              {!valid && (
                <option value="" disabled>
                  请重新选择来源
                </option>
              )}
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label || r.id}
                </option>
              ))}
            </select>
          </label>
          {value.type === "option" || value.type === "filled" ? (
            <>
              <label>
                判断方式
                <select
                  value={String(value.expected)}
                  onChange={(e) =>
                    set({ ...value, expected: e.target.value === "true" })
                  }
                >
                  <option value="true">
                    {value.type === "option" ? "包含" : "已填写"}
                  </option>
                  <option value="false">
                    {value.type === "option" ? "不包含" : "未填写"}
                  </option>
                </select>
              </label>
              {value.type === "option" && (
                <label>
                  条件选项
                  <select
                    value={optionProblem ? "" : value.row}
                    onChange={(e) =>
                      set({
                        ...value,
                        table: selection(d, value.source)!.table!,
                        row: e.target.value,
                      })
                    }
                  >
                    {optionProblem && (
                      <option value="" disabled>
                        请重新选择记录
                      </option>
                    )}
                    {options.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <>
              <label>
                比较方式
                <select
                  value={value.op}
                  onChange={(e) =>
                    set({
                      ...value,
                      op: e.target.value as keyof typeof operators,
                    })
                  }
                >
                  {Object.entries(operators).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                比较值
                <input
                  type="number"
                  step={1}
                  min={-1e9}
                  max={1e9}
                  value={Number.isFinite(value.value) ? value.value : ""}
                  onChange={(e) =>
                    set({
                      ...value,
                      value: numericOnly
                        ? e.target.valueAsNumber
                        : Math.max(
                            -1e9,
                            Math.min(
                              1e9,
                              Math.round(Number(e.target.value) || 0),
                            ),
                          ),
                    })
                  }
                />
              </label>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function Requirements({ p, change }: { p: Project; change: Change }) {
  const d = p.def;
  const checks = d.rules.validation.checks ?? [];
  const start = firstTest(d);
  function update(i: number, fn: (r: Requirement) => void) {
    change(({ def }) => fn(def.rules.validation.checks![i]));
  }
  return (
    <div className="requirements" data-anchor="requirements">
      <div className="row">
        <ShieldCheck size={18} />
        <h3>成卡校验</h3>
        <span className="space" />
        <button
          disabled={!start || checks.length >= 40}
          onClick={() => {
            if (!start) return;
            const id = uid("check");
            change(({ def }) => {
              requireSpec(def, "0.2.8");
              (def.rules.validation.checks ??= []).push({
                id,
                message: "",
                test: start,
              });
            });
            requestAnimationFrame(() =>
              document
                .querySelectorAll<HTMLElement>(".requirementCard textarea")
                [checks.length]?.focus(),
            );
          }}
        >
          <Plus />
          添加成卡校验
        </button>
      </div>
      <small>
        {start
          ? "在校验节点和保存前检查，未通过时可返回调整。按选项限制某一项的最终值时，用「何时校验」指定选项，再在「必须满足」设置数值上下限。每个边界占一条校验。"
          : "先添加角色字段、数值项或点数池，就可以设置保存条件。"}
      </small>
      {checks.map((r, i) => (
        <div
          key={r.id}
          role="group"
          aria-label={"成卡校验 " + (i + 1)}
          className="formCard requirementCard"
          data-anchor={"requirement:" + r.id}
        >
          <div className="row">
            <b>校验 {i + 1}</b>
            <span className="space" />
            <button
              aria-label={"删除成卡校验 " + (i + 1)}
              onClick={() =>
                change(({ def }) => {
                  const v = def.rules.validation;
                  v.checks!.splice(i, 1);
                  if (!v.checks!.length) delete v.checks;
                })
              }
            >
              <Trash2 />
            </button>
          </div>
          <CharacterCondition
            d={d}
            value={r.when}
            caption="何时校验"
            optional="每次都检查"
            set={(t) =>
              update(i, (item) => {
                if (t) item.when = t;
                else delete item.when;
              })
            }
          />
          <CharacterCondition
            d={d}
            value={r.test}
            caption="必须满足"
            set={(t) => {
              if (t) update(i, (item) => (item.test = t));
            }}
          />
          <small className="requirementInfo">
            {r.when ? testLabel(d, r.when) + " 时，" : "保存前，"}需要
            {testLabel(d, r.test)}
          </small>
          <label>
            未通过时提示
            <textarea
              rows={2}
              maxLength={300}
              placeholder="告诉玩家需要调整哪一项"
              value={r.message}
              onChange={(e) =>
                update(i, (item) => (item.message = e.target.value))
              }
            />
          </label>
        </div>
      ))}
    </div>
  );
}
