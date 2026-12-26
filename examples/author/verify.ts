// These tasks and expectations belong exclusively to the optional exercise.
// No exercise names, field keys or expected results enter the app.
import { PDFDocument } from "pdf-lib";
import { loadMod } from "../../src/loader";
import { rollRules } from "../../src/mechanics";
import { optionsFor, titleField } from "../../src/data";
import { unpackCharacter, verifyBackup } from "../../src/backup";
import { compile, unpackProject } from "../../src/studio/project";
import { releaseChanges } from "../../src/studio/releaseChanges";
import type { Mod } from "../../src/contracts";
import {
  ExerciseIssue,
  need,
  inspectRules,
  inspectRuleUpdate,
  type Track,
} from "./rules";

export const files = {
  first: ["首版 MOD", ".trpgmod", "1.0.0"],
  pdf: ["试跑 PDF", ".pdf", "固定骰面，保留 9 点"],
  character: ["旧角色完整备份", ".trpgchar", "使用首版保存的练习角色"],
  next: ["新版 MOD", ".trpgmod", "1.0.1"],
  project: ["新版工程备份", ".trpgproject", "1.0.1"],
} as const;
export type Slot = keyof typeof files;
type Verdict = { state: "pass" | "fail" | "waiting"; text: string };
export type Report = Partial<Record<Slot, Verdict>>;

function inspect(m: Mod, template: Uint8Array, track: Track) {
  need(m.manifest.version === "1.0.0", "请选取 v1.0.0 的规则包。");
  need(m.manifest.name.trim() !== "新规则", "请为练习规则取一个名称。");
  need(
    m.pdf.mode === "editable" &&
      m.template.length === template.length &&
      template.every((byte, i) => byte === m.template[i]),
    "请使用试用页提供的原始空白表单。",
  );
  const source = (field: string) =>
    m.pdf.bindings.find((b) => b.field === field)?.source;
  need(
    m.pdf.bindings.length === 6 && !m.pdf.bindings.some((b) => b.readOnly),
    "请绑定六个格子并保持可编辑。",
  );
  need(
    !!titleField(m) && source("Hero.Name") === titleField(m)?.id,
    "请在工程信息核对角色名称来源，并把同一个角色名写入姓名格。",
  );
  const [roll] = rollRules(m.rules);
  need(
    roll &&
      roll.target === source("Hero.Inspiration") &&
      roll.expression.toLowerCase().replace(/\s+/g, "") === "2d6" &&
      roll.rerolls === 1 &&
      roll.keep === "highest",
    "请把灵感格绑定到 2d6，允许重掷 1 次并保留最高结果。",
  );
  const mark = m.pdf.bindings.find((b) => b.field === "Hero.Observer");
  need(
    mark?.type === "checkbox" &&
      optionsFor(m, mark.source).some(
        (r) => r.id === mark.equals && r.name === "观星员",
      ),
    "请将 Hero.Observer 绑定到「观星员」选项。",
  );
  if (track === "rules") return inspectRules(m);
  need(
    m.model.fields.length === 6,
    "入门练习需要六个字段。请检查是否多建了姓名输入框，或选了进阶练习的规则包。",
  );
  for (const [key, label, type] of [
    ["Hero.Story", "故乡", "text"],
    ["Skill.Observe", "调查", "text"],
    ["Skill.Note", "记录", "text"],
    ["Hero.Inspiration", "灵感", "roll"],
  ])
    need(
      m.model.fields.some(
        (f) => f.id === source(key) && f.type === type && f.label === label,
      ),
      "请核对 " + key + " 的来源类型，显示名称应为「" + label + "」。",
    );
  const shown = new Set(
    m.model.sheet?.sections.flatMap((s) =>
      s.items
        .filter((item) => item.kind === "field")
        .map((item) => item.source),
    ),
  );
  need(
    m.model.fields.every((f) => shown.has(f.id)),
    "请在「成卡展示」放入六个字段，或按车卡页面生成。",
  );
}

