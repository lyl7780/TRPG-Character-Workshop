import type { Mod, Recipe } from "./contracts";
import { patchLabel, showValue } from "./extensionRules";
import "./bundles.css";

function choiceLabel(key: string, mod?: Mod) {
  if (!mod) return key;
  const [table, row, op, column] = key.split(":");
  const t = mod.tables.collections?.find((t) => t.id === table);
  const r = t?.rows.find((r) => r.id === row);
  if (!t || !r) return key;
  const cell = op === "cell";
  if (!cell && op !== "base" && op !== "name" && op !== "description")
    return key;
  const label = cell
    ? (t.columns.find((c) => c.id === column)?.label ?? column)
    : patchLabel[op];
  const value = cell ? r.values?.[column] : r[op];
  return [t.name, r.name, label, showValue(value ?? null)].join(" · ");
}
export function PackageSources({ recipe, mod }: { recipe: Recipe; mod?: Mod }) {
  const sources = mod?.sources;
  const detail = (id: string) => sources?.find((m) => m.id === id);
  const name = (id: string) => detail(id)?.name ?? id;

  return (
    <details className="recipe">
      <summary>规则来源 · 1 个基础包、{recipe.layers.length} 个扩展</summary>
      {[recipe.base, ...recipe.layers].map((item, i) => (
        <div key={item.id}>
          <b>
            {i ? (detail(item.id)?.houseRule ? "房规" : "扩展 " + i) : "基础包"}{" "}
            · {name(item.id)} · v{item.version}
          </b>
          {sources && (
            <small>
              {detail(item.id)?.author ?? "未注明作者"} ·{" "}
              {detail(item.id)?.license} · {item.id}
            </small>
          )}
          <small>{item.digest}</small>
        </div>
      ))}
      {recipe.resolutions.map((choice) => (
        <div key={choice.key}>
          <b>{choiceLabel(choice.key, mod)}</b>
          <small>采用 · {name(choice.use)}</small>
        </div>
      ))}
    </details>
  );
}
