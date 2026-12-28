// Build a self-contained local exercise. The worksheet needs no preset and
// never includes a completed solution or a participant's files.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { releaseBase } from "./versions.mjs";
import { createHash } from "node:crypto";
import { unzipSync, zipSync } from "fflate";
import { resolve } from "node:path";
import { build } from "vite";
import assert from "node:assert/strict";

const source = "examples/author/";
const text = (file) => readFileSync(file, "utf8");
const encode = (file) => readFileSync(file).toString("base64");
const { version } = JSON.parse(text("package.json"));
const built = await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  build: {
    write: false,
    target: "es2022",
    lib: {
      entry: resolve(source + "practice.ts"),
      formats: ["iife"],
      name: "AuthorPractice",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
    license: { fileName: "THIRD-PARTY.md" },
  },
});
const output = [built].flat().flatMap((b) => b.output);
const chunks = output.filter((file) => file.type === "chunk");
assert.equal(chunks.length, 1);
assert.deepEqual(chunks[0].imports, []);
const deps = output.find((file) => file.fileName === "THIRD-PARTY.md");
assert(deps && deps.source);
const notices = [
  text("LICENSE"),
  text("public/OFL.txt"),
  String(deps.source),
].join("\n\n");
const values = {
  STYLE: text(source + "style.css").replace(
    "%%SCENE%%",
    encode("public/observatory.svg"),
  ),
  PDF: encode("examples/journey/record.pdf"),
  LOGO: encode("public/logo.png"),
  VERSION: version,
  PROGRAM: chunks[0].code.replace(/<\/script/gi, "<\\/script"),
  LICENSE: notices.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
};
const html = text(source + "index.html").replace(/%%([A-Z]+)%%/g, (_, name) => {
  assert(values[name], name);
  return values[name];
});
assert(!/%%[A-Z]+%%/.test(html));
mkdirSync("output/studio", { recursive: true });
const file = "output/studio/Studio-作者试用-" + version + ".html";
writeFileSync(file, html);
console.log(file, Buffer.byteLength(html), "bytes");

// Keep the ordinary launcher and static site independent of this exercise.
// A participant can also receive a single complete ZIP to extract offline.
if (process.argv.includes("--portable")) {
  const release = "output/studio/release/";
  const win = releaseBase(version) + "-windows-x64.zip";
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const binary = readFileSync(release + win);
  assert(
    text(release + "SHA256SUMS")
      .split(/\r?\n/)
      .includes(digest(binary) + "  " + win),
    "便携版校验未通过，请先运行 npm run release。",
  );
  const contents = unzipSync(binary);
  assert(
    contents["车卡工坊.exe"] &&
      contents["app/index.html"] &&
      contents.SHA256SUMS,
  );
  const pages = {
    "开始试用.html": Buffer.from(html),
    "试用说明.txt": Buffer.from(
      "\ufeff" +
        [
          "车卡工坊 · Studio 作者试用 " + version,
          "",
          "完整解压到新目录。若托盘中有旧工坊，请先退出旧版。",
          "1. 双击「车卡工坊.exe」。保留打开的窗口，点「Studio」。",
          "2. 用 Chrome 或 Edge 打开同目录的「开始试用.html」，下载空白练习表。",
          "3. 可选入门练习，也可以直接点「另开进阶练习」。两条练习的工程和进度互相独立。",
          "4. 需要换浏览器时，在另一浏览器中打开 http://127.0.0.1:17321/ 。",
          "5. 在试用页导出文字记录。文件仅供本机核对。分享记录前请检查手填备注。",
          "",
          "工坊数据保存在浏览器中。已用过便携版时，建议为练习使用独立的浏览器配置。",
          "请勿清空原站点数据。退出和备份方法见「使用说明.txt」。",
        ].join("\r\n"),
    ),
  };
  const sums = Object.entries(pages)
    .map(([key, b]) => digest(b) + "  " + key + "\n")
    .join("");
  const archive = zipSync(
    {
      ...contents,
      ...pages,
      SHA256SUMS: Buffer.concat([contents.SHA256SUMS, Buffer.from(sums)]),
    },
    { level: 6 },
  );
  const name = "Studio-作者试用-" + version + "-windows-x64.zip";
  writeFileSync("output/studio/" + name, archive);
  console.log(name, archive.length, "bytes", digest(archive));
}
