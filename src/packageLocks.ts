import type { Lock, PackageLock, Recipe } from "./contracts";

export function compareVersions(a: string, b: string) {
  const rhs = b.split(".");
  for (const [index, left] of a.split(".").entries()) {
    const right = rhs[index];
    if (left !== right)
      return left.length - right.length || (left < right ? -1 : 1);
  }
  return 0;
}

export function samePackage(a: PackageLock, b: PackageLock) {
  return a.id === b.id && a.version === b.version && a.digest === b.digest;
}

export function sameRecipe(a?: Recipe, b?: Recipe) {
  if (!a || !b) return a === b;
  return (
    samePackage(a.base, b.base) &&
    a.layers.length === b.layers.length &&
    a.layers.every((p, i) => samePackage(p, b.layers[i])) &&
    a.resolutions.length === b.resolutions.length &&
    a.resolutions.every(
      ({ key, use }, i) =>
        key === b.resolutions[i].key && use === b.resolutions[i].use,
    )
  );
}

export function sameLock(a: Lock, b: Lock) {
  return samePackage(a, b) && sameRecipe(a.recipe, b.recipe);
}

export function partsOf(a: Lock): PackageLock[] {
  return a.recipe ? [a, a.recipe.base, ...a.recipe.layers] : [a];
}

// Snapshots without a MOD are read-only. Reject contradictory component
// identities and dangling choices even before the actual bytes are available.
export function validRecipe(lock: Lock) {
  const recipe = lock.recipe;
  if (!recipe) return true;
  const { base, layers, resolutions } = recipe;
  const ids = new Set([base.id, ...layers.map((l) => l.id)]);
  if (
    !/^combo\.[a-f0-9]{64}$/.test(lock.id) ||
    lock.version !== base.version ||
    ids.size !== layers.length + 1 ||
    ids.has(lock.id)
  )
    return false;
  const keys = new Set<string>();
  const field = /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/;
  for (const { key, use } of resolutions) {
    const [table, row, op, col, ...rest] = key.split(":");
    if (
      !ids.has(use) ||
      keys.has(key) ||
      !field.test(table) ||
      !row ||
      !field.test(row) ||
      rest.length
    )
      return false;
    if (
      op === "cell"
        ? !col || !field.test(col)
        : col !== undefined || !["name", "description", "base"].includes(op)
    )
      return false;
    keys.add(key);
  }
  return true;
}

export function compatibleSources(from: Lock, to: Lock) {
  const a = from.recipe,
    b = to.recipe;
  if (!a || !b) return a === b;
  return a.base.id === b.base.id && sameRecipe({ ...a, base: b.base }, b);
}

export function collision(adding: Lock, existing: Lock[]) {
  const incoming = partsOf(adding);
  for (const old of existing.flatMap(partsOf)) {
    const next = incoming.find(
      (i) => i.id === old.id && i.version === old.version,
    );
    if (next && next.digest !== old.digest) return old;
  }
}
