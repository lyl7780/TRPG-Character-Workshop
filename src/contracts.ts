import { Type as T, type Static } from "@sinclair/typebox";
import Ajv from "ajv";

const id = T.String({
  pattern: "^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$",
  not: {
    enum: ["constructor", "prototype", "toString", "hasOwnProperty", "valueOf"],
  },
});
const text = T.String({ minLength: 1, maxLength: 500 });
const path = T.String({
  pattern: "^[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*[.](json|pdf)$",
});
const amount = T.Integer({ minimum: 0, maximum: 10000 });
const obj = <P extends Parameters<typeof T.Object>[0]>(props: P) =>
  T.Object(props, { additionalProperties: false });
const list = <S extends import("@sinclair/typebox").TSchema>(item: S) =>
  T.Array(item, { minItems: 1, maxItems: 120 });
const optionalRows = <S extends import("@sinclair/typebox").TSchema>(
  item: S,
  maxItems = 120,
) => T.Array(item, { maxItems });
const version = T.String({
  pattern: "^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$",
});
const component = T.Union([
  obj({
    type: T.Literal("input"),
    bind: id,
    wide: T.Optional(T.Literal(true)),
  }),
  obj({
    type: T.Union(
      ["roll", "choice", "pool"].map((s) =>
        T.Literal(s as "roll" | "choice" | "pool"),
      ),
    ),
    bind: id,
  }),
  obj({ type: T.Literal("summary") }),
]);
const binding = { field: text, source: id, readOnly: T.Optional(T.Boolean()) };
const common = { id, label: text, required: T.Boolean() };
const rollRule = obj({
  id,
  target: id,
  expression: T.String({ minLength: 1, maxLength: 64 }),
  rerolls: T.Optional(T.Integer({ minimum: 0, maximum: 20 })),
  keep: T.Optional(T.Literal("highest")),
  skill: T.Optional(id),
});
const poolRule = {
  id,
  label: text,
  budget: amount,
  targets: T.Optional(
    optionalRows(obj({ skill: id, max: T.Optional(amount) })),
  ),
};
const node = { id, type: T.Literal("page"), page: id };
const buttonText = T.String({ minLength: 1, maxLength: 20, pattern: "\\S" });
const navigation = obj({
  placement: T.Union([T.Literal("top"), T.Literal("bottom")]),
  align: T.Union([
    T.Literal("split"),
    T.Literal("start"),
    T.Literal("center"),
    T.Literal("end"),
  ]),
  back: T.Optional(buttonText),
  next: T.Optional(buttonText),
});
export const schemas = {
  manifest: obj({
    kind: T.Literal("base"),
    id,
    version,
    specVersion: T.Union([
      T.Literal("0.1.0"),
      T.Literal("0.2.0"),
      T.Literal("0.2.1"),
      T.Literal("0.2.2"),
      T.Literal("0.2.3"),
    ]),
    name: text,
    defaultLocale: text,
    license: text,
    author: T.Optional(text),
    description: text,
    requires: T.Array(id, { maxItems: 0 }),
    entries: T.Tuple([obj({ id, type: T.Literal("create"), flow: id })]),
    files: obj({
      model: path,
      tables: path,
      rules: path,
      flows: path,
      pages: path,
      pdf: path,
    }),
  }),
  model: obj({
    fields: list(
      T.Union([
        obj({
          ...common,
          type: T.Literal("text"),
          limit: T.Integer({ minimum: 1, maximum: 500 }),
        }),
        obj({
          ...common,
          type: T.Union([T.Literal("roll"), T.Literal("choice")]),
        }),
      ]),
    ),
  }),
  tables: obj({
    skills: optionalRows(
      obj({ id, name: text, base: amount, description: text }),
    ),
    choices: optionalRows(
      obj({ id, name: text, description: text, group: T.Optional(id) }),
    ),
  }),
  rules: obj({
    roll: rollRule,
    extraRolls: T.Optional(optionalRows(rollRule, 119)),
    choice: id,
    effects: T.Array(
      obj({
        source: id,
        target: id,
        add: T.Integer({ minimum: -10000, maximum: 10000 }),
      }),
      { maxItems: 240 },
    ),
    modifiers: T.Optional(
      T.Array(
        obj({
          id,
          label: text,
          target: id,
          identity: T.Optional(id),
          rollTarget: T.Optional(id),
          pool: T.Optional(id),
          when: T.String({ minLength: 1, maxLength: 160 }),
          amount: T.String({ minLength: 1, maxLength: 160 }),
        }),
        { maxItems: 120 },
      ),
    ),
    pool: obj(poolRule),
    extraPools: T.Optional(
      optionalRows(obj({ ...poolRule, spendAll: T.Boolean() }), 119),
    ),
    validation: obj({ id, spendAll: T.Boolean() }),
  }),
  flows: obj({
    id,
    start: id,
    nodes: list(
      T.Union([
        obj({
          ...node,
          out: obj({ confirm: id, back: T.Optional(id), edit: T.Optional(id) }),
        }),
        obj({
          id,
          type: T.Literal("notice"),
          title: text,
          body: T.String({ minLength: 1, maxLength: 3000 }),
          out: obj({ confirm: id, back: T.Optional(id), edit: T.Optional(id) }),
        }),
        obj({
          id,
          type: T.Literal("validate"),
          rule: id,
          out: obj({ pass: id, fail: id }),
        }),
        obj({
          id,
          type: T.Literal("repair"),
          out: obj({ done: id, cancel: id }),
        }),
        obj({ id, type: T.Literal("end"), result: T.Literal("created") }),
      ]),
    ),
  }),
  pages: list(
    obj({
      id,
      title: text,
      columns: T.Optional(T.Literal(2)),
      navigation: T.Optional(navigation),
      components: list(component),
    }),
  ),
  pdf: obj({
    id,
    mode: T.Union([T.Literal("editable"), T.Literal("none")]),
    template: path,
    bindings: optionalRows(
      T.Union([
        obj({
          ...binding,
          type: T.Union([T.Literal("integer"), T.Literal("text")]),
        }),
        obj({ ...binding, type: T.Literal("checkbox"), equals: id }),
      ]),
      1024,
    ),
  }),
};
export type Definition = {
  [K in keyof typeof schemas]: Static<(typeof schemas)[K]>;
};
export type Lock = { id: string; version: string; digest: string };
export type Mod = Definition & { lock: Lock; template: Uint8Array };
export type Page = Definition["pages"][number];
const ajv = new Ajv({ ownProperties: true });
const payload = (action: string, fields: Parameters<typeof T.Object>[0]) =>
  obj({
    draftId: text,
    expectedRevision: T.Integer({ minimum: 0 }),
    actionId: text,
    action: T.Literal(action),
    payload: obj(fields),
  });
