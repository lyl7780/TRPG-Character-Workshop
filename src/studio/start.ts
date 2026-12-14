import type { Definition } from "../contracts";
import { arrange, uid, type Project } from "./project";

// Only the authoring workspace provides defaults. No part of the player
// depends on these IDs or on the names in a particular template.
export async function startWithForm(template: Uint8Array): Promise<Project> {
  const bytes = await (await import("../pdf")).importTemplate(template);
  return baseProject(bytes);
}
export function blankProject(): Project {
  const p = baseProject(new Uint8Array());
  const d = p.def;
  d.manifest.specVersion = "0.2.2";
  d.model.fields = [];
  d.tables = { choices: [], skills: [] };
  d.flows.nodes = [];
  d.flows.start = "unassigned";
  d.pages = [];
  d.pdf.mode = "none";
  p.layout = {};
  return p;
}
function baseProject(template: Uint8Array): Project {
  const def: Definition = {
    manifest: {
      id: uid("local.mod"),
      name: "新规则",
      version: "1.0.0",
      specVersion: "0.1.0",
      kind: "base",
      defaultLocale: "zh-CN",
      license: "未指定",
      description: "角色创建规则",
      requires: [],
      entries: [{ id: "create", type: "create", flow: "create" }],
      files: {
        model: "schema/fields.json",
        rules: "rules/index.json",
        tables: "data/index.json",
        pages: "pages/index.json",
        flows: "flows/index.json",
        pdf: "pdf/index.json",
      },
    },
    model: {
      fields: [
        {
          id: "name",
          label: "角色名",
          type: "text",
          required: true,
          limit: 24,
        },
        { id: "stat", label: "属性", type: "roll", required: true },
        { id: "class", label: "身份", type: "choice", required: true },
      ],
    },
    tables: {
      skills: [
        {
          id: "skill.one",
          name: "技能一",
          description: "请填写技能说明",
          base: 0,
        },
      ],
      choices: [
        { id: "class.one", name: "身份一", description: "请填写身份说明" },
      ],
    },
    rules: {
      roll: { id: "roll", target: "stat", expression: "1d6" },
      choice: "class",
      effects: [],
      pool: { id: "points", label: "技能点", budget: 0 },
      validation: { id: "required", spendAll: true },
    },
    flows: {
      id: "create",
      start: "start",
      nodes: [
        {
          id: "start",
          type: "page",
          page: "profile",
          out: { confirm: "choose" },
        },
        {
          id: "choose",
          type: "page",
          page: "options",
          out: { back: "start", confirm: "check" },
        },
        {
          id: "check",
          type: "validate",
          rule: "required",
          out: { pass: "review", fail: "repair" },
        },
        {
          id: "repair",
          type: "repair",
          out: { done: "check", cancel: "choose" },
        },
        {
          id: "review",
          type: "page",
          page: "summary",
          out: { edit: "choose", confirm: "finish" },
        },
        { id: "finish", type: "end", result: "created" },
      ],
    },
    pages: [
      {
        id: "profile",
        title: "角色信息",
        components: [
          { type: "input", bind: "name" },
          { type: "roll", bind: "stat" },
        ],
      },
      {
        id: "options",
        title: "身份与技能",
        components: [
          { type: "choice", bind: "class" },
          { type: "pool", bind: "points" },
        ],
      },
      { id: "summary", title: "确认角色", components: [{ type: "summary" }] },
    ],
    pdf: {
      id: "form",
      template: "pdf/sheet.pdf",
      mode: "editable",
      bindings: [],
    },
  };
  return { def, template, layout: arrange(def) };
}
