import { useMemo, useRef, useState, useEffect } from "react";
import { ArrowLeft, ArrowRight, ListChecks, TriangleAlert } from "lucide-react";
import type { Row, Table } from "../data";
import type { Change, Project } from "./project";
import type { Cell } from "./tableCells";
import {
  applyBatch,
  asPairs,
  current,
  methods,
  optional,
  previewBatch,
  rowMatches,
  targets,
  type Instruction,
  type Method,
  type Revision,
  type Target,
} from "./batchPlan";
import { reviewBatch } from "./batchReview";
import "./batchEdit.css";

const titles: Record<Method, string> = {
  replace: "查找替换",
  set: "统一填写",
  offset: "统一增减",
  paste: "粘贴两列",
  clear: "清空选中项",
};
const initial = (method: Method): Instruction => ({
  method,
  find: "",
  value: "",
  match: "name",
  allowBlank: false,
  referenceIds: false,
});

function EditControls({
  target,
  input,
  update,
  scope,
  related,
}: {
  target: Target;
  input: Instruction;
  update: (patch: Partial<Instruction>) => void;
  scope: Row[];
  related?: Table;
}) {
  const { method, value, find } = input;
  const onValue = (value: string) => update({ value });
  if (method === "replace")
    return (
      <>
        <div className="revisionGrid two">
          <label>
            查找文字
            <input
              type="text"
              value={find}
              onChange={(e) => update({ find: e.target.value })}
              placeholder="输入原文"
            />
          </label>
          <label>
            替换为
            <input
              value={value}
              onChange={(e) => onValue(e.target.value)}
              placeholder="留空会删除匹配的文字"
            />
          </label>
        </div>
        <small>区分大小写，按原文替换每条记录中所有匹配的文字。</small>
      </>
    );
  if (method === "offset")
    return (
      <div className="revisionGrid delta">
        <label>
          增减值
          <input
            value={value}
            onChange={(e) => onValue(e.target.value)}
            placeholder="例如 2 或 -1"
          />
        </label>
        <small>
          {target.key === "base"
            ? "修改后需在 0 至 10000 之间。"
            : "修改后需在 ±1000000 以内。未填写的整数会保持留空。"}
        </small>
      </div>
    );
  if (method === "clear")
    return (
      <p className="revisionAlert">
        勾选记录的「{target.label}」将清空。记录和其他列会保留。
      </p>
    );
  if (method === "paste")
    return (
      <>
        <div className="revisionActions">
          <select
            aria-label="第一列匹配方式"
            value={input.match}
            onChange={(e) => {
              const match = e.target.value as Instruction["match"];
              // Re-key an untouched example, never reinterpret a user's edits
              // as the original values when switching the lookup column.
              const generated =
                value && value === asPairs(scope, target, input.match);
              update({
                match,
                ...(generated ? { value: asPairs(scope, target, match) } : {}),
              });
            }}
          >
            <option value="name">按唯一名称匹配</option>
            <option value="id">按记录编号匹配</option>
          </select>
          <button
            disabled={!scope.length || !!value}
            onClick={() =>
              update({
                value: asPairs(scope, target, input.match),
                referenceIds: target.type === "reference",
              })
            }
          >
            带入本列
          </button>
          {!!value && (
            <button
              onClick={() =>
                update({ value: "", allowBlank: false, referenceIds: false })
              }
            >
              清空输入
            </button>
          )}
          {optional(target) && (
            <label>
              <input
                type="checkbox"
                checked={input.allowBlank}
                onChange={(e) => update({ allowBlank: e.target.checked })}
              />
              允许空白清除原值
            </label>
          )}
          {target.type === "reference" && (
            <label>
              <input
                type="checkbox"
                checked={input.referenceIds}
                onChange={(e) => update({ referenceIds: e.target.checked })}
              />
              第二列只按关联编号
            </label>
          )}
        </div>
        <textarea
          aria-label="粘贴修改内容"
          spellCheck={false}
          rows={4}
          value={value}
          onChange={(e) => onValue(e.target.value)}
          placeholder={
            (input.match === "name" ? "原名称" : "记录编号") +
            "　→　" +
            target.label +
            "的新值"
          }
        />
        <small>
          从表格复制两列，用制表符分隔，省略表头。仅修改匹配到的记录。
          {target.type === "reference"
            ? "关联值填有效编号或唯一名称。"
            : target.type === "boolean"
              ? "开关填是或否。"
              : ""}
        </small>
      </>
    );
  return (
    <label>
      统一新值
      {target.type === "boolean" ? (
        <select value={value} onChange={(e) => onValue(e.target.value)}>
          <option value="">选择开关值</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
      ) : target.type === "reference" ? (
        <select value={value} onChange={(e) => onValue(e.target.value)}>
          <option value="">选择关联记录</option>
          {related?.rows
            .filter((r) => !r.archived)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.id}
              </option>
            ))}
        </select>
      ) : target.key === "description" ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />
      ) : (
        <input
          value={value}
          placeholder={target.type === "integer" ? "填写整数" : "输入新的文字"}
          onChange={(e) => onValue(e.target.value)}
        />
      )}
    </label>
  );
}

