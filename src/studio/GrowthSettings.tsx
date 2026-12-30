import { useState } from "react";
import { Plus, TrendingUp, Trash2 } from "lucide-react";
import { numericRows, numericLabel } from "../data";
import { growthProblem } from "../growth";
import type { GrowthRules } from "../contracts";
import { requireSpec, type Change, type Project } from "./project";
import { upgradeTables } from "./records";
import { GrowthCheckBatch } from "./GrowthCheckBatch";
import { GrowthCheckFields } from "./GrowthCheckFields";
import "./growthSettings.css";

export function GrowthSettings({ p, change }: { p: Project; change: Change }) {
  const d = p.def,
    rules = d.rules.growth,
    numbers = numericRows(d);
  const [term, filter] = useState("");
  const [only, toggle] = useState(false);
  const [count, show] = useState(20);
  const quantity = (n: string) =>
    Math.min(10000, Math.max(0, Math.trunc(Number(n) || 0)));
  const enabled = new Map(rules?.targets.map((v) => [v.record, v]));
  const ids = new Set(numbers.map((n) => n.id));
  const needle = term.trim().toLowerCase();
  const all = [
    ...numbers.map((n) => n.id),
    ...Array.from(enabled.keys()).filter((id) => !ids.has(id)),
  ];
  const items = all
    .map((id) => ({ id, label: numericLabel(d, id), target: enabled.get(id) }))
    .filter(
      (i) =>
        (!only || i.target) &&
        (!needle ||
          i.label.toLowerCase().includes(needle) ||
          i.id.toLowerCase().includes(needle)),
    );
  const problem = growthProblem(d);
  const update = (fn: (plan: GrowthRules) => void) =>
    change(({ def }) => fn(def.rules.growth!));
  function activate() {
    if (
      !d.tables.collections &&
      !window.confirm(
        "添加成长会将旧数据转换为自定义表并升级规约，保留原记录编号。是否继续？",
      )
    )
      return;
    change(({ def }) => {
      upgradeTables(def);
      requireSpec(def, "0.2.24");
      def.rules.growth = {
        label: "成长点",
        budget: 3,
        targets: [{ record: numbers[0].id, cost: 1 }],
      };
    });
  }
  return (
    <div className="formCard growthSettings" data-anchor="growth">
      <div className="row">
        <TrendingUp size={18} />
        <b>角色成长</b>
        <span className="space" />
        {!rules ? (
          <button disabled={!numbers.length} onClick={activate}>
            <Plus size={16} />
            启用成长
          </button>
        ) : (
          <button
            onClick={() => {
              if (
                window.confirm(
                  "移除成长设置与所有项目？已安装的版本和角色不会改变。",
                )
              )
                change(({ def }) => {
                  delete def.rules.growth;
                });
            }}
          >
            <Trash2 size={15} />
            移除成长
          </button>
        )}
      </div>
      {!rules ? (
        <small>
          {numbers.length
            ? "成卡后按场次发放点数，提升指定数值。启用后会先选中首项，可自行调整。"
            : "先在「规则数据」添加数值表和记录，再指定可提升的项目。"}
        </small>
      ) : (
        <>
          <div className="growthFields">
            <label>
              成长点数名称
              <input
                maxLength={50}
                value={rules.label}
                onChange={(e) =>
                  update((plan) => (plan.label = e.target.value))
                }
              />
            </label>
            <label>
              每次可用点数
              <input
                type="number"
                min={
                  rules.targets.every((t) => t.check && t.cost === 0) ? 0 : 1
                }
                max={10000}
                value={rules.budget}
                onChange={(e) =>
                  update((plan) => (plan.budget = quantity(e.target.value)))
                }
              />
            </label>
          </div>
          <small>
            直接提升按点收费，检定按次收费，可设为
            0。全部是免费检定时，每次可用点数也可设为
            0。累计上限只计算历次成长的提升，留空不限。剩余点数不结转。
          </small>
          <div className="growthTools">
            <input
              aria-label="筛选可成长项目"
              placeholder="搜索表名、项目或编号"
              value={term}
              type="search"
              onChange={(e) => {
                filter(e.target.value);
                show(20);
              }}
            />
            <button
              aria-pressed={only}
              onClick={() => {
                toggle(!only);
                show(20);
              }}
            >
              已选 {rules.targets.length} 项
            </button>
            <button
              disabled={!items.some((i) => !i.target)}
              onClick={() =>
                update((plan) => {
                  for (const i of items)
                    if (!i.target) plan.targets.push({ record: i.id, cost: 1 });
                })
              }
            >
              选中筛选结果
            </button>
          </div>
          <GrowthCheckBatch
            plan={rules}
            visible={items}
            name={(id) => numericLabel(d, id)}
            update={update}
          />
          {items.slice(0, count).map(({ id, label, target }) => (
            <div key={id} className="growthTarget">
              <div className="growthTargetName">
                <label>
                  <input
                    type="checkbox"
                    checked={!!target}
                    onChange={() =>
                      update((plan) => {
                        if (target)
                          plan.targets = plan.targets.filter(
                            (t) => t.record !== id,
                          );
                        else plan.targets.push({ record: id, cost: 1 });
                      })
                    }
                  />
                  {label}
                </label>
                {target && (
                  <select
                    aria-label={label + "的成长方式"}
                    value={target.check ? "check" : "direct"}
                    onChange={(e) =>
                      change(({ def }) => {
                        const item = def.rules.growth!.targets.find(
                          (t) => t.record === id,
                        )!;
                        if (e.target.value === "check") {
                          requireSpec(def, "0.2.27");
                          item.check = {
                            expression: "1d100",
                            compare: "gt",
                            gain: "1d10",
                          };
                          if (!def.rules.growth!.budget) item.cost = 0;
                        } else {
                          delete item.check;
                          item.cost = Math.max(1, item.cost);
                          def.rules.growth!.budget = Math.max(
                            item.cost,
                            def.rules.growth!.budget,
                          );
                        }
                      })
                    }
                  >
                    <option value="direct">直接提升</option>
                    <option value="check">掷骰检定</option>
                  </select>
                )}
              </div>
              {target && (
                <>
                  <label>
                    {target.check ? "每次费用" : "单价"}
                    <input
                      aria-label={
                        label + (target.check ? "的检定费用" : "的成长单价")
                      }
                      type="number"
                      min={target.check ? 0 : 1}
                      max={rules.budget}
                      value={target.cost}
                      onChange={(e) =>
                        update(
                          (plan) =>
                            (plan.targets.find((t) => t.record === id)!.cost =
                              quantity(e.target.value)),
                        )
                      }
                    />
                  </label>
                  <label>
                    累计上限
                    <input
                      aria-label={label + "的累计成长上限"}
                      type="number"
                      min={1}
                      max={10000}
                      placeholder="不限"
                      value={target.limit ?? ""}
                      onChange={(e) =>
                        update((plan) => {
                          const row = plan.targets.find(
                            (t) => t.record === id,
                          )!;
                          if (!e.target.value) delete row.limit;
                          else row.limit = quantity(e.target.value);
                        })
                      }
                    />
                  </label>
                  {target.check && (
                    <GrowthCheckFields
                      label={label}
                      spec={target.check}
                      cost={target.cost}
                      change={(edit) =>
                        update((plan) =>
                          edit(
                            plan.targets.find((t) => t.record === id)!.check!,
                          ),
                        )
                      }
                    />
                  )}
                </>
              )}
            </div>
          ))}
          {!items.length && (
            <small>没有匹配的数值项。可修改筛选条件或再次点「已选」。</small>
          )}
          {items.length > count && (
            <button onClick={() => show(count + 20)}>
              再显示 {Math.min(20, items.length - count)} 项
            </button>
          )}
          {problem ? (
            <div role="alert">{problem}</div>
          ) : (
            <small>
              完成试跑后点「试算成长」，可检查数值、派生值和预算变化。
            </small>
          )}
        </>
      )}
    </div>
  );
}
