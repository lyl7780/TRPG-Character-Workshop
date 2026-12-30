import { type Draft, create } from "./engine";
import type { Mod, GrowthAttempt } from "./contracts";
import { poolRules, fundedBudget, type Rules } from "./mechanics";
import { incoming, paidFrom } from "./settlement";
import { poolEnabled } from "./poolActivation";

export type Stamp = { at: number; restoredFrom?: number };
export type Revision = Stamp & { draft: Draft };
export type Timeline = {
  past: Revision[];
  head?: Stamp;
  reserved?: GrowthAttempt[];
};
export type Change = {
  label: string;
  before: string | number;
  after: string | number;
};

export function editDraft(mod: Mod, head: Draft): Draft {
  const fresh = create(mod, head.draftId);
  return {
    ...structuredClone(head),
    node: fresh.node,
    path: fresh.path,
    receipts: {},
    revision: head.revision + 1,
  };
}

export function changes(before: Draft, after: Draft, rules?: Rules): Change[] {
  const old = before.snapshot,
    next = after.snapshot;
  const rows: Change[] = [];
  function compare(
    label: string,
    a: string | number | undefined,
    b: string | number | undefined,
  ) {
    if ((a ?? "") !== (b ?? ""))
      rows.push({ label, before: a ?? "", after: b ?? "" });
  }
  next.fields.forEach((field, i) =>
    compare(field.label, old.fields[i]?.value, field.value),
  );
  if (rules)
    for (const pool of poolRules(rules)) {
      if (
        old.suspended?.includes(pool.id) ||
        next.suspended?.includes(pool.id)
      ) {
        const status = (s: Draft["snapshot"]) =>
          s.suspended?.includes(pool.id)
            ? "暂停"
            : poolEnabled(s, pool.id)
              ? "启用"
              : undefined;
        compare(pool.label + " · 状态", status(old), status(next));
      }
      if (!pool.budgetRecords) continue;
      const budget = (draft: Draft) =>
        !poolEnabled(draft.snapshot, pool.id)
          ? undefined
          : fundedBudget(rules, pool, draft.rolls, draft.snapshot.values);
      compare(pool.label + " · 预算", budget(before), budget(after));
    }
  const priced = rules
    ? poolRules(rules).filter(
        (p) => p.pricing || p.jointCosts || incoming(rules, p.id).length,
      )
    : [];
  for (const skill of next.skills) {
    const prior = old.skills.find((s) => s.id === skill.id);
    if (next.pools) {
      next.pools.forEach((p, i) => {
        const amount = (draft: Draft) =>
          !poolEnabled(draft.snapshot, p.id)
            ? 0
            : ((i === 0 ? draft.ledger : draft.allocations?.[p.id])?.[
                skill.id
              ] ?? 0);
        compare(
          skill.name + " · " + p.label + "投入",
          amount(before),
          amount(after),
        );
      });
    } else compare(skill.name + " · 投入", prior?.spent, skill.spent);
    for (const pool of priced) {
      const amount = (draft: Draft) =>
        !poolEnabled(draft.snapshot, pool.id)
          ? 0
          : paidFrom(rules!, draft, pool, skill.id);
      compare(
        skill.name + " · " + pool.label + "花费",
        amount(before),
        amount(after),
      );
    }
    compare(skill.name + " · 累计成长", prior?.growth ?? 0, skill.growth ?? 0);
    compare(skill.name + " · 最终值", prior?.total, skill.total);
  }
  return rows;
}

export function revisionList(head: Draft, timeline?: Timeline): Revision[] {
  return [...(timeline?.past ?? []), { at: 0, ...timeline?.head, draft: head }];
}
export function appendRevision(
  head: Draft,
  prior: Timeline | undefined,
  at: number,
  restoredFrom?: number,
): Timeline {
  const past = revisionList(head, prior);
  // Only the live head needs its retry receipts.
  past[past.length - 1] = {
    ...past[past.length - 1],
    draft: { ...head, receipts: {} },
  };
  return {
    past,
    head: restoredFrom ? { at, restoredFrom } : { at },
    ...(prior?.reserved ? { reserved: prior.reserved } : {}),
  };
}
