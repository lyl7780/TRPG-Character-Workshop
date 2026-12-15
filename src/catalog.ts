import { loadMod } from "./loader";
import type { Lock } from "./contracts";

export type Preset = Lock & {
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
export async function inspectPackage(
  source: File | Preset,
  signal?: AbortSignal,
) {
  let bytes: Uint8Array;
  if (source instanceof File) {
    if (source.size > 12_000_000) throw Error("规则包超过 12 MB");
    bytes = new Uint8Array(await source.arrayBuffer());
  } else {
    const response = await fetch("./" + source.file, { signal });
    if (!response.ok) throw Error("规则包文件读取失败");
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const mod = await loadMod(bytes);
  if (
    !(source instanceof File) &&
    (source.digest !== mod.lock.digest ||
      source.id !== mod.lock.id ||
      source.version !== mod.lock.version)
  )
    throw Error("预设目录与包内容不一致，请刷新或联系维护者。");
  return { bytes, mod };
}
