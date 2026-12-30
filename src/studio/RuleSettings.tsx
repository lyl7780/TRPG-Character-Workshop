import { useState } from "react";
import { Plus, Dices, RotateCcw, SlidersHorizontal } from "lucide-react";
import { PointsInput } from "../PointsInput";
import { limitText } from "../sourceReport";
import { boundsText, poolBounds, rankIssue, allocationAdvice } from "../limits";
import { PoolLimits, PoolSwitch, RankInput } from "./PoolLimits";
import type { Picks } from "../data";
import { spendable, totalCost } from "../pricing";
import {
  budgetLinks,
  hasLiveRules,
  hasLimits,
  buyingLimit,
  incoming,
  shareFor,
  usesUnits,
  type PaymentSource,
} from "../settlement";
import { BudgetSettings, JointSettings, FundingPreview } from "./PoolFunding";
import {
  RankPrice,
  SpendHint,
  JointPrice,
  JointSummary,
} from "../PriceDetails";
import { PoolPricing } from "./PoolPricing";
import {
  diceRange,
  budgetRange,
  fundingRolls,
  possibleBudgets,
  poolProblem,
  eligible,
  originalDice,
  poolRules,
  rollRules,
  type Pool,
  type PoolRule,
  type RollRule,
} from "../mechanics";
import {
  numericRows,
  numericLabel,
  minimumPicks,
  sourceTable,
  selection,
  optionsFor,
} from "../data";
import {
  canAdd,
  addRecord,
  newTable,
  bindTable,
  optionUses,
  quickOption,
} from "./records";
import { type Change, type Project, requireSpec } from "./project";
import { cardUses } from "./cardDesign";
import { manualCall } from "../subflows";
import { LookupButton } from "./LookupEditor";
import { GeneratorButton } from "./GeneratorEditor";
import { DeckButton } from "./DeckEditor";
import { deckPool } from "../deckPool";
import { GroupButton } from "./GroupEditor";
import { PrerequisiteButton } from "./PrerequisiteEditor";
import { ThresholdButton } from "./ThresholdEditor";
import { ExclusiveButton } from "./ExclusiveEditor";
import { PairButton } from "./PairEditor";
import { faceFor } from "../dicePair";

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
  const d = p.def;
  const table = sourceTable(d, id);
  const tables = d.tables.collections ?? [];
  const f = selection(d, id)!;
  const conditionRefs = cardUses(d, { kind: "choice", id });
  const group = manualCall(d, id);
  const pool = table && f.deck ? deckPool(table, f.deck) : undefined;
  const list = pool ? pool.cards.map((c) => c.row) : optionsFor(d, id);
  const [adding, show] = useState(false);
  const [title, rename] = useState("");
  const max = f.maxSelections ?? 1;
  const useCount = d.model.fields.filter(
    (v) => v.type === "choice" && v.table === table?.id,
  ).length;
  function switchTo(value: string, create = false) {
    const affected = optionUses(d, id);
    if (
      affected.length &&
      !window.confirm(
        "切换来源将解除本字段的 " +
          affected.length +
          " 项关联（" +
          affected.join("、") +
          "）。原表和其他字段会保留。继续吗？",
      )
    )
      return;
    change(({ def }) =>
      bindTable(def, id, create ? newTable(def, value).id : value),
    );
    show(false);
    rename("");
  }
  return (
    <div className="settingBlock dataSourceSettings">
      <div className="portRow">
        <label>
          来源数据表
          <select
            value={f.table ?? ""}
            disabled={
              !!conditionRefs.length || !!f.lookup || !!f.deck || !!f.generator
            }
            onChange={(e) => switchTo(e.target.value)}
          >
            <option value="">选择已有表，或新建数据表</option>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button
          aria-pressed={adding}
          disabled={
            tables.length >= 120 ||
            !!conditionRefs.length ||
            !!f.lookup ||
            !!f.generator ||
            !!f.deck
          }
          onClick={() => show(!adding)}
        >
          <Plus />
          新建表
        </button>
      </div>
      {conditionRefs.length > 0 && (
        <small>
          更换来源表或字段类型前，请先解除{conditionRefs.join("、")}
          中的选项条件。
        </small>
      )}
      {adding && !conditionRefs.length && (
        <div className="quickAdd">
          <input
            aria-label="新表名称"
            placeholder="填写数据表名称"
            maxLength={100}
            value={title}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            onClick={() => switchTo(title, true)}
            disabled={
              !title.trim() || tables.some((t) => t.name === title.trim())
            }
          >
            创建并使用
          </button>
        </div>
      )}
      {table && (
        <div className="lookupActions">
          {f.deck ? (
            <>
              <DeckButton p={p} change={change} table={table} field={f} />
              <button
                onClick={() =>
                  change(({ def }) => {
                    delete selection(def, id)!.deck;
                  })
                }
              >
                改为手动选择
              </button>
              <small>
                每次最多 {max} 张 ·{" "}
                {f.deck.scope === "table" ? "同表共用牌堆" : "本字段独立牌堆"} ·{" "}
                {f.deck.empty === "stop" ? "抽空后停止" : "下次抽取时洗回"} ·{" "}
                {f.deck.redraws
                  ? (f.deck.redrawMode === "single"
                      ? "可单张换牌 "
                      : f.deck.redrawMode === "either"
                        ? "单张换牌与整手重抽共 "
                        : "可重抽 ") +
                    f.deck.redraws +
                    " 次"
                  : "不能重抽"}
                {f.deck.includeColumn && " · 已筛选"}
                {f.deck.weightColumn && " · 按权重抽取"}
              </small>
            </>
          ) : (
            <>
              {!f.lookup && (
                <GroupButton
                  key={id}
                  p={p}
                  change={change}
                  table={table}
                  field={f}
                />
              )}
              {!f.lookup && (max > 1 || f.exclusive) && (
                <ExclusiveButton
                  key={id + "-exclusive"}
                  p={p}
                  change={change}
                  field={f}
                />
              )}
              {!f.lookup && (
                <PrerequisiteButton
                  key={id + "-prerequisites"}
                  p={p}
                  change={change}
                  field={f}
                />
              )}
              {!f.lookup && (
                <ThresholdButton
                  key={id + "-thresholds"}
                  p={p}
                  change={change}
                  field={f}
                />
              )}
              {!f.lookup && max === 1 && (
                <GeneratorButton
                  key={id + "-random"}
                  p={p}
                  change={change}
                  table={table}
                  field={f}
                />
              )}
              {f.generator && (
                <small>
                  随机填写 · {(f.generator.parents?.length ?? 0) + 1} 层
                  {f.generator.retries
                    ? " · 遇空最多重试 " + f.generator.retries + " 次"
                    : ""}
                  。切换来源表或多选前请先关闭随机填写功能。
                </small>
              )}
              {group && (
                <small>
                  子流程「{group.title}」
                  {f.generator ? "允许手选或随机填写" : "使用手动选择"}
                  。若要改为查表或抽牌，请先从子流程中移除此步骤。
                </small>
              )}
              {!group &&
                !f.generator &&
                !f.groupBy &&
                !f.exclusive &&
                !f.prerequisites &&
                !f.thresholds && (
                  <>
                    <LookupButton
                      p={p}
                      change={change}
                      table={table}
                      field={f}
                    />
                    {!f.lookup && (
                      <DeckButton
                        p={p}
                        change={change}
                        table={table}
                        field={f}
                      />
                    )}
                  </>
                )}
              {f.lookup && (
                <>
                  <button
                    onClick={() =>
                      change(({ def }) => {
                        delete selection(def, id)!.lookup;
                      })
                    }
                  >
                    改为手动选择
                  </button>
                  <small>
                    读取「
                    {d.model.fields.find((v) => v.id === f.lookup?.roll)
                      ?.label ?? "骰点已失效"}
                    」，
                    {f.lookup.mode === "compare"
                      ? "按双骰比较结果"
                      : f.lookup.mode === "order"
                        ? "按记录顺序"
                        : f.lookup.mode === "exact"
                          ? "按整数精确匹配"
                          : "按整数区间匹配"}
                    。切回手动选择后可更换来源表。
                  </small>
                </>
              )}
            </>
          )}
        </div>
      )}
      {!f.lookup && !f.deck && (
        <div className={"formPair " + (max > 1 ? "textProps" : "")}>
          <label>
            选择方式
            <select
              disabled={!!f.generator}
              value={max > 1 ? "many" : "one"}
              onChange={(e) => {
                const many = e.target.value === "many";
                if (
                  !many &&
                  f.exclusive &&
                  !window.confirm(
                    "改为单选将解除本字段的全部互斥组，保留数据表和其他字段。继续吗？",
                  )
                )
                  return;
                change(({ def }) => {
                  const field = selection(def, id)!;
                  if (many) field.maxSelections = 2;
                  else {
                    delete field.maxSelections;
                    delete field.minSelections;
                    delete field.exclusive;
                    if (field.groupBy) {
                      delete field.groupBy.min;
                      delete field.groupBy.max;
                      delete field.groupBy.limits;
                    }
                  }
                });
              }}
            >
              <option value="one">单选</option>
              <option value="many">多选</option>
            </select>
          </label>
          {max > 1 && (
            <label>
              最少选择
              <input
                type="number"
                min={0}
                max={max}
                value={minimumPicks(f)}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) =>
                  change(({ def }) => {
                    const field = selection(def, id)!;
                    const min = numeric(e.target.value, max);
                    field.required = min > 0;
                    if (!min && field.groupBy) {
                      delete field.groupBy.min;
                      for (const item of field.groupBy.limits ?? [])
                        item.min = 0;
                    }
                    if (min > 1) field.minSelections = min;
                    else delete field.minSelections;
                  })
                }
              />
            </label>
          )}
          {max > 1 && (
            <label>
              最多可选
              <input
                type="number"
                min={2}
                max={120}
                value={max}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) =>
                  change(({ def }) => {
                    const field = selection(def, id)!;
                    field.maxSelections = Math.max(
                      2,
                      numeric(e.target.value, 120),
                    );
                    if (
                      field.groupBy?.max &&
                      field.groupBy.max > field.maxSelections
                    )
                      delete field.groupBy.max;
                    if (field.minSelections)
                      field.minSelections = Math.min(
                        field.maxSelections,
                        field.minSelections,
                      );
                  })
                }
              />
            </label>
          )}
        </div>
      )}
      <b>
        {f.deck ? "牌堆记录" : f.lookup ? "查表记录" : "可选项"} ·{" "}
        {pool?.issue ? "需检查数据" : list.length}
      </b>
      {pool?.issue && <small>{pool.issue.message}</small>}
      <div className="optionList">
        {list.slice(0, 12).map((c) => (
          <span key={c.id}>{c.name}</span>
        ))}
        {list.length > 12 && <small>另有 {list.length - 12} 条</small>}
      </div>
      <QuickAdd
        label="选项"
        disabled={!canAdd(d, table)}
        add={(name) =>
          change(({ def }) => {
            quickOption(def, id, name);
          })
        }
      />
      <small>
        {table
          ? "在“规则数据”维护「" +
            table.name +
            "」。" +
            (f.deck?.includeColumn || f.deck?.weightColumn
              ? "新增记录后，请在表内填写抽牌所需的列。"
              : useCount > 1
                ? "此表由 " + useCount + " 个字段共用，新增记录会同步生效。"
                : "")
          : "直接添加首个选项会创建同名数据表。"}
      </small>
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
export function RollSettings({
  p,
  change,
  id,
  pageId,
}: Props & { pageId?: string }) {
  const { rules } = p.def;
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
            readOnly={!!rule.pair}
            title={rule.pair ? "使用「编辑标签双骰」更改面数" : undefined}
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
      {!rule.pair && <DiceHint expression={rule.expression} />}
      <PairButton p={p} rule={rule} change={change} pageId={pageId} />
      <div className="formPair">
        <label>
          {rule.pair ? "双骰总和加到数值项" : "结果加到数值项"}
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
            {numericRows(p.def).map((s) => (
              <option key={s.id} value={s.id} disabled={!!faceFor(rule, s.id)}>
                {numericLabel(p.def, s.id)}
                {faceFor(rule, s.id) ? "（已绑定单骰）" : ""}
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
            <option value="highest">
              {rule.pair ? "保留最高总和" : "保留最高结果"}
            </option>
          </select>
        </label>
      </div>
      <small>0 次表示首掷后锁定。每项最多重掷 20 次，正式保存后锁定。</small>
      {poolRules(rules)
        .filter((pool) => budgetLinks(pool).some((link) => link.target === id))
        .map((pool) => (
          <small key={pool.id}>
            用于「{pool.label}」预算 · 固定 {pool.budget} ＋ 采用结果 ×{" "}
            {budgetLinks(pool).find((link) => link.target === id)!.multiplier}
            {pool.extraBudgetRolls && " ＋ 其他骰点来源"}
            {pool.budgetRecords && " ＋ 最终值来源"}
          </small>
        ))}
      {poolRules(rules)
        .filter(
          (pool) =>
            pool.budgetRecords &&
            !budgetLinks(pool).some((l) => l.target === id) &&
            fundingRolls(rules, pool).some((r) => r.target === id),
        )
        .map((pool) => (
          <small key={pool.id}>
            影响「{pool.label}」的最终值预算，采用的骰点变化时会重算。
          </small>
        ))}
    </div>
  );
}

function PoolPreview({
  pool,
  p,
  payments = [],
  choices = { inputs: {} },
}: {
  pool: Pool;
  p: Project;
  payments?: PaymentSource[];
  choices?: Picks;
}) {
  const [spent, set] = useState<Record<string, number>>({});
  const left = pool.budget - totalCost(pool, spent);
  const bounds = poolBounds(p.def, pool, choices);
  const sources = payments.map((c) => ({
    ...c,
    remaining: c.remaining - shareFor(spent, pool, c),
  }));
  const items = numericRows(p.def).filter((s) => eligible(p.def, pool, s.id));
  const receives = !!incoming(p.def.rules, pool.id).length;
  const advice = hasLiveRules(pool)
    ? allocationAdvice(pool, items, bounds, spent, left, sources, receives)
    : "";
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
        {sources.length
          ? "试分配假定其他池尚未消费。调整参数后清空，完整流程请用试跑。"
          : "只试算本池，调整预算、价格、数值项范围或离开页面后清空，不写入角色。"}
      </small>
      <JointSummary sources={sources} />
      {advice && (
        <small className="priceShort" role="status">
          {advice}
        </small>
      )}
      {pool.pricing && !receives && !hasLiveRules(pool) && (
        <SpendHint
          pool={pool}
          left={left}
          caps={items.map((s) =>
            Math.min(bounds(s.id).max ?? pool.budget, pool.budget),
          )}
          ranks={items.map((s) => spent[s.id] ?? 0)}
        />
      )}
      {items.map((s) => {
        const n = spent[s.id] ?? 0;
        const range = bounds(s.id);
        const cap = Math.min(range.max ?? pool.budget, pool.budget);
        const issue = rankIssue(pool, n, range);
        const maximum =
          range.min > (range.max ?? 10000)
            ? 0
            : buyingLimit(pool, left, n, cap, sources);
        return (
          <div key={s.id} className="previewItem">
            <div>
              <b>{numericLabel(p.def, s.id)}</b>
              <small className="limitHint">
                {hasLimits(pool)
                  ? boundsText(p.def, pool, range)
                  : limitText(pool, s.id, n, maximum)}
              </small>
              {issue && <small className="priceShort">{issue}</small>}
              <small>
                基础 {s.base} ＋ {pool.pricing ? "等级" : "投入"} {n} ＝{" "}
                {s.base + n}
              </small>
              <RankPrice pool={pool} rank={n} cap={cap} left={left} />
              <JointPrice pool={pool} rank={n} cap={cap} sources={sources} />
            </div>
            <PointsInput
              value={n}
              priced={!!pool.pricing}
              max={maximum}
              name={numericLabel(p.def, s.id)}
              apply={(v) => set((prev) => ({ ...prev, [s.id]: v }))}
            />
          </div>
        );
      })}
    </div>
  );
}

export function PoolSettings({ p, change, id }: Props) {
  const { rules } = p.def;
  const tables =
    p.def.tables.collections?.filter(
      (t) => t.kind === "numbers" && !t.noAllocation,
    ) ?? [];
  const [tableId, selectTable] = useState("");
  const [preview, show] = useState(false);
  const [sample, simulate] = useState(0);
  const pool = poolRules(rules).find((p) => p.id === id);
  if (!pool) return <small role="alert">找不到绑定的点数池。</small>;
  const link = pool.budgetRoll;
  const live = hasLiveRules(pool);
  const complex = !!(pool.extraBudgetRolls || pool.jointCosts || live);
  const receives = !!incoming(rules, id).length;
  const range = budgetRange(rules, pool);
  const low =
    link && !range.error ? (range.min - pool.budget) / link.multiplier : 0;
  const high =
    link && !range.error ? (range.max - pool.budget) / link.multiplier : 0;
  const budgets = possibleBudgets(rules, pool);
  const index = Math.min(sample, Math.max(0, budgets.length - 1));
  const simulated = link ? { ...pool, budget: budgets[index] ?? 0 } : pool;
  const result = link ? (simulated.budget - pool.budget) / link.multiplier : 0;
  const issue = link || complex || receives ? poolProblem(p.def, pool) : "";
  const table =
    tables.find((t) => t.id === (pool.table ?? tableId)) ?? tables[0];
  const skills = numericRows(p.def, pool.table, "allocation");
  const enabled = skills.filter((s) => eligible(p.def, pool, s.id));
  const limited =
    pool.targets?.filter((v) => v.max !== undefined || v.min !== undefined)
      .length ?? 0;
  const resetTargets = (clear: boolean) => {
    const removals: string[] = [];
    if (limited)
      removals.push(
        limited +
          (pool.targets?.some((t) => t.min !== undefined)
            ? " 项投入上下限"
            : " 项投入上限"),
      );
    if (clear && pool.limits) removals.push("本池所有分配范围");
    if (
      removals.length &&
      !window.confirm(
        (clear ? "取消所有勾选" : "恢复单项不限") +
          "会同时移除 " +
          removals.join("和") +
          "。继续吗？",
      )
    )
      return;
    update((v) => {
      if (clear) {
        v.targets = [];
        delete v.limits;
      } else delete v.targets;
    });
  };
  const defaults = poolBounds(
    p.def,
    {
      ...pool,
      limits: pool.limits?.filter((l) => !l.when),
    },
    { inputs: {} },
  );
  const caps = enabled.map((s) =>
    Math.min(range.max, defaults(s.id).max ?? range.max),
  );
  const capacity =
    !live && !link && pool.spendAll
      ? spendable(pool, caps, pool.budget)
      : pool.budget;
  function update(edit: (pool: PoolRule) => void) {
    change(({ def }) => {
      const r = def.rules;
      const pool =
        r.pool.id === id ? r.pool : r.extraPools!.find((p) => p.id === id)!;
      edit(pool);
      if (pool.targets) requireSpec(def, "0.2.3");
      if (pool.pricing) requireSpec(def, "0.2.5");
      if (pool.budgetRoll) requireSpec(def, "0.2.7");
      if (pool.extraBudgetRolls || pool.jointCosts) requireSpec(def, "0.2.10");
      if (usesUnits(pool)) requireSpec(def, "0.2.19");
      if (pool.activeWhen) requireSpec(def, "0.2.22");
      else if (hasLiveRules(pool)) requireSpec(def, "0.2.21");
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
          {link || pool.budgetRecords ? "固定点数" : "可分配点数"}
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
      <PoolSwitch d={p.def} pool={pool} update={update} />
      <BudgetSettings
        d={p.def}
        pool={pool}
        update={(edit) => {
          simulate(0);
          update(edit);
        }}
      />
      <JointSettings
        key={id}
        d={p.def}
        pool={pool}
        update={update}
        change={change}
      />
      {issue && <small role="alert">{issue}</small>}
      {!!tables.length && (
        <label>
          分配来源
          <select
            value={pool.table ?? ""}
            onChange={(e) => {
              const table = e.target.value;
              if (
                (pool.targets || pool.limits) &&
                !window.confirm(
                  "切换数值表会重置本池的勾选、上下限和条件范围。继续吗？",
                )
              )
                return;
              update((v) => {
                if (table) v.table = table;
                else delete v.table;
                delete v.targets;
                delete v.limits;
              });
            }}
          >
            <option value="">所有允许分配的数值表</option>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <PoolPricing
        pool={{
          ...pool,
          budget: range.max,
          spendAll: pool.spendAll && !receives && !live,
        }}
        budgets={budgets}
        caps={caps}
        apply={(pricing) =>
          update((v) => {
            if (pricing) v.pricing = pricing;
            else delete v.pricing;
          })
        }
      />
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
          disabled={!enabled.length || !!range.error}
          onClick={() => show(!preview)}
        >
          <SlidersHorizontal />
          {preview ? "收起试分配" : "试分配"}
        </button>
      </div>
      {preview && !complex && enabled.length > 0 && link && !range.error && (
        <label>
          模拟预算骰点 · {result}（{low} – {high}）
          <input
            type="range"
            min={0}
            max={budgets.length - 1}
            disabled={budgets.length < 2}
            value={index}
            aria-valuetext={result + " 点，预算 " + simulated.budget + " 点"}
            step={1}
            onChange={(e) => simulate(Number(e.target.value))}
          />
        </label>
      )}
      {preview && complex && enabled.length > 0 && !range.error && (
        <FundingPreview d={p.def} pool={pool}>
          {(test, payments, choices) => (
            <PoolPreview
              key={JSON.stringify([
                test,
                payments,
                choices,
                skills.map((s) => s.id),
              ])}
              choices={choices}
              pool={test}
              p={p}
              payments={payments}
            />
          )}
        </FundingPreview>
      )}
      {preview && !complex && enabled.length > 0 && !range.error && (
        <PoolPreview
          key={JSON.stringify([
            id,
            simulated.budget,
            link,
            pool.pricing,
            pool.targets,
            skills.map((s) => s.id),
          ])}
          pool={simulated}
          p={p}
        />
      )}
      <PoolLimits d={p.def} pool={pool} update={update} />
      <div className="row">
        <b>
          可分配数值项 · {enabled.length} / {skills.length}
        </b>
        <span className="space" />
        <button disabled={!pool.targets} onClick={() => resetTargets(false)}>
          {pool.limits ? "全选并重置单项限制" : "全部不限"}
        </button>
        <button disabled={!enabled.length} onClick={() => resetTargets(true)}>
          清空选择
        </button>
      </div>
      {!skills.length ? (
        <small>
          还没有数值项。在下方直接添加，或前往“规则数据”编辑基础值和说明。
        </small>
      ) : (
        <>
          <small>
            {pool.targets
              ? "只允许勾选的数值项。在规则数据表新增记录后，请回这里勾选。"
              : "默认包含以后新增的数值项。"}
            {pool.pricing
              ? "上下限按本池买入的等级填写。"
              : "上下限按本池投入的点数填写。"}
            基础值、其他池投入与额外加值另计。留空沿用整表或全池范围，上限填 0
            禁止投入。
            {limited > 0 && (
              <span className="traceHint">
                已设置 {limited} 项
                {pool.targets?.some((t) => t.min !== undefined)
                  ? "上下限"
                  : "上限"}
                。
                {pool.pricing
                  ? "只限制购买等级，花费按档位计算。"
                  : "允许投入的点数还受预算限制。"}
              </span>
            )}
          </small>
          <details className="pointLimitsHelp">
            <summary>怎样限制最终值，或按选项设置上下限？</summary>
            <small>
              分配时生效的限制可用「添加分配范围」设置前置选项。基础值为
              10、本池上限为 3 时，单靠本池可加到 13。在「计算与条件 →
              添加成卡校验」，可以要求最终值落在指定范围内。
            </small>
            <small>
              在「何时校验」选择前面的选项，在「必须满足」选择「数值项的最终值」。下限和上限各建一条。它们在校验和保存时生效，不会改变分配时的「最大」按钮。
            </small>
          </details>
          <div className="skillTargets">
            {skills.map((s) => {
              const checked = eligible(p.def, pool, s.id);
              const item = pool.targets?.find((t) => t.skill === s.id);
              return (
                <div key={s.id}>
                  <label className="studioCheck">
                    <input
                      type="checkbox"
                      aria-label={"允许分配给" + s.name}
                      checked={checked}
                      onChange={(e) => {
                        if (
                          !e.target.checked &&
                          (item?.max !== undefined ||
                            item?.min !== undefined ||
                            pool.limits?.some((l) => l.record === s.id)) &&
                          !window.confirm(
                            "取消勾选会移除「" +
                              s.name +
                              "」的" +
                              (item?.max !== undefined &&
                              item.min === undefined &&
                              !pool.limits?.some((l) => l.record === s.id)
                                ? "投入上限 " + item.max
                                : "投入上下限和对应的单项条件范围") +
                              "。继续吗？",
                          )
                        )
                          return;
                        update((v) => {
                          v.targets ??= skills.map((skill) => ({
                            skill: skill.id,
                          }));
                          if (e.target.checked) v.targets.push({ skill: s.id });
                          else {
                            v.targets = v.targets.filter(
                              (t) => t.skill !== s.id,
                            );
                            if (v.limits) {
                              v.limits = v.limits.filter(
                                (l) => l.record !== s.id,
                              );
                              if (!v.limits.length) delete v.limits;
                            }
                          }
                        });
                      }}
                    />
                    <span>{numericLabel(p.def, s.id)}</span>
                  </label>
                  <div className="rankFields">
                    {(["min", "max"] as const).map((edge) => (
                      <RankInput
                        key={edge}
                        label={s.name + "投入"}
                        edge={edge}
                        disabled={!checked}
                        placeholder={pool.limits ? "沿用" : "不限"}
                        value={item?.[edge]}
                        save={(n) =>
                          update((v) => {
                            v.targets ??= skills.map((skill) => ({
                              skill: skill.id,
                            }));
                            const t = v.targets.find((t) => t.skill === s.id)!;
                            if (n === undefined) delete t[edge];
                            else t[edge] = n;
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {!pool.table && tables.length > 1 && (
        <label>
          新增记录写入
          <select
            value={table.id}
            onChange={(e) => selectTable(e.target.value)}
          >
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <QuickAdd
        label="数值项"
        disabled={numericRows(p.def).length >= 500 || !canAdd(p.def, table)}
        add={(name) =>
          change(({ def }) => {
            const dest =
              def.tables.collections!.find((t) => t.id === table?.id) ??
              newTable(def, "数值", "numbers");
            const row = addRecord(dest, name);
            const r = def.rules;
            const pool =
              r.pool.id === id
                ? r.pool
                : r.extraPools!.find((p) => p.id === id)!;
            pool.targets?.push({ skill: row.id });
          })
        }
      />
      {!link &&
        !live &&
        !receives &&
        (!pool.budget ? (
          <small>当前为 0 点。填写可分配点数后，玩家就能加点。</small>
        ) : (
          pool.spendAll &&
          capacity < pool.budget && (
            <small role="alert">
              要求用完 {pool.budget} 点，当前最多能分配 {capacity}{" "}
              点。请调整预算、上限
              {pool.pricing ? "或购点价格" : "，或添加数值项"}。
            </small>
          )
        ))}
    </div>
  );
}
