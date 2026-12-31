import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { once } from "node:events";
import { strToU8, zipSync } from "fflate";
import { trialFiles, trialServer } from "../scripts/author-preview.mjs";

import { previewVersion, releaseBase } from "../scripts/versions.mjs";

const version = "0.2.0-alpha.31";
test("M4 kits use distinct origins without changing existing M2 and M3 kits", () => {
  assert.equal(previewVersion(version).port, 17331);
  assert.equal(previewVersion("0.4.0-alpha.1").port, 37301);
  assert.equal(releaseBase("0.4.0-alpha.1"), "TCW-M4-0.4.0-alpha.1");
  assert.equal(previewVersion("0.3.0-alpha.31").port, 27331);
  assert.equal(releaseBase(version), "TCW-M2-" + version);
  assert.equal(releaseBase("0.3.0-alpha.1"), "TCW-M3-0.3.0-alpha.1");
  assert.throws(() => previewVersion("../0.3.0-alpha.1"), /版本/);
});
const hash = (b) => createHash("sha256").update(b).digest("hex");
function kit(change = () => {}, seal = () => {}) {
  const site = {
    "index.html": strToU8("workshop"),
    "assets/app.js": strToU8("author"),
  };
  const manifest = Object.fromEntries(
    Object.entries(site).map(([k, b]) => [k, hash(b)]),
  );
  const files = {
    "app/index.html": site["index.html"],
    "app/assets/app.js": site["assets/app.js"],
    "开始试用.html": strToU8('<span id="version">' + version + "</span>"),
    "app-manifest.json": strToU8(JSON.stringify(manifest)),
    "示例/示例.trpgchar": strToU8("private"),
    "workshop.exe": strToU8("portable"),
  };
  change(files);
  files.SHA256SUMS = strToU8(
    Object.entries(files)
      .map(([k, b]) => hash(b) + "  " + k + "\r\n")
      .join(""),
  );
  seal(files);
  return zipSync(files);
}
test("Preview pins a matching version and serves only the app and worksheet", () => {
  const bytes = kit();
  const files = trialFiles(bytes, version);
  bytes.fill(0);
  assert.deepEqual(
    [...files.keys()],
    ["/index.html", "/assets/app.js", "/practice.html"],
  );
  assert.deepEqual(files.get("/index.html"), strToU8("workshop"));
  assert.throws(() => trialFiles(kit(), "0.2.0-alpha.32"), /版本/);
});
test("Preview rejects mismatched digest, missing files and unrelated paths", () => {
  assert.throws(
    () =>
      trialFiles(
        kit(undefined, (f) => {
          f["app/index.html"] = strToU8("changed");
        }),
        version,
      ),
    /校验失败/,
  );
  assert.throws(
    () =>
      trialFiles(
        kit(undefined, (f) => {
          delete f["workshop.exe"];
        }),
        version,
      ),
    /文件数量/,
  );
  assert.throws(
    () =>
      trialFiles(
        kit((f) => {
          delete f["app/assets/app.js"];
        }),
        version,
      ),
    /站点文件不完整/,
  );
  assert.throws(
    () =>
      trialFiles(
        kit((f) => {
          f["app-manifest.json"] = strToU8('{"../root.html":"invalid"}');
        }),
        version,
      ),
    /文件名无效/,
  );
});
test("A loopback preview refuses writes and does not expose portable files", async (t) => {
  const server = trialServer(trialFiles(kit(), version), version);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const url = "http://127.0.0.1:" + port;
  const home = await fetch(url + "/?view=one");
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("x-workshop-version"), version);
  assert.equal(home.headers.get("cache-control"), "no-store");
  assert.equal(await home.text(), "workshop");
  const page = await fetch(url + "/practice.html", { method: "HEAD" });
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "");
  assert.match(
    (await fetch(url + "/assets/app.js")).headers.get("content-type"),
    /javascript/,
  );
  for (const path of [
    "/workshop.exe",
    "/示例/示例.trpgchar",
    "/package.json",
    "/app-manifest.json",
  ])
    assert.equal((await fetch(url + path)).status, 404);
  assert.equal((await fetch(url + "/%ff")).status, 400);
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
  const wrong = request(url, { headers: { host: "unexpected.invalid" } });
  wrong.end();
  const [res] = await once(wrong, "response");
  res.resume();
  assert.equal(res.statusCode, 403);
});
