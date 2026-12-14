import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw Error("请检查版本号");
const tag = "v" + version,
  ref = "refs/tags/" + tag;
if (git("branch", "--show-current") !== "main" || git("status", "--porcelain"))
  throw Error("请先确认本版变更均已提交到 main，再推送版本。");
const head = git("rev-parse", "HEAD");
if (!git("tag", "--list", tag))
  git("tag", "-a", tag, "-m", "TRPG 车卡工坊 " + tag, head);
if (git("rev-parse", ref + "^{commit}") !== head)
  throw Error("已有标签指向其他提交，请递增版本号。");
git("push", "--atomic", "-u", "origin", "refs/heads/main", ref);
const remote = new Map(
  git("ls-remote", "origin", "refs/heads/main", ref + "^{}")
    .split("\n")
    .map((line) => line.split(/\s+/).reverse()),
);
if (remote.get("refs/heads/main") !== head || remote.get(ref + "^{}") !== head)
  throw Error("远端版本尚未确认，请重新核对。");
console.log("已核对远端 main 与 " + tag + " · " + head);
