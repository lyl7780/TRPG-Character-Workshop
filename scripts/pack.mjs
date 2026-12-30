import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync, strFromU8 } from "fflate";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
copyFileSync("LICENSE", "public/LICENSE.txt");
function pack(source, file) {
  if (!/^[\w-]+$/.test(source)) throw Error("无效样例目录");
  const root = "examples/" + source + "/";
  const read = (name) => {
    if (!/^[\w-]+(?:\/[\w-]+)*\.(json|pdf)$/.test(name))
      throw Error("无效文件路径 " + name);
    return readFileSync(root + name);
  };
  const { files } = JSON.parse(read("manifest.json"));
  const pdf = JSON.parse(read(files.pdf));
  const names = [
    "manifest.json",
    ...Object.values(files),
    ...(pdf.mode === "none" ? [] : [pdf.template]),
  ];
  const entries = Object.fromEntries(names.map((name) => [name, read(name)]));
  mkdirSync(dirname("public/" + file), { recursive: true });
  writeFileSync(
    "public/" + file,
    zipSync(entries, { mtime: new Date(2026, 0, 1), level: 6 }),
  );
}
// Only explicitly listed packages appear in the preset directory.
const keys = new Set();
const catalog = JSON.parse(readFileSync("presets.json", "utf8")).map(
  ({ file, cover, source }) => {
    if (!/^[\w-]+(?:\/[\w-]+)*\.trpgmod$/.test(file))
      throw Error("无效规则包路径 " + file);
    if (cover && !/^[\w-]+(?:\/[\w-]+)*\.(svg|png)$/.test(cover))
      throw Error("无效封面路径");
    if (source) pack(source, file);
    const data = readFileSync("public/" + file);
    const metadata = unzipSync(data, {
      filter: (e) => e.name === "manifest.json" && e.originalSize < 500000,
    });
    const { id, name, version, description, kind } = JSON.parse(
      strFromU8(metadata["manifest.json"]),
    );
    const key = id + "@" + version;
    if (keys.has(key) || !["base", "extension", "combination"].includes(kind))
      throw Error("重复版本或不支持的规则包 " + file);
    keys.add(key);
    return {
      id,
      ...(kind === "base" ? {} : { kind }),
      name,
      version,
      description,
      digest: createHash("sha256").update(data).digest("hex"),
      file,
      cover,
    };
  },
);
writeFileSync("public/catalog.json", JSON.stringify(catalog, null, 2) + "\n");
