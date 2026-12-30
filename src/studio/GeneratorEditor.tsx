import { useState, useRef, useEffect } from "react";
import { Shuffle, X, ArrowDown, Plus } from "lucide-react";
import {
  maxGenerationDepth,
  maxGenerationRetries,
  type GeneratorRule,
} from "../contracts";
import { selection, type Selection, type Table } from "../data";
import { deckPool, type DeckColumns } from "../deckPool";
import { generationIssue } from "../generation";
import { requireSpec, type Change, type Project } from "./project";
import "./generatorEditor.css";

type Props = { p: Project; field: Selection; table: Table; change: Change };
export function GeneratorButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="batchAdd" onClick={() => setOpen(true)}>
        <Shuffle />
        {props.field.generator ? "编辑随机填写" : "随机填写"}
      </button>
      {open && <Editor {...props} close={() => setOpen(false)} />}
    </>
  );
}
function Editor({
  p,
  field,
  table,
  change,
  close,
}: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [config, setConfig] = useState<GeneratorRule>(() =>
    structuredClone(field.generator ?? {}),
  );
  const [via, pick] = useState("");
  const [attempts, setAttempts] = useState(
    String(field.generator?.retries ?? 0),
  );
  const all = p.def.tables.collections ?? [];
  const parents = config.parents ?? [];
  const path = [
    table,
    ...parents.map((parent) => all.find((t) => t.id === parent.table)),
  ];
  const top = path.at(-1);
  const refs =
    top?.columns.filter(
      (c) =>
        c.type === "reference" &&
        all.some((t) => t.id === c.table) &&
        !path.some((t) => t?.id === c.table),
    ) ?? [];
  const selected = refs.find((c) => c.id === via) ?? refs[0];
  const maxed = path.length >= maxGenerationDepth;
  function add() {
    if (!selected?.table || maxed) return;
    setConfig({
      ...config,
      parents: [...parents, { table: selected.table, via: selected.id }],
    });
    pick("");
  }
  function remove() {
    const next = { ...config };
    if (parents.length > 1) next.parents = parents.slice(0, -1);
    else {
      delete next.parents;
      setAttempts("0");
    }
    setConfig(next);
    pick("");
  }
  function filter(i: number, key: keyof DeckColumns, value: string) {
    const copy = structuredClone(config);
    const layer = i ? copy.parents![i - 1] : copy;
    if (value) layer[key] = value;
    else delete layer[key];
    setConfig(copy);
  }
  const rule = { ...config };
  const retries = Number(attempts);
  if (parents.length && retries) rule.retries = retries;
  else delete rule.retries;
  const error =
    parents.length &&
    (!Number.isInteger(retries) ||
      attempts === "" ||
      retries < 0 ||
      retries > maxGenerationRetries)
      ? "空分支重试应为 0 至 " + maxGenerationRetries + " 次"
      : generationIssue(p.def, { ...field, generator: rule })?.message;
  const pools = path.map((t, i) => t && deckPool(t, i ? parents[i - 1] : rule));
  // Propagate actual reachable leaf IDs upwards to count even a branch
  // whose immediate children exist but have no reachable results.
  const dead: number[] = [];
  let alive = new Set<string>();
  for (let i = 0; i < path.length; i++) {
    const cards = pools[i]?.cards ?? [];
    const valid = i ? cards.filter((c) => alive.has(c.row.id)) : cards;
    dead[i] = cards.length - valid.length;
    const column = parents[i]?.via;
    if (column)
      alive = new Set(valid.map((c) => String(c.row.values?.[column] ?? "")));
  }
  function save(remove = false) {
    if (!remove && error) return;
    change(({ def }) => {
      const f = selection(def, field.id)!;
      if (remove) delete f.generator;
      else {
        f.generator = rule;
        requireSpec(def, "0.2.29");
      }
    });
    close();
  }
  return (
    <dialog
      ref={ref}
      className="rollBatch rollSet generatorEditor"
      onClose={close}
      aria-labelledby="randomTitle"
    >
      <header className="row">
        <Shuffle />
        <h2 id="randomTitle">随机填写</h2>
        <span className="space" />
        <button aria-label="关闭随机填写" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="rollSetHeading">
          <b>{field.label}</b>
          <small>单选 · 仍可手选</small>
        </div>
        <p>
          从上往下抽取，只将最后一项填入「{field.label}
          」。最后一层还要满足角色当前的分类、前置条件和数值门槛。
        </p>
        {!maxed &&
          top &&
          (selected ? (
            <div className="addAncestor">
              <label>
                沿「{top.name}」的关联列向上查找
                <select
                  value={selected.id}
                  onChange={(e) => pick(e.target.value)}
                >
                  {refs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} → {all.find((t) => t.id === c.table)?.name}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={add}>
                <Plus />
                添加上级表
              </button>
            </div>
          ) : (
            <small className="generatorHelp">
              可在「规则数据 → {top.name}」添加关联列，指向另一张表，最多串联{" "}
              {maxGenerationDepth} 张。
            </small>
          ))}
        <div className="generatorLayers">
          {path
            .map((t, i) => {
              const prev = i > 0 ? path[i - 1] : undefined;
              const layer = i ? parents[i - 1] : rule;
              const pool = pools[i];
              const filters = (
                [
                  ["includeColumn", "开关筛选", "不过滤", "boolean"],
                  ["weightColumn", "整数权重", "等概率", "integer"],
                ] as const
              ).map(([key, title, empty, type]) => {
                const columns = t?.columns.filter((c) => c.type === type) ?? [];
                return (
                  <label key={key}>
                    {title}
                    <select
                      aria-label={(t?.name ?? "未知表") + title}
                      value={layer[key] ?? ""}
                      onChange={(e) => filter(i, key, e.target.value)}
                    >
                      <option value="">{empty}</option>
                      {layer[key] &&
                        !columns.some((c) => c.id === layer[key]) && (
                          <option value={layer[key]}>原列已失效</option>
                        )}
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              });
              return (
                <div key={i}>
                  <div className="generatorLayer">
                    <div className="row">
                      <b>
                        <span>{path.length - i}</span>
                        {t?.name ?? "数据表已移除"}
                      </b>
                      {pool && !pool.issue && (
                        <small>
                          {pool.cards.length} 项 · 总权重 {pool.total}
                        </small>
                      )}
                      {i > 0 && i === path.length - 1 && (
                        <button onClick={remove}>移除上级表</button>
                      )}
                    </div>
                    <div className="formPair">{filters}</div>
                    {dead[i] > 0 && (
                      <small className="randomCaution">
                        有 {dead[i]}{" "}
                        个分支无法到达结果。可检查关联值、筛选或权重。
                      </small>
                    )}
                    {pool && !pool.issue && !pool.cards.length && (
                      <small className="randomCaution">
                        此层没有候选，玩家仍可手选。
                      </small>
                    )}
                  </div>
                  {prev && (
                    <small className="viaColumn">
                      <ArrowDown size={14} />
                      按「
                      {prev.columns.find((c) => c.id === parents[i - 1].via)
                        ?.label ?? "关联列已移除"}
                      」找下级记录
                    </small>
                  )}
                </div>
              );
            })
            .reverse()}
        </div>
        {!!parents.length && (
          <label>
            空分支重试次数
            <input
              type="number"
              min={0}
              max={maxGenerationRetries}
              value={attempts}
              onChange={(e) => setAttempts(e.target.value)}
            />
            <small>
              遇到空表时退回最近有其他候选的一层。整次填写最多再试{" "}
              {maxGenerationRetries} 次，填 0 则遇空即停。
            </small>
          </label>
        )}
        <small>
          按未归档记录预览。开关未勾选、权重为 0 的记录不参与抽取。权重上限为
          1,000,000。只有一项时直接采用。
        </small>
      </div>
      <footer>
        {error && <div role="alert">{error}</div>}
        <div className="row batchActions">
          {field.generator && (
            <button onClick={() => save(true)}>关闭随机填写功能</button>
          )}
          <span className="space" />
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!error} onClick={() => save()}>
            应用随机填写
          </button>
        </div>
      </footer>
    </dialog>
  );
}
