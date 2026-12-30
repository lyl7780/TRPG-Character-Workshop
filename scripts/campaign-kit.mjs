import { createServer } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: "warn",
});
try {
  const load = (path) => server.ssrLoadModule("/" + path);
  const { campaignExamples } = await load("examples/cases/campaign.ts");
  const { packCharacter, unpackCharacter, verifyBackup } =
    await load("src/backup.ts");
  const {
    packCampaign,
    unpackCampaign,
    mergeCampaign,
    admissionIssue,
    campaignBalances,
    claimed,
    logText,
  } = await load("src/campaign.ts");
  const { loadMod } = await load("src/loader.ts");
  const { first, second, role, invited, member, bytes, mod, arrival } =
    await campaignExamples();
  const branch = structuredClone(second.config);
  branch.sessions[0].summary =
    "另一支队伍先到山顶。这份配置故意改写第一场，供测试冲突。";
  const at = Date.parse("2026-12-28T14:00:00Z");
  const history = { ancestors: [{ at, draft: role }] };
  const files = {
    "先读我.txt": strToU8(
      "\uFEFF" +
        [
          "返照山道 · 两场战役练习",
          "",
          "建议使用空白浏览器配置，以免和同名练习角色混淆。练习角色、规则和旅途均为虚构。",
          "1. 在角色仓库导入「青屿-V1」，确认导入副本。完整档已带观星手记 1.2.0，单独安装规则时可使用规则文件夹。",
          "2. 进入战役，导入「第一场」，核对锁定规则。打开成员，点加入已有角色，加入青屿。首场结束，灯油为 4，补给为 9。",
          "3. 在场次中点按本场成长。给记录加 1 点，或花 1 见闻检定灵感。正式检定随机掷骰，取消以后仍沿用结果。确认成长，检查第一场的 V2。",
          "4. 可在设置开启本机日志，写下私人笔记。点分享配置，不含笔记或名单。导出记录含成员的成长信息，可单独勾选附加本机日志。",
          "5. 导入「第二场」并追加。灯油应为 7，补给为 5，石桥守夜可用 2 见闻。重新导入「第一场」会被挡住。",
          "6. 试导入「冲突示例」，原场次不应被覆盖。若只有第一场也可验证这一提示。",
          "",
          "单独对照",
          "「首场待确认」带已投的 76 和 6，确认后灵感从 9 升到 13，研习预算从 36 变为 52，剩余 16。可以直接与「首场已成长-V2」核对。",
          "这两个备份都能独立使用。恢复后的副本需要手动加入战役。能匹配原场次的成员不受入团上限 12 拦截，不能重复使用已完成场次。",
          "「两场公开记录」给出队伍收支对照。文件没有加密，分享前请检查公开文字。",
        ].join("\r\n"),
    ),
    "规则/观星手记-1.2.0.trpgmod": bytes,
    "战役/第一场.trpgcampaign": packCampaign(first.config),
    "战役/第二场.trpgcampaign": packCampaign(second.config),
    "战役/冲突示例.trpgcampaign": packCampaign(branch),
    "战役/两场公开记录.txt": strToU8(logText(second, [], false)),
    "角色/青屿-V1.trpgchar": packCharacter(role, true, bytes),
    "角色/首场待确认.trpgchar": packCharacter(invited, false, bytes, history),
    "角色/首场已成长-V2.trpgchar": packCharacter(member, true, bytes, {
      ...history,
      stamp: { at: at + 1000 },
    }),
  };
  const zip = zipSync(files, { level: 6, mtime: new Date(2026, 0, 1) });
  const data = unzipSync(zip);
  const rules = await loadMod(data["规则/观星手记-1.2.0.trpgmod"]);
  assert.deepEqual(rules.lock, mod.lock);
  const read = (name) => unpackCampaign(data["战役/" + name + ".trpgcampaign"]);
  const local = mergeCampaign(undefined, read("第一场"), rules);
  const next = mergeCampaign(local, read("第二场"), rules);
  assert.deepEqual([...campaignBalances(local.config).values()], [4, 9]);
  assert.deepEqual([...campaignBalances(next.config).values()], [7, 5]);
  assert.throws(() => mergeCampaign(local, read("冲突示例"), rules), /冲突/);
  assert.throws(() => mergeCampaign(next, read("第一场"), rules), /较新/);
  assert.ok(!strFromU8(data["战役/第二场.trpgcampaign"]).includes("青屿"));
  for (const [name, file] of Object.entries(data)) {
    if (!name.endsWith(".trpgchar")) continue;
    const archive = unpackCharacter(file);
    await verifyBackup(archive, bytes);
    const { draft } = archive;
    if (archive.final) {
      assert.equal(admissionIssue(next.config, rules, draft), "");
      assert.equal(
        claimed(draft, next.id, arrival.id),
        name.endsWith("V2.trpgchar"),
      );
    } else {
      assert.deepEqual(draft.growthDraft.campaign, member.advances[0].campaign);
      assert.deepEqual(draft.growthDraft.checks, invited.growthDraft.checks);
    }
    console.log(name, "OK");
  }
  const file = "output/studio/战役场次对照-" + version + ".zip";
  fs.mkdirSync("output/studio", { recursive: true });
  fs.writeFileSync(file, zip);
  console.log(file, zip.length, "bytes");
} finally {
  await server.close();
}
