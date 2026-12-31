import { lightHouse } from "./styles";
import { sail } from "./canvas";
import { newProfile } from "../../src/studio/profileDesign";
import type { ProfileGroup } from "../../src/contracts";
export function tideBook(adaptive = false) {
  const p = lightHouse(true);
  Object.assign(p.def.manifest, {
    id: "tcw.practice.tide",
    name: "潮声手札 · " + (adaptive ? "窄屏版" : "原版"),
    version: adaptive ? "1.1.0" : "1.0.0",
    specVersion: adaptive ? "0.2.32" : "0.2.31",
    description:
      "原创练习 · 保持桌面画布和样式，在手机上先看本领，平板上并排阅读。",
  });
  if (adaptive) {
    const sheet = p.def.model.sheet!;
    const phone = newProfile(sheet, "phone");
    const tablet = newProfile(sheet, "tablet");
    const order: ProfileGroup[] = [
      { section: "heading" },
      { section: "duty" },
      { section: "skills" },
      { section: "history" },
      { section: "cargo", folded: true },
      { section: "guide", folded: true },
    ];
    phone.groups = order;
    tablet.groups = order.map(({ section }) =>
      section === "guide" || section === "cargo"
        ? { section, wide: true }
        : { section, wide: false },
    );
    sheet.responsive = { phone, tablet };
  }
  return p;
}
export function tideRoutes(adaptive = false) {
  return sail(tideBook(adaptive));
}
