import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { digest } from "./linux-package.mjs";

async function availablePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function verifyTunnel({ domain, port, certificate }, expected) {
  const cert = new X509Certificate(certificate);
  assert(cert.checkHost(domain), "测试证书与域名不匹配");
  // Connect only to the SSH listener. Validate the actual peer using the
  // certificate delivered inside this SSH session, without touching the OS store.
  await new Promise((resolve, reject) => {
    const req = get(
      {
        hostname: "127.0.0.1",
        port,
        servername: domain,
        path: "/tcw/",
        headers: { Host: domain + ":" + port },
        ca: certificate,
        agent: false,
        timeout: 30000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          if (
            res.statusCode !== 200 ||
            digest(Buffer.concat(chunks)) !== expected
          )
            reject(Error("隧道返回的首页与发行包不一致"));
          else resolve();
        });
      },
    );
    req.on("timeout", () => req.destroy(Error("测试站点连接超时")));
    req.on("error", reject);
  });
  return createHash("sha256")
    .update(cert.publicKey.export({ format: "der", type: "spki" }))
    .digest("base64");
}

export async function withSite({ alias, domain }, site, record, test) {
  const port = await availablePort();
  const options = [
    "-T",
    "-a",
    "-x",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=15",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "UpdateHostKeys=no",
    "-o",
    "PermitLocalCommand=no",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "ControlMaster=no",
    "-o",
    "ControlPath=none",
  ];
  const settings = execFileSync("ssh", ["-G", ...options, alias], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (/^(localforward|remoteforward|dynamicforward) /im.test(settings))
    throw Error(
      "这个 SSH 别名还配置了其他端口转发。请使用只连接目标主机的别名。",
    );
  const runner = readFileSync(
    new URL("./linux-site.py", import.meta.url),
    "utf8",
  ).replaceAll("\r", "");
  const command =
    "exec python3 -I -u -c '" + runner.replaceAll("'", "'\\''") + "'";
  const child = spawn(
    "ssh",
    [
      ...options,
      "-L",
      "127.0.0.1:" + port + ":127.0.0.1:" + port,
      alias,
      command,
    ],
    { windowsHide: true },
  );
  const ready = Promise.withResolvers();
  let errors = "",
    staged = false,
    cleaned = false,
    interrupted = false;
  const closed = new Promise((resolve) => {
    child.once("error", (err) => ready.reject(err));
    child.once("close", (code) => {
      ready.reject(Error("SSH 测试进程提前结束。" + errors));
      resolve(code);
    });
  });
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk.toString()).slice(-1800);
  });
  child.stdin.on("error", () => {}); // SSH can close while the site is being sent.
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    if (!line.startsWith("{")) return;
    try {
      const msg = JSON.parse(line);
      if (msg.event === "staging") {
        staged = true;
        record(
          [msg.platform, msg.arch, msg.nginx].join(" · ") +
            " · 临时目录已创建，测试服务以非特权用户运行",
        );
      } else if (msg.event === "ready") ready.resolve(msg);
      else if (msg.event === "cleaned") cleaned = true;
    } catch (e) {
      ready.reject(e);
    }
  });
  const interrupt = () => {
    interrupted = true;
    child.stdin.end();
    ready.reject(Error("测试已中断"));
  };
  const timer = setTimeout(
    () => ready.reject(Error("等待 Linux 测试站点超时")),
    240000,
  );
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, interrupt);
  try {
    const header = {
      domain,
      port,
      length: site.payload.length,
      digest: digest(site.payload),
    };
    child.stdin.write(JSON.stringify(header) + "\n");
    child.stdin.write(site.payload);
    const msg = await ready.promise;
    clearTimeout(timer);
    assert(staged);
    assert.equal(msg.count, site.count);
    record(
      msg.count + " 个站点文件的 HTTPS 内容、文件类型、缓存和目录边界检查通过",
    );
    const pin = await verifyTunnel(
      { domain, port, certificate: msg.certificate },
      site.indexHash,
    );
    record("SSH 端口转发、测试证书、域名与发行包首页匹配");
    await test({
      domain,
      port,
      pin,
      base: "https://" + domain + ":" + port + "/tcw/",
    });
    if (interrupted) throw Error("测试已中断");
  } finally {
    clearTimeout(timer);
    for (const sig of ["SIGINT", "SIGTERM"]) process.off(sig, interrupt);
    child.stdin.end();
    const stopTimer = setTimeout(() => child.kill(), 15000);
    const code = await closed;
    clearTimeout(stopTimer);
    lines.close();
    if (staged && !cleaned)
      throw Error("未收到 Linux 临时目录清理结果，请检查 SSH 连接。" + errors);
    if (cleaned)
      record(
        "已停止隔离 Nginx，已删除本次临时目录、证书和站点文件，SSH 已断开",
      );
    if (code !== 0 && staged) throw Error("Linux 测试进程异常退出。" + errors);
  }
}
