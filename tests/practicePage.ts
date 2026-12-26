import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

let url: string | undefined;
export function practiceURL() {
  if (!url) {
    const version = JSON.parse(readFileSync("package.json", "utf8")).version;
    execFileSync(process.execPath, ["scripts/author-kit.mjs"], {
      windowsHide: true,
    });
    url = pathToFileURL(
      "output/studio/Studio-作者试用-" + version + ".html",
    ).href;
  }
  return url;
}
