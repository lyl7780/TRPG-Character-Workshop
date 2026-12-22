import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { releaseSite, target } from "./linux-package.mjs";
import { withSite } from "./linux-session.mjs";

const args = process.argv.slice(2);
const cleanupOnly = args.at(-1) === "--check-cleanup";
if (cleanupOnly) args.pop();
if (args[0] === "--help" || !args.length || args.length > 2) {
  console.log(
    "用法  npm run verify:linux -- <SSH 别名> [测试域名] [--check-cleanup]",
  );
  console.log(
    "只经 SSH 转发访问临时站点，默认测试域名 tcw.test。结束后自动清理。",
  );
  process.exitCode = args[0] === "--help" ? 0 : 1;
} else {
  const host = target(...args);
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const site = releaseSite(version);
  const mode = cleanupOnly ? "cleanup" : "check";
  mkdirSync("output/studio", { recursive: true });
  const path = "output/studio/linux-" + mode + "-" + version + ".txt";
  const log = [];
  function record(message) {
    console.log(message);
    log.push(message);
    writeFileSync(path, log.join("\n") + "\n");
  }
  record(new Date().toISOString() + " · TCW " + version + " · " + mode);
  record("静态发行包 SHA256 " + site.sha);
  const cancellation = Error("simulated browser interruption");
  try {
    await withSite(host, site, record, async (connection) => {
      if (cleanupOnly) throw cancellation;
      const { verifyWorkshop } = await import("./linux-workshop.mjs");
      await verifyWorkshop(connection, site, record);
    });
    record("Linux 静态发行包验证通过");
  } catch (error) {
    if (error === cancellation) record("模拟浏览器中断后，清理检查通过");
    else {
      record("本次验证未通过，详情见终端");
      throw error;
    }
  }
}
