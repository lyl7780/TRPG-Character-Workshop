// Retain source delimiters alongside the visual lines. Soft wraps belong to
// the appearance only. Concatenating the field values must restore the source.
type TextLine = { ink: string; raw: string };
function wrap(
  value: string,
  width: number,
  measure: (text: string) => number,
  maxLines = Infinity,
) {
  const lines: TextLine[] = [];
  const paragraphs = value.split(/(\r\n?|\n)/);
  const advances = new Map<string, number>();
  for (let i = 0; i < paragraphs.length; i += 2) {
    const paragraph = paragraphs[i],
      delimiter = paragraphs[i + 1] ?? "";
    if (!paragraph) {
      if (lines.length === maxLines) return;
      lines.push({ ink: "", raw: delimiter });
      continue;
    }
    const chars = Array.from(paragraph);
    for (let start = 0; start < chars.length;) {
      if (lines.length === maxLines) return;
      let end = start,
        advance = 0;
      while (end < chars.length) {
        const char = chars[end];
        if (!advances.has(char)) advances.set(char, measure(char));
        const size = advances.get(char)!;
        if (advance + size > width) break;
        advance += size;
        end++;
      }
      if (start === end) return;
      if (end < chars.length) {
        let cut = end;
        while (
          cut > start &&
          ("，。！？；：、）》】〕〉」』”’…,.!?;:)".includes(chars[cut]) ||
            "（《【〔〈「『“‘(".includes(chars[cut - 1]))
        )
          cut--;
        if (cut > start) end = cut;
      }
      const ink = chars.slice(start, end).join("");
      lines.push({ ink, raw: ink + (end === chars.length ? delimiter : "") });
      start = end;
    }
  }
  return lines;
}

export function appearanceLines(
  value: string,
  width: number,
  measure: (text: string) => number,
  maxLines?: number,
) {
  return wrap(value, width, measure, maxLines)?.map((line) => line.ink);
}

export function textPages(
  value: string,
  width: number,
  measure: (text: string) => number,
  perPage: number,
  maxPages: number,
) {
  if (
    !Number.isInteger(perPage) ||
    perPage < 1 ||
    !Number.isInteger(maxPages) ||
    maxPages < 1
  )
    return;
  const lines = wrap(value, width, measure, perPage * maxPages + 1);
  if (!lines) return;
  // One final empty line is already represented by the preceding line break.
  // Avoid an extra page with no value or visible text.
  if (lines.length > 1 && !lines.at(-1)!.raw) lines.pop();
  if (lines.length > perPage * maxPages) return;
  const chunks: Array<{ value: string; appearance: string }> = [];
  for (let start = 0; start < lines.length; start += perPage) {
    const page = lines.slice(start, start + perPage);
    chunks.push({
      value: page.map((x) => x.raw).join(""),
      appearance: page.map((x) => x.ink).join("\n"),
    });
  }
  return chunks;
}
