// Serve a fixed copy of the workshop and its worksheet on a separate local
// origin. Rebuilding dist or replacing the kit does not change a live trial.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync, strFromU8 } from "fflate";

const types = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  trpgmod: "application/zip",
};
const digest = (b) => createHash("sha256").update(b).digest("hex");

export function trialFiles(bytes, version) {
  const zip = unzipSync(bytes);
  const worksheet = zip["开始试用.html"];
  if (!zip.SHA256SUMS || !zip["app-manifest.json"] || !worksheet)
    throw Error("请使用含「开始试用.html」的作者试用包。");
  const lines = strFromU8(zip.SHA256SUMS).trim().split(/\r?\n/);
  const sums = new Map();
  for (const line of lines) {
    const entry = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!entry || sums.has(entry[2])) throw Error("试用包校验清单无效");
    sums.set(entry[2], entry[1]);
  }
  if (sums.size !== Object.keys(zip).length - 1)
    throw Error("试用包文件数量与校验清单不符");
  for (const [name, b] of Object.entries(zip))
    if (name !== "SHA256SUMS" && digest(b) !== sums.get(name))
      throw Error("试用包文件校验失败 · " + name);
  const result = new Map();
  for (const [name, expected] of Object.entries(
    JSON.parse(strFromU8(zip["app-manifest.json"])),
  )) {
    if (
      !/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) ||
      name.split("/").some((part) => part === "." || part === "..")
    )
      throw Error("站点文件名无效");
    const data = zip["app/" + name];
    if (!data || digest(data) !== expected)
      throw Error("工坊站点文件不完整 · " + name);
    result.set("/" + name, data);
  }
  if (
    !result.has("/index.html") ||
    !strFromU8(worksheet).includes('id="version">' + version + "</span>")
  )
    throw Error("试用页版本与所选版本不符。");
  result.set("/practice.html", worksheet);
  return result;
}

export function trialServer(files, version) {
  return createServer((req, res) => {
    const fail = (code) => {
      res.writeHead(code);
      res.end();
    };
    if (req.headers.host !== "127.0.0.1:" + req.socket.localPort)
      return fail(403);
    if (req.method !== "GET" && req.method !== "HEAD") return fail(405);
    let path;
    try {
      path = decodeURIComponent(req.url.split("?")[0]);
    } catch {
      return fail(400);
    }
    const name = path === "/" ? "/index.html" : path;
    const body = files.get(name);
    if (!body) return fail(404);
    const type = name.split(".").at(-1);
    res.writeHead(200, {
      "Content-Type": Object.hasOwn(types, type)
        ? types[type]
        : "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Workshop-Version": version,
    });
    res.end(req.method === "GET" ? body : undefined);
  });
}

function run() {
  const [
    ,
    ,
    version = JSON.parse(readFileSync("package.json", "utf8")).version,
    givenPort,
  ] = process.argv;
  const match = /^\d+\.\d+\.\d+-alpha\.(\d{1,4})$/.exec(version);
  if (!match) throw Error("请指定作者预览版版本号，如 0.2.0-alpha.31。");
  const port =
    givenPort === undefined ? 17300 + Number(match[1]) : Number(givenPort);
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    [17321, 5173].includes(port)
  )
    throw Error("请使用 1024 到 65535 内的独立端口，避开开发版和便携版端口。");
  const file = resolve(
    "output/studio/Studio-作者试用-" + version + "-windows-x64.zip",
  );
  const data = readFileSync(file);
  const server = trialServer(trialFiles(data, version), version);
  server.on("error", (error) => {
    console.error(
      error.code === "EADDRINUSE"
        ? "端口已在使用，不会关闭已运行的试用。"
        : error.message,
    );
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    const url = "http://127.0.0.1:" + port + "/";
    console.log("作者试用 " + version + " · " + digest(data));
    console.log("进阶练习 " + url + "practice.html#rules");
    console.log("工坊 " + url + "#/studio");
    console.log("恢复时请用同一版本、端口和浏览器。按 Ctrl+C 停止。");
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    run();
  } catch (error) {
    console.error(
      error.code === "ENOENT"
        ? "未找到该版本的作者试用包。请先生成或放回对应的 ZIP。"
        : error.message,
    );
    process.exitCode = 1;
  }
}
