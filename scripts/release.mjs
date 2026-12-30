import { releaseBase } from "./versions.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { zipSync } from "fflate";
import { createServer } from "vite";

const read = readFileSync;
const hash = (b) => createHash("sha256").update(b).digest("hex");
const version = JSON.parse(read("package.json")).version;
const base = releaseBase(version);
const dir = "output/studio/release";
mkdirSync(dir, { recursive: true });
mkdirSync("tmp", { recursive: true });
const files = {};
const add = (file) => {
  if (!/^[\w-]+(?:\/[\w-]+)*(?:\.[\w-]+)+$/.test(file))
    throw Error("Invalid path " + file);
  files[file] = read("dist/" + file);
};
for (const name of [
  "index.html",
  "logo.png",
  "form.ttf",
  "form-wide.ttf",
  "LICENSE.txt",
  "OFL.txt",
  "THIRD-PARTY.md",
  "catalog.json",
  "sea.svg",
  "woods.svg",
  "observatory.svg",
])
  add(name);
for (const asset of readdirSync("dist/assets")) {
  if (!/\.(js|css|mjs)$/.test(asset)) throw Error("Review asset " + asset);
  add("assets/" + asset);
}
if (!Object.keys(files).some((k) => k.endsWith(".mjs")))
  throw Error("Missing preview worker");
const catalog = JSON.parse(files["catalog.json"]);
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const presets = JSON.parse(read("presets.json"));
const examples = {};
try {
  const { loadMod } = await vite.ssrLoadModule("/src/loader.ts");
  const { loadLayer } = await vite.ssrLoadModule("/src/layerArchive.ts");
  const { create, dispatch, current } =
    await vite.ssrLoadModule("/src/engine.ts");
  const { packCharacter } = await vite.ssrLoadModule("/src/backup.ts");
  for (const entry of catalog) {
    if (!entry.file.endsWith(".trpgmod")) throw Error("Invalid package");
    add(entry.file);
    const m = await (entry.kind === "extension" ? loadLayer : loadMod)(
      files[entry.file],
    );
    if (
      (entry.kind === "combination") !== !!m.lock.recipe ||
      entry.digest !== m.lock.digest ||
      entry.version !== m.lock.version ||
      entry.id !== m.lock.id
    )
      throw Error("Catalog mismatch");
    if (entry.cover) {
      if (!/\.(png|svg)$/.test(entry.cover))
        throw Error("Invalid preset image");
      add(entry.cover);
    }
    // Only explicitly declared fixtures can provide examples. Player storage
    // and arbitrary working-copy archives are never read by this process.
    const preset = presets.find((p) => p.file === entry.file);
    if (preset?.sample) {
      if (entry.kind === "extension") throw Error("独立扩展不能单独生成角色");
      if (
        !/^[\w-]+$/.test(preset.source) ||
        !/^[-\w]+[.]json$/.test(preset.sample)
      )
        throw Error("Invalid sample path");
      const item = JSON.parse(
        read(join("examples", preset.source, preset.sample)),
      );
      if (!/^[\p{L}\p{N}_.-]+[.]trpgchar$/u.test(item.filename))
        throw Error("Invalid sample filename");
      let draft = create(m, item.id);
      for (const action of item.actions) {
        draft = dispatch(
          m,
          draft,
          {
            ...action,
            draftId: draft.draftId,
            actionId: "a" + draft.revision,
            expectedRevision: draft.revision,
          },
          () => item.dice.shift(),
        ).draft;
      }
      if (current(m, draft).node.type !== "end" || item.dice.length)
        throw Error("Incomplete sample");
      const name = "示例/" + item.filename;
      if (examples[name]) throw Error("Duplicate sample");
      examples[name] = packCharacter(draft, true, files[entry.file]);
      examples["示例/" + entry.file] = files[entry.file];
    }
  }
} finally {
  await vite.close();
}

const prefix = (key) =>
  Object.fromEntries(Object.entries(files).map(([k, b]) => [key + "/" + k, b]));
function text(file) {
  return Buffer.from("\ufeff" + read(file, "utf8").replace(/\r?\n/g, "\r\n"));
}
const published = [];
function publish(platform, entries) {
  Object.assign(entries, examples);
  entries.SHA256SUMS = Buffer.from(
    Object.entries(entries)
      .map(([key, b]) => hash(b) + "  " + key + "\n")
      .join(""),
  );
  const zip = zipSync(entries, { level: 6 });
  const filename = base + "-" + platform + ".zip";
  writeFileSync(join(dir, filename), zip);
  published.push(hash(zip) + "  " + filename + "\n");
  console.log(filename, zip.length, "bytes");
}
if (!process.argv.includes("--static")) {
  const local = resolve("tmp/toolchain/go/bin/go.exe");
  const tool = process.env.TCW_GO || (existsSync(local) ? local : "go");
  const workspace = mkdtempSync(resolve("tmp/package-"));
  const exe = join(workspace, "tcw.exe");
  const go = (...args) =>
    execFileSync(tool, args, {
      cwd: "launcher",
      encoding: "utf8",
      env: {
        ...process.env,
        GOOS: "windows",
        GOARCH: "amd64",
        CGO_ENABLED: "0",
        GOTOOLCHAIN: "local",
        GOCACHE: resolve("tmp/gocache"),
      },
    });
  const goroot = go("env", "GOROOT").trim();
  console.log(go("version").trim());
  const index = Buffer.from(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(files).map(([key, b]) => [key, hash(b)]),
      ),
      null,
      2,
    ),
  );
  go(
    "build",
    "-buildvcs=false",
    "-trimpath",
    "-ldflags",
    "-s -w -H=windowsgui -X main.manifestDigest=" + hash(index),
    "-o",
    exe,
    ".",
  );
  publish("windows-x64", {
    "车卡工坊.exe": read(exe),
    "使用说明.txt": text("deployment/portable.txt"),
    "GO-LICENSE.txt": read(join(goroot, "LICENSE")),
    "app-manifest.json": index,
    "mods/说明.txt": Buffer.from(
      "将可信的 .trpgmod 放在此处，刷新规则库后安装基础包、组合包或选用扩展。\r\n",
    ),
    ...prefix("app"),
  });
}
publish("static", {
  "部署说明.txt": text("deployment/server.txt"),
  "tcw.conf": read("deployment/tcw.conf"),
  ...prefix("site"),
});
// Rebuilding just the static site can change its ZIP metadata. Do not leave
// an obsolete digest for the same filename in the full release manifest.
const sums = join(dir, "SHA256SUMS");
const staticLine = published.at(-1);
writeFileSync(join(dir, "SHA256SUMS-static"), staticLine);
if (process.argv.includes("--static") && existsSync(sums)) {
  const win = base + "-windows-x64.zip";
  if (existsSync(join(dir, win))) {
    const line = hash(read(join(dir, win))) + "  " + win;
    if (read(sums, "utf8").split(/\r?\n/).includes(line))
      published.unshift(line + "\n");
  }
}
writeFileSync(sums, published.join(""));
