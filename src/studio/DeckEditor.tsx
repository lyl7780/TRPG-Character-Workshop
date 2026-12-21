import { useEffect, useMemo, useRef, useState } from "react";
import { Layers, X, ArrowRight } from "lucide-react";
import { deckFields, firstStocks } from "../deck";
import type { DeckRule } from "../contracts";
import type { Selection, Table } from "../data";
import { nextLabel } from "./components";
import {
  deckSetupIssue,
  drawPreview,
  setupDeck,
  type DeckSetup,
} from "./deckSetup";
import { type Change, type Project, type Destination, title } from "./project";
import "./rollSet.css";
import "./deckEditor.css";

type Props = {
  p: Project;
  change: Change;
  table: Table;
  field?: Selection;
  pageId?: string;
  go?: (to: Destination) => void;
};
export function DeckButton(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button className="batchAdd" onClick={() => toggle(true)}>
        <Layers size={17} />
        {props.field?.deck ? "编辑抽牌" : "无放回抽取"}
      </button>
      {open && <DeckEditor {...props} close={() => toggle(false)} />}
    </>
  );
}
function DeckEditor({
  p,
  change,
  table,
  field,
  pageId,
  go,
  close,
}: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  const d = p.def;
  const existing = deckFields(d).filter(
    (f) => f.table === table.id && f.id !== field?.id,
  );
  const peers = existing.filter((f) => f.deck.scope === "table");
  const dest = d.flows.nodes.filter(
    (n) => n.type === "page" || n.type === "notice",
  );
  const initial =
    d.pages.find((pg) => pg.id === pageId) ??
    d.pages.find(
      (pg) =>
        field &&
        pg.components.some((c) => c.type === "choice" && c.bind === field.id),
    ) ??
    d.pages[0];
  const [name, rename] = useState(
    nextLabel(d, table.name.slice(0, 90) + "抽牌").slice(0, 100),
  );
  const [page, place] = useState(initial?.id ?? "");
  const [after, insert] = useState(
    dest.find((n) => n.type === "page" && n.page === initial?.id)?.id ??
      dest[0]?.id ??
      "",
  );
  const [count, size] = useState(String(field?.maxSelections ?? 1));
  const [redraws, allow] = useState(String(field?.deck?.redraws ?? 0));
  const [required, requireField] = useState(field?.required ?? true);
  const [scope, share] = useState<DeckRule["scope"]>(
    field?.deck?.scope ?? "table",
  );
  const [empty, reset] = useState<DeckRule["empty"]>(
    field?.deck?.empty ?? "stop",
  );
  const rows = table.rows.filter((r) => !r.archived);
  const [override, remaining] = useState<string>();
  const stocks = useMemo(
    () =>
      scope === "table" && peers.length
        ? firstStocks(d, table.id, { field: field?.id, page, after })
        : undefined,
    [d, table.id, field?.id, scope, peers.length, page, after],
  );
  const left = override ?? String(stocks?.at(-1) ?? rows.length);
  const config: DeckSetup = {
    table: table.id,
    field: field?.id,
    page,
    after,
    name,
    scope,
    empty,
    required,
    count: Number(count),
    redraws: redraws === "" ? NaN : Number(redraws),
  };
  const issue = deckSetupIssue(d, config);
  function apply() {
    if (issue) return;
    let result: Destination;
    change((next) => {
      result = setupDeck(next, config);
    });
    close();
    go?.(result!);
  }
  return (
    <dialog
      className="rollBatch rollSet deckEditor"
      aria-labelledby="deckTitle"
      ref={modal}
      onClose={close}
    >
      <header className="row">
        <Layers />
        <h2 id="deckTitle">无放回抽取</h2>
        <span className="space" />
        <button aria-label="关闭抽牌设置" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="rollSetHeading">
          <b>{table.name}</b>
          <small>
            {rows.length} 张可用 · {table.rows.length - rows.length} 条已归档
          </small>
        </div>
        <small>
          一条可用记录对应一张牌。按记录标识区分同名牌，每轮内每张牌只出现一次。
        </small>
        {!field && !!existing.length && (
          <div className="deckUses">
            <small>本表已用于</small>
            {existing.map((f) => {
              const match = d.pages.find((pg) =>
                pg.components.some(
                  (c) => c.type === "choice" && c.bind === f.id,
                ),
              );
              return (
                <button
                  key={f.id}
                  disabled={!match}
                  onClick={() => {
                    close();
                    go?.({
                      panel: "页面布局",
                      page: match?.id,
                      anchor: "field:" + f.id,
                    });
                  }}
                >
                  {f.label}
                  <ArrowRight size={14} />
                </button>
              );
            })}
          </div>
        )}
        {field ? (
          <div className="deckSelected">
            抽牌字段 · {field.label}
            {!field.deck && (
              <small>
                应用后由抽牌决定本项。原有加值、其他字段对本项的引用和 PDF
                映射保留。最少选择限制将移除。
              </small>
            )}
          </div>
        ) : (
          <>
            <div className="formPair">
              <label>
                抽牌名称
                <input
                  value={name}
                  maxLength={100}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                放置页面
                <select
                  value={page}
                  onChange={(e) => {
                    place(e.target.value);
                    remaining(undefined);
                  }}
                >
                  {d.pages.map((pg) => (
                    <option key={pg.id} value={pg.id}>
                      {pg.title}
                    </option>
                  ))}
                  <option value="">＋ 新建抽牌页</option>
                </select>
              </label>
            </div>
            {!page && dest.length > 0 && (
              <label>
                插入位置
                <select
                  value={after}
                  onChange={(e) => {
                    insert(e.target.value);
                    remaining(undefined);
                  }}
                >
                  {dest.map((n) => (
                    <option key={n.id} value={n.id}>
                      在「{title(d, n)}」之后
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <div className="formPair">
          <label>
            每次抽取张数
            <input
              type="number"
              value={count}
              min={1}
              max={120}
              onChange={(e) => size(e.target.value)}
            />
          </label>
          <label>
            允许整手重抽次数
            <input
              type="number"
              value={redraws}
              min={0}
              max={20}
              onChange={(e) => allow(e.target.value)}
            />
          </label>
        </div>
        <small>
          重抽会弃置整手，撤销旧手牌的效果。0
          表示不允许重抽。取牌时余量不足就只取剩余的牌。
        </small>
        <div className="formPair">
          <label>
            牌堆范围
            <select
              value={scope}
              onChange={(e) => {
                share(e.target.value as DeckRule["scope"]);
                remaining(undefined);
              }}
            >
              <option value="table">同表共用牌堆</option>
              <option value="field">本字段独立牌堆</option>
            </select>
          </label>
          <label>
            牌堆用尽
            <select
              value={empty}
              onChange={(e) => reset(e.target.value as DeckRule["empty"])}
            >
              <option value="stop">抽空后停止</option>
              <option value="shuffle">下次抽取时洗回</option>
            </select>
          </label>
        </div>
        <small>
          {scope === "table"
            ? peers.length
              ? "与「" + peers.map((f) => f.label).join("」「") + "」共用余牌。"
              : "同表的其他共用抽牌项会一起消耗这副牌。"
            : "只消耗本字段的牌。多个页面复用此字段时看到同一手牌。"}
          {empty === "shuffle"
            ? "本项遇到空堆时洗回所有牌，旧手牌可能再次出现。"
            : "遇到空堆时不取牌。可用「已填写」分支区分有牌和空堆。"}
        </small>
        <label className="studioCheck deckRequired">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => requireField(e.target.checked)}
          />
          必须抽取或确认空堆
        </label>
        <div className="deckPreview">
          {stocks && stocks[0] < rows.length && (
            <div
              className="deckArrivals"
              role="group"
              aria-label="首次到达时的余牌"
            >
              <small>按页面和组件顺序，首次到这里可能剩余</small>
              {stocks.length <= 6 ? (
                stocks.map((n) => (
                  <button
                    key={n}
                    aria-pressed={String(n) === left}
                    onClick={() => remaining(String(n))}
                  >
                    {n} 张
                  </button>
                ))
              ) : (
                <select
                  aria-label="可能的余牌数"
                  value={stocks.some((n) => String(n) === left) ? left : ""}
                  onChange={(e) => remaining(e.target.value)}
                >
                  <option value="" disabled>
                    共 {stocks.length} 种余量
                  </option>
                  {stocks.map((n) => (
                    <option key={n} value={n}>
                      {n} 张
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {scope === "table" && !!peers.length && !stocks && (
            <small>到达顺序由分支或连线决定，请按实际路线填写试算余牌。</small>
          )}
          <label>
            试算余牌
            <input
              type="number"
              min={0}
              max={rows.length}
              value={left}
              onChange={(e) => remaining(e.target.value)}
            />
          </label>
          <button onClick={() => remaining("0")}>查看空堆</button>
          <button onClick={() => remaining(String(rows.length))}>
            恢复满堆
          </button>
          <small role="status">
            {issue
              ? "请先完成设置"
              : drawPreview(table, config, left === "" ? NaN : Number(left))}
          </small>
        </div>
      </div>
      <footer>
        {issue && <div role="alert">{issue}</div>}
        <div className="row batchActions">
          <small>抽到的记录可用于加值、条件、成卡和 PDF。</small>
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!issue} onClick={apply}>
            {field ? "应用抽牌" : "创建抽牌"}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
