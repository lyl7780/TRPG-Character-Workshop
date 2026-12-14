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
const base = "TCW-M2-" + version;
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
  "LICENSE.txt",
  "OFL.txt",
  "THIRD-PARTY.md",
  "catalog.json",
  "sea.svg",
  "woods.svg",
  "observatory.svg",
  "starlight.trpgmod",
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
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
let sample;
try {
  const { loadMod } = await vite.ssrLoadModule("/src/loader.ts");
  const { complete } = await vite.ssrLoadModule("/tests/scenario.ts");
  const { packCharacter } = await vite.ssrLoadModule("/src/backup.ts");
  for (const entry of catalog) {
    if (!entry.file.endsWith(".trpgmod")) throw Error("Invalid package");
    add(entry.file);
    const m = await loadMod(files[entry.file]);
    if (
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
  }
  const pkg = files["starlight.trpgmod"];
  const mod = await loadMod(pkg);
  // Never pick up player files, even when publishing from a working checkout.
  sample = packCharacter(complete(mod), true, pkg);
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
  entries["示例/林澈-V1.trpgchar"] = sample;
  entries["示例/starlight.trpgmod"] = files["starlight.trpgmod"];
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
      "将可信的 .trpgmod 放在此处，刷新规则库后确认安装。\r\n",
    ),
    ...prefix("app"),
  });
}
publish("static", {
  "部署说明.txt": text("deployment/server.txt"),
  "tcw.conf": read("deployment/tcw.conf"),
  ...prefix("site"),
});
writeFileSync(
  join(
    dir,
    process.argv.includes("--static") ? "SHA256SUMS-static" : "SHA256SUMS",
  ),
  published.join(""),
);
