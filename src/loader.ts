import { readArchive, readJSON as jsonFile, packageDigest } from "./modArchive";
import { resolveBundle, ExtensionInput, loadLayer } from "./layerArchive";
export { readArchive } from "./modArchive";
import { growthProblem } from "./growth";
import { subflowIssues } from "./subflows";
import {
  rollRules,
  poolRules,
  originalDice,
  diceRange,
  poolProblem,
  budgetsAllowed,
} from "./mechanics";
import {
  dataIssue,
  numericRows,
  optionsFor,
  sourceTable,
  selectionIssue,
} from "./data";
import { decodeRules, decodeTables } from "./wire";
import { modifierPlan, referencesAllowed } from "./derivation";
import {
  fieldLimitIssue,
  appendixIssue,
  parse,
  usesTables,
  type Mod,
  type Definition,
} from "./contracts";
import { pricingAllowed } from "./pricing";
import { cardFeaturesAllowed, requirementIssues } from "./characterTests";
import { sheetIssues } from "./characterSheet";
import { branchIssues } from "./routes";
import { lookupProblem } from "./lookup";
import { groupProblem, groupsAllowed } from "./choiceGroups";
import { exclusiveProblem, exclusionsAllowed } from "./exclusions";
import { prerequisitesAllowed } from "./prerequisites";
import { prerequisiteProblem } from "./prerequisiteChecks";
import { thresholdsAllowed } from "./thresholds";
import { thresholdProblem } from "./thresholdChecks";
import { pairProblem, pairsAllowed, rollTargets } from "./dicePair";
import { generationIssue, generatorsAllowed } from "./generation";
import { deckProblem, decksAllowed } from "./deck";

