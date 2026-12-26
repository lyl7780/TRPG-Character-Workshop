import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { studioServer, openStarter, btn, download } from "./studioHelpers";
import { packCases, unpackCases } from "../src/studio/caseArchive";
import { packProject, unpackProject } from "../src/studio/project";
import { exercises, makeExercise } from "../examples/cases/mechanisms";
import { loadMod } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";

studioServer();
test("an existing v1 Studio site upgrades in place without changing its draft, version history or template", async ({
  page: p,
}) => {
  const { def, layout } = starterProject(starters[0]);
  const id = crypto.randomUUID();
  await p.goto("/catalog.json");
  await p.evaluate(
    ({ def, layout, id }) =>
      new Promise<void>((resolve, reject) => {
        const db = indexedDB.open("tcw-studio", 10);
        db.onerror = () => reject(db.error);
        db.onupgradeneeded = () => {
          const store = db.result.createObjectStore("entries", {
            keyPath: "id",
          });
          store.createIndex("updated", "updated");
          store.put({
            id,
            name: def.manifest.name,
            revision: 9,
            updated: 123,
            version: def.manifest.version,
            published: { "sample@1.0.0": "old" },
            sourcePdf: "本地样张.pdf",
          });
          db.result.createObjectStore("drafts").put({ def, layout }, id);
          db.result
            .createObjectStore("templates")
            .put(new Uint8Array([1, 3, 5]), id);
        };
        db.onsuccess = () => {
          db.result.close();
          resolve();
        };
      }),
    { def, layout, id },
  );
  await p.goto("/#/studio");
  await expect(p.locator(".projectOpen")).toContainText("本地样张.pdf");
  await p.locator(".projectOpen").click();
  await click(p, "试跑");
  await hero(p).fill("月港");
  await opened(p);
  await save(p, "升级后");
  const result = await p.evaluate(
    (id) =>
      new Promise<unknown>((resolve, reject) => {
        const db = indexedDB.open("tcw-studio");
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const tx = db.result.transaction([
            "entries",
            "drafts",
            "templates",
            "cases",
          ]);
          const requests = ["entries", "drafts", "templates", "cases"].map(
            (k) => tx.objectStore(k).get(id),
          );
          tx.oncomplete = () => {
            const [entry, draft, pdf, cases] = requests.map((r) => r.result);
            resolve({
              entry,
              formula: draft.def.manifest.id,
              template: Array.from(pdf),
              count: cases.items.length,
            });
            db.result.close();
          };
        };
      }),
    id,
  );
  expect(result).toMatchObject({
    entry: { revision: 9, updated: 123, published: { "sample@1.0.0": "old" } },
    template: [1, 3, 5],
    formula: def.manifest.id,
    count: 1,
  });
});
const click = async (p: Page, ...list: string[]) => {
  for (const label of list) await btn(p, label).click();
};
const book = (p: Page) => p.getByRole("dialog", { name: "试跑案例" });
const cases = (p: Page) => book(p).locator(".caseList button");
const status = (p: Page) => book(p).locator(".caseCounts");
const caseName = (p: Page) => p.getByLabel("案例名称", { exact: true });
const hero = (p: Page) =>
  p.getByRole("textbox", { name: "角色名", exact: true });
