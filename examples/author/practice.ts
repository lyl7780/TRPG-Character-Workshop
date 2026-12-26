import { checkFiles, files, type Slot, type Report } from "./verify";
import { cases, type Track } from "./rules";

const one = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const track: Track = location.hash === "#rules" ? "rules" : "form";
const title = track === "rules" ? "进阶 · 从零建模" : "入门 · 表单起步";
const steps = Array.from(
  document.querySelectorAll<HTMLElement>("[data-step]"),
).filter((step) => !step.dataset.track || step.dataset.track === track);
one<HTMLProgressElement>("progress").max = steps.length;
document.title = title + " · 远行手记";
if (track === "rules") {
  one("#intro").textContent =
    "进阶 · 从空白工程制作 MOD，用数据表、点数和条件决定结果。";
  const link = one<HTMLAnchorElement>("#switch");
  link.href = "#form";
  link.textContent = "另开入门练习 · 表单起步 ↗";
  for (const c of cases) {
    const row = one<HTMLTableSectionElement>("#cases").insertRow();
    for (const value of [c.job, "5 " + c.die, c.spent, c.observe, c.note])
      row.insertCell().textContent = String(value);
  }
}
const answers = one<HTMLSelectElement>("#answer");
const notes = one<HTMLTextAreaElement>("textarea");
const slots = Object.keys(files) as Slot[];
const template = Uint8Array.from(atob(one("#blank").textContent!), (c) =>
  c.charCodeAt(0),
);
const choices = Array.from(answers.options, (v) => v.text);
const version = one("#version").textContent!;
const storageKey = "tcw:practice:journey:" + version + ":" + track;
const empty = () => steps.map(() => ({ state: 0, hint: false, note: "" }));
let responses = empty();
let index = 0;
let results: Report = {};
let revision = 0;
let checking = false;

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20_000);
}
one("#sheet").onclick = () =>
  download("远行手记-空白练习表.pdf", template, "application/pdf");
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (
      saved &&
      Array.isArray(saved.responses) &&
      saved.responses.length === steps.length &&
      saved.responses.every(
        (v: (typeof responses)[number]) =>
          v &&
          Number.isInteger(v.state) &&
          choices[v.state] &&
          typeof v.hint === "boolean" &&
          typeof v.note === "string" &&
          v.note.length <= 800,
      )
    ) {
      responses = saved.responses;
      if (Number.isInteger(saved.index) && steps[saved.index])
        index = saved.index;
    }
  } catch {
    // Storage is optional for a local file. A text download still works.
  }
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ responses, index }));
    one("#status").textContent = "步骤和备注已保存在此浏览器，仅在本机使用。";
  } catch {
    one("#status").textContent = "本页无法保存进度，关闭前请导出记录。";
  }
}
function update() {
  const count = responses.filter((v) => v.state === 1 || v.state === 2).length;
  one("#progress").textContent = count + " / " + steps.length;
  one<HTMLProgressElement>("progress").value = count;
  responses.forEach((row, i) => {
    const button = buttons[i];
    button.dataset.state = String(row.state);
    button.querySelector("span")!.textContent =
      row.state === 1 || row.state === 2
        ? "✓"
        : row.state === 3
          ? "!"
          : String(i + 1);
    button.setAttribute(
      "aria-label",
      steps[i].dataset.step + " · " + choices[row.state],
    );
  });
  save();
}
function show(i: number, focus = true) {
  const reviewing = i === steps.length;
  if (!reviewing) index = i;
  steps.forEach((s, k) => {
    s.hidden = k !== i;
    if (k === i) buttons[k].setAttribute("aria-current", "step");
    else buttons[k].removeAttribute("aria-current");
  });
  one("#review").setAttribute("aria-pressed", String(reviewing));
  one("#response").hidden = reviewing;
  one("#checks").hidden = !reviewing;
  answers.selectedIndex = responses[index].state;
  notes.value = responses[index].note;
  one<HTMLButtonElement>("#prev").disabled = index === 0;
  one("#next").textContent = index === steps.length - 1 ? "核对文件" : "下一步";
  if (focus) one("section:not([hidden]) h2").focus();
  update();
}