export function validate(d: Definition) {
  const { manifest: m, model, tables, rules: r, flows: f, pages, pdf } = d;
  function ref(file: keyof Definition, location: string, valid: unknown) {
    if (!valid)
      throw new Error(
        "MOD_REF " +
          (file === "manifest" ? "manifest.json" : m.files[file]) +
          "#/" +
          location,
      );
  }
  function unique(file: keyof Definition, path: string, items: string[]) {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      ref(file, path + i, !seen.has(item));
      seen.add(item);
    });
  }
  const appendix = appendixIssue(d);
  if (appendix)
    throw Error(
      "MOD_REF " +
        m.files.pdf +
        "#/bindings/" +
        appendix.index +
        "/overflow · " +
        appendix.message,
    );
  const issue = growthProblem(d);
  if (issue) throw Error("MOD_REF " + m.files.rules + "#/growth · " + issue);
  const callIssue = subflowIssues(d)[0];
  if (callIssue)
    throw Error(
      "MOD_REF " +
        (callIssue.page ? m.files.pages : m.files.flows) +
        "#/subflows · " +
        callIssue.message,
    );
  const native = usesTables(m.specVersion);
  ref("manifest", "specVersion", pricingAllowed(d));
  ref("manifest", "specVersion", referencesAllowed(d));
  ref("manifest", "specVersion", budgetsAllowed(d));
  ref("manifest", "specVersion", cardFeaturesAllowed(d));
  ref("manifest", "specVersion", groupsAllowed(d));
  ref("manifest", "specVersion", exclusionsAllowed(d));
  ref("manifest", "specVersion", prerequisitesAllowed(d));
  ref("manifest", "specVersion", thresholdsAllowed(d));
  ref("manifest", "specVersion", pairsAllowed(d));
  ref("manifest", "specVersion", generatorsAllowed(d));
  ref("manifest", "specVersion", decksAllowed(d));
  const fieldIssue = fieldLimitIssue(d);
  if (fieldIssue) throw Error(fieldIssue);
  ref("rules", "roll/pair", !r.inactiveRoll || !r.roll.pair);
  const numbers = numericRows(d);
  ref("manifest", "specVersion", native === !!tables.collections);
  if (native) {
    ref(
      "tables",
      "collections",
      !tables.skills.length && !tables.choices.length,
    );
    const issue = dataIssue(d);
    if (issue) throw Error(issue);
    ref(
      "rules",
      "rolls",
      !r.inactiveRoll ||
        (!r.extraRolls?.length && !model.fields.some((f) => f.type === "roll")),
    );
    ref(
      "rules",
      "pools",
      !r.inactivePool ||
        (!r.extraPools?.length &&
          !r.pool.budget &&
          !r.pool.targets &&
          !r.pool.activeWhen &&
          !r.pool.budgetRecords &&
          !r.pool.limits &&
          !r.pool.budgetRoll &&
          !r.pool.extraBudgetRolls &&
          !r.pool.jointCosts &&
          !r.pool.pricing),
    );
  } else {
    ref(
      "manifest",
      "specVersion",
      !model.nameField &&
        !model.subtitleField &&
        !r.inactivePool &&
        !r.inactiveRoll &&
        !model.fields.some(
          (f) =>
            f.type === "choice" &&
            (f.table || f.minSelections || f.maxSelections),
        ) &&
        !r.effects.some((e) => e.field) &&
        !r.modifiers?.some((v) => v.selected) &&
        !pdf.bindings.some((b) => b.type !== "checkbox" && b.column) &&
        ![r.pool, ...(r.extraPools ?? [])].some(
          (p) => !!p.table || (p.targets?.length ?? 0) > 120,
        ),
    );
  }
  unique(
    "model",
    "fields/",
    model.fields.map((x) => x.id),
  );
  unique(
    "tables",
    "skills/",
    tables.skills.map((x) => x.id),
  );
  unique(
    "tables",
    "choices/",
    tables.choices.map((x) => x.id),
  );
  unique(
    "flows",
    "nodes/",
    f.nodes.map((x) => x.id),
  );
  unique(
    "pages",
    "",
    pages.map((x) => x.id),
  );
  unique(
    "pdf",
    "bindings/",
    pdf.bindings.map((x) => x.field),
  );
  const field = (id: string) => model.fields.find((x) => x.id === id);
  const skill = (id: string) => numbers.some((x) => x.id === id);
  const choice = (id: string) => tables.choices.some((x) => x.id === id);
  tables.skills.forEach((s, i) =>
    ref("tables", "skills/" + i + "/id", !field(s.id)),
  );
  ref(
    "model",
    "nameField",
    !model.nameField || field(model.nameField)?.type === "text",
  );
  ref(
    "model",
    "subtitleField",
    !model.subtitleField || !!field(model.subtitleField),
  );
  const multi = native || m.specVersion === "0.2.3";
  const flexible = multi || m.specVersion === "0.2.2";
  const rolls = rollRules(r);
  const pools = poolRules(r);
  if (
    r.extraRolls ||
    r.extraPools ||
    r.pool.targets ||
    r.roll.rerolls !== undefined ||
    r.roll.keep ||
    r.roll.skill ||
    !originalDice.test(r.roll.expression) ||
    r.modifiers?.some((v) => v.rollTarget || v.pool) ||
    tables.choices.some((c) => c.group)
  )
    ref("manifest", "specVersion", multi);
  unique(
    "rules",
    "rolls/id/",
    rolls.map((v) => v.id),
  );
  unique(
    "rules",
    "rolls/target/",
    rolls.map((v) => v.target),
  );
  unique(
    "rules",
    "pools/id/",
    pools.map((v) => v.id),
  );
  rolls.forEach((v, i) => {
    const path = i ? "extraRolls/" + (i - 1) : "roll";
    if (native || i || v.skill)
      ref("rules", path + "/target", field(v.target)?.type === "roll");
    const issue = pairProblem(d, v);
    if (issue) throw Error("标签双骰 · " + issue);
    if (rollTargets(v).length) {
      if (v.skill) ref("rules", path + "/skill", skill(v.skill));
      ref(
        "rules",
        path + "/id",
        !choice(v.id) && !r.modifiers?.some((m) => m.id === v.id),
      );
    }
    try {
      diceRange(v.expression);
    } catch (e) {
      throw Error("骰点公式 · " + (e as Error).message);
    }
  });
  pools.forEach((p, i) => {
    const path = i ? "extraPools/" + (i - 1) : "pool";
    ref(
      "rules",
      path + "/table",
      !p.table ||
        tables.collections?.some(
          (t) => t.id === p.table && t.kind === "numbers" && !t.noAllocation,
        ),
    );
    const allowed = new Set(
      numericRows(d, p.table, "allocation").map((row) => row.id),
    );
    unique("rules", path + "/targets/", p.targets?.map((t) => t.skill) ?? []);
    p.targets?.forEach((t, j) =>
      ref("rules", path + "/targets/" + j, allowed.has(t.skill)),
    );
    if (multi) {
      const issue = poolProblem(d, p);
      if (issue) throw Error(issue);
    }
  });
  tables.choices.forEach((c, i) => {
    if (c.group)
      ref(
        "tables",
        "choices/" + i + "/group",
        field(c.group)?.type === "choice",
      );
  });
  model.fields.forEach((v, i) => {
    if (v.type === "choice" && v.groupBy) {
      const problem = groupProblem(d, v);
      if (problem)
        throw Error(
          "MOD_REF " +
            m.files.model +
            "#/fields/" +
            i +
            "/groupBy · " +
            problem,
        );
    }
    if (v.type === "choice" && v.exclusive) {
      const problem = exclusiveProblem(d, v);
      if (problem)
        throw Error(
          "MOD_REF " +
            m.files.model +
            "#/fields/" +
            i +
            "/exclusive · " +
            problem,
        );
    }
    if (v.type === "choice" && v.prerequisites) {
      const problem = prerequisiteProblem(d, v);
      if (problem)
        throw Error(
          "MOD_REF " +
            m.files.model +
            "#/fields/" +
            i +
            "/prerequisites · " +
            problem,
        );
    }
    if (v.type === "choice" && v.thresholds) {
      const issue = thresholdProblem(d, v);
      if (issue)
        throw Error(
          "MOD_REF " +
            m.files.model +
            "#/fields/" +
            i +
            "/thresholds · " +
            issue,
        );
    }
    if (v.type === "choice" && v.generator) {
      const issue = generationIssue(d, v);
      if (issue)
        throw Error(
          "MOD_REF " +
            m.files.model +
            "#/fields/" +
            i +
            "/generator · " +
            issue.message,
        );
    }
    if (v.type === "choice" && v.deck) {
      const error = deckProblem(d, v);
      if (error)
        throw Error(
          "MOD_REF " + m.files.model + "#/fields/" + i + "/deck · " + error,
        );
    }
    if (v.type === "choice" && v.lookup) {
      const problem = lookupProblem(d, v);
      if (problem)
        throw Error(
          "MOD_REF " + m.files.model + "#/fields/" + i + "/lookup · " + problem,
        );
    }
    if (v.type === "choice")
      ref(
        "model",
        "fields/" + i + "/id",
        (multi || v.id === r.choice) && !selectionIssue(d, v),
      );
    if (v.type === "roll")
      ref(
        "model",
        "fields/" + i + "/id",
        rolls.some((t) => t.target === v.id),
      );
  });
  const hasRoll = field(r.roll.target)?.type === "roll",
    hasChoice = field(r.choice)?.type === "choice";
  if (!native) {
    ref(
      "rules",
      "roll/target",
      hasRoll ||
        (flexible &&
          !field(r.roll.target) &&
          !model.fields.some((f) => f.type === "roll")),
    );
    ref(
      "rules",
      "choice",
      hasChoice ||
        (flexible &&
          !field(r.choice) &&
          !model.fields.some((f) => f.type === "choice")),
    );
    ref("tables", "skills", numbers.length || (flexible && !r.pool.budget));
    ref("tables", "choices", tables.choices.length || (flexible && !hasChoice));
  }
  ref(
    "pdf",
    "bindings",
    pdf.mode === "none"
      ? flexible && !pdf.bindings.length
      : pdf.bindings.length > 0,
  );
  ref("pdf", "bindings", flexible || pdf.bindings.length <= 120);
  r.effects.forEach((e, i) => {
    ref(
      "rules",
      "effects/" + i + "/source",
      native
        ? e.field && optionsFor(d, e.field).some((row) => row.id === e.source)
        : choice(e.source),
    );
    ref("rules", "effects/" + i + "/target", skill(e.target));
  });
  if (
    r.modifiers ||
    pages.some((p) => p.columns) ||
    f.nodes.some((n) => n.type === "notice")
  )
    ref("manifest", "specVersion", m.specVersion !== "0.1.0");
  if (
    pages.some(
      (p) =>
        p.navigation || p.components.some((c) => c.type === "input" && c.wide),
    )
  )
    ref("manifest", "specVersion", m.specVersion === "0.2.1" || flexible);
  unique(
    "rules",
    "modifiers/",
    (r.modifiers ?? []).map((item) => item.id),
  );
  r.modifiers?.forEach((item, i) => {
    const path = "modifiers/" + i;
    ref("rules", path + "/id", !choice(item.id));
    ref("rules", path + "/target", skill(item.target));
    ref(
      "rules",
      path + "/identity",
      !item.identity || (!native && choice(item.identity)),
    );
    const selected = item.selected;
    ref(
      "rules",
      path + "/selected",
      !selected ||
        optionsFor(d, selected.field).some((row) => row.id === selected.row),
    );
    ref("rules", path + "/label", item.label.trim());
    ref(
      "rules",
      path + "/rollTarget",
      !item.rollTarget || field(item.rollTarget)?.type === "roll",
    );
    ref(
      "rules",
      path + "/pool",
      !item.pool || pools.some((p) => p.id === item.pool),
    );
  });
  modifierPlan(d, numbers);
  const layoutIssue = sheetIssues(d)[0];
  if (layoutIssue)
    throw Error(
      "MOD_REF " +
        m.files.model +
        "#/sheet/sections/" +
        layoutIssue.index +
        " · " +
        layoutIssue.message,
    );
  const checkIssue = requirementIssues(d)[0];
  if (checkIssue)
    throw Error(
      "MOD_REF " +
        m.files.rules +
        "#/validation/checks/" +
        checkIssue.index +
        " · " +
        checkIssue.message,
    );
  const inputs = new Set<string>();
  pages.forEach((p, i) =>
    p.components.forEach((c, j) => {
      if (c.type === "summary") return;
      ref(
        "pages",
        i + "/components/" + j + "/bind",
        c.type === "pool"
          ? pools.some((v) => v.id === c.bind) && numbers.length > 0
          : c.type === "input"
            ? field(c.bind)?.type === "text"
            : c.type === "roll"
              ? field(c.bind)?.type === "roll"
              : field(c.bind)?.type === "choice",
      );
      if (c.type !== "pool") inputs.add(c.bind);
    }),
  );
  model.fields.forEach((v, i) => ref("model", "fields/" + i, inputs.has(v.id)));
  ref("manifest", "entries/0/flow", m.entries[0].flow === f.id);
  const lookup = (id: string) => f.nodes.find((n) => n.id === id);
  ref("flows", "start", lookup(f.start)?.type === "page");
  const branchIssue = branchIssues(d)[0];
  if (branchIssue)
    throw Error(
      "MOD_REF " +
        m.files.flows +
        "#/nodes/" +
        f.nodes.findIndex((n) => n.id === branchIssue.node) +
        " · " +
        branchIssue.message,
    );
  f.nodes.forEach((n, i) => {
    if (n.type === "notice")
      ref("flows", "nodes/" + i, n.title.trim() && n.body.trim());
    if (n.type === "page")
      ref(
        "flows",
        "nodes/" + i + "/page",
        pages.some((p) => p.id === n.page),
      );
    if (n.type === "validate")
      ref("flows", "nodes/" + i + "/rule", n.rule === r.validation.id);
    if (n.type !== "end")
      for (const [k, v] of Object.entries(n.out))
        ref("flows", "nodes/" + i + "/out/" + k, lookup(v));
  });
  const seen = new Set([f.start]);
  for (const cur of seen) {
    const n = lookup(cur)!;
    if (n.type !== "end")
      Object.values(n.out).forEach((dest) => seen.add(dest));
  }
  ref(
    "flows",
    "nodes",
    seen.size === f.nodes.length && f.nodes.some((n) => n.type === "end"),
  );
  pdf.bindings.forEach((b, i) => {
    ref(
      "pdf",
      "bindings/" + i + "/source",
      b.type === "checkbox"
        ? field(b.source)?.type === "choice" &&
            optionsFor(d, b.source).some((r) => r.id === b.equals)
        : b.poolValue
          ? b.type === "integer" &&
            !b.column &&
            pools.some((p) => p.id === b.source) &&
            d.pages.some((p) =>
              p.components.some(
                (c) => c.type === "pool" && c.bind === b.source,
              ),
            )
          : b.type === "integer"
            ? !b.column && (skill(b.source) || field(b.source)?.type === "roll")
            : native && field(b.source)?.type === "choice"
              ? !b.column ||
                sourceTable(d, b.source)?.columns.some(
                  (c) => c.id === b.column && c.shown !== false,
                )
              : !b.column && field(b.source)?.type === "text",
    );
  });
}

