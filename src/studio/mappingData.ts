import { useEffect, useState } from "react";
import type { Definition } from "../contracts";
import { choiceGroup } from "../mechanics";
import type { TemplateInfo, TemplateField } from "../pdf";
import { reviewBindings, type Binding } from "../pdfPlan";
import { requireSpec, type Project } from "./project";

export function useTemplate(p: Project) {
  const { template } = p;
  const [result, setResult] = useState<{
    bytes: Uint8Array;
    info?: TemplateInfo;
    error?: string;
  }>();
  useEffect(() => {
    let stale = false;
    setResult(undefined);
    if (!template.length) return;
    import("../pdf")
      .then((lib) => lib.templateInfo(template))
      .then((info) => {
        if (!stale) setResult({ bytes: template, info });
      })
      .catch((e) => {
        if (!stale)
          setResult({ bytes: template, error: "模板无法读取 · " + e.message });
      });
    return () => {
      stale = true;
    };
  }, [template]);
  const current = result?.bytes === template ? result : undefined;
  const info = current?.info;
  const review = info && reviewBindings(info.fields, p.def.pdf.bindings);
  return {
    info,
    review,
    issue: current?.error || review?.issue,
    pending: !!template.length && !current,
  };
}

export const sourceId = (b?: Binding) =>
  b?.type === "checkbox" ? b.equals : (b?.source ?? "");

export function mappingSources(d: Definition) {
  const groups = new Map(
    d.model.fields
      .filter((f) => f.type === "choice")
      .map((f) => [f.id, f.label]),
  );
  const texts = d.model.fields
    .filter((f) => f.type !== "choice")
    .map((f) => ({
      id: f.id,
      name: f.label,
      kind: f.type === "text" ? "文本" : "掷骰",
    }));
  for (const s of d.tables.skills)
    texts.push({ id: s.id, name: s.name, kind: "技能" });
  const checks = d.tables.choices.map((s) => ({
    id: s.id,
    name: s.name,
    kind: groups.get(s.group ?? d.rules.choice) ?? "选项",
  }));
  return { texts, checks };
}

export function bindingLabels(
  d: Definition,
  { texts, checks } = mappingSources(d),
) {
  const textNames = new Map(texts.map((v) => [v.id, v.kind + " · " + v.name]));
  const optionNames = new Map(
    checks.map((v) => [v.id, v.kind + " · " + v.name]),
  );
  return new Map(
    d.pdf.bindings.map((b) => {
      const id = sourceId(b);
      return [
        b.field,
        (b.type === "checkbox" ? optionNames : textNames).get(id) ?? id,
      ];
    }),
  );
}

export function bindField(d: Definition, f: TemplateField, id: string) {
  const rows = d.pdf.bindings;
  const i = rows.findIndex((b) => b.field === f.name);
  if (!id) {
    if (i >= 0) rows.splice(i, 1);
    return;
  }
  const common = { field: f.name, readOnly: f.readOnly || !!rows[i]?.readOnly };
  const next: Binding = f.checkbox
    ? { ...common, type: "checkbox", source: choiceGroup(d, id), equals: id }
    : {
        ...common,
        type: d.model.fields.some((v) => v.id === id && v.type === "text")
          ? "text"
          : "integer",
        source: id,
      };
  if (i < 0) rows.push(next);
  else rows[i] = next;
  if (rows.length > 120) requireSpec(d, "0.2.2");
}

export type Spot = {
  field: TemplateField;
  index: number;
  from: "list" | "paper";
};

export function bindingLimit(d: Definition, f: TemplateField) {
  if (!f.name || f.name.length > 500)
    return "字段名称长度超出规约范围，请在原模板中调整。";
  if (
    d.pdf.bindings.length >= 1024 &&
    !d.pdf.bindings.some((b) => b.field === f.name)
  )
    return "已达 1024 个绑定上限。";
  return "";
}