const buttons = steps.map((s, i) => {
  const button = document.createElement("button");
  button.append(document.createElement("span"), s.dataset.step!);
  button.onclick = () => show(i);
  one("nav").append(button);
  const help = s.querySelector("details")!;
  help.ontoggle = () => {
    if (help.open) {
      responses[i].hint = true;
      save();
    }
  };
  return button;
});
one("#prev").onclick = () => show(index - 1);
one("#next").onclick = () => show(index + 1);
one("#review").onclick = () => show(steps.length);
one("#back").onclick = () => show(index);
answers.onchange = () => {
  responses[index].state = answers.selectedIndex;
  update();
};
notes.oninput = () => {
  responses[index].note = notes.value;
  save();
};

const rows = slots.map((key) => {
  const [label, ext, help] = files[key];
  const row = document.createElement("div");
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ext;
  input.setAttribute("aria-label", label);
  const name = document.createElement("b");
  name.textContent = label;
  const info = document.createElement("small");
  info.textContent = help;
  const clear = document.createElement("button");
  clear.textContent = "清除";
  clear.setAttribute("aria-label", "清除" + label);
  clear.hidden = true;
  clear.onclick = () => {
    input.value = "";
    void verify();
  };
  input.onchange = () => void verify();
  row.append(name, input, clear, info);
  one("#slots").append(row);
  return { key, input, info, clear, help };
});
async function verify() {
  const mine = ++revision;
  checking = true;
  results = {};
  one("#score").textContent = "核对中";
  one("#summary").textContent = "正在本机核对…";
  const selected: Partial<Record<Slot, File>> = {};
  for (const { input, key, info, help, clear } of rows) {
    const file = input.files?.[0];
    if (file) selected[key] = file;
    clear.hidden = !file;
    info.textContent = file ? "核对中…" : help;
    info.dataset.state = "";
  }
  const result = await checkFiles(selected, template, track);
  if (mine !== revision) return;
  results = result;
  checking = false;
  for (const { key, info } of rows) {
    const line = results[key];
    if (line) {
      info.dataset.state = line.state;
      info.textContent =
        (line.state === "pass"
          ? "通过 · "
          : line.state === "fail"
            ? "请调整 · "
            : "待核对 · ") + line.text;
    }
  }
  const passed = slots.filter((k) => results[k]?.state === "pass").length;
  one("#score").textContent = passed + " / " + slots.length;
  one("#summary").textContent =
    passed === slots.length
      ? "五份练习文件均通过核对。请再确认旧角色的版本。"
      : "已通过 " + passed + " 项。首版用于核对角色和新版，新版用于核对工程。";
}
function report() {
  const marks = { pass: "通过", fail: "未通过", waiting: "待核对" };
  const lines = [
    "远行手记 · Studio 作者试用 " + version,
    title,
    "",
    "个人体验（作者自评）",
  ];
  responses.forEach((item, i) => {
    lines.push(
      i +
        1 +
        "　" +
        steps[i].dataset.step +
        "　" +
        choices[item.state] +
        (item.hint ? "　展开过提示" : "　未展开提示"),
    );
    if (item.note.trim())
      lines.push("　备注　" + item.note.trim().replaceAll("\n", "\n　　　　"));
  });
  lines.push("", "练习文件（仅供核对，不代替本人操作）");
  for (const k of slots) {
    const v = results[k];
    lines.push(
      files[k][0] +
        "　" +
        (checking ? "核对中" : v ? marks[v.state] : "未选择"),
    );
  }
  download(
    "远行手记-" + (track === "rules" ? "进阶" : "入门") + "-试用记录.txt",
    "\uFEFF" + lines.join("\r\n"),
    "text/plain;charset=utf-8",
  );
}
one("#report").onclick = one("#finish").onclick = report;
one("#clear").onclick = () => {
  if (
    !confirm(
      "只清空本次试用的步骤、备注和文件选择？不会删除工坊中的资料或原文件。",
    )
  )
    return;
  responses = empty();
  steps.forEach((s) => (s.querySelector("details")!.open = false));
  rows.forEach(({ input }) => {
    input.value = "";
  });
  void verify();
  show(0);
};
load();
show(index, false);
void verify();