export async function loadMod(bytes: Uint8Array): Promise<Mod> {
  const files = readArchive(bytes, "envelope");
  const raw = jsonFile(files, "manifest.json");
  if (raw && typeof raw === "object" && "kind" in raw) {
    if (raw.kind === "combination") {
      const result = await resolveBundle(bytes, raw, files, loadBase);
      validate(result);
      return result;
    }
    if (raw.kind === "extension")
      throw new ExtensionInput(await loadLayer(bytes));
  }
  if (Object.keys(files).some((name) => name.endsWith(".trpgmod")))
    throw Error("MOD_ARCHIVE 基础包不能嵌入规则包");
  return loadBase(bytes, files);
}
async function loadBase(
  bytes: Uint8Array,
  files = readArchive(bytes),
): Promise<Mod> {
  const readJSON = (path: string) => jsonFile(files, path);
  function read<K extends keyof Definition>(key: K, path: string) {
    return parse(key, path, readJSON(path));
  }
  const manifest = read("manifest", "manifest.json"),
    p = manifest.files;
  const def = {
    manifest,
    model: read("model", p.model),
    rules: usesTables(manifest.specVersion)
      ? decodeRules(readJSON(p.rules), p.rules)
      : read("rules", p.rules),
    tables: usesTables(manifest.specVersion)
      ? decodeTables(readJSON(p.tables), p.tables)
      : read("tables", p.tables),
    pages: read("pages", p.pages),
    flows: read("flows", p.flows),
    pdf: read("pdf", p.pdf),
  };
  validate(def);
  const template =
    def.pdf.mode === "none" ? new Uint8Array() : files[def.pdf.template];
  if (
    def.pdf.mode !== "none" &&
    (!template || new TextDecoder().decode(template.slice(0, 5)) !== "%PDF-")
  )
    throw Error("PDF_UNSUPPORTED " + def.pdf.template);
  const digest = await packageDigest(bytes);
  return {
    ...def,
    template,
    lock: { id: manifest.id, version: manifest.version, digest },
  };
}
