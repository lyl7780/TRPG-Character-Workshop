import { Type as T, type Static } from "@sinclair/typebox";
import Ajv from "ajv";
import { schemaProblem } from "./schemaProblem";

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
export const maxFields = 500;
export const maxRuleFields = 120;
const list = <S extends import("@sinclair/typebox").TSchema>(
  item: S,
  maxItems = 120,
) => T.Array(item, { minItems: 1, maxItems });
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
// A call groups existing page bindings. Keeping those bindings on the page
// also exposes all dependencies to the ordinary route and budget checks.
export const maxCallDepth = 6;
const subflowKind = T.Union([
  T.Literal("input"),
  T.Literal("choice"),
  T.Literal("pool"),
  T.Literal("call"),
]);
const subflowStep = obj({ type: subflowKind, bind: id });
const subflow = obj({
  id,
  title: T.String({ minLength: 1, maxLength: 100, pattern: "\\S" }),
  steps: list(subflowStep),
  free: T.Optional(T.Literal(true)),
});
// An instance follows the step order and jump policy of its template.
// Override by original binding, never by position in a mutable list.
const subflowInstance = obj({
  id,
  title: T.String({ minLength: 1, maxLength: 100, pattern: "\\S" }),
  template: id,
  bindings: list(obj({ type: subflowKind, from: id, to: id })),
});
export type SubflowInstance = Static<typeof subflowInstance>;
export type Subflow = Static<typeof subflow>;
export type SubflowStep = Static<typeof subflowStep>;
const binding = { field: text, source: id, readOnly: T.Optional(T.Boolean()) };
const common = { id, label: text, required: T.Boolean() };
const taggedDie = obj({
  label: T.String({ minLength: 1, maxLength: 32 }),
  record: T.Optional(id),
});
const rollProps = {
  id,
  target: id,
  expression: T.String({ minLength: 1, maxLength: 64 }),
  rerolls: T.Optional(T.Integer({ minimum: 0, maximum: 20 })),
  keep: T.Optional(T.Literal("highest")),
  pair: T.Optional(obj({ first: taggedDie, second: taggedDie })),
};
const rollRule = obj({ ...rollProps, skill: T.Optional(id) });
export const specVersions = [
  "0.1.0",
  "0.2.0",
  "0.2.1",
  "0.2.2",
  "0.2.3",
  "0.2.4",
  "0.2.5",
  "0.2.6",
  "0.2.7",
  "0.2.8",
  "0.2.9",
  "0.2.10",
  "0.2.11",
  "0.2.12",
  "0.2.13",
  "0.2.14",
  "0.2.15",
  "0.2.16",
  "0.2.17",
  "0.2.18",
  "0.2.19",
  "0.2.20",
  "0.2.21",
  "0.2.22",
  "0.2.23",
  "0.2.24",
  "0.2.25",
  "0.2.26",
  "0.2.27",
  "0.2.28",
  "0.2.29",
  "0.2.30",
  "0.2.31",
  "0.2.32",
  "0.2.33",
  "0.2.34",
] as const;
type Spec = (typeof specVersions)[number];
export const supports = (version: unknown, minimum: Spec) =>
  specVersions.indexOf(version as Spec) >= specVersions.indexOf(minimum);
