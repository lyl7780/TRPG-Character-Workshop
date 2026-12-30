import { readFileSync } from "node:fs";
import { stations } from "./mechanisms";
import { compile, type Project } from "../../src/studio/project";
import {
  allowExtension,
  compareTables,
} from "../../src/studio/extensionDesign";
import { loadLayer, packLayer, packBundle } from "../../src/layerArchive";
import type { Layer } from "../../src/contracts";
import { loadMod } from "../../src/loader";

export const chartKey = "skills:chart:base";
export const names = { charts: "水道图", pilots: "引航班", house: "港口房规" };
export const layerId = (key: keyof typeof names) => "tcw.harbour." + key;

export function openPorts(newer = false) {
  const { project, routes } = stations();
  const d = project.def;
  Object.assign(d.manifest, {
    id: "tcw.exercises.stations",
    version: newer ? "1.2.0" : "1.1.0",
    name: "双港手册 · 远航",
    description: "两地登记，共同研习。可选装任务和旅途本领扩展。",
    license: "Apache-2.0",
    author: "TRPG 车卡工坊",
  });
  const [tasks, skills] = d.tables.collections!;
  tasks.columns.push({ id: "shift", label: "值班时段", type: "text" });
  allowExtension(d, tasks.id, "append", true);
  allowExtension(d, tasks.id, "description", true);
  allowExtension(d, tasks.id, "column", true, "shift");
  allowExtension(d, skills.id, "base", true);
  allowExtension(d, skills.id, "description", true);
  if (newer) {
    for (const effect of d.rules.effects)
      if (effect.source === "scout") effect.add = 2;
    tasks.rows[0].description = "选中后，测绘增加 2 点。";
  }
  project.template = new Uint8Array(
    readFileSync("examples/cases/stations-open.pdf"),
  );
  return { project, routes };
}

export function kitDraft(base: Project, key: keyof typeof names) {
  const p = structuredClone(base);
  const [tasks, skills] = p.def.tables.collections!;
  p.def.manifest.version = "1.1.1";
  switch (key) {
    case "charts":
      skills.rows[0].base = 3;
      skills.rows[0].description = "旧海图上标明了暗礁的边界。";
      tasks.rows.push({
        id: "lamp",
        name: "守灯",
        description: "校准港灯，不增加本领。",
        values: { shift: "黄昏" },
      });
      break;
    case "pilots":
      skills.rows[1].base = 4;
      tasks.rows[1].values = { shift: "晨潮" };
      break;
    case "house":
      skills.rows[0].base = 5;
      skills.rows[1].base = 4;
      break;
  }
  return p;
}
export async function layerKit(newer = false) {
  const { project, routes } = openPorts(newer);
  const base = await compile(project);
  const make = async (key: keyof typeof names, description: string) => {
    const draft = kitDraft(project, key);
    const { changes, excluded } = compareTables(base.mod, draft.def);
    if (excluded.length || changes.some((c) => c.issue))
      throw Error("样例中存在无法发布的改动");
    const layer: Layer = {
      manifest: {
        kind: "extension",
        specVersion: "0.2.26",
        id: layerId(key),
        version: "1.0.0",
        name: names[key],
        author: "TRPG 车卡工坊",
        description,
        license: "Apache-2.0",
        base: { id: base.mod.lock.id, min: "1.1.0", max: "1.2.0" },
        requires:
          key === "pilots"
            ? [{ id: layerId("charts"), min: "1.0.0", max: "1.0.0" }]
            : [],
        ...(key === "house" ? { houseRule: true } : {}),
      },
      changes: changes.map((c) => c.change),
    };
    return loadLayer(packLayer(layer));
  };
  const charts = await make("charts", "增加守灯任务，并将测绘基础值改为 3。");
  const pilots = await make(
    "pilots",
    "需要水道图。为领航标注班次，航行基础值改为 4。",
  );
  const house = await make(
    "house",
    "测绘基础值为 5，航行基础值为 4。由玩家选择采用哪项改动。",
  );
  const decision = { key: chartKey, use: house.lock.id };
  const layers = [house, pilots, charts];
  const bytes = await packBundle(base.mod, base.bytes, layers, [decision]);
  const mod = await loadMod(bytes);
  return {
    project,
    base,
    routes,
    charts,
    pilots,
    house,
    layers,
    decision,
    bytes,
    mod,
  };
}
