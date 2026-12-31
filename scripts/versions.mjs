// Older archives and their origins must remain usable across milestone changes.
export function previewVersion(v) {
  const match = /^0\.([234])\.0-alpha\.(\d{1,4})$/.exec(v);
  if (!match) throw Error("请指定已有的预览版版本号，例如 0.4.0-alpha.1。");
  const stage = Number(match[1]),
    build = Number(match[2]);
  return { stage, port: 17300 + (stage - 2) * 10000 + build };
}
export const releaseBase = (v) => "TCW-M" + previewVersion(v).stage + "-" + v;