export const usesTables = (version: unknown) => supports(version, "0.2.4");
export const maxTiers = 32;
const positive = T.Integer({ minimum: 1, maximum: 10000 });
// Conditions are data, evaluated on a read-only character snapshot. Selected
// records always include their table because row IDs are local to that table.
const comparison = T.Union([
  T.Literal("gte"),
  T.Literal("gt"),
  T.Literal("eq"),
  T.Literal("ne"),
  T.Literal("lte"),
  T.Literal("lt"),
]);
const numericTest = obj({
  type: T.Union([
    T.Literal("record"),
    T.Literal("roll"),
    T.Literal("remaining"),
  ]),
  source: id,
  op: comparison,
  value: T.Integer({ minimum: -1000000000, maximum: 1000000000 }),
});
export type NumericTest = Static<typeof numericTest>;
const test = T.Union([
  obj({ type: T.Literal("filled"), source: id, expected: T.Boolean() }),
  obj({
    type: T.Literal("option"),
    source: id,
    table: id,
    row: id,
    expected: T.Boolean(),
  }),
  numericTest,
]);
export type CharacterTest = Static<typeof test>;
const checks = T.Optional(
  T.Array(
    obj({
      id,
      when: T.Optional(test),
      test,
      message: T.String({ minLength: 1, maxLength: 300 }),
    }),
    { minItems: 1, maxItems: 40 },
  ),
);
const caption = T.String({ minLength: 1, maxLength: 100 });
const flag = T.Optional(T.Literal(true));
const sheetEntry = T.Union([
  obj({ kind: T.Literal("field"), source: id, label: T.Optional(caption) }),
  obj({
    kind: T.Literal("record"),
    source: id,
    label: T.Optional(caption),
    signed: flag,
  }),
  obj({ kind: T.Literal("table"), source: id, signed: flag }),
  obj({ kind: T.Literal("pool"), source: id, label: T.Optional(caption) }),
]);
export const canvasBounds = {
  width: { minimum: 480, maximum: 1920 },
  height: { minimum: 240, maximum: 65536 },
  frameWidth: { minimum: 160, maximum: 1920 },
  frameHeight: { minimum: 72, maximum: 4096 },
} as const;
const canvas = obj({
  width: T.Integer(canvasBounds.width),
  height: T.Integer(canvasBounds.height),
  // Back to front. The order of sheet.sections remains the reading order.
  frames: list(
    obj({
      section: id,
      x: T.Integer({ minimum: 0, maximum: canvasBounds.width.maximum }),
      y: T.Integer({ minimum: 0, maximum: canvasBounds.height.maximum }),
      width: T.Integer(canvasBounds.frameWidth),
      height: T.Integer(canvasBounds.frameHeight),
      rotation: T.Optional(T.Integer({ minimum: -180, maximum: 180 })),
      locked: flag,
    }),
    32,
  ),
  flow: flag,
});
export type CardCanvas = Static<typeof canvas>;
export type CardFrame = CardCanvas["frames"][number];
// Only validated paint values reach the renderer. No selectors, CSS,
// file URLs or arbitrary font declarations are part of a rule package.
const paint = T.String({
  pattern: "^#[0-9A-Fa-f]{6}$",
  minLength: 7,
  maxLength: 7,
});
const appearance = obj({
  background: paint,
  accent: paint,
  radius: T.Integer({ minimum: 0, maximum: 32 }),
  scale: T.Integer({ minimum: 85, maximum: 160 }),
  alignment: T.Union([
    T.Literal("auto"),
    T.Literal("left"),
    T.Literal("center"),
    T.Literal("right"),
  ]),
  density: T.Union([
    T.Literal("compact"),
    T.Literal("normal"),
    T.Literal("relaxed"),
  ]),
  border: T.Union([T.Literal("line"), T.Literal("stripe"), T.Literal("plain")]),
  font: T.Union([T.Literal("sans"), T.Literal("serif")]),
});
export type GroupStyle = Static<typeof appearance>;
export const maxStyles = 24;
const styleTemplate = obj({
  id,
  name: T.String({ minLength: 1, maxLength: 48 }),
  settings: appearance,
});
export type StyleTemplate = Static<typeof styleTemplate>;
const instanceStyle = T.Object(
  {
    template: T.Optional(id),
    snapshot: T.Optional(appearance),
    overrides: T.Optional(
      T.Partial(appearance, { additionalProperties: false, minProperties: 1 }),
    ),
  },
  { additionalProperties: false, minProperties: 1 },
);
const profileItem = obj({
  section: id,
  wide: T.Optional(T.Boolean()),
  layout: T.Optional(T.Union([T.Literal("tiles"), T.Literal("list")])),
  folded: T.Optional(T.Literal(true)),
});
export const profileLimits = {
  phone: { min: 320, max: 600, initial: 480 },
  tablet: { min: 601, max: 1200, initial: 880 },
} as const;
const readingProfile = ({ min, max }: { min: number; max: number }) =>
  obj({
    maxWidth: T.Integer({ minimum: min, maximum: max }),
    columns: T.Union([T.Literal(1), T.Literal(2)]),
    groups: list(profileItem, 32),
  });
