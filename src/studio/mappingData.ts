import { useEffect, useState } from "react";
import type { Definition } from "../contracts";
import {
  numericRows,
  numericLabel,
  optionEntries,
  optionKey,
  sourceTable,
} from "../data";
import type { TemplateInfo, TemplateField } from "../pdf";
import { poolRules } from "../mechanics";
import {
  poolLabels,
  poolValueKey,
  type PoolValue,
  reviewBindings,
  type Binding,
} from "../pdfPlan";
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
  const review = info && reviewBindings(info.fields, p.def.pdf.bindings, p.def);
  return {
    info,
    review,
    issue: current?.error || review?.issue,
    pending: !!template.length && !current,
  };
}

export const sourceId = (b?: Binding) =>
  b?.type === "checkbox"
    ? optionKey(b.source, b.equals)
    : b?.poolValue
      ? poolValueKey(b.source, b.poolValue)
      : b?.column
        ? optionKey(b.source, b.column)
        : (b?.source ?? "");

export function inputLimit(f: TemplateField) {
  const max = f.maxLength;
  const usual = f.multiline ? 500 : 50;
  return max && Number.isInteger(max) && max > 0 ? Math.min(max, usual) : usual;
}
export function mappingSources(d: Definition) {
  const texts: { id: string; name: string; kind: string }[] = [];
  for (const f of d.model.fields) {
    if (f.type === "choice" && !d.tables.collections) continue;
    texts.push({
      id: f.id,
      name: f.label,
      kind:
        f.type === "text" ? "文本" : f.type === "choice" ? "选择结果" : "掷骰",
    });
    if (f.type === "choice")
      for (const c of sourceTable(d, f.id)?.columns ?? []) {
        if (c.shown !== false)
          texts.push({
            id: optionKey(f.id, c.id),
            name: f.label + " · " + c.label,
            kind: "选择结果",
          });
      }
  }
  for (const s of numericRows(d))
    texts.push({ id: s.id, name: numericLabel(d, s.id), kind: "数值项" });
  if (d.tables.collections)
    for (const pool of poolRules(d.rules)) {
      for (const key of Object.keys(poolLabels) as PoolValue[])
        texts.push({
          id: poolValueKey(pool.id, key),
          name: pool.label + " · " + poolLabels[key],
          kind: "点数池",
        });
    }
  const checks = optionEntries(d).map((o) => ({
    id: o.key,
    name: o.name,
    kind: o.group,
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
  const [source, part, metric] = id.split(":");
  const pool =
    !f.checkbox &&
    source === "pool" &&
    metric &&
    Object.hasOwn(poolLabels, metric);
  if (pool) requireSpec(d, "0.2.21");
  const next: Binding = pool
    ? {
        ...common,
        type: "integer",
        source: part,
        poolValue: metric as PoolValue,
      }
    : f.checkbox
      ? { ...common, type: "checkbox", source, equals: part }
      : {
          ...common,
          type: d.model.fields.some((v) => v.id === source && v.type !== "roll")
            ? "text"
            : "integer",
          source,
          ...(part ? { column: part } : {}),
        };
  const old = rows[i];
  if (old?.type === "text" && next.type === "text" && old.overflow)
    next.overflow = old.overflow;
  if (i < 0) rows.push(next);
  else rows[i] = next;
  if (rows.length > 120) requireSpec(d, "0.2.2");
}

export function setAppendix(d: Definition, name: string, enabled: boolean) {
  const b = d.pdf.bindings.find((v) => v.field === name);
  if (!b || b.type !== "text") return;
  if (enabled) {
    requireSpec(d, "0.2.34");
    b.overflow = "appendix";
  } else delete b.overflow;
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
