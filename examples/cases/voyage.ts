import { readFileSync } from "node:fs";
import { chartBook } from "./grid";
import { sail } from "./canvas";

// Same three routes as the grid exercise. Only the template and the long-text
// policy vary. The actual role, dice, purchases, and notes stay in the MOD.
export function voyageBook(appendix = false) {
  const p = chartBook(true);
  p.template = new Uint8Array(readFileSync("examples/cases/voyage.pdf"));
  Object.assign(p.def.manifest, {
    name: "航迹手册 · " + (appendix ? "附页版" : "原版"),
    version: appendix ? "1.1.0" : "1.0.0",
    specVersion: appendix ? "0.2.34" : "0.2.33",
    id: "tcw.practice.voyage",
    description: "原创练习 · 在同一张表单上核对短笔记、超长正文与分享范围。",
  });
  const pdf = p.def.pdf;
  pdf.mode = "editable";
  pdf.bindings = [
    { field: "Crew", type: "text", source: "name" },
    { field: "Post", type: "text", source: "role" },
    { field: "Pilot", type: "checkbox", source: "role", equals: "pilot" },
    { field: "Equipment", type: "text", source: "item" },
    { field: "Signals", type: "text", source: "code" },
    { field: "Morale", type: "integer", source: "morale", readOnly: true },
    { field: "Listen", type: "integer", source: "listen", readOnly: true },
    {
      field: "Notes",
      type: "text",
      source: "notes",
      ...(appendix ? { overflow: "appendix" as const } : {}),
    },
  ];
  return p;
}
export const voyageRoutes = (appendix = false) => sail(voyageBook(appendix));
