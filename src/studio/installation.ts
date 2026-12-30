import type { Lock, Mod } from "../contracts";
import { install, installed, packageUsage, packageIndex } from "../storage";
import { localVersion, publishLocally } from "./publication";
import { currentProject, projects, recordExport, type Entry } from "./store";

export type Compiled = { mod: Mod; bytes: Uint8Array };

// Export must remain usable if only the player library is unavailable. In
// that case the existing Studio export history still guards the version.
export function prepareDownload(entry: Entry, lock: Lock) {
  return publishLocally(async () => {
    const index = await packageIndex(lock.id).catch(() => undefined);
    const saved = await recordExport(
      entry,
      lock,
      index ? [...index.entries, ...index.pinned] : [],
    );
    return { saved, unchecked: !index || !!index.warnings.length };
  });
}

// Also used by the optional checklist. This reads the same version history
// as confirmation, without installing a package or recording an export.
export async function checkPublication(entry: Entry, lock: Lock) {
  const { entries, warnings, pinned } = await packageIndex(lock.id);
  const history = await projects();
  currentProject(entry, history);
  const status = localVersion(lock, history, [...entries, ...pinned]);
  status.present = entries.some((m) => m.digest === lock.digest);
  return { entries, warnings, status };
}
export async function reviewInstall(entry: Entry, lock: Lock) {
  const { entries, warnings, status } = await checkPublication(entry, lock);
  // The index may outlive a damaged or missing package. Allow an exact copy
  // from this project to repair it, without mistaking a broken entry for a usable mod.
  const damaged =
    status.present &&
    !(await installed(lock.digest).then(
      () => true,
      () => false,
    ));
  const counts = entries.length
    ? await packageUsage(lock.id)
    : new Map<string, number>();
  const versions = entries.map((m) => ({
    ...m,
    usage: counts.get(m.digest) ?? 0,
  }));
  const baseline =
    versions.find(
      (m) => m.version === lock.version && m.digest !== lock.digest,
    ) ??
    versions.find((m) => m.digest !== lock.digest) ??
    versions[0];
  return { ...status, versions, baseline, warnings, damaged };
}
export type InstallReview = Awaited<ReturnType<typeof reviewInstall>>;

// Check again on confirmation. Never write an export receipt for an install,
// so a failed install does not occupy the version in either database.
export function acceptInstall(entry: Entry, compiled: Compiled) {
  return publishLocally(async () => {
    const { status } = await checkPublication(entry, compiled.mod.lock);
    if (status.conflict) throw status.conflict;
    await install(compiled.bytes);
  });
}
