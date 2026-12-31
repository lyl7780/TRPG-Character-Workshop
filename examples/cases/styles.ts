import { harbourProject, sail } from "./canvas";
import { baseStyle } from "../../src/cardStyles";
import type { GroupStyle } from "../../src/contracts";
export function lightHouse(revised = false) {
  const p = harbourProject();
  Object.assign(p.def.manifest, {
    name: "灯塔印记 · " + (revised ? "修订版" : "原版"),
    specVersion: "0.2.31",
    version: revised ? "1.1.0" : "1.0.0",
    id: "tcw.practice.lantern",
    description: "原创练习 · 修改公共模板后核对一处固定版本与两处单独设置。",
  });
  const sheet = p.def.model.sheet!;
  const cover: GroupStyle = {
    ...baseStyle,
    background: "#123337",
    accent: "#80e5c8",
    font: "serif",
    scale: 105,
    border: "line",
    radius: 18,
  };
  const log: GroupStyle = {
    ...baseStyle,
    background: "#152638",
    accent: "#93c7ed",
    radius: 12,
    scale: 100,
    density: "compact",
    border: "stripe",
  };
  sheet.styles = [
    {
      id: "cover",
      name: "港口铭牌",
      settings: revised
        ? {
            ...cover,
            background: "#f7ebd4",
            accent: "#974412",
            scale: 96,
            radius: 6,
          }
        : cover,
    },
    {
      id: "logbook",
      name: "航行册",
      settings: revised
        ? { ...log, background: "#e0eee9", accent: "#116156", radius: 6 }
        : log,
    },
  ];
  sheet.defaultStyle = "logbook";
  const [name, position, cargo] = sheet.sections;
  name.appearance = {
    template: "cover",
    overrides: { scale: 122, alignment: "center" },
  };
  position.appearance = { template: "cover", snapshot: { ...cover } };
  cargo.appearance = { overrides: { radius: 22 } };
  return p;
}
export function lightHouseRoutes(revised = false) {
  return sail(lightHouse(revised));
}
