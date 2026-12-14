import { unzipSync } from "fflate";
import { compileModifier } from "./formula";
import { parse, type Mod, type Definition } from "./contracts";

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
  const skill = (id: string) => tables.skills.some((x) => x.id === id);
  const choice = (id: string) => tables.choices.some((x) => x.id === id);
  tables.skills.forEach((s, i) =>
    ref("tables", "skills/" + i + "/id", !field(s.id)),
  );
  const flexible = m.specVersion === "0.2.2";
  const hasRoll = field(r.roll.target)?.type === "roll",
    hasChoice = field(r.choice)?.type === "choice";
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
  ref("tables", "skills", tables.skills.length || (flexible && !r.pool.budget));
  ref("tables", "choices", tables.choices.length || (flexible && !hasChoice));
  ref(
    "pdf",
    "bindings",
    pdf.mode === "none"
      ? flexible && !pdf.bindings.length
      : pdf.bindings.length > 0,
  );
  ref("pdf", "bindings", flexible || pdf.bindings.length <= 120);
  r.effects.forEach((e, i) => {
    ref("rules", "effects/" + i + "/source", choice(e.source));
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
    ref("rules", path + "/identity", !item.identity || choice(item.identity));
    ref("rules", path + "/label", item.label.trim());
    try {
      compileModifier(item);
    } catch (e) {
      throw Error("条件加值「" + item.label + "」 · " + (e as Error).message);
    }
  });
  const inputs = new Set<string>();
  pages.forEach((p, i) =>
    p.components.forEach((c, j) => {
      if (c.type === "summary") return;
      ref(
        "pages",
        i + "/components/" + j + "/bind",
        c.type === "pool"
          ? c.bind === r.pool.id && tables.skills.length > 0
          : c.type === "input"
            ? field(c.bind)?.type === "text"
            : c.type === "roll"
              ? hasRoll && c.bind === r.roll.target
              : hasChoice && c.bind === r.choice,
      );
      inputs.add(c.bind);
    }),
  );
  model.fields.forEach((v, i) => ref("model", "fields/" + i, inputs.has(v.id)));
  ref("manifest", "entries/0/flow", m.entries[0].flow === f.id);
  const lookup = (id: string) => f.nodes.find((n) => n.id === id);
  ref("flows", "start", lookup(f.start)?.type === "page");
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
        ? hasChoice && b.source === r.choice && choice(b.equals)
        : b.type === "integer"
          ? skill(b.source) || (hasRoll && b.source === r.roll.target)
          : field(b.source)?.type === "text",
    );
  });
}

export function readArchive(bytes: Uint8Array) {
  if (bytes.length > 12_000_000) throw Error("MOD_SIZE");
  let size = 0;
  const paths = new Set<string>();
  const files = unzipSync(bytes, {
    filter: (entry) => {
      const key = entry.name;
      size += entry.originalSize;
      if (
        paths.has(key) ||
        paths.size >= 24 ||
        size > 16_000_000 ||
        !/^[\w-]+(?:\/[\w-]+)*\.(json|pdf)$/.test(key)
      )
        throw Error("MOD_ARCHIVE " + key);
      paths.add(key);
      return true;
    },
  });
  return files;
}
export async function loadMod(bytes: Uint8Array): Promise<Mod> {
  const files = readArchive(bytes);
  function read<K extends keyof Definition>(key: K, path: string) {
    if (!files[path]) throw Error("MOD_MISSING " + path);
    let value: unknown;
    try {
      value = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(files[path]),
      );
    } catch {
      throw Error("MOD_JSON " + path);
    }
    return parse(key, path, value);
  }
  const manifest = read("manifest", "manifest.json"),
    p = manifest.files;
  const def = {
    manifest,
    model: read("model", p.model),
    rules: read("rules", p.rules),
    tables: read("tables", p.tables),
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
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const digest = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  return {
    ...def,
    template,
    lock: { id: manifest.id, version: manifest.version, digest },
  };
}
