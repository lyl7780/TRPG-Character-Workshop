import Ajv from "ajv";
import { type Static } from "@sinclair/typebox";
import { strToU8, zipSync } from "fflate";
import {
  layerSchema,
  combinationSchema,
  type Layer,
  type Mod,
  type Recipe,
  type PackageLock,
} from "./contracts";
import { schemaProblem } from "./schemaProblem";
import {
  layerIssue,
  planLayers,
  type Decision,
  type LayerFile,
} from "./extensionRules";
import { readArchive, readJSON, packageDigest } from "./modArchive";
import { sameRecipe, samePackage } from "./packageLocks";

const ajv = new Ajv({ ownProperties: true });
const checkLayer = ajv.compile<Layer>(layerSchema);
type Header = Static<typeof combinationSchema>;
const checkHeader = ajv.compile<Header>(combinationSchema);
const json = (value: unknown) => strToU8(JSON.stringify(value, null, 2));
const stamp = new Date(2026, 0, 1);

function parseLayer(value: unknown) {
  if (!checkLayer(value)) throw schemaProblem(checkLayer, value, "扩展包");
  const issue = layerIssue(value);
  if (issue) throw Error(issue);
  return value;
}
export function packLayer(value: Layer) {
  const { manifest, changes } = parseLayer(value);
  const header = json(manifest),
    data = json(changes);
  const bytes = zipSync(
    { "manifest.json": header, "changes.json": data },
    { mtime: stamp, level: 6 },
  );
  if (bytes.length > 1_000_000 || header.length + data.length > 2_000_000)
    throw Error("扩展包过大，请减少改动。");
  return bytes;
}
export class ExtensionInput extends Error {
  constructor(public readonly layer: LayerFile) {
    super("这是扩展包。请先在规则库选择对应基础包，再选择「组合扩展」。");
  }
}
export async function loadLayer(bytes: Uint8Array): Promise<LayerFile> {
  const files = readArchive(bytes, "extension");
  const manifest = readJSON(files, "manifest.json");
  if (
    !manifest ||
    typeof manifest !== "object" ||
    !("kind" in manifest) ||
    manifest.kind !== "extension"
  )
    throw Error("请选择独立的扩展包或房规。");
  if (Object.keys(files).length !== 2)
    throw Error("扩展包只能包含清单和 changes.json");
  const content = parseLayer({
    manifest,
    changes: readJSON(files, "changes.json"),
  });
  const { id, version } = content.manifest;
  return {
    ...content,
    bytes,
    lock: { id, version, digest: await packageDigest(bytes) },
  };
}
export type BundleParts = {
  base: Uint8Array;
  layers: LayerFile[];
  resolutions: Decision[];
};
type Files = Record<string, Uint8Array>;
function header(value: unknown) {
  if (!checkHeader(value))
    throw schemaProblem(checkHeader, value, "manifest.json");
  return value;
}
const filename = (i: number) => "layer-" + i + ".trpgmod";
async function readParts(files: Files, recipe: Recipe): Promise<BundleParts> {
  const base = files["base.trpgmod"];
  if (!base || Object.keys(files).length !== recipe.layers.length + 2)
    throw Error("组合包文件清单与实际内容不符");
  const layers: LayerFile[] = [];
  for (let i = 0; i < recipe.layers.length; i++) {
    const bytes = files[filename(i)];
    if (!bytes) throw Error("组合包缺少扩展 · " + filename(i));
    const layer = await loadLayer(bytes);
    if (!samePackage(layer.lock, recipe.layers[i]))
      throw Error("组合包中的扩展顺序或内容摘要不匹配 · " + filename(i));
    layers.push(layer);
  }
  return { base, layers, resolutions: recipe.resolutions };
}
export async function bundleParts(bytes: Uint8Array) {
  const files = readArchive(bytes, "envelope");
  const h = header(readJSON(files, "manifest.json"));
  return readParts(files, h.recipe);
}
const limited = (text: string) => Array.from(text).slice(0, 500).join("");
const versionPair = ({ id, version }: PackageLock) => [id, version];
async function describe(
  base: Mod,
  layers: LayerFile[],
  recipe: Recipe,
): Promise<Header> {
  // Bind the independent identity to the immutable set of extensions and
  // decisions. Changing only the base version keeps the migration path.
  const identity = [
    recipe.base.id,
    recipe.layers.map(versionPair),
    recipe.resolutions.map((d) => [d.key, d.use]),
  ];
  const hash = await packageDigest(json(identity));
  const titles = layers.map((f) => f.manifest.name);
  const chosen = new Set(recipe.resolutions.map((r) => r.use));
  const picked = [base, ...layers]
    .filter((f) => chosen.has(f.lock.id))
    .map((f) => (f === base ? "基础包" : f.manifest.name));
  const outcome = picked.length ? "冲突采用" + picked.join("、") + "。" : "";
  const title =
    titles.length > 2
      ? titles.slice(0, 2).join("、") + " 等 " + titles.length + " 项"
      : titles.join("、");
  const label = limited(
    base.manifest.name +
      " · " +
      title +
      (picked.length ? "（选" + picked.join("、") + "）" : ""),
  );
  return {
    kind: "combination",
    specVersion: "0.2.26",
    id: "combo." + hash,
    version: base.lock.version,
    name: label,
    description: limited(
      outcome +
        "组合 · " +
        titles.join("、") +
        "。" +
        base.manifest.description,
    ),
    recipe,
  };
}

