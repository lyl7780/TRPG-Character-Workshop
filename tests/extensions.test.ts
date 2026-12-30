import { beforeAll, describe, it, expect } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  layerKit,
  chartKey,
  kitDraft,
  layerId,
} from "../examples/cases/layers";
import { loadMod, readArchive, validate } from "../src/loader";
import {
  loadLayer,
  packLayer,
  bundleParts,
  packBundle,
} from "../src/layerArchive";
import {
  planLayers,
  patchKey,
  accepts,
  type LayerFile,
} from "../src/extensionRules";
import { collision, sameLock } from "../src/packageLocks";
import { allowExtension, compareTables } from "../src/studio/extensionDesign";
import {
  compile,
  unpackProject,
  packProject,
  fromMod,
  checkProject,
} from "../src/studio/project";
import { newTrial, act } from "../src/studio/trial";
import { isUpgrade, previewMigration } from "../src/migration";
import { create, verifyDraft } from "../src/engine";
import {
  verifyBackup,
  verifyCharacter,
  unpackCharacter,
  packCharacter,
} from "../src/backup";
import { optionsFor } from "../src/data";
import { type Layer, type LayerChange, type Mod } from "../src/contracts";

let k: Awaited<ReturnType<typeof layerKit>>;
beforeAll(async () => {
  k = await layerKit();
});
const rewrite = (
  bytes: Uint8Array,
  edit: (raw: Record<string, Uint8Array>) => void,
) => {
  const z = unzipSync(bytes);
  edit(z);
  return zipSync(z);
};
const editJSON = (
  z: Record<string, Uint8Array>,
  key: string,
  edit: (v: any) => void,
) => {
  const src = JSON.parse(strFromU8(z[key]));
  edit(src);
  z[key] = strToU8(JSON.stringify(src));
};
const layer = async (src: LayerFile, edit: (l: Layer) => void) => {
  const { manifest, changes } = structuredClone(src);
  edit({ manifest, changes });
  return loadLayer(packLayer({ manifest, changes }));
};
const complete = (m: Mod, route = 1) => {
  let trial = act(
    m,
    newTrial(m),
    { action: "input.set", payload: { target: "name", value: "青屿" } },
    () => 1,
  );
  for (const action of k.routes[route].actions)
    trial = act(m, trial, action, () => 1);
  verifyCharacter(m, trial.draft, !k.routes[route].partial);
  return trial.draft;
};
describe("extension points in a base and in an author project", () => {
  it("old bases stay closed, opening points raises the spec and round trips in Studio", async () => {
    const p = structuredClone(k.project),
      tables = p.def.tables.collections!;
    for (const t of tables) delete t.extensions;
    p.def.manifest.specVersion = "0.2.25";
    const closed = await compile(p);
    expect(planLayers(closed.mod, [k.charts]).error).toContain("未开放");
    expect(() => compareTables(closed.mod, k.project.def)).toThrow("未开放");
    expect(() => allowExtension(p.def, "missions", "base", true)).toThrow(
      "数值表",
    );
    allowExtension(p.def, "skills", "base", true);
    expect(p.def.manifest.specVersion).toBe("0.2.26");
    expect(
      (await fromMod((await compile(p)).bytes)).def.tables.collections![1]
        .extensions,
    ).toEqual({ base: true });
    expect(
      unpackProject(packProject(k.project)).def.tables.collections,
    ).toEqual(k.project.def.tables.collections);
    allowExtension(p.def, "skills", "base", false);
    expect(tables[1].extensions).toBeUndefined();
  });
  it("rejects downgraded metadata and stale, repeated or empty permissions", () => {
    const p = structuredClone(k.project);
    p.def.manifest.specVersion = "0.2.25";
    expect(() => validate(p.def)).toThrow("0.2.26");
    expect(checkProject(p.def)).toContain("0.2.26");
    expect(() => packProject(p)).toThrow("0.2.26");
    expect(() =>
      unpackProject(
        rewrite(packProject(k.project), (z) =>
          editJSON(z, "project.json", (v) => {
            v.def.manifest.specVersion = "0.2.25";
          }),
        ),
      ),
    ).toThrow("0.2.26");
    p.def.manifest.specVersion = "0.2.26";
    const t = p.def.tables.collections![0];
    for (const scope of [
      {},
      { columns: ["shift", "shift"] },
      { columns: ["absent"] },
      { base: true as const },
    ]) {
      t.extensions = scope;
      expect(() => validate(p.def)).toThrow();
    }
  });
  it("only offers changes permitted by the original package even when the working project opens more fields", () => {
    const p = kitDraft(k.project, "charts");
    allowExtension(p.def, "missions", "name", true);
    p.def.tables.collections![0].rows[0].name = "改名";
    p.def.tables.collections![0].rows[1].values = { shift: "晚潮" };
    p.def.pages[0].title = "私有草稿";
    const diff = compareTables(k.base.mod, p.def);
    expect(diff.changes.filter((v) => v.issue).map((v) => v.key)).toEqual([
      "missions:scout:name",
    ]);
    expect(
      diff.changes.find((v) => v.key.endsWith(":cell:shift")),
    ).toMatchObject({ before: null, after: "晚潮", issue: "" });
    expect(JSON.stringify(diff)).not.toContain("私有草稿");
    p.def.manifest.id = "other";
    expect(() => compareTables(k.base.mod, p.def)).toThrow("标识");
  });
});
describe("deterministic order and field-level resolution", () => {
  it("requires an explicit winner and supports the original, either candidate, and input-order independent locks", async () => {
    const plan = planLayers(k.base.mod, k.layers);
    expect(plan.error).toContain("1 项冲突");
    expect(plan.merged).toBeUndefined();
    expect(plan.order.map((l) => l.lock.id)).toEqual(
      ["charts", "pilots", "house"].map((id) => "tcw.harbour." + id),
    );
    expect(plan.slots.filter((v) => v.conflict).map((v) => v.key)).toEqual([
      chartKey,
    ]);
    expect(
      plan.slots.find((v) => v.key === "skills:sail:base")?.candidates,
    ).toHaveLength(2);
    const ids = new Set();
    for (const [winner, chart] of [
      [k.base.mod.lock.id, 4],
      [k.charts.lock.id, 6],
      [k.house.lock.id, 8],
    ] as const) {
      const bytes = await packBundle(
        k.base.mod,
        k.base.bytes,
        [...k.layers].reverse(),
        [{ key: chartKey, use: winner }],
      );
      const m = await loadMod(bytes);
      expect(complete(m).snapshot.values).toMatchObject({ chart, sail: 8 });
      ids.add(m.lock.id);
      if (chart === 8) expect(bytes).toEqual(k.bytes);
    }
    expect(ids.size).toBe(3);
    expect(complete(k.base.mod).snapshot.values).toMatchObject({
      chart: 4,
      sail: 6,
    });
    expect(optionsFor(k.mod, "dawnTask").at(-1)?.name).toBe("守灯");
    expect(optionsFor(k.base.mod, "dawnTask")).toHaveLength(2);
  });
  it("will not accept a missing extension, wrong range, duplicate ID, cycle or stale resolution", async () => {
    const { base, house, pilots, charts, layers, decision } = k;
    const plan = (l: LayerFile[]) => planLayers(base.mod, l);
    expect(plan([pilots]).error).toContain(
      "tcw.harbour.pilots → tcw.harbour.charts",
    );
    const newer = await layer(charts, (f) => {
      f.manifest.version = "2.0.0";
    });
    const cycle = await layer(charts, (f) =>
      f.manifest.requires.push({ id: pilots.lock.id, min: "1.0.0" }),
    );
    expect(plan([newer, pilots]).error).toContain("版本不兼容");
    expect(plan([cycle, pilots]).error).toContain("循环依赖");
    expect(plan([charts, newer]).error).toContain("只能启用一个版本");
    expect(plan([charts, cycle]).error).toContain("不同内容");
    expect(
      plan([
        await layer(house, (l) => {
          l.manifest.base.min = "1.1.1";
        }),
      ]).error,
    ).toContain("需要基础包");
    expect(
      accepts(
        { id: "a", min: "1.2.0", max: "1.11.0" },
        { id: "a", version: "1.10.0", digest: "x" },
      ),
    ).toBe(true);
    for (const stale of [
      [decision, decision],
      [{ ...decision, use: pilots.lock.id }],
      [{ ...decision, key: "skills:sail:base" }],
    ])
      expect(planLayers(base.mod, layers, stale).merged).toBeUndefined();
    expect(planLayers(k.mod, layers).error).toContain("独立基础包");
  });
  it("rejects write access to undeclared fields, invalid cells, missing rows, incompatible additions and collisions", async () => {
    const wrong: LayerChange[] = [
      { op: "name", table: "skills", row: "chart", value: "禁止" },
      {
        op: "cell",
        table: "missions",
        row: "scout",
        column: "shift",
        value: 5,
      },
      {
        op: "cell",
        table: "missions",
        row: "scout",
        column: "new",
        value: null,
      },
      { op: "description", table: "missions", row: "missing", value: "空" },
      {
        op: "append",
        table: "missions",
        record: { id: "new", name: "错", base: 1, description: "" },
      },
      {
        op: "append",
        table: "missions",
        record: { id: "scout", name: "占用", description: "" },
      },
      { op: "base", table: "missing", row: "chart", value: 5 },
    ];
    const original = structuredClone(k.base.mod);
    for (const mod of wrong) {
      const invalid = await layer(k.house, (f) => {
        f.changes.splice(0, f.changes.length, mod);
      });
      expect(
        planLayers(k.base.mod, [invalid]).error,
        patchKey(mod),
      ).toBeTruthy();
    }
    const other = await layer(k.house, (f) => {
      f.changes.push({
        op: "append",
        table: "missions",
        record: { id: "lamp", name: "重名编号", description: "" },
      });
    });
    expect(planLayers(k.base.mod, [other, k.charts]).error).toContain(
      "新增同编号",
    );
    expect(k.base.mod).toEqual(original);
  });
  it("validates direct dependencies of new references and keeps tables typed", async () => {
    const p = structuredClone(k.project);
    const t = p.def.tables.collections![0];
    t.columns.push({
      id: "also",
      label: "轮换",
      type: "reference",
      table: "missions",
    });
    allowExtension(p.def, "missions", "column", true, "also");
    const { mod } = await compile(p);
    const next = await layer(k.house, (f) => {
      f.changes.splice(0, 2, {
        op: "cell",
        table: "missions",
        row: "scout",
        column: "also",
        value: "lamp",
      });
    });
    expect(planLayers(mod, [next, k.charts]).error).toContain("声明");
    const explicit = await layer(next, (f) =>
      f.manifest.requires.push({ id: k.charts.lock.id, min: "1.0.0" }),
    );
    const ok = planLayers(mod, [explicit, k.charts]);
    expect(ok.error).toBeUndefined();
    expect(ok.merged?.tables.collections![0].rows[0].values?.also).toBe("lamp");
  });
});
describe("portable composition archives, migration and save validation", () => {
  it("verifies contents again on reopen and refuses disguised or recursively nested packages", async () => {
    await expect(loadMod(k.charts.bytes)).rejects.toThrow(/组合扩展/);
    await expect(fromMod(k.bytes)).rejects.toThrow(/组合包/);
    expect(() => readArchive(k.bytes)).toThrow("MOD_ARCHIVE");
    const parts = await bundleParts(k.bytes);
    expect(parts.base).toEqual(k.base.bytes);
    expect(parts.layers[0].lock).toEqual(k.charts.lock);
    for (const corrupt of [
      rewrite(k.bytes, (z) => {
        z["base.trpgmod"] = k.bytes;
      }),
      rewrite(k.bytes, (z) => {
        z["extra.json"] = strToU8("{}");
      }),
      rewrite(k.bytes, (z) => {
        delete z["layer-0.trpgmod"];
      }),
      rewrite(k.bytes, (z) => {
        z["layer-1.trpgmod"] = k.charts.bytes;
      }),
      rewrite(k.bytes, (z) =>
        editJSON(z, "manifest.json", (v) => {
          v.name = "不匹配";
        }),
      ),
      rewrite(k.bytes, (z) =>
        editJSON(z, "manifest.json", (v) => {
          v.recipe.resolutions[0].use = k.charts.lock.id;
        }),
      ),
      rewrite(k.bytes, (z) =>
        editJSON(z, "manifest.json", (v) => {
          v.recipe.base.digest = "0".repeat(64);
        }),
      ),
    ])
      await expect(loadMod(corrupt)).rejects.toThrow();
    await expect(
      loadLayer(
        rewrite(k.charts.bytes, (z) => {
          z["extra.json"] = strToU8("{}");
        }),
      ),
    ).rejects.toThrow();
    await expect(
      loadLayer(
        rewrite(k.charts.bytes, (z) =>
          editJSON(z, "changes.json", (v) => {
            v[0].script = "not allowed";
          }),
        ),
      ),
    ).rejects.toThrow();
  });
  it("keeps combined snapshots and full backups locked at all nested checkpoints, with older archive formats unaffected", async () => {
    for (const i of [0, 1]) {
      const d = complete(k.mod, i);
      for (const full of [true, false]) {
        const file = packCharacter(d, i > 0, full ? k.bytes : undefined);
        const z = unzipSync(file);
        expect(JSON.parse(strFromU8(z["manifest.json"])).specVersion).toBe(
          "0.5.0",
        );
        const read = unpackCharacter(file);
        expect(sameLock(read.draft.lock, k.mod.lock)).toBe(true);
        await verifyBackup(read, k.bytes);
        const fake = unpackCharacter(
          rewrite(file, (z) =>
            editJSON(z, "dependencies.json", (v) => {
              v[0].recipe.layers.reverse();
            }),
          ),
        );
        await expect(verifyBackup(fake, k.bytes)).rejects.toThrow();
        await expect(verifyBackup(read, k.base.bytes)).rejects.toThrow();
      }
      const old = packCharacter(complete(k.base.mod, i), i > 0, k.base.bytes);
      expect(
        JSON.parse(strFromU8(unzipSync(old)["manifest.json"])).specVersion,
      ).toBe(i ? "0.1.0" : "0.3.0");
    }
    const d = create(k.mod, "draft");
    d.lock.recipe!.resolutions[0].use = k.charts.lock.id;
    expect(() => verifyDraft(k.mod, d)).toThrow("SAVE_INVALID");
    expect(k.mod.lock.recipe!.resolutions[0]).toEqual(k.decision);
  });
  it("does not accept contradictory lock metadata even when only a read-only snapshot is supplied", async () => {
    const bytes = packCharacter(complete(k.mod), true);
    for (const change of [
      (lock: Mod["lock"]) => {
        lock.recipe!.base.version = "0.0.0";
      },
      (lock: Mod["lock"]) => {
        lock.recipe!.layers.push(lock.recipe!.layers[0]);
      },
      (lock: Mod["lock"]) => {
        lock.recipe!.resolutions[0].use = "ghost";
      },
      (lock: Mod["lock"]) => {
        lock.recipe!.resolutions.push(k.decision);
      },
      (lock: Mod["lock"]) => {
        lock.recipe!.resolutions[0].key = "bad:slot";
      },
    ])
      expect(() =>
        unpackCharacter(
          rewrite(bytes, (z) =>
            editJSON(z, "dependencies.json", (v) => change(v[0])),
          ),
        ),
      ).toThrow("扩展来源");
    const next = structuredClone((await layerKit(true)).mod.lock);
    expect(isUpgrade(k.mod.lock, { ...next, recipe: undefined })).toBe(false);
    next.recipe!.layers[0].digest = "3".repeat(64);
    expect(isUpgrade(k.mod.lock, next)).toBe(false);
    expect(k.mod.sources?.map((m) => m.name)).toEqual([
      "双港手册 · 远航",
      "水道图",
      "引航班",
      "港口房规",
    ]);
  });
  it("retains an upgrade path only for the same combination and detects changed bytes pinned by another assembly", async () => {
    const next = await layerKit(true);
    expect(isUpgrade(k.mod.lock, next.mod.lock)).toBe(true);
    expect(isUpgrade(k.base.mod.lock, next.mod.lock)).toBe(false);
    const old = complete(k.mod);
    const r = previewMigration(k.mod, old, next.mod);
    expect(r.status).toBe("ready");
    expect(r.draft?.snapshot.values).toMatchObject({ chart: 9, sail: 8 });
    expect(old.snapshot.values).toMatchObject({ chart: 8, sail: 8 });
    expect(collision(next.mod.lock, [k.mod.lock])).toBeUndefined();
    expect(
      collision({ ...k.house.lock, digest: "0".repeat(64) }, [k.mod.lock])?.id,
    ).toBe(layerId("house"));
    expect(
      collision(k.mod.lock, [{ ...k.base.mod.lock, digest: "1".repeat(64) }])
        ?.id,
    ).toBe(k.base.mod.lock.id);
  });
});