async function inspectPdf(bytes: Uint8Array, track: Track) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const form = doc.getForm();
  const expected: [string, string, string][] = [
    ["Hero.Name", "姓名", "陆桥"],
    ["Hero.Inspiration", "灵感", "9"],
    ["Skill.Observe", "调查", "7"],
    ["Skill.Note", "记录", track === "rules" ? "2" : "3"],
    ["Hero.Story", "故乡", "雾港"],
  ];
  need(
    doc.getPageCount() === 1 &&
      form.getFields().length === 6 &&
      !form.getFields().some((field) => field.isReadOnly()),
    "请选用一页、六个控件的可填练习表。",
  );
  for (const [key, label, value] of expected)
    need(
      form.getTextField(key).getText() === value,
      "请检查「" + label + "」的绑定与试跑结果，应为「" + value + "」。",
    );
  need(
    form.getCheckBox("Hero.Observer").isChecked(),
    "请在试跑中勾选观星员并检查绑定。",
  );
}

export async function checkFiles(
  picked: Partial<Record<Slot, File>>,
  template: Uint8Array,
  track: Track,
): Promise<Report> {
  const report: Report = {};
  let first: Mod | undefined, next: Mod | undefined;
  async function check(
    slot: Slot,
    success: string,
    run: (bytes: Uint8Array) => Promise<void>,
    needs?: Slot,
  ) {
    const file = picked[slot];
    if (!file) return;
    if (needs && report[needs]?.state !== "pass") {
      report[slot] = {
        state: "waiting",
        text: "请先核对" + files[needs][0] + "。",
      };
      return;
    }
    try {
      need(
        file.name.toLowerCase().endsWith(files[slot][1]),
        "请选择 " + files[slot][1] + " 文件。",
      );
      need(
        file.size > 0 && file.size <= 16_000_000,
        "请使用 16 MB 以内的非空练习文件。",
      );
      await run(new Uint8Array(await file.arrayBuffer()));
      report[slot] = { state: "pass", text: success };
    } catch (e) {
      // Do not put personal filenames, form contents or parser errors in a report.
      report[slot] = {
        state: "fail",
        text:
          e instanceof ExerciseIssue
            ? e.message
            : "无法核对，请从工坊重新导出对应的练习文件。",
      };
    }
  }
  await check(
    "first",
    track === "rules"
      ? "已走完三页流程，五组条件加值与表单结果均正确。"
      : "首版表单、姓名、掷骰、勾选和展示符合目标。",
    async (bytes) => {
      first = await loadMod(bytes);
      inspect(first, template, track);
    },
  );
  await check("pdf", "六个结果与固定试跑一致。", (bytes) =>
    inspectPdf(bytes, track),
  );
  await check(
    "character",
    "已保存的角色和所含规则都与首版匹配。",
    async (bytes) => {
      const card = unpackCharacter(bytes);
      need(
        card.final && card.bytes,
        "请先保存角色，再导出含规则包的完整备份。",
      );
      need(
        card.draft.lock.digest === first?.lock.digest,
        "这份角色没有使用已选首版，请核对角色的规则版本。",
      );
      const locked = await verifyBackup(card, card.bytes);
      need(
        locked.lock.digest === first?.lock.digest,
        "完整备份里的规则与首版不符。",
      );
    },
    "first",
  );
  await check(
    "next",
    track === "rules"
      ? "包标识一致，仅修改了观星员说明和版本。"
      : "包标识一致，可见内容仅改变了简介和版本。",
    async (bytes) => {
      next = await loadMod(bytes);
      need(
        first && first.manifest.id === next.manifest.id,
        "请在原工程改版，保留首版包标识。",
      );
      need(next.manifest.version === "1.0.1", "请选取 v1.0.1 的规则包。");
      if (track === "rules") return inspectRuleUpdate(first, next);
      need(
        next.manifest.description.trim() !== first.manifest.description.trim(),
        "请在工程信息修改一条规则包简介，保存后重新导出。",
      );
      const changes = releaseChanges(first, next);
      need(
        changes.length === 1 &&
          changes[0].group === "工程信息" &&
          changes[0].label === "规则包简介",
        "这次练习只修改规则包简介和版本号，请检查其他改动。",
      );
    },
    "first",
  );
  await check(
    "project",
    "工程重新打包后与新版完全一致。",
    async (bytes) => {
      const result = await compile(unpackProject(bytes));
      need(
        result.mod.lock.digest === next?.lock.digest,
        "请在导出新版的同一个工程、同一次修改后重新备份。",
      );
    },
    "next",
  );
  return report;
}