const opened = async (p: Page) => {
  await click(p, "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
};
const confirm = (p: Page, accept = true) =>
  p.once("dialog", (d) => (accept ? d.accept() : d.dismiss()));
const save = async (p: Page, name: string) => {
  await caseName(p).fill(name);
  await click(p, "保存为案例");
  await expect(book(p).getByRole("status")).toContainText("已在本机保存");
  await expect(cases(p).filter({ hasText: name }).first()).toBeVisible();
};
const inputFile = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const openProject = async (p: Page, project: Uint8Array) => {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(inputFile("路线.trpgproject", project));
  await click(p, "试跑");
  await opened(p);
};
const importCases = async (p: Page, bytes: Uint8Array, dialog = true) => {
  if (dialog) confirm(p);
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(inputFile("路线.trpgtests", bytes));
};
async function exercise(p: Page, i: number, changed = true) {
  const e = await makeExercise(exercises[i]);
  await openProject(p, packProject(changed ? e.revised : e.project));
  const archive = packCases(e.items, e.project.def.manifest.id);
  await importCases(p, archive);
  await expect(cases(p)).toHaveCount(e.items.length);
  return { archive, e };
}

test("an unfinished trial and a complete weighted route survive refresh, remain private and travel separately with the author", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "加权抽取");
  await click(p, "试跑");
  await hero(p).fill("试填名仅案例可见");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await p.getByLabel("待用抽牌位置").fill("6 6 9527");
  await click(p, "抽取 2 张");
  await opened(p);
  await save(p, "初探中途");
  await caseName(p).fill("  初探中途 ");
  await expect(btn(p, "保存为案例")).toBeDisabled();
  await expect(book(p)).toContainText("已有同名案例");
  await p.keyboard.press("Escape");
  await click(p, "下一步", "抽取 1 张", "下一步", "完成试跑");
  await opened(p);
  await save(p, "按原路完成");
  await click(p, "全部复测");
  await expect(status(p)).toContainText("一致 2");
  await click(p, "关闭试跑案例", "返回编辑器");
  await p.reload();
  await click(p, "试跑");
  await expect(btn(p, "复测上次试跑")).toHaveCount(0);
  await expect(hero(p)).toHaveValue("");
  await opened(p);
  await expect(cases(p)).toHaveCount(2);
  await expect(status(p)).toContainText("未复测 2");
  const testFile = info.outputPath("tests.trpgtests");
  await download(p, "导出案例", testFile);
  await click(p, "初探中途", "带入试跑");
  await expect(hero(p)).toHaveValue("试填名仅案例可见");
  await expect(p.getByLabel("待用抽牌位置")).toHaveValue("9527");
  await expect(p.locator(".deckCard strong")).toHaveText(["海玻璃", "琥珀"]);
  await opened(p);
  await click(p, "按原路完成");
  confirm(p, false);
  await click(p, "带入试跑");
  await expect(book(p)).toBeVisible();
  confirm(p);
  await click(p, "带入试跑");
  await expect(p.locator(".characterCard")).toContainText(/发现值\s*8/);
  await click(p, "返回编辑器");
  const file = info.outputPath("clean.trpgproject");
  const packageFile = info.outputPath("clean.trpgmod");
  await download(p, "备份工程", file);
  await download(p, "导出 MOD", packageFile);
  for (const target of [file, packageFile]) {
    const files = unzipSync(readFileSync(target));
    expect(Object.keys(files)).not.toContain("trials.json");
    for (const bytes of Object.values(files))
      expect(strFromU8(bytes)).not.toMatch(
        /试填名仅案例可见|9527|初探中途|按原路完成/,
      );
  }
  const id = unpackProject(readFileSync(file)).def.manifest.id;
  expect((await loadMod(readFileSync(packageFile))).lock.id).toBe(id);
  expect(unpackCases(readFileSync(testFile), id)).toHaveLength(2);
  const fresh = await browser.newPage({ baseURL: new URL("/", p.url()).href });
  try {
    await openProject(fresh, readFileSync(file));
    await expect(cases(fresh)).toHaveCount(0);
    await importCases(fresh, readFileSync(testFile));
    await click(fresh, "全部复测");
    await expect(status(fresh)).toContainText("一致 2");
    await click(fresh, "关闭试跑案例");
    await expect(hero(fresh)).toHaveValue("");
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});

