import type { Definition } from "../contracts";
import { arrange, insertFormPage, uid, type Project } from "./project";
import { createControl } from "./components";
import { decodeRules, decodeTables } from "../wire";
import { pricingAllowed } from "../pricing";
import { referencesAllowed } from "../derivation";
import { budgetsAllowed } from "../mechanics";
import { minimumBudgetSpec } from "../settlement";
import { groupsAllowed } from "../choiceGroups";
import { exclusionsAllowed } from "../exclusions";
import { prerequisitesAllowed } from "../prerequisites";
import { thresholdsAllowed } from "../thresholds";
import { pairsAllowed } from "../dicePair";
import { generatorsAllowed } from "../generation";
import { decksAllowed, minimumDeckSpec } from "../deck";
import { cardFeaturesAllowed, minimumCardSpec } from "../characterTests";
import { parse } from "../contracts";
import definitions from "../../templates/studio.json" with { type: "json" };

export const starters = Object.values(definitions);
export const initialInfo = {
  name: "新规则",
  description: "角色创建规则",
  license: "未指定",
};
export function canStartPage(d: Definition) {
  return !d.flows.nodes.length && !d.pages.length && !d.model.fields.length;
}
// Deliberately opt-in. A completely blank project stays blank until the
// author chooses to add these three items as one undoable edit.
export function startPage(p: Project) {
  if (!canStartPage(p.def)) throw Error("工程已有页面、节点或字段");
  const page = insertFormPage(p, "角色信息");
  page.components.push(createControl(p.def, "input"));
  return page;
}
export async function startWithForm(template: Uint8Array): Promise<Project> {
  const bytes = await (await import("../pdf")).importTemplate(template);
  const p = starterProject(definitions.profile);
  Object.assign(p.def.manifest, initialInfo);
  p.def.pdf.mode = "editable";
  p.template = bytes;
  return p;
}
export function blankProject(): Project {
  const def: Definition = {
    manifest: {
      id: uid("local.mod"),
      ...initialInfo,
      version: "1.0.0",
      specVersion: "0.2.4",
      kind: "base",
      defaultLocale: "zh-CN",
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

    model: { fields: [] },
    rules: decodeRules(
      { rolls: [], pools: [], effects: [], validation: { id: "required" } },
      "rules",
    ),
    tables: decodeTables({ collections: [] }, "tables"),
    pages: [],
    flows: { id: "create", start: "unassigned", nodes: [] },
    pdf: { id: "form", template: "pdf/sheet.pdf", mode: "none", bindings: [] },
  };
  return { def, template: new Uint8Array(), layout: {} };
}

export function starterProject(definition: (typeof starters)[number]): Project {
  const item = structuredClone(definition);
  const p = blankProject(),
    d = p.def;
  d.manifest.name = item.name;
  d.manifest.description = item.description;
  d.model = parse("model", item.name, {
    fields: item.fields,
    ...("sheet" in item ? { sheet: item.sheet } : {}),
    nameField: item.nameField,
    ...("subtitleField" in item && item.subtitleField
      ? { subtitleField: item.subtitleField }
      : {}),
  });
  d.tables = decodeTables({ collections: item.tables }, item.name);
  if ("rules" in item) {
    d.rules = decodeRules(item.rules, item.name);
    if (!pricingAllowed(d)) d.manifest.specVersion = "0.2.5";
  }
  if (!referencesAllowed(d)) d.manifest.specVersion = "0.2.6";
  if (!budgetsAllowed(d)) d.manifest.specVersion = minimumBudgetSpec(d.rules);
  d.pages = parse("pages", item.name, item.pages);
  d.flows.start = "step0";
  d.pages.forEach((page, i) => {
    d.flows.nodes.push({
      type: "page",
      page: page.id,
      id: "step" + i,
      out: {
        ...(i ? { back: "step" + (i - 1) } : {}),
        confirm: i + 1 < d.pages.length ? "step" + (i + 1) : "finish",
      },
    });
  });
  d.flows.nodes.push({ id: "finish", type: "end", result: "created" });
  if ("flows" in item) d.flows = parse("flows", item.name, item.flows);
  if (!cardFeaturesAllowed(d)) d.manifest.specVersion = minimumCardSpec(d);
  if (!groupsAllowed(d)) d.manifest.specVersion = "0.2.11";
  if (!exclusionsAllowed(d)) d.manifest.specVersion = "0.2.12";
  if (!prerequisitesAllowed(d)) d.manifest.specVersion = "0.2.13";
  if (!thresholdsAllowed(d)) d.manifest.specVersion = "0.2.14";
  if (!pairsAllowed(d)) d.manifest.specVersion = "0.2.15";
  if (!decksAllowed(d)) d.manifest.specVersion = minimumDeckSpec(d);
  if (d.flows.subflows) d.manifest.specVersion = "0.2.23";
  if (d.rules.growth) d.manifest.specVersion = "0.2.24";
  if (d.flows.instances) d.manifest.specVersion = "0.2.25";
  if (d.rules.growth?.targets.some((t) => t.check))
    d.manifest.specVersion = "0.2.27";
  if (!generatorsAllowed(d)) d.manifest.specVersion = "0.2.29";
  p.layout = arrange(d);
  return p;
}
