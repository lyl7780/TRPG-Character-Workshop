import { useState } from "react";
import { Plus, Dices, RotateCcw, SlidersHorizontal } from "lucide-react";
import { PointsInput } from "../PointsInput";
import {
  diceRange,
  eligible,
  limitFor,
  originalDice,
  poolRules,
  rollRules,
  type Pool,
  type PoolRule,
  type RollRule,
} from "../mechanics";
import { choiceRow, skillRow } from "./components";
import { type Change, type Project, requireSpec } from "./project";

type Props = { p: Project; change: Change; id: string };
const numeric = (value: string, max = 10000) =>
  Math.min(max, Math.max(0, Math.round(Number(value) || 0)));

function QuickAdd({
  label,
  disabled,
  add,
}: {
  label: string;
  disabled: boolean;
  add: (name: string) => void;
}) {
  const [name, setName] = useState("");
  function submit() {
    if (disabled || !name.trim()) return;
    add(name.trim());
    setName("");
  }
  return (
    <div className="quickAdd">
      <input
        placeholder={"输入新" + label + "名称"}
        aria-label={"新" + label + "名称"}
        disabled={disabled}
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button disabled={disabled || !name.trim()} onClick={submit}>
        <Plus />
        添加{label}
      </button>
    </div>
  );
}
export function ChoiceSettings({ p, change, id }: Props) {
  const list = p.def.tables.choices.filter(
    (c) => (c.group ?? p.def.rules.choice) === id,
  );
  return (
    <div className="settingBlock">
      <b>可选项 · {list.length}</b>
      <div className="optionList">
        {list.map((c) => (
          <span key={c.id}>{c.name}</span>
        ))}
      </div>
      <QuickAdd
        label="选项"
        disabled={p.def.tables.choices.length >= 120}
        add={(name) =>
          change(({ def }) => {
            def.tables.choices.push(choiceRow(def, id, name));
          })
        }
      />
      <small>选项名称和说明可在“规则数据”的身份表中编辑。</small>
    </div>
  );
}
function DiceHint({ expression }: { expression: string }) {
  try {
    const { min, max } = diceRange(expression);
    return (
      <small>
        <Dices />
        结果范围 {min} – {max}　示例 3d6、4d6kh3、(2d6+6)*5
      </small>
    );
  } catch (e) {
    return <small role="alert">骰点公式有误 · {(e as Error).message}</small>;
  }
}
export function RollSettings({ p, change, id }: Props) {
  const { rules, tables } = p.def;
  const rule = rollRules(rules).find((r) => r.target === id);
  if (!rule) return <small role="alert">找不到此字段的掷骰设置。</small>;
  function update(edit: (r: RollRule) => void) {
    change(({ def }) => {
      const r = rollRules(def.rules).find((r) => r.target === id)!;
      edit(r);
      if (r.skill || r.rerolls !== undefined || r.keep)
        requireSpec(def, "0.2.3");
      else if (!originalDice.test(r.expression)) {
        // Partial input stays in the draft without forcing a new spec version.
        try {
          diceRange(r.expression);
        } catch {
          return;
        }
        requireSpec(def, "0.2.3");
      }
    });
  }
  return (
    <div className="settingBlock">
      <div className="formPair">
        <label>
          骰点公式
          <input
            value={rule.expression}
            maxLength={64}
            spellCheck={false}
            onChange={(e) =>
              update((r) => {
                r.expression = e.target.value;
              })
            }
          />
        </label>
        <label>
          允许重掷次数
          <input
            type="number"
            value={rule.rerolls ?? 0}
            onFocus={(e) => e.currentTarget.select()}
            min={0}
            max={20}
            onChange={(e) =>
              update((r) => {
                r.rerolls = numeric(e.target.value, 20);
                if (!r.rerolls) delete r.keep;
              })
            }
          />
        </label>
      </div>
      <DiceHint expression={rule.expression} />
      <div className="formPair">
        <label>
          结果加到技能
          <select
            value={rule.skill ?? ""}
            disabled={
              !p.def.model.fields.some((f) => f.type === "roll" && f.id === id)
            }
            onChange={(e) =>
              update((r) => {
                if (e.target.value) r.skill = e.target.value;
                else delete r.skill;
              })
            }
          >
            <option value="">只记录此字段</option>
            {tables.skills.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          重掷取值
          <select
            value={rule.keep ?? "latest"}
            disabled={!rule.rerolls}
            onChange={(e) =>
              update((r) => {
                if (e.target.value === "highest") r.keep = "highest";
                else delete r.keep;
              })
            }
          >
            <option value="latest">使用最新结果</option>
            <option value="highest">保留最高结果</option>
          </select>
        </label>
      </div>
      <small>0 次表示首掷后锁定。每项最多重掷 20 次，正式保存后锁定。</small>
    </div>
  );
}

function PoolPreview({ pool, p }: { pool: Pool; p: Project }) {
  const [spent, set] = useState<Record<string, number>>({});
  const left = pool.budget - Object.values(spent).reduce((a, b) => a + b, 0);
  return (
    <div className="poolPreview">
      <div className="row">
        <b>
          试分配 · 剩余 {left} / {pool.budget}
        </b>
        <span className="space" />
        <button onClick={() => set({})}>
          <RotateCcw />
          重置试分配
        </button>
      </div>
      <small>
        只试算本池，调整预算、技能范围或离开页面后清空，不写入角色。
      </small>
      {p.def.tables.skills
        .filter((s) => eligible(pool, s.id))
        .map((s) => {
          const n = spent[s.id] ?? 0;
          return (
            <div key={s.id} className="previewItem">
              <div>
                <b>{s.name}</b>
                <small>
                  基础 {s.base} ＋ 投入 {n} ＝ {s.base + n}
                </small>
              </div>
              <PointsInput
                value={n}
                max={Math.min(n + left, limitFor(pool, s.id))}
                name={s.name}
                apply={(v) => set((prev) => ({ ...prev, [s.id]: v }))}
              />
            </div>
          );
        })}
    </div>
  );
}

export function PoolSettings({ p, change, id }: Props) {
  const {
    rules,
    tables: { skills },
  } = p.def;
  const [preview, show] = useState(false);
  const pool = poolRules(rules).find((p) => p.id === id);
  if (!pool) return <small role="alert">找不到绑定的点数池。</small>;
  const enabled = skills.filter((s) => eligible(pool, s.id));
  const capacity = enabled.reduce(
    (total, s) => total + limitFor(pool, s.id),
    0,
  );
  function update(edit: (pool: PoolRule) => void) {
    change(({ def }) => {
      const r = def.rules;
      const pool =
        r.pool.id === id ? r.pool : r.extraPools!.find((p) => p.id === id)!;
      edit(pool);
      if (pool.targets) requireSpec(def, "0.2.3");
    });
  }
  return (
    <div className="settingBlock poolSettings">
      <div className="formPair">
        <label>
          点数池名称
          <input
            value={pool.label}
            maxLength={100}
            onChange={(e) =>
              update((v) => {
                v.label = e.target.value;
              })
            }
          />
        </label>
        <label>
          可分配点数
          <input
            type="number"
            min={0}
            max={10000}
            value={pool.budget}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) =>
              update((v) => {
                v.budget = numeric(e.target.value);
              })
            }
          />
        </label>
      </div>
      <div className="row poolSettingsLine">
        <label className="studioCheck">
          <input
            type="checkbox"
            checked={pool.spendAll}
            onChange={(e) =>
              change(({ def }) => {
                const r = def.rules;
                if (r.pool.id === id) r.validation.spendAll = e.target.checked;
                else
                  r.extraPools!.find((p) => p.id === id)!.spendAll =
                    e.target.checked;
              })
            }
          />
          必须用完全部点数
        </label>
        <span className="space" />
        <button
          aria-pressed={preview}
          disabled={!enabled.length}
          onClick={() => show(!preview)}
        >
          <SlidersHorizontal />
          {preview ? "收起试分配" : "试分配"}
        </button>
      </div>
      {preview && enabled.length > 0 && (
        <PoolPreview
          key={JSON.stringify([
            id,
            pool.budget,
            pool.targets,
            skills.map((s) => s.id),
          ])}
          pool={pool}
          p={p}
        />
      )}
      <div className="row">
        <b>
          可分配技能 · {enabled.length} / {skills.length}
        </b>
        <span className="space" />
        <button
          disabled={!pool.targets}
          onClick={() =>
            update((v) => {
              delete v.targets;
            })
          }
        >
          全部不限
        </button>
        <button
          disabled={!enabled.length}
          onClick={() =>
            update((v) => {
              v.targets = [];
            })
          }
        >
          清空选择
        </button>
      </div>
      {!skills.length ? (
        <small>
          还没有技能。在下方直接添加，或前往“规则数据”编辑基础值和说明。
        </small>
      ) : (
        <>
          <small>
            {pool.targets ? "只允许勾选的技能。" : "默认包含以后新增的技能。"}
            每项上限留空时可分配到池内全部点数。
          </small>
          <div className="skillTargets">
            {skills.map((s) => {
              const checked = eligible(pool, s.id);
              const item = pool.targets?.find((t) => t.skill === s.id);
              return (
                <div key={s.id}>
                  <label className="studioCheck">
                    <input
                      type="checkbox"
                      aria-label={"允许分配给" + s.name}
                      checked={checked}
                      onChange={(e) =>
                        update((v) => {
                          v.targets ??= skills.map((skill) => ({
                            skill: skill.id,
                          }));
                          if (e.target.checked) v.targets.push({ skill: s.id });
                          else
                            v.targets = v.targets.filter(
                              (t) => t.skill !== s.id,
                            );
                        })
                      }
                    />
                    <span>{s.name}</span>
                  </label>
                  <label>
                    上限
                    <input
                      type="number"
                      aria-label={s.name + "投入上限"}
                      placeholder="不限"
                      disabled={!checked}
                      min={0}
                      max={10000}
                      value={item?.max ?? ""}
                      onChange={(e) =>
                        update((v) => {
                          v.targets ??= skills.map((skill) => ({
                            skill: skill.id,
                          }));
                          const target = v.targets.find(
                            (t) => t.skill === s.id,
                          )!;
                          if (e.target.value === "") delete target.max;
                          else target.max = numeric(e.target.value);
                        })
                      }
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </>
      )}
      <QuickAdd
        label="技能"
        disabled={skills.length >= 120}
        add={(name) =>
          change(({ def }) => {
            const row = skillRow(def, name);
            def.tables.skills.push(row);
            const r = def.rules;
            const pool =
              r.pool.id === id
                ? r.pool
                : r.extraPools!.find((p) => p.id === id)!;
            pool.targets?.push({ skill: row.id });
          })
        }
      />
      {!pool.budget ? (
        <small>当前为 0 点。填写可分配点数后，玩家就能加点。</small>
      ) : (
        pool.spendAll &&
        capacity < pool.budget && (
          <small role="alert">
            要求用完 {pool.budget} 点，当前最多能分配 {capacity}{" "}
            点。请添加技能、提高上限或调整总点数。
          </small>
        )
      )}
    </div>
  );
}
