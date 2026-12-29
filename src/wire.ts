import Ajv from "ajv";
import { schemaProblem } from "./schemaProblem";
import type { Static } from "@sinclair/typebox";
import { tableSchema, rulesSchema, type Definition } from "./contracts";

// The editor and ledger still use a primary account for pre-0.2.4 saves.
// The public data contract has arrays of equal peers, including zero of each.
const ajv = new Ajv({ ownProperties: true });
const checkTables = ajv.compile<Static<typeof tableSchema>>(tableSchema);
const checkRules = ajv.compile<Static<typeof rulesSchema>>(rulesSchema);

export function decodeTables(raw: unknown, path: string): Definition["tables"] {
  if (!checkTables(raw)) throw schemaProblem(checkTables, raw, path);
  return { skills: [], choices: [], collections: raw.collections };
}
export function decodeRules(raw: unknown, path: string): Definition["rules"] {
  if (!checkRules(raw)) throw schemaProblem(checkRules, raw, path);
  return expandRules(raw);
}
// Studio also uses this conversion after its structural draft validation,
// which permits unfinished labels and expressions.
export function expandRules(
  raw: Static<typeof rulesSchema>,
): Definition["rules"] {
  const rolls = raw.rolls.map(({ numericTarget, ...rule }) => ({
    ...rule,
    ...(numericTarget ? { skill: numericTarget } : {}),
  }));
  const pools = raw.pools.map(({ targets, ...pool }) => ({
    ...pool,
    ...(targets
      ? {
          targets: targets.map(({ record, ...target }) => ({
            skill: record,
            ...target,
          })),
        }
      : {}),
  }));
  const { spendAll, ...pool } = pools[0] ?? {
    id: "pool",
    label: "点数池",
    budget: 0,
    spendAll: true,
  };
  return {
    roll: rolls[0] ?? { id: "roll", target: "unassigned", expression: "1d6" },
    ...(!rolls.length ? { inactiveRoll: true } : {}),
    ...(rolls.length > 1 ? { extraRolls: rolls.slice(1) } : {}),
    choice: "unassigned",
    pool,
    ...(!pools.length ? { inactivePool: true } : {}),
    ...(pools.length > 1 ? { extraPools: pools.slice(1) } : {}),
    ...(raw.growth ? { growth: raw.growth } : {}),
    effects: raw.effects,
    ...(raw.modifiers ? { modifiers: raw.modifiers } : {}),
    validation: { ...raw.validation, spendAll },
  };
}
export function encodePart(d: Definition, part: keyof Definition) {
  if (!d.tables.collections) return d[part];
  if (part === "tables") return { collections: d.tables.collections };
  if (part !== "rules") return d[part];
  const r = d.rules;
  const rolls = !r.inactiveRoll ? [r.roll, ...(r.extraRolls ?? [])] : [];
  const pools = r.inactivePool
    ? []
    : [{ ...r.pool, spendAll: r.validation.spendAll }, ...(r.extraPools ?? [])];
  return {
    rolls: rolls.map(({ skill, ...rule }) => ({
      ...rule,
      ...(skill ? { numericTarget: skill } : {}),
    })),
    pools: pools.map(({ targets, ...pool }) => ({
      ...pool,
      ...(targets
        ? {
            targets: targets.map(({ skill, ...target }) => ({
              record: skill,
              ...target,
            })),
          }
        : {}),
    })),
    ...(r.growth ? { growth: r.growth } : {}),
    effects: r.effects,
    modifiers: r.modifiers,
    validation: {
      id: r.validation.id,
      ...(r.validation.checks ? { checks: r.validation.checks } : {}),
    },
  };
}
