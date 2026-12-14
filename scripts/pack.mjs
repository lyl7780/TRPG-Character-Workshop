import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync, strFromU8 } from "fflate";
import { createHash } from "node:crypto";
const root = "examples/starlight/";
copyFileSync("LICENSE", "public/LICENSE.txt");
const json = (file) => JSON.parse(readFileSync(root + file, "utf8"));
const { files } = json("manifest.json");
const names = [
  "manifest.json",
  ...Object.values(files),
  json(files.pdf).template,
];
const entries = Object.fromEntries(
  names.map((name) => [name, readFileSync(root + name)]),
);
writeFileSync(
  "public/starlight.trpgmod",
  zipSync(entries, { mtime: new Date(2026, 0, 1), level: 6 }),
);
// Only explicitly listed packages appear in the preset directory.
const keys = new Set();
const catalog = JSON.parse(readFileSync("presets.json", "utf8")).map(
  ({ file, cover }) => {
    if (!/^[\w-]+(?:\/[\w-]+)*\.trpgmod$/.test(file))
      throw Error("无效规则包路径 " + file);
    const data = readFileSync("public/" + file);
    const metadata = unzipSync(data, {
      filter: (e) => e.name === "manifest.json" && e.originalSize < 500000,
    });
    const { id, name, version, description, kind } = JSON.parse(
      strFromU8(metadata["manifest.json"]),
    );
    const key = id + "@" + version;
    if (keys.has(key) || kind !== "base")
      throw Error("重复版本或不支持的规则包 " + file);
    keys.add(key);
    return {
      id,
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
