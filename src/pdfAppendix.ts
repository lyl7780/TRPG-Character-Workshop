import {
  type PDFDocument,
  type PDFFont,
  type PDFTextField,
  rgb,
  PDFName,
  PDFHexString,
} from "pdf-lib";
import { textPages } from "./pdfText";

export const maxAppendixPages = 64;
const width = 595.28,
  height = 841.89;
const margin = 42;
const body = {
  x: margin + 12,
  y: 87,
  width: width - 2 * margin - 24,
  height: 599,
};
const fontSize = 12;
const ink = rgb(0.086, 0.168, 0.226),
  teal = rgb(0.025, 0.365, 0.356),
  muted = rgb(0.282, 0.365, 0.41),
  rule = rgb(0.76, 0.815, 0.825),
  wash = rgb(0.922, 0.963, 0.959);
export const appendixParts = (
  value: string,
  font: PDFFont,
  remaining: number,
) => {
  const lineHeight = Math.ceil(
    Math.max(font.heightAtSize(fontSize) * 1.2, fontSize * 1.35),
  );
  return textPages(
    value,
    body.width - 12,
    (c) => font.widthOfTextAtSize(c, fontSize),
    Math.floor((body.height - 12) / lineHeight),
    remaining,
  );
};

export type Appendix = {
  field: string;
  marker: string;
  reason: "length" | "area";
  original: number[];
  entries: { field: string; page: number }[];
};
export function appendixMarkers(first: number, last: number) {
  return [
    ...new Set([
      first === last
        ? "详见第 " + first + " 页"
        : "详见第 " + first + "-" + last + " 页",
      "见第 " + first + " 页",
      "见" + first + "页",
      "P" + first,
    ]),
  ];
}
export function appendixName(names: Set<string>, index: number, part: number) {
  const base = "TCW_Appendix_" + index + "_" + part;
  let name = base;
  for (let i = 1; names.has(name); i++) name = base + "_" + i;
  names.add(name);
  return name;
}

// A new terminal field per page keeps values, read-only flags, and editing
// independent even when the source field has multiple widgets.
export function addAppendixPage(
  pdf: PDFDocument,
  font: PDFFont,
  support: Set<number>,
  info: {
    name: string;
    label: string;
    origin: number;
    index: number;
    part: number;
    count: number;
    readOnly: boolean;
  },
): PDFTextField {
  const { name, label, origin, index, part, count, readOnly } = info;
  const page = pdf.addPage([width, height]);
  const number = pdf.getPageCount();
  const right = width - margin;
  const draw = (
    text: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    alignRight = false,
  ) => {
    page.drawText(text, {
      font,
      x: alignRight ? x - font.widthOfTextAtSize(text, size) : x,
      y,
      size,
      color,
    });
  };
  const divider = (y: number) =>
    page.drawLine({
      start: { x: margin, y },
      end: { x: right, y },
      color: rule,
      thickness: 0.8,
    });
  const title = label.trim().replace(/\s+/g, " ");
  const safe = title && [...title].every((c) => support.has(c.codePointAt(0)!));
  const size =
    safe &&
    [20, 18, 16, 14, 12].find(
      (pt) => font.widthOfTextAtSize(title, pt) <= right - margin,
    );
  const pad = (n: number) => String(n).padStart(2, "0");
  page.drawRectangle({
    x: margin,
    y: height - 57,
    width: 4,
    height: 16,
    color: teal,
  });
  draw("文字附页   /   " + pad(index), margin + 12, height - 53, 11, teal);
  draw("原表第 " + origin + " 页", right, height - 53, 11, muted, true);
  divider(height - 69);
  draw(
    size ? title : "附页正文 " + pad(index),
    margin,
    height - 101,
    size || 20,
  );
  const state = readOnly ? "只读" : "可填写";
  page.drawRectangle({
    x: margin,
    y: height - 136,
    width: right - margin,
    height: 23,
    color: wash,
  });
  draw(
    "本项第 " + part + " / " + count + " 页     ·     " + state,
    margin + 10,
    height - 128,
    10,
    teal,
  );
  if (count > 1)
    draw(
      part < count ? "下页继续" : "本项结束",
      right - 10,
      height - 128,
      10,
      teal,
      true,
    );
  page.drawRectangle({
    x: margin,
    y: body.y - 10,
    width: right - margin,
    height: body.height + 20,
    borderColor: rule,
    borderWidth: 0.8,
  });
  divider(59);
  draw(
    readOnly ? "正文来自角色档的导出内容" : "修改表单后请在阅读器中另存副本",
    margin,
    39,
    10,
    muted,
  );
  draw("第 " + number + " 页", right, 39, 10, ink, true);
  const field = pdf.getForm().createTextField(name);
  field.enableMultiline();
  field.addToPage(page, { ...body, borderWidth: 0, textColor: ink, font });
  if (readOnly) field.enableReadOnly();
  const caption = (size ? title : "附页 " + index) + " · " + part + "/" + count;
  field.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(caption));
  return field;
}
