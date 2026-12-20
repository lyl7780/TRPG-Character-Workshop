import type { Lock } from "../contracts";
import { nextVersion } from "./project";

type History = { published: Record<string, string> };
export class VersionConflict extends Error {
  constructor(
    public readonly suggested: string,
    place = "本机",
  ) {
    super(
      place +
        "已有同标识、同版本的其他内容。请递增版本，或为独立规则更换包标识。",
    );
  }
}

// The editor records file exports. The player library also contains packages
// imported from files, site presets and complete character backups.
export function localVersion(
  lock: Lock,
  history: History[],
  installed: Lock[],
) {
  const prefix = lock.id + "@",
    key = prefix + lock.version;
  const versions = installed.filter((m) => m.id === lock.id);
  const used = new Set(versions.map((m) => m.version));
  for (const entry of history)
    for (const id of Object.keys(entry.published))
      if (id.startsWith(prefix)) used.add(id.slice(prefix.length));
  const present = versions.some((m) => m.digest === lock.digest);
  const installedConflict = versions.some(
    (m) => m.version === lock.version && m.digest !== lock.digest,
  );
  const exported = history.some((e) => e.published[key] === lock.digest);
  const exportedConflict = history.some(
    (e) => e.published[key] && e.published[key] !== lock.digest,
  );
  let conflict: VersionConflict | undefined;
  if (installedConflict || exportedConflict) {
    let candidate = nextVersion(lock.version);
    while (used.has(candidate)) candidate = nextVersion(candidate);
    conflict = new VersionConflict(
      candidate,
      installedConflict && exportedConflict
        ? "本机规则库和导出记录中"
        : installedConflict
          ? "本机规则库中"
          : "本机导出记录中",
    );
  }
  return { present, exported, conflict };
}

// Downloads and local installs share one origin-wide authoring lock. Database
// transactions still perform the final checks on browsers without Web Locks.
export async function publishLocally<T>(action: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) return action();
  return await navigator.locks.request("tcw-studio-publication", action);
}
