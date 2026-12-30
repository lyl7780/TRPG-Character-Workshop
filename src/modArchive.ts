import { unzipSync } from "fflate";

const nested = /^(?:base|layer-(?:[0-9]|1[01]))\.trpgmod$/;
export function readArchive(
  bytes: Uint8Array,
  kind: "content" | "envelope" | "extension" = "content",
) {
  const layer = kind === "extension";
  if (bytes.length > (layer ? 1_000_000 : 12_000_000))
    throw Error(layer ? "扩展包超过 1 MB" : "MOD_SIZE");
  let size = 0;
  const paths = new Set<string>();
  const files = unzipSync(bytes, {
    filter: (entry) => {
      const key = entry.name;
      size += entry.originalSize;
      if (
        paths.has(key) ||
        paths.size >= 24 ||
        size > (layer ? 2_000_000 : 16_000_000) ||
        !(
          /^[\w-]+(?:\/[\w-]+)*\.(json|pdf)$/.test(key) ||
          (kind === "envelope" && nested.test(key))
        )
      )
        throw Error("MOD_ARCHIVE " + key);
      paths.add(key);
      return true;
    },
  });
  return files;
}
export function readJSON(
  files: Record<string, Uint8Array>,
  path: string,
): unknown {
  if (!files[path]) throw Error("MOD_MISSING " + path);
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(files[path]),
    );
  } catch {
    throw Error("MOD_JSON " + path);
  }
}
export async function packageDigest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const digest = Array.from(new Uint8Array(hash), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  return digest;
}
