import { starterProject } from "../../src/studio/start";
import templates from "../../templates/studio.json" with { type: "json" };
import { decodeRules } from "../../src/wire";

// The numbers are deliberate contrasts, not a template for a particular RPG.
export function pointSources() {
  const p = starterProject(templates.profile);
  const d = p.def;
  Object.assign(d.manifest, {
    id: "example.point-sources",
    name: "数值来源对照",
    description: "比较采用的骰点、数值项最终值、派生结果和点数池预算。",
    specVersion: "0.2.9",
    license: "Apache-2.0",
  });
  d.model.fields.push(
    {
      id: "check",
      label: "研修结果",
      type: "choice",
      table: "steps",
      required: true,
    },
    { id: "raw", label: "初始骰点", type: "roll", required: true },
  );
  d.tables.collections = [
    {
      id: "steps",
      name: "研修选项",
      kind: "records",
      columns: [],
      rows: [
        { id: "keep", name: "维持", description: "学识保留原值。" },
        {
          id: "raise",
          name: "提升",
          description: "学识加 5。成卡时研读须在 11 至 12 之间。",
        },
      ],
    },
    {
      id: "stats",
      name: "研修记录",
      kind: "numbers",
      noAllocation: true,
      columns: [],
      rows: [
        {
          id: "edu",
          name: "学识",
          base: 0,
          description: "初始骰点加上研修带来的变化。",
        },
        {
          id: "calculated",
          name: "推算点数",
          base: 0,
          description: "学识最终值的四倍。它与池内预算各自计算。",
        },
      ],
    },
    {
      id: "targets",
      name: "研修项目",
      kind: "numbers",
      columns: [],
      rows: [
        {
          id: "reading",
          name: "研读",
          base: 10,
          description:
            "本池最多投入 3 点。选择提升时，成卡要求最终值为 11 至 12。",
        },
      ],
    },
  ];
  d.pages[0].title = "研修与分配";
  d.pages[0].components.push(
    { type: "roll", bind: "raw" },
    { type: "choice", bind: "check" },
    { type: "pool", bind: "training" },
    { type: "summary" },
  );
  const when = {
    type: "option",
    source: "check",
    table: "steps",
    row: "raise",
    expected: true,
  };
  d.rules = decodeRules(
    {
      rolls: [
        {
          id: "initial",
          target: "raw",
          expression: "1d100",
          numericTarget: "edu",
          rerolls: 1,
        },
      ],
      pools: [
        {
          id: "training",
          table: "targets",
          label: "研修点",
          budget: 0,
          budgetRoll: { target: "raw", multiplier: 4 },
          targets: [{ record: "reading", max: 3 }],
          spendAll: false,
        },
      ],
      effects: [{ field: "check", source: "raise", target: "edu", add: 5 }],
      modifiers: [
        {
          id: "result",
          label: "学识换算",
          target: "calculated",
          sourceRecord: "edu",
          when: "1 == 1",
          amount: "source * 4",
        },
      ],
      validation: {
        id: "required",
        checks: [
          {
            id: "lower",
            when,
            test: { type: "record", source: "reading", op: "gte", value: 11 },
            message: "研修提升后，研读至少为 11，请增加投入。",
          },
          {
            id: "upper",
            when,
            test: { type: "record", source: "reading", op: "lte", value: 12 },
            message: "研修提升后，研读最多为 12，请退回 1 点。",
          },
        ],
      },
    },
    "数值来源对照",
  );
  d.model.sheet = {
    columns: 2,
    sections: [
      {
        id: "title",
        layout: "spotlight",
        wide: true,
        items: [{ kind: "field", source: "name" }],
      },
      {
        id: "comparison",
        title: "研修结果",
        layout: "tiles",
        wide: true,
        items: [
          { kind: "field", source: "raw", label: "采用的骰点" },
          { kind: "record", source: "edu" },
          { kind: "record", source: "calculated", label: "学识 × 4" },
        ],
      },
      {
        id: "values",
        title: "研修项目",
        layout: "list",
        items: [
          { kind: "field", source: "check" },
          { kind: "record", source: "reading" },
        ],
      },
      {
        id: "budget",
        title: "研修点余额",
        layout: "list",
        note: "预算按采用的骰点 × 4 计算。",
        items: [{ kind: "pool", source: "training" }],
      },
    ],
  };
  return p;
}