test("a revised project reports differences alongside unchanged controls, filters, renames, and updates only an accepted baseline", async ({
  page: p,
}, info) => {
  const { archive } = await exercise(p, 1);
  await importCases(p, archive, false);
  await expect(book(p)).toContainText("未重复导入");
  await click(p, "全部复测");
  await expect(status(p)).toContainText("一致 1");
  await expect(status(p)).toContainText("变化 1");
  const table = book(p).getByRole("table", { name: "复测结果变化" });
  await expect(table.locator("tbody tr")).toHaveText([/调查\s*7\s*8/]);
  await p.screenshot({ path: "output/studio/case-comparison.png" });
  await p.getByLabel("仅变化和中断").check();
  await expect(cases(p)).toHaveCount(1);
  const report = info.outputPath("report.json");
  await download(p, "导出报告", report);
  const data = JSON.parse(readFileSync(report, "utf8"));
  expect(data.cases.map((c: { status: string }) => c.status)).toEqual([
    "变化",
    "一致",
  ]);
  expect(data.mod.version).toBe("1.0.1");
  expect(data.cases[0].differences).toEqual([
    { label: "调查", before: 7, after: 8 },
  ]);
  confirm(p, false);
  await click(p, "以本次结果更新预期");
  await expect(table).toBeVisible();
  confirm(p);
  await click(p, "以本次结果更新预期");
  await expect(status(p)).toContainText("未复测 1");
  await expect(cases(p)).toHaveCount(2);
  await click(p, "复测本条");
  await expect(status(p)).toContainText("一致 2");
  await click(p, "重命名案例");
  await p.getByLabel("修改案例名称").fill("专精调整后");
  await click(p, "保存名称");
  await p.getByLabel("搜索试跑案例").fill("调整");
  await expect(cases(p)).toHaveCount(1);
  await expect(cases(p)).toContainText("专精调整后");
  await click(p, "关闭试跑案例");
  await p.reload();
  await click(p, "试跑");
  await opened(p);
  await click(p, "全部复测");
  await expect(status(p)).toContainText("一致 2");
  await click(p, "跨档退款再投入");
  confirm(p);
  await click(p, "删除案例");
  await expect(cases(p)).toHaveCount(1);
  await expect(cases(p)).toContainText("专精调整后");
  await click(p, "关闭试跑案例");
  await expect(
    p.getByRole("textbox", { name: "姓名", exact: true }),
  ).toHaveValue("");
});

test("a stopped route can go to the precise graph node or safely resume from the last valid step", async ({
  page: p,
}) => {
  await exercise(p, 0);
  await click(p, "全部复测");
  await expect(status(p)).toContainText("中断 2");
  await expect(book(p).locator(".caseReview")).toContainText(/第 6 步.*面数/);
  await expect(btn(p, "以本次结果更新预期")).toHaveCount(0);
  await p.screenshot({ path: "output/studio/case-stop.png" });
  await click(p, "定位停点");
  await expect(p.locator(".studioRail")).toBeVisible();
  await expect(p.locator(".graphNode[aria-pressed=true]")).toContainText("山");
  await click(p, "试跑");
  await opened(p);
  await click(p, "山路 · 百分骰", "复测本条");
  await click(p, "从停点继续");
  await expect(p.getByRole("alert")).toContainText("复测停在第 6 步");
  await expect(p.getByLabel("山路标记")).toHaveValue("松径");
  await expect(p.getByLabel("待用骰面")).toHaveValue("76");
  await opened(p);
  await expect(btn(p, "保存为案例")).toHaveCount(0);
  await click(p, "关闭试跑案例");
  await p.getByLabel("待用骰面").fill("17");
  await click(p, "掷骰", "下一步", "完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await opened(p);
  await save(p, "二十面骰 · 新路线");
  await click(p, "全部复测");
  await expect(status(p)).toContainText("一致 2");
  await expect(status(p)).toContainText("中断 2");
});

test("saved cases remain local to one project; invalid input, wrong package and failed writes leave it unchanged", async ({
  page: p,
}) => {
  const { archive } = await exercise(p, 1);
  await importCases(p, new Uint8Array(20), false);
  await expect(book(p).getByRole("alert")).toContainText("案例文件内容无效");
  const other = await makeExercise(exercises[0]);
  await importCases(
    p,
    packCases(other.items, other.project.def.manifest.id),
    false,
  );
  await expect(book(p).getByRole("alert")).toContainText("属于另一个规则包");
  await expect(cases(p)).toHaveCount(2);
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "cases") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("No space", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  confirm(p);
  await click(p, "删除案例");
  await expect(book(p).getByRole("alert")).toContainText("存储空间不足");
  await expect(cases(p)).toHaveCount(2);
  await click(
    p,
    "关闭试跑案例",
    "返回编辑器",
    "返回工程列表",
    "复制工程",
    "试跑",
  );
  await opened(p);
  await expect(cases(p)).toHaveCount(0);
  await importCases(p, archive, false);
  await expect(book(p).getByRole("alert")).toContainText("另一个规则包");
  await click(p, "关闭试跑案例", "返回编辑器", "返回工程列表");
  const old = p
    .locator(".studioEntryRow")
    .filter({ hasText: /修订/ })
    .filter({ hasNotText: "副本" });
  await expect(old).toHaveCount(1);
  confirm(p);
  await old.getByRole("button", { name: "删除工程" }).click();
  await expect(old).toHaveCount(0);
  const count = await p.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const r = indexedDB.open("tcw-studio");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const req = r.result
            .transaction("cases")
            .objectStore("cases")
            .count();
          req.onsuccess = () => {
            resolve(req.result);
            r.result.close();
          };
        };
      }),
  );
  expect(count).toBe(0);
});