export type ReadingProfile = Static<ReturnType<typeof readingProfile>>;
export type ProfileGroup = ReadingProfile["groups"][number];
const responsive = T.Object(
  {
    phone: T.Optional(readingProfile(profileLimits.phone)),
    tablet: T.Optional(readingProfile(profileLimits.tablet)),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type ResponsiveLayout = Static<typeof responsive>;
export type ProfileKind = keyof ResponsiveLayout;
export const maxGridColumns = 8;
const columnLabel = T.Optional(T.String({ minLength: 1, maxLength: 48 }));
const gridColumn = T.Union([
  obj({
    kind: T.Union([
      T.Literal("base"),
      T.Literal("adjustment"),
      T.Literal("invested"),
      T.Literal("growth"),
      T.Literal("total"),
      T.Literal("description"),
    ]),
    label: columnLabel,
  }),
  obj({
    kind: T.Union([T.Literal("cost"), T.Literal("allocation")]),
    pool: id,
    label: columnLabel,
  }),
  obj({ kind: T.Literal("property"), column: id, label: columnLabel }),
]);
const numberGrid = obj({
  nameLabel: columnLabel,
  pageSize: T.Integer({ minimum: 5, maximum: 50 }),
  columns: list(gridColumn, maxGridColumns),
});
export type GridColumn = Static<typeof gridColumn>;
export type NumberGrid = Static<typeof numberGrid>;
const sheet = obj({
  responsive: T.Optional(responsive),
  styles: T.Optional(list(styleTemplate, maxStyles)),
  defaultStyle: T.Optional(id),
  canvas: T.Optional(canvas),
  columns: T.Union([T.Literal(1), T.Literal(2)]),
  sections: T.Array(
    obj({
      id,
      title: T.Optional(caption),
      appearance: T.Optional(instanceStyle),
      grid: T.Optional(numberGrid),
      layout: T.Union([
        T.Literal("list"),
        T.Literal("tiles"),
        T.Literal("spotlight"),
        T.Literal("table"),
      ]),
      wide: flag,
      hideEmpty: flag,
      details: flag,
      when: T.Optional(test),
      note: T.Optional(T.String({ minLength: 1, maxLength: 1000 })),
      items: optionalRows(sheetEntry, 500),
    }),
    { minItems: 1, maxItems: 32 },
  ),
});
export type CardLayout = Static<typeof sheet>;
export type CardSection = CardLayout["sections"][number];
export type CardItem = Static<typeof sheetEntry>;
const funding = obj({ target: id, multiplier: positive });
const rankRange = { min: T.Optional(amount), max: T.Optional(amount) };
const poolCondition = obj({
  source: id,
  table: id,
  row: id,
  expected: T.Boolean(),
});
const poolFunding = {
  activeWhen: T.Optional(poolCondition),
  budgetRecords: T.Optional(list(obj({ record: id, multiplier: positive }))),
  limits: T.Optional(
    list(
      obj({
        ...rankRange,
        table: T.Optional(id),
        record: T.Optional(id),
        when: T.Optional(poolCondition),
      }),
      500,
    ),
  ),
  budgetRoll: T.Optional(funding),
  extraBudgetRolls: T.Optional(
    T.Array(funding, { minItems: 1, maxItems: 119 }),
  ),
  jointCosts: T.Optional(
    T.Array(
      obj({
        pool: id,
        basis: T.Union([T.Literal("rank"), T.Literal("paid")]),
        cost: positive,
        unit: T.Optional(
          obj({
            size: T.Integer({ minimum: 2, maximum: 10000 }),
            rounding: T.Union([T.Literal("floor"), T.Literal("ceil")]),
          }),
        ),
      }),
      { minItems: 1, maxItems: 119 },
    ),
  ),
};
const pricing = T.Optional(
  T.Array(obj({ from: positive, cost: positive }), {
    minItems: 1,
    maxItems: maxTiers,
  }),
);
const poolRule = {
  id,
  table: T.Optional(id),
  label: text,
  budget: amount,
  ...poolFunding,
  pricing,
  targets: T.Optional(optionalRows(obj({ skill: id, ...rankRange }), 500)),
};
const cell = T.Union([
  T.String({ maxLength: 2000 }),
  T.Integer({ minimum: -1000000, maximum: 1000000 }),
  T.Boolean(),
]);
const column = obj({
  id,
  label: text,
  shown: T.Optional(T.Boolean()),
  type: T.Union([
    T.Literal("text"),
    T.Literal("integer"),
    T.Literal("boolean"),
    T.Literal("reference"),
  ]),
  table: T.Optional(id),
});
const lookup = T.Union([
  obj({ roll: id, mode: T.Literal("compare"), first: id, tie: id, second: id }),
  obj({ roll: id, mode: T.Literal("order") }),
  obj({ roll: id, mode: T.Literal("exact"), column: id }),
  obj({ roll: id, mode: T.Literal("range"), from: id, to: id }),
]);
export type Lookup = Static<typeof lookup>;
const deck = obj({
  scope: T.Union([T.Literal("table"), T.Literal("field")]),
  empty: T.Union([T.Literal("stop"), T.Literal("shuffle")]),
  redraws: T.Optional(T.Integer({ minimum: 1, maximum: 20 })),
  redrawMode: T.Optional(T.Union([T.Literal("single"), T.Literal("either")])),
  includeColumn: T.Optional(id),
  weightColumn: T.Optional(id),
});
export type DeckRule = Static<typeof deck>;
// Parent tables are named explicitly, nearest first. Each column belongs
// to the child table. The player visits the path in the opposite order.
export const maxGenerationDepth = 5;
export const maxGenerationRetries = 5;
const filters = { includeColumn: T.Optional(id), weightColumn: T.Optional(id) };
const generator = obj({
  ...filters,
  parents: T.Optional(
    list(obj({ via: id, table: id, ...filters }), maxGenerationDepth - 1),
  ),
  retries: T.Optional(T.Integer({ minimum: 1, maximum: maxGenerationRetries })),
});
export type GeneratorRule = Static<typeof generator>;
const collection = obj({
  id,
  name: text,
  kind: T.Union([T.Literal("records"), T.Literal("numbers")]),
  noAllocation: T.Optional(T.Literal(true)),
  reader: T.Optional(
    obj({
      section: T.Optional(
        T.String({ minLength: 1, maxLength: 40, pattern: "^[^\\r\\n]+$" }),
      ),
      hidden: T.Optional(T.Literal(true)),
    }),
  ),
  extensions: T.Optional(
    obj({
      append: flag,
      name: flag,
      description: flag,
      base: flag,
      columns: T.Optional(list(id, 24)),
    }),
  ),
  columns: optionalRows(column, 24),
  rows: optionalRows(
    obj({
      id,
      name: text,
      description: T.String({ maxLength: 2000 }),
      base: T.Optional(amount),
      values: T.Optional(T.Record(T.String(), cell)),
      archived: T.Optional(T.Literal(true)),
    }),
    500,
  ),
});
const effectProps = {
  source: id,
  target: id,
  add: T.Integer({ minimum: -10000, maximum: 10000 }),
};
const modifierProps = {
  id,
  label: text,
  target: id,
  sourceRecord: T.Optional(id),
  selected: T.Optional(obj({ field: id, row: id })),
  rollTarget: T.Optional(id),
  pool: T.Optional(id),
  when: T.String({ minLength: 1, maxLength: 160 }),
  amount: T.String({ minLength: 1, maxLength: 160 }),
};
// The current package format has no mandatory primary roll, pool or selection.
export const tableSchema = obj({ collections: optionalRows(collection, 120) });
const checkNumber = T.Integer({
  minimum: -Number.MAX_SAFE_INTEGER,
  maximum: Number.MAX_SAFE_INTEGER,
});
const growthExpression = T.String({ minLength: 1, maxLength: 64 });
const growthCheck = obj({
  expression: growthExpression,
  compare: T.Union([
    T.Literal("gt"),
    T.Literal("gte"),
    T.Literal("lt"),
    T.Literal("lte"),
  ]),
  threshold: T.Optional(checkNumber),
  bound: T.Optional(checkNumber),
  gain: T.Union([positive, growthExpression]),
});
export type GrowthCheck = Static<typeof growthCheck>;
const growth = T.Optional(
  obj({
    label: T.String({ minLength: 1, maxLength: 50 }),
    budget: amount,
    targets: list(
      obj({
        record: id,
        cost: amount,
        limit: T.Optional(positive),
        check: T.Optional(growthCheck),
      }),
      500,
    ),
  }),
);
export const rulesSchema = obj({
  growth,
  rolls: optionalRows(obj({ ...rollProps, numericTarget: T.Optional(id) })),
  pools: optionalRows(
    obj({
      id,
      label: text,
      budget: amount,
      ...poolFunding,
      pricing,
      table: T.Optional(id),
      spendAll: T.Boolean(),
      targets: T.Optional(optionalRows(obj({ record: id, ...rankRange }), 500)),
    }),
  ),
  effects: optionalRows(obj({ ...effectProps, field: id }), 240),
  modifiers: T.Optional(optionalRows(obj(modifierProps))),
  validation: obj({ id, checks }),
});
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
    specVersion: T.Union(specVersions.map((v) => T.Literal(v))),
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
    nameField: T.Optional(id),
    subtitleField: T.Optional(id),
    sheet: T.Optional(sheet),
    fields: list(
      T.Union([
        obj({
          ...common,
          type: T.Literal("text"),
          limit: T.Integer({ minimum: 1, maximum: 500 }),
        }),
        obj({
          ...common,
          type: T.Literal("roll"),
        }),
        obj({
          ...common,
          type: T.Literal("choice"),
          table: T.Optional(id),
          lookup: T.Optional(lookup),
          deck: T.Optional(deck),
          generator: T.Optional(generator),
          thresholds: T.Optional(
            T.Array(
              obj({
                rows: T.Array(id, { minItems: 1, maxItems: 500 }),
                test: numericTest,
                hint: T.Optional(caption),
              }),
              { minItems: 1, maxItems: 120 },
            ),
          ),
          prerequisites: T.Optional(
            T.Array(
              obj({
                rows: T.Array(id, { minItems: 1, maxItems: 500 }),
                source: id,
                table: id,
                match: T.Union([
                  T.Literal("any"),
                  T.Literal("all"),
                  T.Literal("none"),
                ]),
                options: T.Array(id, { minItems: 1, maxItems: 500 }),
                hint: T.Optional(caption),
              }),
              { minItems: 1, maxItems: 120 },
            ),
          ),
          exclusive: T.Optional(
            T.Array(
              obj({
                label: caption,
                rows: T.Array(id, { minItems: 2, maxItems: 500 }),
              }),
              { minItems: 1, maxItems: 250 },
            ),
          ),
          groupBy: T.Optional(
            obj({
              column: id,
              source: T.Optional(id),
              min: T.Optional(T.Integer({ minimum: 0, maximum: 120 })),
              max: T.Optional(T.Integer({ minimum: 1, maximum: 120 })),
              limits: T.Optional(
                T.Array(
                  obj({
                    category: id,
                    min: T.Integer({ minimum: 0, maximum: 120 }),
                    max: T.Integer({ minimum: 1, maximum: 120 }),
                  }),
                  { minItems: 1, maxItems: 500 },
                ),
              ),
            }),
          ),
          minSelections: T.Optional(T.Integer({ minimum: 1, maximum: 120 })),
          maxSelections: T.Optional(T.Integer({ minimum: 1, maximum: 120 })),
        }),
      ]),
      maxFields,
    ),
  }),
  tables: obj({
    collections: T.Optional(tableSchema.properties.collections),
    skills: optionalRows(
      obj({ id, name: text, base: amount, description: text }),
    ),
    choices: optionalRows(
      obj({ id, name: text, description: text, group: T.Optional(id) }),
    ),
  }),
  rules: obj({
    growth,
    roll: rollRule,
    extraRolls: T.Optional(optionalRows(rollRule, 119)),
    choice: id,
    inactivePool: T.Optional(T.Literal(true)),
    inactiveRoll: T.Optional(T.Literal(true)),
    effects: optionalRows(obj({ ...effectProps, field: T.Optional(id) }), 240),
    modifiers: T.Optional(
      optionalRows(obj({ ...modifierProps, identity: T.Optional(id) })),
    ),
    pool: obj(poolRule),
    extraPools: T.Optional(
      optionalRows(obj({ ...poolRule, spendAll: T.Boolean() }), 119),
    ),
    validation: obj({ id, spendAll: T.Boolean(), checks }),
  }),
  flows: obj({
    id,
    start: id,
    subflows: T.Optional(list(subflow)),
    instances: T.Optional(list(subflowInstance)),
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
          type: T.Literal("branch"),
          title: text,
          when: T.Optional(test),
          out: obj({ yes: id, no: id }),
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
      subflows: T.Optional(list(id)),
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
          column: T.Optional(id),
          overflow: T.Optional(T.Literal("appendix")),
          poolValue: T.Optional(
            T.Union([
              T.Literal("budget"),
              T.Literal("paid"),
              T.Literal("remaining"),
            ]),
          ),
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

export function appendixIssue(def: Definition) {
  for (const [index, b] of def.pdf.bindings.entries()) {
    if (b.type === "checkbox" || !b.overflow) continue;
    if (b.type !== "text" || b.poolValue)
      return { index, message: "只有文本映射可以使用长文附页" };
    if (!supports(def.manifest.specVersion, "0.2.34"))
      return { index, message: "长文附页需要规约 0.2.34" };
  }
}

// Extra capacity is for plain text. Preserve the bounds on rules, draws,
// roll history, choices and controls per page, including on newer readers.
export const remainingRuleFields = (d: Definition) =>
  maxRuleFields - d.model.fields.filter((f) => f.type !== "text").length;
export function fieldRoom(d: Definition, type: "input" | "choice" | "roll") {
  const fields = d.model.fields;
  const total =
    (d.tables.collections ? maxFields : maxRuleFields) - fields.length;
  return Math.max(
    0,
    type === "input" ? total : Math.min(total, remainingRuleFields(d)),
  );
}
export function fieldLimitIssue(d: Definition) {
  if (d.model.fields.length <= maxRuleFields) return "";
  if (!supports(d.manifest.specVersion, "0.2.17"))
    return "超过 120 个角色字段需要规约 0.2.17";
  if (remainingRuleFields(d) < 0) return "掷骰与选项列表合计最多 120 个";
  return "";
}
// A composed package is pinned to its complete inputs. A single base still
// uses the original three-field lock and character archive format.
const part = { id, version, digest: T.String({ pattern: "^[a-f0-9]{64}$" }) };
export const maxLayers = 12;
const dependency = obj({ id, min: version, max: T.Optional(version) });
const layerManifest = obj({
  kind: T.Literal("extension"),
  specVersion: T.Literal("0.2.26"),
  id,
  name: text,
  version,
  author: T.Optional(text),
  license: text,
  description: text,
  base: dependency,
  requires: optionalRows(dependency, maxLayers - 1),
  houseRule: flag,
});
const address = { table: id, row: id };
const layerChange = T.Union([
  obj({
    op: T.Literal("append"),
    table: id,
    record: collection.properties.rows.items,
  }),
  obj({ op: T.Literal("name"), ...address, value: text }),
  obj({
    op: T.Literal("description"),
    ...address,
    value: T.String({ maxLength: 2000 }),
  }),
  obj({ op: T.Literal("base"), ...address, value: amount }),
  obj({
    op: T.Literal("cell"),
    ...address,
    column: id,
    value: T.Union([cell, T.Null()]),
  }),
]);
export const layerSchema = obj({
  manifest: layerManifest,
  changes: list(layerChange, 500),
});
export type Layer = Static<typeof layerSchema>;
export type LayerChange = Static<typeof layerChange>;
export type Dependency = Static<typeof dependency>;
const assembly = obj({
  base: obj(part),
  layers: list(obj(part), maxLayers),
  resolutions: optionalRows(
    obj({ key: T.String({ minLength: 1, maxLength: 260 }), use: id }),
    500,
  ),
});
export const combinationSchema = obj({
  kind: T.Literal("combination"),
  specVersion: T.Literal("0.2.26"),
  id,
  name: text,
  description: text,
  version,
  recipe: assembly,
});
export type Recipe = Static<typeof assembly>;
export type PackageLock = Static<typeof assembly.properties.base>;
const roleLock = obj({ ...part, recipe: T.Optional(assembly) });
export type Lock = Static<typeof roleLock>;
export type SourceInfo = {
  id: string;
  name: string;
  author?: string;
  license: string;
  houseRule?: true;
};
export type Mod = Definition & {
  lock: Lock;
  template: Uint8Array;
  sources?: SourceInfo[];
};
export type Page = Definition["pages"][number];
export type ActiveRoute = {
  nodes: string[];
  fields: string[];
  pools: string[];
};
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
    payload("choice.generate", {
      target: id,
      onward: T.Optional(T.Literal(true)),
    }),
    payload("choice.clear", {
      target: id,
      pausedOnly: T.Optional(T.Literal(true)),
    }),
    payload("roll", { target: id }),
    payload("reroll", { target: id }),
    payload("roll.page", { table: T.Optional(id) }),
    payload("deck.draw", { target: id }),
    payload("deck.redraw", { target: id }),
    payload("deck.swap", { target: id, row: id }),
    payload("allocation.set", { pool: id, target: id, amount }),
    payload("allocation.release", { pool: id }),
    payload("growth.set", { target: id, amount }),
    payload("growth.check", { target: id }),
    payload("growth.decline", { target: id, decline: T.Boolean() }),
    payload("growth.session", { value: T.String({ maxLength: 80 }) }),
    payload("growth.allocate", { pool: id, target: id, amount }),
    payload("growth.reset", {}),
    payload("growth.commit", {}),
    payload("subflow.open", { target: id }),
    payload("subflow.jump", {
      flow: id,
      from: T.Integer({ minimum: 0, maximum: 119 }),
      to: T.Integer({ minimum: 0, maximum: 119 }),
    }),
    payload("subflow.move", {
      flow: id,
      index: T.Integer({ minimum: 0, maximum: 119 }),
      type: subflowKind,
      bind: id,
      port: T.Union([
        T.Literal("back"),
        T.Literal("next"),
        T.Literal("confirm"),
        T.Literal("cancel"),
      ]),
    }),
    payload("exit", { port: id }),
    payload("edit.jump", { target: id }),
    payload("check.return", { target: id }),
  ]),
);
const revision = T.Integer({ minimum: 0 });
const costChange = T.Integer({ minimum: -10000, maximum: 10000 });
const choiceChange = obj({ field: id, revision, rows: optionalRows(id) });
export type ChoiceChange = Static<typeof choiceChange>;
const purchase = obj({
  release: flag,
  budgetAtPurchase: T.Optional(amount),
  actionId: text,
  revision,
  pool: id,
  sourceAttempt: T.Optional(T.Integer({ minimum: 1, maximum: 21 })),
  charges: T.Optional(
    T.Array(obj({ pool: id, delta: costChange }), {
      minItems: 1,
      maxItems: 119,
    }),
  ),
  target: id,
  from: amount,
  to: amount,
  delta: costChange,
});
export type Purchase = Static<typeof purchase>;
const cardDraw = obj({
  field: id,
  // A swap stores the old record ID and the entire resulting hand. Positions
  // and tickets only describe the newly drawn card.
  replaced: T.Optional(id),
  revision: T.Integer({ minimum: 1 }),
  round: T.Integer({ minimum: 1, maximum: 120 * 21 }),
  positions: optionalRows(T.Integer({ minimum: 1, maximum: 500 })),
  // Weighted hands keep both the selected card's index and the actual
  // random value. A single remaining card consumes no random value.
  tickets: T.Optional(
    optionalRows(T.Integer({ minimum: 1, maximum: 500_000_000 })),
  ),
  rows: optionalRows(id),
});
export type CardDraw = Static<typeof cardDraw>;
// A step without a row records an empty branch. The single remaining
// candidate takes no ticket. A changed prerequisite must not reroll history.
const generationStep = obj({
  table: id,
  row: T.Optional(id),
  total: T.Integer({ minimum: 0, maximum: 500_000_000 }),
  ticket: T.Optional(T.Integer({ minimum: 1, maximum: 500_000_000 })),
});
export const generationProof = obj({
  field: id,
  eligible: T.String({ maxLength: 500, pattern: "^[01]*$" }),
  steps: list(generationStep, maxGenerationDepth * (1 + maxGenerationRetries)),
  result: T.Union([
    T.Literal("picked"),
    T.Literal("empty"),
    T.Literal("limit"),
  ]),
});
export type GenerationProof = Static<typeof generationProof>;
const generated = T.Optional(
  list(
    obj({ ...generationProof.properties, revision: T.Integer({ minimum: 1 }) }),
  ),
);
export type GeneratedChoice = GenerationProof & { revision: number };
// Only the writable values at entry are kept in a checkpoint. The locked
// MOD supplies labels, prices and the order of steps on resume.
const callFrame = obj({
  flow: id,
  index: T.Integer({ minimum: 0, maximum: 119 }),
  opened: T.Integer({ minimum: 1 }),
  generated,
  inputs: T.Record(T.String(), T.String({ maxLength: 500 })),
  picks: T.Optional(T.Record(T.String(), list(id))),
  ledger: T.Optional(T.Record(T.String(), amount)),
  allocations: T.Optional(T.Record(T.String(), T.Record(T.String(), amount))),
});
const callStack = obj({ caller: id, frames: list(callFrame, maxCallDepth) });
export type CallFrame = Static<typeof callFrame>;
export type CallStack = Static<typeof callStack>;
const campaignTitle = T.String({
  minLength: 1,
  maxLength: 80,
  pattern: "^[^\\r\\n]+$",
});
const sessionDate = T.String({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" });
const campaignLink = obj({
  campaignId: id,
  name: campaignTitle,
  sessionId: id,
  title: campaignTitle,
  date: sessionDate,
  allowance: amount,
});
export type CampaignLink = Static<typeof campaignLink>;
const stock = T.Integer({ minimum: 0, maximum: 1_000_000 });
const campaignSession = obj({
  id,
  title: campaignTitle,
  date: sessionDate,
  summary: T.String({ maxLength: 2000 }),
  allowance: T.Optional(amount),
  changes: optionalRows(
    obj({
      resource: id,
      delta: T.Integer({ minimum: -1_000_000, maximum: 1_000_000 }),
    }),
    40,
  ),
});
const campaignConfig = obj({
  kind: T.Literal("campaign"),
  specVersion: T.Literal("0.1.0"),
  id,
  revision: T.Integer({ minimum: 1, maximum: 501 }),
  name: campaignTitle,
  rule: text,
  lock: roleLock,
  brief: T.String({ maxLength: 2000 }),
  onlySessions: T.Boolean(),
  admission: T.Optional(
    obj({
      record: id,
      minimum: T.Optional(checkNumber),
      maximum: T.Optional(checkNumber),
    }),
  ),
  resources: optionalRows(
    obj({ id, label: campaignTitle, initial: stock, cap: T.Optional(stock) }),
    40,
  ),
  sessions: optionalRows(campaignSession, 500),
});
export type CampaignConfig = Static<typeof campaignConfig>;
export type CampaignSession = Static<typeof campaignSession>;
export const checkCampaign = ajv.compile<CampaignConfig>(campaignConfig);

const growthResult = obj({
  faces: optionalRows(T.Integer({ minimum: 1, maximum: 1000 }), 200),
  total: positive,
});
const growthAttempt = obj({
  campaign: T.Optional(campaignLink),
  round: T.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  record: id,
  price: amount,
  rule: growthCheck,
  limit: T.Optional(positive),
  before: checkNumber,
  threshold: checkNumber,
  test: growthResult,
  reward: T.Optional(growthResult),
});
export type GrowthAttempt = Static<typeof growthAttempt>;
export const checkReserved = ajv.compile<GrowthAttempt[]>(
  T.Array(growthAttempt, { minItems: 1 }),
);
const advancement = obj({
  revision,
  campaign: T.Optional(campaignLink),
  session: T.String({ minLength: 1, maxLength: 80 }),
  entries: list(
    T.Union([
      obj({ record: id, amount: positive, paid: positive }),
      obj({
        record: id,
        amount,
        paid: amount,
        check: growthAttempt,
        declined: flag,
      }),
    ]),
    500,
  ),
});
const growthDraft = obj({
  baseRevision: revision,
  campaign: T.Optional(campaignLink),
  session: T.String({ maxLength: 80 }),
  amounts: T.Record(T.String(), positive),
  checks: T.Optional(list(growthAttempt, 500)),
  declined: T.Optional(list(id, 500)),
  topUps: T.Optional(
    list(
      obj({ pool: id, target: id, amount: positive, revision, actionId: text }),
      500,
    ),
  ),
});
export type Advancement = Static<typeof advancement>;
export type GrowthDraft = Static<typeof growthDraft>;
export type GrowthRules = NonNullable<Definition["rules"]["growth"]>;
export const checkSave = ajv.compile(
  obj({
    draftId: text,
    revision,
    node: id,
    path: T.Array(id),
    subflow: T.Optional(callStack),
    advances: T.Optional(T.Array(advancement, { minItems: 1 })),
    growthDraft: T.Optional(growthDraft),
    lock: roleLock,
    inputs: T.Record(T.String(), T.String()),
    picks: T.Optional(T.Record(T.String(), list(id))),
    ledger: T.Record(T.String(), amount),
    allocations: T.Optional(T.Record(T.String(), T.Record(T.String(), amount))),
    purchases: T.Optional(T.Array(purchase)),
    choiceChanges: T.Optional(T.Array(choiceChange, { minItems: 1 })),
    draws: T.Optional(T.Array(cardDraw, { minItems: 1, maxItems: 120 * 21 })),
    generated,
    rolls: T.Array(
      obj({
        id,
        faces: list(T.Integer({ minimum: 1, maximum: 1000 })),
        total: revision,
        revision: T.Optional(revision),
      }),
      { maxItems: 120 * 21 },
    ),
    receipts: T.Record(
      T.String(),
      obj({ signature: T.String(), result: obj({ revision, node: id }) }),
    ),
    snapshot: obj({
      suspended: T.Optional(list(id, 120)),
      route: T.Optional(
        obj({
          nodes: list(id),
          fields: optionalRows(id, maxFields),
          pools: optionalRows(id),
        }),
      ),
      displayName: T.Optional(T.String()),
      values: T.Record(T.String(), T.Union([T.String(), T.Integer()])),
      remaining: costChange,
      pools: T.Optional(
        optionalRows(obj({ id, label: text, remaining: costChange })),
      ),
      skills: optionalRows(
        T.Object({
          id,
          name: text,
          total: T.Integer(),
          spent: T.Integer({ minimum: 0, maximum: 120 * 10000 }),
          growth: T.Optional(T.Integer({ minimum: 1 })),
          sources: T.Array(
            T.Object({
              source: id,
              target: id,
              add: T.Integer(),
              field: T.Optional(id),
              read: T.Optional(obj({ record: id, value: T.Integer() })),
            }),
          ),
        }),
        500,
      ),
      fields: list(
        T.Object({
          label: text,
          hidden: flag,
          value: T.Optional(T.Union([T.String(), T.Integer()])),
        }),
        maxFields,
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
  if (!check(data)) throw schemaProblem(check, data, path);
  return data as Definition[K];
}
