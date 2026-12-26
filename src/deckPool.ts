import type { DeckRule } from "./contracts";
import type { Row, Table } from "./data";

export type DeckColumns = Pick<DeckRule, "includeColumn" | "weightColumn">;
export type DeckCard = { row: Row; weight: number };
type PoolIssue = { message: string; row?: string };
export const sameColumns = (a: DeckColumns, b: DeckColumns) =>
  a.includeColumn === b.includeColumn && a.weightColumn === b.weightColumn;
export const deckColumns = (source?: DeckColumns): DeckColumns => ({
  ...(source?.includeColumn ? { includeColumn: source.includeColumn } : {}),
  ...(source?.weightColumn ? { weightColumn: source.weightColumn } : {}),
});

// Read the MOD's table without changing it. A disabled row may be missing a
// weight. An enabled row must have an explicit weight, including an explicit 0.
export function deckPool(
  table: Table,
  { includeColumn, weightColumn }: DeckColumns,
) {
  const cards: DeckCard[] = [];
  let total = 0,
    filtered = 0,
    zero = 0;
  const result = (issue?: PoolIssue) => ({
    cards: issue ? [] : cards,
    total: issue ? 0 : total,
    filtered,
    zero,
    issue,
  });
  if (
    includeColumn &&
    !table.columns.some((c) => c.id === includeColumn && c.type === "boolean")
  )
    return result({ message: "请在来源表选择有效的开关列，或取消筛选" });
  const weights =
    weightColumn &&
    table.columns.find((c) => c.id === weightColumn && c.type === "integer");
  if (weightColumn && !weights)
    return result({ message: "请在来源表选择有效的整数权重列，或改为等概率" });
  for (const row of table.rows) {
    if (row.archived) continue;
    if (includeColumn && row.values?.[includeColumn] !== true) {
      filtered++;
      continue;
    }
    const weight = weights ? row.values?.[weights.id] : 1;
    if (
      typeof weight !== "number" ||
      !Number.isInteger(weight) ||
      weight < 0 ||
      weight > 1_000_000
    )
      return result({
        message:
          "「" +
          row.name +
          "」的「" +
          (weights ? weights.label : "权重") +
          "」应填写 0 至 1000000 的整数",
        row: row.id,
      });
    if (!weight) {
      zero++;
      continue;
    }
    cards.push({ row, weight });
    total += weight;
  }
  return result();
}

export const totalWeight = (cards: DeckCard[]) =>
  cards.reduce((sum, c) => sum + c.weight, 0);

// Intervals are 1-based, closed, and always follow the remaining table order.
// Never expand a large weight into repeated cards.
export function cardIndex(cards: DeckCard[], position: number) {
  if (!Number.isInteger(position) || position < 1) return -1;
  let end = 0;
  return cards.findIndex(({ weight }) => (end += weight) >= position);
}