function show(value: Cell | undefined, links: Map<string, string>) {
  if (value === undefined || value === "") return <i>未填写</i>;
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "string" && links.has(value))
    return links.get(value) + " · " + value;
  return String(value);
}

type Review = ReturnType<typeof reviewBatch>;
function Impact({ review }: { review: Review }) {
  const { records, column, whole, warnings } = review;
  return (
    <>
      {warnings.length > 0 && (
        <div className="revisionAlert" role="alert">
          <b>
            <TriangleAlert /> 工程检查发现 {warnings.length} 条新提示
          </b>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          可返回调整，或先存入草稿。发布前请处理工程检查问题。
        </div>
      )}
      {(records.length || column.length || whole.length) > 0 && (
        <details className="revisionImpact">
          <summary>
            查看相关设置　记录引用 {records.length} · 列引用 {column.length} ·
            整表来源 {whole.length}
          </summary>
          {records.length > 0 && <p>直接引用这些记录　{records.join("、")}</p>}
          {column.length > 0 && <p>使用这一列　{column.join("、")}</p>}
          {whole.length > 0 && <p>使用整张表　{whole.join("、")}</p>}
          <small>
            同一设置在同组中只列一次。实际结果仍取决于条件和玩家选择。
          </small>
        </details>
      )}
    </>
  );
}

type Props = {
  p: Project;
  table: Table;
  change: Change;
  close: () => void;
  done: (id: string) => void;
  filter: string;
};

