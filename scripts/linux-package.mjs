import { releaseBase } from "./versions.mjs";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, zipSync, strFromU8 } from "fflate";

export const digest = (data) => createHash("sha256").update(data).digest("hex");

export function target(alias, domain = "tcw.test") {
  if (!/^[\w][\w.-]*$/.test(alias ?? ""))
    throw Error(
      "请提供一个 SSH 配置别名，例如 npm run verify:linux -- my-linux",
    );
  if (
    domain.length > 253 ||
    !domain.includes(".") ||
    !domain
      .split(".")
      .every((label) =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label),
      ) ||
    !/[a-z]/i.test(domain.split(".").at(-1))
  )
    throw Error("测试域名只填主机名，无需协议、路径和端口。");
  return { alias, domain: domain.toLowerCase() };
}

function checksums(text) {
  const result = new Map();
  for (const line of text.trimEnd().split(/\r?\n/)) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match || result.has(match[2])) throw Error("发行包摘要清单有误");
    result.set(match[2], match[1]);
  }
  return result;
}

const mandatory = [
  "index.html",
  "catalog.json",
  "logo.png",
  "form.ttf",
  "form-wide.ttf",
  "LICENSE.txt",
  "OFL.txt",
  "THIRD-PARTY.md",
  "sea.svg",
  "woods.svg",
  "observatory.svg",
];

// Use the actual release, never the workspace, character files or browser data.
// Even the published ZIP's example backups and instructions stay on this PC.
export function prepareSite(bytes, expected, config) {
  if (digest(bytes) !== expected) throw Error("静态发行包摘要不匹配");
  const files = unzipSync(bytes);
  if (!files.SHA256SUMS) throw Error("发行包缺少文件摘要清单");
  const hashes = checksums(strFromU8(files.SHA256SUMS));
  const site = {};
  for (const [name, data] of Object.entries(files)) {
    if (name === "SHA256SUMS") continue;
    if (hashes.get(name) !== digest(data))
      throw Error("发行包文件校验失败 " + name);
    hashes.delete(name);
    if (name === "tcw.conf") {
      if (!Buffer.from(data).equals(config))
        throw Error("发行包的 Nginx 配置与项目不一致");
    } else if (!name.startsWith("site/")) continue;
    site[name] = data;
  }
  if (hashes.size) throw Error("发行包缺少清单中的文件");
  const allowed = new Set([
    "tcw.conf",
    ...mandatory.map((file) => "site/" + file),
  ]);
  for (const path of allowed)
    if (!site[path]?.length) throw Error("发行包缺少 " + path);
  const catalog = JSON.parse(strFromU8(site["site/catalog.json"]));
  if (!Array.isArray(catalog)) throw Error("发行包规则目录格式错误");
  for (const item of catalog) {
    if (!/^([\w-]+\/)*[\w-]+\.trpgmod$/.test(item.file))
      throw Error("规则包路径格式错误");
    allowed.add("site/" + item.file);
    if (item.cover) {
      if (
        !/^([\w-]+\/)*[\w-]+\.(?:png|svg)$/.test(item.cover) ||
        !site["site/" + item.cover]
      )
        throw Error("站点封面文件缺失或路径有误");
      allowed.add("site/" + item.cover);
    }
    const mod = site["site/" + item.file];
    if (!mod || digest(mod) !== item.digest)
      throw Error("站点目录中的规则包校验失败");
  }
  for (const name of Object.keys(site))
    if (
      !allowed.has(name) &&
      !/^site\/assets\/[\w.-]+\.(?:js|mjs|css)$/.test(name)
    )
      throw Error("站点中包含非发布文件 " + name);
  const payload = zipSync(site, { level: 5 });
  return {
    payload,
    count: Object.keys(site).length - 1,
    catalog,
    indexHash: digest(site["site/index.html"]),
    sha: expected,
  };
}

export function releaseSite(version) {
  const dir = "output/studio/release";
  const file = releaseBase(version) + "-static.zip";
  const read = (key) => readFileSync(join(dir, key));
  if (!existsSync(join(dir, file)))
    throw Error("请先生成本版本的静态发行包。可运行 npm run release:static。");
  const bytes = read(file);
  const expected = ["SHA256SUMS", "SHA256SUMS-static"]
    .filter((f) => existsSync(join(dir, f)))
    .map((f) => checksums(read(f).toString()).get(file))
    .find((sha) => sha !== undefined);
  return prepareSite(bytes, expected, readFileSync("deployment/tcw.conf"));
}
