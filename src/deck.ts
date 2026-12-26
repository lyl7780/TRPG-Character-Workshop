import {
  supports,
  type Definition,
  type DeckRule,
  type CardDraw,
} from "./contracts";
import {
  selection,
  sourceTable,
  selectedIds,
  type Selection,
  type Picks,
} from "./data";
import type { Roller } from "./dice";
import {
  cardIndex,
  deckPool,
  sameColumns,
  totalWeight,
  type DeckCard,
} from "./deckPool";
export type DeckField = Selection & { deck: DeckRule };
type History = { draws?: CardDraw[] };
type State = Picks & History & { revision: number };
export const deckFields = (d: Definition) =>
  d.model.fields.filter((f): f is DeckField => f.type === "choice" && !!f.deck);
export const minimumDeckSpec = (d: Definition) =>
  deckFields(d).some((f) => f.deck.includeColumn || f.deck.weightColumn)
    ? "0.2.18"
    : "0.2.16";
export const decksAllowed = (d: Definition) =>
  !deckFields(d).length || supports(d.manifest.specVersion, minimumDeckSpec(d));
export function deckIssue(
  d: Definition,
  f: Selection,
): { message: string; row?: string } | undefined {
  if (!f.deck) return;
  const caption = "无放回抽取「" + f.label + "」";
  const table = sourceTable(d, f.id);
  if (!f.table || !table) return { message: caption + "需要一张来源数据表" };
  if (
    f.lookup ||
    f.thresholds ||
    f.prerequisites ||
    f.groupBy ||
    f.exclusive ||
    f.minSelections !== undefined
  )
    return {
      message: caption + "不能同时设置手动选择条件、名额、最少选择或掷骰查表",
    };
  const pool = deckPool(table, f.deck);
  if (pool.issue)
    return {
      message: caption + " · " + pool.issue.message,
      row: pool.issue.row,
    };
  if (
    f.deck.scope === "table" &&
    deckFields(d).some(
      (peer) =>
        peer.table === f.table &&
        peer.deck.scope === "table" &&
        !sameColumns(f.deck!, peer.deck),
    )
  )
    return {
      message:
        caption +
        "与同表共用牌堆的筛选列或权重列不一致，请统一设置或选择独立牌堆",
    };
  if (!pool.cards.length && f.deck.empty === "shuffle")
    return {
      message: caption + "没有可洗回的牌，请添加可用记录或改用抽空后停止",
    };
}
export function deckProblem(d: Definition, f: Selection) {
  return deckIssue(d, f)?.message ?? "";
}
const keyOf = (f: DeckField) =>
  f.deck.scope === "field" ? "field:" + f.id : "table:" + f.table;
