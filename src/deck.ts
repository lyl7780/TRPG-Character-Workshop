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
export type DeckAction =
  | { action: "deck.draw" | "deck.redraw"; payload: { target: string } }
  | { action: "deck.swap"; payload: { target: string; row: string } };
type History = { draws?: CardDraw[] };
type State = Picks & History & { revision: number };
export const deckFields = (d: Definition) =>
  d.model.fields.filter((f): f is DeckField => f.type === "choice" && !!f.deck);
export function minimumDeckSpec(d: Definition) {
  const fields = deckFields(d);
  if (fields.some((f) => f.deck.redrawMode)) return "0.2.20";
  return fields.some((f) => f.deck.includeColumn || f.deck.weightColumn)
    ? "0.2.18"
    : "0.2.16";
}
export function redrawIssue(
  mode: DeckRule["redrawMode"],
  hand: number,
  retries: number,
) {
  if (!mode) return "";
  if (hand < 2) return "单张换牌需要每次抽取至少 2 张";
  if (retries < 1) return "单张换牌需要至少 1 次重抽机会";
  return "";
}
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
  const issue = redrawIssue(
    f.deck.redrawMode,
    f.maxSelections ?? 1,
    f.deck.redraws ?? 0,
  );
  if (issue) return { message: caption + issue };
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
// Retained cards must come from this round. Never shuffle just to replace a
// card: a new round could contain the cards we are keeping.
function swapProblem(f: DeckField, hand: CardDraw | undefined, stock: Stock) {
  if (!f.deck.redrawMode) return "本项不允许单张换牌";
  if (!hand) return "请先抽取手牌";
  if (hand.round !== stock.round)
    return "牌堆已进入新一轮，不能更换上一轮的单张牌";
  if (!stock.remaining.length) return "本轮余牌已空，不能单张换牌";
  if (hand.rows.length < 2) return "手牌不足两张，不能单张换牌";
  return "";
}
// Maximum usable retries assuming no other component draws in between.
// If we have moved on to another round we must redraw the entire hand
// once before we are allowed to spend the rest of the budget on swaps.
function availableRetries(
  f: DeckField,
  current: CardDraw | undefined,
  next: ReturnType<typeof plan>,
  retries: number,
  swapIssue: string,
) {
  const budget = current ? retries : (f.deck.redraws ?? 0);
  if (!budget || !next.size) return 0;
  const remaining = next.stock.remaining.length - (current ? 0 : next.size);
  if (f.deck.redrawMode === "single")
    return current && swapIssue ? 0 : Math.min(budget, remaining);
  if (f.deck.empty === "shuffle") return budget;
  if (!f.deck.redrawMode)
    return Math.min(budget, Math.ceil(remaining / (f.maxSelections ?? 1)));
  const limit = current && swapIssue ? 1 + remaining - next.size : remaining;
  return Math.min(budget, limit);
}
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
  const stock = fresh(d, f, round),
    capacity = stock.remaining.length;
  const used = new Set<string>(),
    automatic = new Set<number>();
  let dealtRound = 0;
  for (const item of log) {
    if (dealtRound !== item.round) {
      dealtRound = item.round;
      used.clear();
    }
    // The final unweighted card also has position 1. Track whether it was
    // forced using the full shared stock, not just this field's attempts.
    if (item.replaced && used.size === capacity - 1)
      automatic.add(item.revision);
    for (const id of item.rows) used.add(id);
  }
  stock.remaining = stock.remaining.filter((c) => !used.has(c.row.id));
  const next = plan(d, f, stock);
  const retries = current?.rows.length
    ? Math.max(0, (f.deck.redraws ?? 0) + 1 - attempts.length)
    : 0;
  const swapIssue = swapProblem(f, current, stock);
  return {
    attempts,
    current,
    round,
    used,
    automatic,
    capacity,
    remaining: stock.remaining.length,
    log,
    ids,
    retries,
    swapIssue,
    available: availableRetries(f, current, next, retries, swapIssue),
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
function replaceInHand(card: CardDraw, hand: CardDraw, at: number): CardDraw {
  const rows = hand.rows.slice();
  rows[at] = card.rows[0];
  return { ...card, replaced: hand.rows[at], rows };
}
export function drawHand(
  d: Definition,
  state: State,
  request: DeckAction,
  random: Roller,
  editing = false,
) {
  const { target } = request.payload;
  const f = selection(d, target);
  if (!f?.deck) throw Error("此字段未配置无放回抽取");
  const { current, next, retries, swapIssue } = deckStatus(d, f, state);
  let slot = -1;
  if (request.action !== "deck.draw") {
    if (editing) throw Error("正式角色的抽牌结果已锁定");
    if (!current || !retries) throw Error("没有可用的重抽次数");
    if (request.action === "deck.swap") {
      if (swapIssue) throw Error(swapIssue);
      slot = current.rows.indexOf(request.payload.row);
      if (slot < 0) throw Error("待换的牌不在当前手牌中");
    } else if (f.deck.redrawMode === "single") {
      throw Error("本项只允许单张换牌");
    }
    if (!next.size) throw Error("牌堆已空，保留当前结果");
  } else if (current) throw Error("本项已经抽取");
  // Consume all randomness before publishing the hand. An exhausted stop
  // records an empty resolution so a later shuffle cannot reopen this field.
  const taken = take(
    next.stock,
    target,
    state.revision + 1,
    slot < 0 ? next.size : 1,
    random,
  );
  const record = slot < 0 ? taken : replaceInHand(taken, current!, slot);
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
    const stock = stocks.get(key) ?? fresh(d, f);
    const before = latest.get(f.id);
    let slot = -1;
    if (item.replaced !== undefined) {
      if (!before || swapProblem(f, before, stock)) return fail();
      slot = before.rows.indexOf(item.replaced);
      if (slot < 0) return fail();
    } else if (before && f.deck.redrawMode === "single") return fail();
    const next = plan(d, f, stock);
    const quantity = slot < 0 ? next.size : 1;
    if (
      item.round !== next.stock.round ||
      item.positions.length !== quantity ||
      item.rows.length !== (slot < 0 ? next.size : before!.rows.length) ||
      next.stock.weighted !== (item.tickets !== undefined) ||
      (!next.size && count)
    )
      return fail();
    let index = 0;
    const drawn = take(next.stock, f.id, revision, quantity, (size) => {
      const position = (item.tickets ?? item.positions)[index++];
      if (!Number.isInteger(position) || position < 1 || position > size)
        throw Error("SAVE_DRAW_INVALID");
      return position;
    });
    const expected = slot < 0 ? drawn : replaceInHand(drawn, before!, slot);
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
// fields may be optional or allow either type of retry. Stop at a fork:
// the active route and later visits are checked at play time.
function drawSizes(f: DeckField, before: Set<number>, capacity: number) {
  const remaining = new Set<number>(),
    sizes = new Set<number>();
  if (!f.required) for (const count of before) remaining.add(count);
  let frontier = before;
  for (let i = 0; i <= (f.deck.redraws ?? 0) && frontier.size; i++) {
    const next = new Set<number>();
    for (const stock of frontier) {
      if (i && f.deck.redrawMode && stock) next.add(stock - 1);
      if (i && f.deck.redrawMode === "single") continue;
      const available = !stock && f.deck.empty === "shuffle" ? capacity : stock;
      if (!available && i) continue;
      const size = Math.min(available, f.maxSelections ?? 1);
      sizes.add(size);
      next.add(available - size);
    }
    for (const count of next) remaining.add(count);
    frontier = next;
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