export function BatchEdit({ p, table, change, close, done, filter }: Props) {
  const options = useMemo(() => targets(table), [table]);
  const [index, select] = useState(0);
  const target = options[index];
  const [input, set] = useState(initial("replace"));
  const [query, search] = useState(filter);
  const [excluded, omit] = useState(new Set<string>());
  const [review, showReview] = useState<Review>();
  const [page, go] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const related =
    target.key === "column"
      ? p.def.tables.collections?.find((t) => t.id === target.column.table)
      : undefined;
  const links = useMemo(
    () => new Map(related?.rows.map((r) => [r.id, r.name])),
    [related],
  );
  const active = useMemo(() => table.rows.filter((r) => !r.archived), [table]);
  const scope = useMemo(
    () => active.filter((r) => rowMatches(p.def, table, r, query)),
    [p, active, table, query],
  );
  const { entries, problem, hint } = useMemo(
    () => previewBatch(p.def, table, scope, target, input),
    [p.def, table, scope, target, input],
  );
  const selected = (r: Row) => !excluded.has(r.id);
  const invalid = entries.filter((e) => e.problem && selected(e.row));
  const changes = entries.filter(
    (e) => !e.problem && e.before !== e.after && selected(e.row),
  );
  const ready = changes.length > 0 && !problem && !invalid.length;
  const shown: Revision[] = review
    ? changes
    : hint
      ? scope.map((row) => ({ row, before: current(row, target) }))
      : entries;
  const checked = shown.filter((e) => selected(e.row)).length;
  const n = 40,
    last = Math.max(0, Math.ceil(shown.length / n) - 1),
    currentPage = Math.min(page, last);
  const start = currentPage * n;
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [review, currentPage]);
  useEffect(() => {
    if (review) head.current?.focus({ preventScroll: true });
  }, [review]);
  function toggle(rows: Row[], include: boolean) {
    const next = new Set(excluded);
    for (const row of rows)
      if (include) next.delete(row.id);
      else next.add(row.id);
    omit(next);
  }
  function update(patch: Partial<Instruction>) {
    set({ ...input, ...patch });
    go(0);
  }
  function save() {
    if (!ready || !review) return;
    change((next) =>
      applyBatch(
        next.def.tables.collections!.find((t) => t.id === table.id)!,
        target,
        changes,
      ),
    );
    done(changes[0].row.id);
  }
  return (
    <>
      <div
        ref={body}
        className="revisionBody"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            close();
          }
        }}
      >
        {review ? (
          <>
            <h3 tabIndex={-1} ref={head}>
              核对 {changes.length} 条修改 · {target.label}
            </h3>
            <small>仅写入下列变化。保留编号和顺序，保存后可一次撤销。</small>
            <Impact review={review} />
          </>
        ) : (
          <>
            <div className="revisionGrid">
              <label>
                修改列
                <select
                  value={index}
                  onChange={(e) => {
                    const i = Number(e.target.value);
                    select(i);
                    update(initial(methods(options[i])[0]));
                  }}
                >
                  {options.map((o, i) => (
                    <option key={i} value={i}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                修改方式
                <select
                  value={input.method}
                  onChange={(e) => update(initial(e.target.value as Method))}
                >
                  {methods(target).map((m) => (
                    <option key={m} value={m}>
                      {titles[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                筛选记录
                <input
                  type="search"
                  placeholder="名称、编号或内容"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    go(0);
                  }}
                />
              </label>
            </div>
            <EditControls
              input={input}
              target={target}
              scope={scope}
              related={related}
              update={update}
            />
            <div className="revisionScope">
              <b>
                预览　{scope.length} / {active.length} 条
              </b>
              {shown.length > n && <small>全选包含当前结果的所有页</small>}
              {active.length < table.rows.length && (
                <small>
                  另有 {table.rows.length - active.length} 条归档，不参与修改
                </small>
              )}
            </div>
            {problem ? (
              <p role="alert" className="revisionAlert">
                {problem}
              </p>
            ) : !scope.length ? (
              <p className="revisionAlert">没有符合筛选的可用记录。</p>
            ) : hint ? (
              <small>{hint}</small>
            ) : invalid.length > 0 ? (
              <button
                className="revisionLocate"
                onClick={() => {
                  const pos = shown.indexOf(invalid[0]);
                  go(Math.floor(pos / n));
                  requestAnimationFrame(() =>
                    body.current
                      ?.querySelectorAll<HTMLElement>(
                        ".revisionRow:not(.revisionHead)",
                      )
                      [pos % n]?.scrollIntoView({ block: "center" }),
                  );
                }}
              >
                查看首个问题 · {invalid[0].problem}
              </button>
            ) : null}
          </>
        )}
        {!!shown.length && (
          <>
            <div className="revisionList" role="group" aria-label="修改对照">
              <div className="revisionRow revisionHead">
                <span>
                  {!review && (
                    <input
                      type="checkbox"
                      aria-label="全选当前范围"
                      title="勾选或取消当前筛选下的所有页"
                      checked={!!checked && checked === shown.length}
                      ref={(el) => {
                        if (el)
                          el.indeterminate =
                            checked > 0 && checked < shown.length;
                      }}
                      onChange={(e) =>
                        toggle(
                          shown.map((e) => e.row),
                          e.target.checked,
                        )
                      }
                    />
                  )}
                  记录{!review && " · 已选 " + checked + " / " + shown.length}
                </span>
                <span>原值</span>
                <span>修改后</span>
              </div>
              {shown
                .slice(start, start + n)
                .map(({ row, before, after, line, problem }) => (
                  <div
                    key={row.id}
                    className="revisionRow"
                    data-included={selected(row)}
                  >
                    <label>
                      {!review && (
                        <input
                          type="checkbox"
                          aria-label={"选择 " + row.name + " · " + row.id}
                          checked={selected(row)}
                          onChange={(e) => toggle([row], e.target.checked)}
                        />
                      )}
                      <span>
                        {row.name || "未命名记录"}
                        <small>
                          {line ? "第 " + line + " 行 · " : ""}
                          {row.id}
                        </small>
                      </span>
                    </label>
                    <div className="revisionValue">{show(before, links)}</div>
                    <div
                      className="revisionValue next"
                      data-changed={!!problem || before !== after}
                    >
                      {problem ? (
                        <strong>{problem}</strong>
                      ) : hint ? (
                        <i>待填写</i>
                      ) : before === after ? (
                        <i>无变化</i>
                      ) : after === undefined || after === "" ? (
                        <strong>将清空</strong>
                      ) : (
                        show(after, links)
                      )}
                    </div>
                  </div>
                ))}
            </div>
            {last > 0 && (
              <div className="revisionPages">
                <button
                  disabled={!currentPage}
                  onClick={() => go(currentPage - 1)}
                >
                  上一组
                </button>
                <span>
                  第 {start + 1}–{Math.min(start + n, shown.length)} 条 / 共{" "}
                  {shown.length} 条
                </span>
                <button
                  disabled={currentPage === last}
                  onClick={() => go(currentPage + 1)}
                >
                  下一组
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <footer className="revisionFooter">
        <small role="status">
          {review
            ? "整批写入当前工程"
            : problem
              ? "请检查粘贴内容"
              : invalid.length
                ? invalid.length + " 条有问题，暂不能提交"
                : "将修改 " + changes.length + " 条"}
        </small>
        {review ? (
          <>
            <button
              onClick={() => {
                go(0);
                showReview(undefined);
              }}
            >
              <ArrowLeft />
              返回调整
            </button>
            <button className="primary" disabled={!ready} onClick={save}>
              <ListChecks />
              {review.warnings.length ? "保存到草稿" : "确认修改"}
            </button>
          </>
        ) : (
          <>
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={!ready}
              onClick={() => {
                showReview(reviewBatch(p, table, target, changes));
                go(0);
              }}
            >
              核对修改
              <ArrowRight />
            </button>
          </>
        )}
      </footer>
    </>
  );
}