type Stock = { round: number; remaining: DeckCard[]; weighted: boolean };
function fresh(d: Definition, f: DeckField, round = 1): Stock {
  const pool = deckPool(sourceTable(d, f.id)!, f.deck);
  if (pool.issue) throw Error(pool.issue.message);
  return { round, remaining: pool.cards, weighted: !!f.deck.weightColumn };
}
const plan = (d: Definition, f: DeckField, stock: Stock) => {
  const shuffle = !stock.remaining.length && f.deck.empty === "shuffle";
  const next = shuffle ? fresh(d, f, stock.round + 1) : stock;
  return {
    stock: next,
    shuffle,
    size: Math.min(next.remaining.length, f.maxSelections ?? 1),
  };
};
// Results remain spent even when another branch hides their fields. Only
// adopted, visible IDs contribute to effects via the ordinary projection.
export function deckStatus(d: Definition, field: Selection, state: History) {
  if (!field.deck) throw Error("此字段未配置无放回抽取");
  const f = field as DeckField;
  const ids = new Set(
    deckFields(d)
      .filter((v) => keyOf(v) === keyOf(f))
      .map((v) => v.id),
  );
  const log = state.draws?.filter((v) => ids.has(v.field)) ?? [];
  const attempts = log.filter((v) => v.field === f.id);
  const current = attempts.at(-1);
  const round = log.at(-1)?.round ?? 1;
  const used = new Set(
    log.filter((v) => v.round === round).flatMap((v) => v.rows),
  );
  const stock = fresh(d, f, round),
    capacity = stock.remaining.length;
  stock.remaining = stock.remaining.filter((c) => !used.has(c.row.id));
  const next = plan(d, f, stock);
  const retries = current?.rows.length
    ? Math.max(0, (f.deck.redraws ?? 0) + 1 - attempts.length)
    : 0;
  return {
    attempts,
    current,
    round,
    used,
    capacity,
    remaining: stock.remaining.length,
    log,
    ids,
    retries,
    next,
  };
}
function take(
  stock: Stock,
  field: string,
  revision: number,
  count: number,
  draw: Roller,
): CardDraw {
  const rows: string[] = [],
    positions: number[] = [];
  const tickets = stock.weighted ? ([] as number[]) : undefined;
  for (let i = 0; i < count; i++) {
    const cards = stock.remaining;
    const size = cards.length;
    // The last card is deterministic and does not consume a random value.
    let index = 0;
    if (size > 1) {
      const range = stock.weighted ? totalWeight(cards) : size;
      const value = draw(range);
      if (!Number.isInteger(value) || value < 1 || value > range)
        throw Error("抽牌位置必须在 1 至 " + range + " 之间");
      if (tickets) {
        tickets.push(value);
        index = cardIndex(cards, value);
      } else index = value - 1;
    }
    positions.push(index + 1);
    rows.push(cards.splice(index, 1)[0].row.id);
  }
  return {
    field,
    revision,
    round: stock.round,
    rows,
    positions,
    ...(tickets ? { tickets } : {}),
  };
}
export function drawHand(
  d: Definition,
  state: State,
  target: string,
  redraw: boolean,
  random: Roller,
  editing = false,
) {
  const f = selection(d, target);
  if (!f?.deck) throw Error("此字段未配置无放回抽取");
  const { current, next, retries } = deckStatus(d, f, state);
  if (redraw) {
    if (editing) throw Error("正式角色的抽牌结果已锁定");
    if (!current || !retries) throw Error("没有可用的重抽次数");
    if (!next.size) throw Error("牌堆已空，保留当前结果");
  } else if (current) throw Error("本项已经抽取");
  // Consume all randomness before publishing the hand. An exhausted stop
  // records an empty resolution so a later shuffle cannot reopen this field.
  const record = take(
    next.stock,
    target,
    state.revision + 1,
    next.size,
    random,
  );
  (state.draws ??= []).push(record);
  if (!record.rows.length) return;
  if ((f.maxSelections ?? 1) > 1)
    (state.picks ??= {})[target] = [...record.rows];
  else state.inputs[target] = record.rows[0];
}
const same = <T>(a: T[], b: T[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
// Rebuild each shared stock once in persisted order. Independently verify
// positional draws, stable IDs, redraw allowances and the published results.
export function verifyDraws(
  d: Definition,
  state: State,
  reserved?: Set<number>,
) {
  const fields = new Map(deckFields(d).map((f) => [f.id, f]));
  if (!state.draws && !fields.size) return;
  const fail = () => {
    throw Error("SAVE_DRAW_INVALID");
  };
  const stocks = new Map<string, Stock>(),
    latest = new Map<string, CardDraw>(),
    counts = new Map<string, number>();
  let revision = 0;
  for (const item of state.draws ?? []) {
    const f = fields.get(item.field);
    if (
      !f ||
      item.revision <= revision ||
      item.revision > state.revision ||
      reserved?.has(item.revision)
    )
      return fail();
    revision = item.revision;
    const count = counts.get(f.id) ?? 0;
    if (
      count > (f.deck.redraws ?? 0) ||
      (count && !latest.get(f.id)?.rows.length)
    )
      return fail();
    const key = keyOf(f);
    const next = plan(d, f, stocks.get(key) ?? fresh(d, f));
    if (
      item.round !== next.stock.round ||
      item.positions.length !== next.size ||
      item.rows.length !== next.size ||
      next.stock.weighted !== (item.tickets !== undefined) ||
      (!next.size && count)
    )
      return fail();
    let index = 0;
    const expected = take(next.stock, f.id, revision, next.size, (size) => {
      const position = (item.tickets ?? item.positions)[index++];
      if (!Number.isInteger(position) || position < 1 || position > size)
        throw Error("SAVE_DRAW_INVALID");
      return position;
    });
    if (
      !same(expected.rows, item.rows) ||
      (item.tickets && !same(expected.tickets!, item.tickets)) ||
      !same(expected.positions, item.positions)
    )
      return fail();
    latest.set(f.id, item);
    counts.set(f.id, count + 1);
    stocks.set(key, next.stock);
  }
  for (const f of fields.values()) {
    if (!same(latest.get(f.id)?.rows ?? [], selectedIds(state, f.id)))
      return fail();
  }
}
// A straight first pass through the prefix, in component order. Earlier
// fields may be optional or allow whole-hand retries. Stop at a fork:
// the active route and later visits are checked at play time.
function drawSizes(f: DeckField, before: Set<number>, capacity: number) {
  const remaining = new Set<number>(),
    sizes = new Set<number>();
  for (const count of before) {
    if (!f.required) remaining.add(count);
    let stock = count;
    for (let i = 0; i <= (f.deck.redraws ?? 0); i++) {
      if (!stock && f.deck.empty === "shuffle") stock = capacity;
      if (!stock && i) break;
      const size = Math.min(stock, f.maxSelections ?? 1);
      sizes.add(size);
      stock -= size;
      remaining.add(stock);
      if (!size) break;
    }
  }
  return { remaining, sizes };
}
type Destination = { field?: string; page?: string; after?: string };
export function firstStocks(
  d: Definition,
  table: string,
  at: Destination,
  previewCapacity?: number,
) {
  const peers = new Map(
    deckFields(d)
      .filter((f) => f.deck.scope === "table" && f.table === table)
      .map((f) => [f.id, f]),
  );
  const source = d.tables.collections?.find((t) => t.id === table);
  const columns = peers.values().next().value?.deck;
  const capacity =
    previewCapacity ??
    (source ? deckPool(source, columns ?? {}).cards.length : 0);
  const nodes = new Map(d.flows.nodes.map((n) => [n.id, n]));
  let node = nodes.get(d.flows.start),
    available = new Set([capacity]);
  const stocks = () => [...available].sort((a, b) => a - b);
  const visited = new Set<string>();
  while (node && !visited.has(node.id)) {
    visited.add(node.id);
    if (node.type !== "page" && node.type !== "notice") return;
    if (node.type === "page") {
      const page = node.page;
      const components = d.pages.find((pg) => pg.id === page)?.components ?? [];
      for (const c of components) {
        if (c.type !== "choice") continue;
        if (c.bind === at.field) return stocks();
        const f = peers.get(c.bind);
        if (!f) continue;
        peers.delete(c.bind);
        available = drawSizes(f, available, capacity).remaining;
      }
      if (!at.field && at.page === page) return stocks();
    }
    if (!at.field && !at.page && node.id === at.after) return stocks();
    node = nodes.get(node.out.confirm);
  }
}
export function linearHandSizes(d: Definition, field: Selection) {
  if (
    !field.deck ||
    !field.table ||
    d.flows.nodes.some((n) => n.type === "branch")
  )
    return;
  const table = sourceTable(d, field.id);
  if (!table) return;
  const capacity = deckPool(table, field.deck).cards.length;
  const before =
    field.deck.scope === "table"
      ? firstStocks(d, field.table, { field: field.id }, capacity)
      : [capacity];
  if (!before) return;
  const { sizes } = drawSizes(field as DeckField, new Set(before), capacity);
  return [...sizes].sort((a, b) => a - b);
}