function requirePlan(base: Mod, layers: LayerFile[], decisions: Decision[]) {
  const { merged, recipe, error, order } = planLayers(base, layers, decisions);
  if (!merged || !recipe) throw Error(error ?? "无法合并数据表");
  return { merged, recipe, order };
}
export async function packBundle(
  base: Mod,
  bytes: Uint8Array,
  layers: LayerFile[],
  decisions: Decision[] = [],
) {
  const { order, recipe } = requirePlan(base, layers, decisions);
  if ((await packageDigest(bytes)) !== base.lock.digest)
    throw Error("基础包与锁定版本不符");
  const metadata = await describe(base, order, recipe);
  const parts: Files = {
    "manifest.json": json(metadata),
    "base.trpgmod": bytes,
  };
  for (const [index, layer] of order.entries()) {
    if ((await packageDigest(layer.bytes)) !== layer.lock.digest)
      throw Error("扩展内容与锁定版本不符 · " + layer.lock.id);
    parts[filename(index)] = layer.bytes;
  }
  // The input archives are already compressed. A stable order and timestamp
  // give the same bytes when the same inputs are selected in a different order.
  const result = zipSync(parts, { mtime: stamp, level: 0 });
  if (result.length > 12_000_000)
    throw Error("组合包超过 12 MB，请减少扩展或精简基础包。");
  return result;
}

// Only a plain base can occupy the base slot. The callback is deliberately
// the non-recursive reader, never the public composition dispatcher.
export async function resolveBundle(
  bytes: Uint8Array,
  raw: unknown,
  files: Files,
  plain: (bytes: Uint8Array) => Promise<Mod>,
): Promise<Mod> {
  const claimed = header(raw);
  const parts = await readParts(files, claimed.recipe);
  const base = await plain(parts.base);
  const { merged, recipe, order } = requirePlan(
    base,
    parts.layers,
    parts.resolutions,
  );
  if (!sameRecipe(recipe, claimed.recipe))
    throw Error("组合包的基础包、扩展顺序、冲突选择或内容摘要不匹配");
  const expected = await describe(base, order, recipe);
  const { name, description, id, version } = expected;
  if (
    id !== claimed.id ||
    version !== claimed.version ||
    name !== claimed.name ||
    description !== claimed.description
  )
    throw Error("组合包标识或说明与来源不一致");
  if (order.some((f) => f.lock.id === id) || id === base.lock.id)
    throw Error("组合标识与来源重复");
  const licenses = [
    ...new Set([
      base.manifest.license,
      ...order.map((f) => f.manifest.license),
    ]),
  ];
  const license =
    licenses.length === 1 ? licenses[0] : "各来源许可不同，分享前请分别核对";
  const authors = [
    ...new Set(
      [base.manifest.author, ...order.map((f) => f.manifest.author)].filter(
        (v): v is string => !!v,
      ),
    ),
  ];
  Object.assign(merged.manifest, {
    id,
    version,
    name,
    description,
    license,
    ...(authors.length ? { author: limited(authors.join("、")) } : {}),
  });
  const sources = [base, ...order].map(({ manifest: m }) => ({
    id: m.id,
    name: m.name,
    license: m.license,
    ...(m.author ? { author: m.author } : {}),
    ...(m.kind === "extension" && m.houseRule
      ? { houseRule: true as const }
      : {}),
  }));
  return {
    ...merged,
    sources,
    template: base.template,
    lock: { id, version, digest: await packageDigest(bytes), recipe },
  };
}