export const checkRequest = ajv.compile(
  T.Union([
    payload("input.set", { target: id, value: T.String({ maxLength: 500 }) }),
    payload("choice.set", { target: id, value: id }),
    payload("roll", { target: id }),
    payload("reroll", { target: id }),
    payload("roll.page", {}),
    payload("allocation.set", { pool: id, target: id, amount }),
    payload("exit", { port: id }),
    payload("edit.jump", { target: id }),
  ]),
);
const revision = T.Integer({ minimum: 0 });
export const checkSave = ajv.compile(
  obj({
    draftId: text,
    revision,
    node: id,
    path: T.Array(id),
    lock: obj({ id, version, digest: T.String({ pattern: "^[a-f0-9]{64}$" }) }),
    inputs: T.Record(T.String(), T.String()),
    ledger: T.Record(T.String(), amount),
    allocations: T.Optional(T.Record(T.String(), T.Record(T.String(), amount))),
    rolls: T.Array(
      obj({
        id,
        faces: list(T.Integer({ minimum: 1, maximum: 1000 })),
        total: revision,
      }),
      { maxItems: 120 * 21 },
    ),
    receipts: T.Record(
      T.String(),
      obj({ signature: T.String(), result: obj({ revision, node: id }) }),
    ),
    snapshot: obj({
      values: T.Record(T.String(), T.Union([T.String(), T.Integer()])),
      remaining: amount,
      pools: T.Optional(
        optionalRows(obj({ id, label: text, remaining: amount })),
      ),
      skills: optionalRows(
        T.Object({
          id,
          name: text,
          total: T.Integer(),
          spent: T.Integer({ minimum: 0, maximum: 120 * 10000 }),
          sources: T.Array(
            T.Object({ source: id, target: id, add: T.Integer() }),
          ),
        }),
      ),
      fields: list(
        T.Object({
          label: text,
          value: T.Optional(T.Union([T.String(), T.Integer()])),
        }),
      ),
    }),
  }),
);
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
export function parse<K extends keyof Definition>(
  key: K,
  path: string,
  data: unknown,
): Definition[K] {
  let check = validators.get(key);
  if (!check) {
    check = ajv.compile(schemas[key]);
    validators.set(key, check);
  }
  if (!check(data)) {
    const e = check.errors![0];
    throw new Error(
      "MOD_SCHEMA " + path + "#" + e.instancePath + " " + e.message,
    );
  }
  return data as Definition[K];
}