test("two tabs reject stale updates and can retry after refreshing the list without losing an unfinished trial", async ({
  page: p,
}) => {
  await openStarter(p, "基础资料页");
  const other = await p.context().newPage();
  try {
    await other.goto(p.url());
    for (const [i, page] of [p, other].entries()) {
      await click(page, "试跑");
      await hero(page).fill(i ? "第二窗口" : "第一窗口");
      await opened(page);
    }
    await save(p, "第一路线");
    await caseName(other).fill("另一条路线");
    await click(other, "保存为案例");
    await expect(book(other).getByRole("alert")).toContainText(
      "其他窗口已修改案例",
    );
    await click(other, "刷新案例列表");
    await expect(cases(other)).toHaveCount(1);
    await expect(caseName(other)).toHaveValue("另一条路线");
    await save(other, "另一条路线");
    await click(other, "关闭试跑案例");
    await expect(hero(other)).toHaveValue("第二窗口");
    await click(p, "刷新案例列表");
    await expect(cases(p)).toHaveCount(2);
    await click(p, "全部复测");
    await expect(status(p)).toContainText("一致 2");
  } finally {
    await other.close();
  }
});

test("a narrow display can navigate between the list and a long case, and a large batch may be stopped without changing current inputs", async ({
  page: p,
}) => {
  const e = await makeExercise(exercises[3]);
  const many = Array.from({ length: 60 }, (_, i) => ({
    ...e.items[i % 2],
    id: "route" + i,
    name: i + 1 + " · " + "很长的测试路线名称".repeat(5),
  }));
  await openProject(p, packProject(e.revised));
  await importCases(p, packCases(many, e.project.def.manifest.id));
  await expect(cases(p)).toHaveCount(60);
  await click(p, "关闭试跑案例");
  await hero(p).fill("保留正在进行的试跑");
  await opened(p);
  await click(p, "全部复测", "停止复测");
  await expect(book(p)).toContainText("已停止复测");
  await expect(status(p)).not.toContainText("未复测 0");
  await click(p, "复测本条");
  await expect(book(p).getByRole("table")).toBeVisible();
  for (const [width, height] of [
    [320, 568],
    [654, 352],
    [390, 835],
  ]) {
    await p.setViewportSize({ width, height });
    for (const node of [
      book(p),
      book(p).locator(".caseScroll"),
      book(p).locator("article"),
      book(p).locator("aside"),
    ]) {
      expect(
        await node.evaluate((n) => n.scrollWidth - n.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await cases(p).first().click();
    await expect(btn(p, "返回案例列表")).toBeInViewport();
    await expect(book(p).locator("article")).toBeFocused();
    await click(p, "返回案例列表");
    await expect(book(p).locator("aside")).toBeFocused();
  }
  await click(p, "关闭试跑案例");
  await expect(hero(p)).toHaveValue("保留正在进行的试跑");
});
