import { ExtensionInput, loadLayer } from "./layerArchive";
import { loadMod } from "./loader";
import type { Lock } from "./contracts";

export type Preset = Lock & {
  kind?: "base" | "combination" | "extension";
  file: string;
  name: string;
  description: string;
  cover?: string;
};
const local = (s: unknown, ext: string) =>
  typeof s === "string" &&
  /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-z0-9]+$/.test(s) &&
  s.endsWith(ext);
export async function presets(signal?: AbortSignal) {
  const response = await fetch("./catalog.json", { cache: "no-store", signal });
  if (!response.ok) throw Error("目录读取失败");
  const list = await response.json();
  if (
    !Array.isArray(list) ||
    !list.every(
      (p) =>
        p &&
        local(p.file, ".trpgmod") &&
        (p.kind === undefined ||
          ["base", "combination", "extension"].includes(p.kind)) &&
        [p.name, p.description, p.id, p.version, p.digest].every(
          (s) => typeof s === "string",
        ) &&
        /^[a-f0-9]{64}$/.test(p.digest) &&
        (!p.cover || local(p.cover, ".svg") || local(p.cover, ".png")),
    )
  )
    throw Error("目录格式有误");
  return {
    list: list as Preset[],
    skipped: Number(response.headers.get("X-TCW-Skipped")),
  };
}
const mismatch = "预设目录与包内容不一致，请刷新或联系维护者。";
const matches = (source: Preset, lock: Lock) =>
  source.digest === lock.digest &&
  source.id === lock.id &&
  source.version === lock.version;
async function bytesOf(source: Preset, signal?: AbortSignal) {
  const response = await fetch("./" + source.file, { signal });
  if (!response.ok) throw Error("规则包文件读取失败");
  return new Uint8Array(await response.arrayBuffer());
}
export async function presetExtension(source: Preset, signal?: AbortSignal) {
  if (source.kind !== "extension") throw Error("请从扩展预设中选择。");
  const layer = await loadLayer(await bytesOf(source, signal));
  if (!matches(source, layer.lock)) throw Error(mismatch);
  return layer;
}
export async function inspectPackage(
  source: File | Preset,
  signal?: AbortSignal,
) {
  let bytes: Uint8Array;
  if (source instanceof File) {
    if (source.size > 12_000_000) throw Error("规则包超过 12 MB");
    bytes = new Uint8Array(await source.arrayBuffer());
  } else {
    if (source.kind === "extension")
      throw new ExtensionInput(await presetExtension(source, signal));
    bytes = await bytesOf(source, signal);
  }
  const mod = await loadMod(bytes).catch((e) => {
    if (!(source instanceof File) && e instanceof ExtensionInput)
      throw Error(mismatch);
    throw e;
  });
  if (
    !(source instanceof File) &&
    (!matches(source, mod.lock) ||
      !!mod.lock.recipe !== (source.kind === "combination"))
  )
    throw Error(mismatch);
  return { bytes, mod };
}
