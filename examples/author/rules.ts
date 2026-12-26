// Only the offline worksheet knows this scenario. Exercise the same actions
// as the player without installing a package or touching browser storage.
import type { Mod } from "../../src/contracts";
import { numericRows, optionsFor, sourceTable } from "../../src/data";
import {
  type Action,
  create,
  current,
  dispatch,
  verifyDraft,
} from "../../src/engine";
import { poolRules } from "../../src/mechanics";
import { preset, projectFields } from "../../src/pdfPlan";
import { releaseChanges } from "../../src/studio/releaseChanges";

export type Track = "form" | "rules";
export class ExerciseIssue extends Error {}
export function need(ok: unknown, help: string): asserts ok {
  if (!ok) throw new ExerciseIssue(help);
}

// Use the same fixed examples for the visible table and the engine replay.
export const cases = [
  { job: "观星员", die: 4, spent: 3, observe: 7, note: 2 },
  { job: "观星员", die: 3, spent: 2, observe: 6, note: 3 },
  { job: "观星员", die: 2, spent: 3, observe: 5, note: 2 },
  { job: "观星员", die: 3, spent: 1, observe: 3, note: 4 },
  { job: "抄录员", die: 4, spent: 3, observe: 5, note: 2 },
];

export function inspectRules(m: Mod) {
  const field = (label: string, type: string) => {
    const all = m.model.fields.filter(
      (f) => f.label === label && f.type === type,
    );
    need(
      all.length === 1 && all[0].required,
      "请核对「" + label + "」的字段名、类型和必填设置。",
    );
    return all[0].id;
  };
  const name = field("姓名", "text");
  const home = field("故乡", "choice");
  const role = field("随行职务", "choice");
  const dice = field("灵感", "roll");
  need(m.model.nameField === name, "请设「姓名」为角色名称来源。");
  need(
    sourceTable(m, home)?.name === "出发地" &&
      sourceTable(m, role)?.name === "同行分工",
    "请核对故乡、随行职务的来源数据表。",
  );
  const option = (id: string, label: string) => {
    const items = optionsFor(m, id).filter((row) => row.name === label);
    need(items.length === 1, "请核对选项「" + label + "」的名称和数量。");
    return items[0].id;
  };
  const town = option(home, "雾港");
  option(home, "松林镇");
  option(home, "石桥村");
  const table = m.tables.collections?.find(
    (t) => t.kind === "numbers" && t.name === "研习项目",
  );
  need(table, "请创建「研习项目」数值表。");
  const records = numericRows(m, table.id);
  const observe = records.find((r) => r.name === "调查");
  const note = records.find((r) => r.name === "记录");
  need(
    observe?.base === 2 && note?.base === 1,
    "请核对研习项目中调查与记录的基础值，应为 2 和 1。",
  );
  const pool = poolRules(m.rules).find((p) => p.label === "研习点");
  need(
    pool && pool.table === table.id && pool.budget === 4 && pool.spendAll,
    "请把「研习点」指向研习项目，并要求用完 4 点。",
  );
  for (const c of cases) {
    let draft = create(m, "exercise");
    const faces = [5, c.die];
    function send(action: Action, hint: string) {
      try {
        draft = dispatch(
          m,
          draft,
          {
            ...action,
            draftId: draft.draftId,
            actionId: "step" + draft.revision,
            expectedRevision: draft.revision,
          },
          () => faces.shift()!,
        ).draft;
      } catch {
        throw new ExerciseIssue(hint);
      }
    }
    const checkPage = (title: string) =>
      need(
        current(m, draft).page?.title === title,
        "请核对流程连线和页面标题，这一步应进入「" + title + "」。",
      );
    const next = () =>
      send(
        { action: "exit", payload: { port: "confirm" } },
        "请检查当前页面的确认出口和必填项。",
      );
    checkPage("旅人档案");
    const start =
      "请在旅人档案放置姓名、故乡、随行职务和灵感，检查是否能选择和掷骰。";
    send(
      { action: "input.set", payload: { target: name, value: "陆桥" } },
      start,
    );
    send(
      { action: "choice.set", payload: { target: home, value: town } },
      start,
    );
    send(
      {
        action: "choice.set",
        payload: { target: role, value: option(role, c.job) },
      },
      start,
    );
    send({ action: "roll", payload: { target: dice } }, start);
    next();
    checkPage("旅途研习");
    const put = (target: string, amount: number) =>
      send(
        {
          action: "allocation.set",
          payload: { pool: pool.id, target, amount },
        },
        "请检查旅途研习中点数池的位置、价格和可分配项。",
      );
    put(observe.id, c.spent);
    put(note.id, 4 - c.spent);
    next();
    checkPage("核对手记");
    need(
      current(m, draft).page?.components.some(
        (item) => item.type === "summary",
      ),
      "请在核对手记放置角色摘要。",
    );
    next();
    need(current(m, draft).node.type === "end", "核对手记应连到创建完成。");
    verifyDraft(m, draft);
    const { values, remaining } = draft.snapshot;
    need(
      remaining === 0 &&
        values[observe.id] === c.observe &&
        values[note.id] === c.note,
      c.job +
        "、灵感 " +
        (5 + c.die) +
        "、投入调查 " +
        c.spent +
        " 点时，应得调查 " +
        c.observe +
        "、记录 " +
        c.note +
        "。请检查适用选项和两个加值条件。",
    );
    const fields = projectFields(m, draft, preset(m));
    const expected = {
      "Hero.Name": "陆桥",
      "Hero.Story": "雾港",
      "Hero.Inspiration": String(5 + c.die),
      "Hero.Observer": c.job === "观星员",
      "Skill.Observe": String(c.observe),
      "Skill.Note": String(c.note),
    };
    for (const [key, value] of Object.entries(expected)) {
      const result = fields.find((f) => f.field === key);
      need(
        result?.included && result.value === value && !result.readOnly,
        "请核对 PDF 中 " + key + " 的来源、勾选条件和可编辑设置。",
      );
    }
  }
}

export function inspectRuleUpdate(first: Mod, next: Mod) {
  const observer = (m: Mod) =>
    m.tables.collections
      ?.find((t) => t.name === "同行分工")
      ?.rows.find((r) => r.name === "观星员" && !r.archived);
  const before = observer(first);
  // Compare the complete visible diff after restoring the one permitted edit
  // in a copy. Never mutate the loaded package or compare localized diff text.
  const copy = structuredClone(next);
  const after = observer(copy);
  need(
    before &&
      after &&
      before.id === after.id &&
      after.description.trim() &&
      before.description.trim() !== after.description.trim(),
    "请在原「同行分工」表里修改观星员的记录说明。",
  );
  after.description = before.description;
  need(
    releaseChanges(first, copy).length === 0,
    "进阶练习只改观星员的记录说明和版本号，请检查其他改动。",
  );
}
