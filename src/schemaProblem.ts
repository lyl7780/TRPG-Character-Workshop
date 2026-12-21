import type { ErrorObject, ValidateFunction } from "ajv";

const escapePart = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");
export function pointerParts(path: string) {
  return path
    .split("/")
    .slice(1)
    .map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~"));
}
type Schema = {
  properties?: Record<string, Schema>;
  items?: Schema;
  anyOf?: Schema[];
  const?: unknown;
};
function literals(schema?: Schema): string[] {
  if (!schema) return [];
  if (typeof schema.const === "string" || typeof schema.const === "number")
    return [String(schema.const)];
  return schema.anyOf?.flatMap(literals) ?? [];
}
function read(value: unknown, key: string) {
  if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return;
  return (value as Record<string, unknown>)[key];
}

// AJV reports errors for all alternatives of anyOf. Prefer the one for the
// actual field/node kind over unrelated missing properties of other kinds.
function relevant(check: ValidateFunction, data: unknown) {
  const errors = check.errors!;
  let fallback: ErrorObject | undefined;
  for (const error of errors) {
    if (error.keyword === "anyOf") continue;
    let schema = check.schema as Schema | undefined,
      node = data,
      depth = 0,
      match = true;
    const route = pointerParts(error.schemaPath),
      keys = pointerParts(error.instancePath);
    for (let i = 0; schema && i < route.length - 1; i++) {
      const step = route[i];
      if (step === "properties" || step === "items") {
        schema =
          step === "items" ? schema.items : schema.properties?.[route[++i]];
        node = read(node, keys[depth++]);
      } else if (step === "anyOf") {
        const options: Schema[] = schema.anyOf ?? [];
        const choice: Schema | undefined = options[Number(route[++i])];
        for (const key of ["type", "kind", "mode"]) {
          if (!node || typeof node !== "object" || Array.isArray(node)) break;
          const values = literals(choice?.properties?.[key]);
          if (!values.length) continue;
          const tag = read(node, key);
          if (typeof tag === "string" && values.includes(tag)) break;
          match = false;
          const allowed = [
            ...new Set(options.flatMap((s) => literals(s.properties?.[key]))),
          ];
          if (
            !allowed.some((v) => v === tag) &&
            options.every((s) => s.properties?.[key])
          ) {
            fallback ??= {
              ...error,
              keyword: tag === undefined ? "required" : "enum",
              instancePath:
                keys
                  .slice(0, depth)
                  .map((k) => "/" + escapePart(k))
                  .join("") + (tag === undefined ? "" : "/" + key),
              params:
                tag === undefined
                  ? { missingProperty: key }
                  : { allowedValues: allowed },
            };
          }
          break;
        }
        if (!match) break;
        if (
          error.keyword === "const" &&
          options.length > 1 &&
          literals(schema).length === options.length
        )
          return {
            ...error,
            keyword: "enum",
            params: { allowedValues: literals(schema) },
          };
        schema = choice;
      } else break;
    }
    if (match && error.keyword === "type" && schema?.const === true)
      return { ...error, keyword: "const", params: { allowedValue: true } };
    if (match) return error;
  }
  return fallback ?? errors[0];
}

function describe(e: ErrorObject) {
  const info = e.params;
  switch (e.keyword) {
    case "required":
      return "缺少必需的属性「" + info.missingProperty + "」";
    case "additionalProperties":
      return (
        "无法识别属性「" + String(info.additionalProperty).slice(0, 70) + "」"
      );
    case "enum":
      return "可用值为 " + info.allowedValues.join("、");
    case "const":
      return info.allowedValue === true
        ? "启用时写 true，关闭时省略这个属性"
        : "此处应为 " + String(info.allowedValue);
    case "minimum":
      return "数值不能小于 " + info.limit;
    case "maximum":
      return "数值不能大于 " + info.limit;
    case "minLength":
      return "请至少填写 " + info.limit + " 个字符";
    case "maxLength":
      return "最多填写 " + info.limit + " 个字符";
    case "maxItems":
      return "列表最多允许 " + info.limit + " 项";
    case "minItems":
      return "列表至少需要 " + info.limit + " 项";
    case "type":
      return (
        "这里需要" +
        (
          {
            string: "文本",
            number: "数字",
            integer: "整数",
            object: "对象",
            array: "列表",
            boolean: "布尔值 true 或 false",
          } as Record<string, string>
        )[info.type]
      );
    case "not":
      return "此标识为保留名称，请换用其他标识";
    case "pattern":
      return "内容格式有误，请核对标识、版本号或文件路径的写法";
    default:
      return "这项内容不符合当前规约";
  }
}

// Outline named containers on the failing path. Do not copy custom column
// values, form contents, or the selected file into a diagnostic.
export function locationNames(data: unknown, pointer: string) {
  const names: Record<number, string> = {};
  const keys = pointerParts(pointer);
  let cursor = data;
  for (let i = 0; i < keys.length; i++) {
    const container = cursor;
    cursor = read(cursor, keys[i]);
    if (!Array.isArray(container) || !cursor) continue;
    const label =
      read(cursor, "label") ?? read(cursor, "title") ?? read(cursor, "name");
    if (typeof label === "string" && label.trim()) {
      const short = label.trim().replace(/\s+/g, " ");
      names[i] = short.length > 32 ? short.slice(0, 31) + "…" : short;
    }
  }
  return names;
}
// Keep the established MOD_SCHEMA prefix for package consumers.
export class SchemaProblem extends Error {
  constructor(
    readonly file: string,
    readonly pointer: string,
    readonly reason: string,
    readonly names: Record<number, string> = {},
  ) {
    super("MOD_SCHEMA " + file + "#" + pointer + " · " + reason);
  }
}
export function schemaProblem(
  check: ValidateFunction,
  data: unknown,
  file: string,
  prefix = "",
) {
  const issue = relevant(check, data);
  const key = issue.params.missingProperty ?? issue.params.additionalProperty;
  const pointer =
    prefix +
    issue.instancePath +
    (typeof key === "string" ? "/" + escapePart(key) : "");
  return new SchemaProblem(
    file,
    pointer,
    describe(issue),
    locationNames(prefix === "/def" ? { def: data } : data, pointer),
  );
}
