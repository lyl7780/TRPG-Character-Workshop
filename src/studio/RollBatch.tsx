import { numericLabel, type Table } from "../data";
import { useState, useRef, useEffect, useMemo } from "react";
import { Dices, X, ArrowUpRight } from "lucide-react";
import { fieldRoom, type Page } from "../contracts";
import { createRollSet } from "./components";
import { rollChoices, rollRange } from "./rollSet";
import {
  type Change,
  type Destination,
  type Project,
  title,
  insertFormPage,
} from "./project";
import "./rollSet.css";

type Props = { p: Project; change: Change } & (
  | { page: Page; reveal: (index: number) => void }
  | { table: Table; pageId: string; go: (to: Destination) => void }
);

export function RollBatch(props: Props) {
  const [opened, open] = useState(false);
  const direct = "table" in props;
  const heading = direct ? "数值表掷骰" : "批量添加掷骰";
  return (
    <>
      <button className="batchAdd" onClick={() => open(true)}>
        <Dices />
        {heading}
      </button>
      {opened && (
        <RollEditor {...props} heading={heading} close={() => open(false)} />
      )}
    </>
  );
}

function RollEditor(props: Props & { heading: string; close: () => void }) {
  const { p, change, heading, close } = props;
  const d = p.def;
  const direct = "table" in props;
  const dialog = useRef<HTMLDialogElement>(null);
  const tables =
    d.tables.collections?.filter((t) => t.kind === "numbers") ?? [];
  const [tableId, chooseTable] = useState(direct ? props.table.id : "");
  const table = tables.find((t) => t.id === tableId);
  const { available, bound, size } = useMemo(
    () => rollChoices(d, tableId),
    [d, tableId],
  );
  const [query, search] = useState("");
  const [source, select] = useState<"numbers" | "field">(
    direct || available.length ? "numbers" : "field",
  );
  const [picked, pick] = useState(
    () => new Set(direct ? available.map((s) => s.id) : []),
  );
  const [names, write] = useState("");
  const [formula, edit] = useState("3d6");
  const [overrides, override] = useState<Record<string, string>>({});
  const [custom, customize] = useState(false);
  const [rerolls, allow] = useState(1);
  const [highest, keep] = useState(false);
  const initialPage = direct
    ? (d.pages.find((pg) => pg.id === props.pageId) ?? d.pages[0])
    : props.page;
  const [pageId, place] = useState(initialPage?.id ?? "");
  const [pageName, rename] = useState(
    (table?.name || "数值").slice(0, 116) + "掷骰",
  );
  const page = d.pages.find((pg) => pg.id === pageId);
  const positions = d.flows.nodes.filter(
    (n) => n.type === "page" || n.type === "notice",
  );
  const [after, insertAfter] = useState(
    positions.find((n) => n.type === "page" && n.page === initialPage?.id)
      ?.id ??
      positions[0]?.id ??
      "",
  );
  const room = Math.min(
    fieldRoom(d, "roll"),
    120 - (page?.components.length ?? 0),
  );
  const fields = names
    .split(/[，,、\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const range = rollRange(formula);
  const choices = available.map((s) => {
    const expression = (custom && overrides[s.id]?.trim()) || undefined;
    const result = expression ? rollRange(expression) : range;
    return {
      ...s,
      expression,
      result,
      label: table ? s.name : numericLabel(d, s.id),
    };
  });
  const selected = choices.filter((s) => picked.has(s.id));
  const rows =
    source === "numbers"
      ? selected.map((s) => ({
          name: s.name.slice(0, 98) + "骰点",
          skill: s.id,
          expression: s.expression,
        }))
      : fields.map((name) => ({ name }));
  let error = "";
  const invalid = selected.find((s) => s.result.error);
  if (source === "numbers" && invalid)
    error = "「" + invalid.label + "」骰点公式有误 · " + invalid.result.error;
  else if (range.error && (source === "field" || !selected.length))
    error = "骰点公式有误 · " + range.error;
  if (rows.length > room || !room)
    error =
      "还可放置 " + room + " 项，请减少本次添加的数量或清理未使用的字段。";
  if (!page && !pageName.trim()) error = "请填写新页面标题。";
  if (!page && d.flows.nodes.length >= 120)
    error = "节点已达上限，请选择已有页面。";
  if (source === "field" && fields.some((v) => v.length > 100))
    error = "每个字段名称最多 100 个字符。";
  if (source === "field" && new Set(fields).size !== fields.length)
    error = "请检查重复的字段名称。";
  const term = query.trim().toLocaleLowerCase();
  const visible = term
    ? choices.filter((s) =>
        (s.label + " " + s.description).toLocaleLowerCase().includes(term),
      )
    : choices;
  const all = !!visible.length && visible.every((s) => picked.has(s.id));
  const canAdd = !direct || available.length > 0;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function apply() {
    if (!rows.length || error) return;
    let next: Destination;
    change((draft) => {
      const dest = page
        ? draft.def.pages.find((pg) => pg.id === page.id)!
        : insertFormPage(draft, pageName, after);
      const index = dest.components.length;
      createRollSet(draft.def, dest.id, rows, formula.trim(), rerolls, highest);
      const c = dest.components[index];
      next = {
        panel: "页面布局",
        page: dest.id,
        anchor: c.type === "roll" ? "field:" + c.bind : undefined,
      };
    });
    close();
    if (direct) props.go(next!);
    else props.reveal(props.page.components.length);
  }
  return (
    <dialog
      ref={dialog}
      className="rollBatch rollSet"
      aria-labelledby="batchTitle"
      onClose={close}
    >
      <header className="row">
        <h2 id="batchTitle">{heading}</h2>
        <span className="space" />
        <button aria-label="关闭批量添加" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        {direct ? (
          <div className="rollSetHeading">
            <b>{props.table.name}</b>
            <small>
              共 {size} 项 · 已绑定 {size - available.length} 项
              {props.table.rows.length > size &&
                " · 跳过归档 " + (props.table.rows.length - size) + " 项"}
            </small>
          </div>
        ) : (
          <div className="panelTabs">
            <button
              aria-pressed={source === "numbers"}
              onClick={() => select("numbers")}
            >
              从数值表选择
            </button>
            <button
              aria-pressed={source === "field"}
              onClick={() => select("field")}
            >
              输入掷骰名称
            </button>
          </div>
        )}
        {direct && canAdd && (
          <>
            <label>
              添加到页面
              <select value={pageId} onChange={(e) => place(e.target.value)}>
                {d.pages.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    {pg.title || pg.id}
                  </option>
                ))}
                <option value="">＋ 新建掷骰页</option>
              </select>
            </label>
            {!page && (
              <>
                <div className="formPair">
                  <label>
                    新页面标题
                    <input
                      value={pageName}
                      maxLength={120}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  {!!positions.length && (
                    <label>
                      插入到以下节点之后
                      <select
                        value={after}
                        onChange={(e) => insertAfter(e.target.value)}
                      >
                        {positions.map((n) => (
                          <option key={n.id} value={n.id}>
                            {title(d, n)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <small>
                  {after
                    ? "将接入该节点的确认出口，保留后续流程。"
                    : !d.flows.nodes.length ||
                        (d.flows.nodes.length === 1 &&
                          d.flows.nodes[0].type === "end")
                      ? "将创建入口页并连接到完成节点，可直接试跑。"
                      : "将创建入口页，请在车卡流程中连接后续节点。"}
                </small>
              </>
            )}
          </>
        )}
        {source === "numbers" && !direct && !!tables.length && (
          <label>
            选择数值表
            <select
              value={tableId}
              onChange={(e) => {
                chooseTable(e.target.value);
                search("");
                pick(new Set());
              }}
            >
              <option value="">全部数值表</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {source === "field" && (
          <>
            <label>
              掷骰名称
              <textarea
                rows={3}
                maxLength={12120}
                value={names}
                onChange={(e) => write(e.target.value)}
                placeholder="每行一个名称，或用顿号分隔"
              />
            </label>
            <small>
              用顿号、逗号或换行分隔。每项生成一个独立字段，之后可单独绑定数值项或
              PDF。
            </small>
          </>
        )}
        {(available.length > 0 || source === "field") && (
          <>
            <div className="formPair">
              <label>
                骰点公式
                <input
                  maxLength={64}
                  value={formula}
                  spellCheck={false}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <label>
                允许重掷次数
                <input
                  type="number"
                  min="0"
                  max="20"
                  value={rerolls}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) =>
                    allow(
                      Math.min(
                        20,
                        Math.max(0, Math.round(Number(e.target.value))),
                      ),
                    )
                  }
                />
              </label>
            </div>
            {!range.error && (
              <small>
                默认结果范围 {range.min} – {range.max} · 支持 4d6kh3、(2d6+6)*5
                等写法
              </small>
            )}
            <div className="rollSetOptions">
              {!!rerolls && (
                <label className="studioCheck">
                  <input
                    type="checkbox"
                    checked={highest}
                    onChange={(e) => keep(e.target.checked)}
                  />
                  重掷时保留最高结果
                </label>
              )}
              {source === "numbers" && (
                <label className="studioCheck">
                  <input
                    type="checkbox"
                    checked={custom}
                    onChange={(e) => customize(e.target.checked)}
                  />
                  逐项设置公式
                </label>
              )}
            </div>
          </>
        )}
        {source === "numbers" && (
          <>
            {available.length > 0 ? (
              <>
                <div className="row rollSetPick">
                  <b>
                    已选 {picked.size} / {available.length}
                  </b>
                  <span className="space" />
                  <button
                    disabled={!visible.length}
                    onClick={() => {
                      const next = new Set(picked);
                      for (const s of visible) {
                        if (all) next.delete(s.id);
                        else next.add(s.id);
                      }
                      pick(next);
                    }}
                  >
                    {term
                      ? all
                        ? "取消选中匹配项"
                        : "全选匹配项"
                      : all
                        ? "取消全选"
                        : "全选数值项"}
                  </button>
                </div>
                {available.length > 8 && (
                  <label className="rollSetSearch">
                    <input
                      type="search"
                      value={query}
                      aria-label="搜索待掷数值项"
                      placeholder="搜索数值项名称或说明"
                      onChange={(e) => search(e.target.value)}
                    />
                    {term && (
                      <small>
                        匹配 {visible.length} 项，另有{" "}
                        {picked.size -
                          visible.filter((s) => picked.has(s.id)).length}{" "}
                        项已在其他结果中选中。
                      </small>
                    )}
                  </label>
                )}
                <small>
                  每项独立掷骰。预览为基础值加骰点，不含加点和其他加值。
                  {custom && "单项公式留空时沿用默认公式。"}
                </small>
                <div className={"rollSetRows" + (custom ? " custom" : "")}>
                  {visible.map((s) => (
                    <div className="rollSetRow" key={s.id}>
                      <label className="studioCheck">
                        <input
                          type="checkbox"
                          checked={picked.has(s.id)}
                          aria-label={s.label}
                          onChange={(e) => {
                            const next = new Set(picked);
                            if (e.target.checked) next.add(s.id);
                            else next.delete(s.id);
                            pick(next);
                          }}
                        />
                        <span>
                          {s.label}
                          <small>
                            基础 {s.base} →{" "}
                            {s.result.error
                              ? "检查公式"
                              : s.base +
                                s.result.min +
                                " – " +
                                (s.base + s.result.max)}
                          </small>
                        </span>
                      </label>
                      {custom && (
                        <input
                          value={overrides[s.id] ?? ""}
                          maxLength={64}
                          spellCheck={false}
                          disabled={!picked.has(s.id)}
                          aria-label={s.label + "单项公式"}
                          placeholder={formula}
                          aria-invalid={!!s.result.error && picked.has(s.id)}
                          onChange={(e) =>
                            override({ ...overrides, [s.id]: e.target.value })
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p>
                {size
                  ? "本表可用记录已全部绑定。新增记录后可回来补齐。"
                  : "还没有可用记录，请先在数值表中添加或恢复记录。"}
              </p>
            )}
            {!!bound.length && (
              <details className="rollSetBound" open={!available.length}>
                <summary>
                  已绑定掷骰 · {bound.length} 项，添加时自动跳过
                </summary>
                {bound.map(({ row, rule, label, page: placed }) => (
                  <div className="row" key={rule.target + ":" + row.id}>
                    <span>
                      {table ? row.name : numericLabel(d, row.id)} ·{" "}
                      {rule.expression}
                      <small>
                        {placed ? placed.title : "尚未放置"} / {label}
                      </small>
                    </span>
                    {direct && (placed || d.pages.length) ? (
                      <button
                        aria-label={"定位" + label}
                        onClick={() => {
                          close();
                          props.go({
                            panel: "页面布局",
                            page: placed?.id ?? page?.id ?? d.pages[0].id,
                            anchor: "field:" + rule.target,
                          });
                        }}
                      >
                        {placed ? "去编辑" : "去放置"}
                        <ArrowUpRight />
                      </button>
                    ) : null}
                  </div>
                ))}
              </details>
            )}
          </>
        )}
      </div>
      <footer>
        {error && canAdd && <small role="alert">{error}</small>}
        <div className="row batchActions">
          {canAdd && <small>添加到「{page?.title ?? pageName}」</small>}
          <span className="space" />
          <button onClick={close}>{canAdd ? "取消" : "关闭"}</button>
          {canAdd && (
            <button
              className="primary"
              disabled={!rows.length || !!error}
              onClick={apply}
            >
              添加 {rows.length} 项掷骰
            </button>
          )}
        </div>
      </footer>
    </dialog>
  );
}
