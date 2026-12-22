import { strict as assert } from "node:assert";
import test from "node:test";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { target, prepareSite, digest } from "../scripts/linux-package.mjs";

const config = Buffer.from("test config");
const sample = Buffer.from("test mod");
const files = () => ({
  "tcw.conf": config,
  "site/index.html": strToU8("hello"),
  "site/form.ttf": strToU8("local"),
  "site/form-wide.ttf": strToU8("local wide"),
  "site/catalog.json": strToU8("[]"),
  "site/assets/test-A.js": strToU8("script"),
  "site/assets/pdf.worker-1.min.mjs": strToU8("worker"),
  "site/assets/test.css": strToU8("css"),
  ...Object.fromEntries(
    [
      "logo.png",
      "LICENSE.txt",
      "OFL.txt",
      "THIRD-PARTY.md",
      "sea.svg",
      "woods.svg",
      "observatory.svg",
    ].map((k) => ["site/" + k, strToU8(k)]),
  ),
  "示例/测试.trpgchar": strToU8("personal backup"),
  "示例/source.trpgmod": sample,
  "部署说明.txt": strToU8("guide"),
});

function pack(data, mutate = () => {}) {
  const entries = {
    ...data,
    SHA256SUMS: strToU8(
      Object.entries(data)
        .map(([k, v]) => digest(v) + "  " + k + "\n")
        .join(""),
    ),
  };
  mutate(entries);
  const bytes = zipSync(entries);
  return [bytes, digest(bytes), config];
}

test("requires a plain SSH alias and a bare DNS name", () => {
  assert.deepEqual(target("alpha-1"), { alias: "alpha-1", domain: "tcw.test" });
  assert.equal(target("dev_1", "Demo.Example.org").domain, "demo.example.org");
  for (const alias of ["", "-V", "two words", "who@host", "host:443"])
    assert.throws(() => target(alias));
  for (const domain of [
    "https://example.org",
    "example.org:443",
    "host",
    "x.test/",
    "127.0.0.1",
    "a..b",
    "-a.test",
    "my\nhost.test",
  ])
    assert.throws(() => target("dev", domain));
});

test("sends just the site and matching config, even with an empty preset catalog", () => {
  const data = files();
  const result = prepareSite(...pack(data));
  const subset = unzipSync(result.payload);
  assert.deepEqual(
    Object.keys(subset).sort(),
    Object.keys(data)
      .filter((k) => k.startsWith("site/") || k === "tcw.conf")
      .sort(),
  );
  assert.equal(result.count, Object.keys(subset).length - 1);
  assert.equal(result.indexHash, digest(data["site/index.html"]));
  assert.deepEqual(result.catalog, []);
});

test("verifies the outer ZIP and every archived file before opening SSH", () => {
  const [raw, expected] = pack(files());
  assert.throws(() => prepareSite(raw, "bad", config), /摘要不匹配/);
  assert.throws(
    () => prepareSite(raw, expected, Buffer.from("other")),
    /配置与项目不一致/,
  );
  assert.throws(
    () => prepareSite(...pack(files(), (o) => delete o["site/logo.png"])),
    /缺少清单/,
  );
  assert.throws(
    () =>
      prepareSite(
        ...pack(files(), (o) => (o["site/index.html"] = strToU8("wrong"))),
      ),
    /文件校验失败/,
  );
  assert.throws(
    () => prepareSite(...pack(files(), (o) => delete o.SHA256SUMS)),
    /摘要清单/,
  );
  const data = files();
  delete data["site/form-wide.ttf"];
  assert.throws(() => prepareSite(...pack(data)), /form-wide/);
});

test("rejects accidental non-site files, undeclared rule archives and invalid resource paths", () => {
  for (const name of [
    "角色.trpgchar",
    "stored.trpgproject",
    "secret.txt",
    "tmp/debug.json",
    "mods/old.trpgmod",
    "../file.txt",
    "assets/file.pdf",
    "assets/test.js.map",
    "private.html",
  ]) {
    const data = { ...files(), ["site/" + name]: sample };
    assert.throws(() => prepareSite(...pack(data)), /非发布文件/);
  }
});

test("a declared nested preset and cover must match the release catalog", () => {
  const item = {
    file: "mods/test.trpgmod",
    cover: "img/cover.png",
    digest: digest(sample),
  };
  const data = {
    ...files(),
    "site/catalog.json": strToU8(JSON.stringify([item])),
    "site/mods/test.trpgmod": sample,
    "site/img/cover.png": strToU8("png"),
  };
  const result = prepareSite(...pack(data));
  assert.deepEqual(result.catalog, [item]);
  assert.equal(
    digest(unzipSync(result.payload)["site/" + item.file]),
    digest(sample),
  );
  data["site/mods/test.trpgmod"] = strToU8("other");
  assert.throws(() => prepareSite(...pack(data)), /规则包校验失败/);
  delete data["site/img/cover.png"];
  assert.throws(() => prepareSite(...pack(data)), /封面/);
});
