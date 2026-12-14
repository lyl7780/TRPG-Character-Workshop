# TRPG 车卡工坊

M2 作者预览版 0.2.0-alpha.2 · 2026-12-14 · Apache-2.0

## 直接使用

- **[Windows x64 便携版](output/studio/release/TCW-M2-0.2.0-alpha.2-windows-x64.zip)**　完整解压后双击「车卡工坊.exe」，固定地址为 [本机工坊](http://127.0.0.1:17321/)。右键系统托盘图标可退出。[便携版说明](deployment/portable.txt)
- **[静态服务器版](output/studio/release/TCW-M2-0.2.0-alpha.2-static.zip)**　将 site/ 内的文件部署到 HTTPS 站点。[部署说明](deployment/server.txt) · [Nginx 配置](deployment/tcw.conf)
- [ZIP 校验值](output/studio/release/SHA256SUMS) · [本次更新与示例](docs/23-M2条件公式与玩家体验.md) · [Studio 使用与验证](docs/22-M2作者端首批验证.md) · [M1 玩家版与历史发行记录](docs/21-M1便携与静态部署验证.md)。已验证 Windows 11 和本机 Nginx，Linux 及手机真机仍待验证。

**旧角色迁移**　开发预览使用 5173，便携版使用 17321。请在原浏览器的 [开发预览](http://127.0.0.1:5173/#/characters) 逐个导出完整备份，再到新地址点「导入角色」。保留原数据，直至确认角色、历史版本和掷骰记录都已恢复。

## Studio 搭建 MOD

从首页右上角点「Studio」，或在预览服务运行时打开 [本地 Studio](http://127.0.0.1:5173/#/studio)。可以选择星灯模板、自备空白 AcroForm 或导入已有工程与规则包。可直接下载[远行手记工程](output/studio/journey.trpgproject)导入实验。

![Studio 流程图](output/studio/flow.png)

在「工程信息」填写名称、包标识和版本。拖动节点排版，用右侧出口调整连线。可以在流程图中插入说明。「页面布局」支持跨页拖动和文本双栏，「规则数据」编辑技能和身份，「计算与条件」设置骰点、点数池、身份加值与条件公式，「PDF 映射」绑定表单。点击「试跑」体验玩家流程。

- 备份工程得到 .trpgproject，保存未完成的定义、画布和模板。工程保存在当前浏览器，换地址前请单独备份。
- 导出 MOD 得到 .trpgmod，玩家从「规则库」选择「导入规则包」。可试用[示例发布包](output/studio/journey.trpgmod)及[新版](output/studio/journey-v2.trpgmod)。
- M1 与 M2 便携版使用相同地址。先备份旧角色，退出旧托盘实例，再启动新目录里的程序。请勿混用两个版本的程序与资源。

## 开始车卡

首次使用时打开「规则库」，在星灯档案下点「查看并安装」，核对后点「确认安装」，再点「开始车卡」。也可以拖入 [规则包](public/starlight.trpgmod) 或用首页的「导入角色」打开 [已实测恢复的示例草稿](output/resume.trpgchar)。填写姓名、掷骰、选择身份、分配研习点，核对后保存角色并导出可填 PDF。

![玩家首页与继续车卡入口](output/m1-resume.png)

返回工作区后可切换角色。车卡中刷新会恢复最近打开的角色。「工具箱」无需安装规则即可掷骰。普通运行使用随机骰，验收脚本才固定骰面。

## 编辑已完成的角色

在首页导入[林澈的三版档案](output/lin-v3.trpgchar)，打开角色后选择技能查看基础值、身份修正和投入点数。「编辑角色」会建立独立草稿，沿用已确认的骰点。点顶部任意步骤，直接进入对应页面或说明。新建角色仍按流程走。最后一步可以检查差异并提交新版本。取消编辑会放弃本次草稿，保留原正式版。

![角色总览与数值来源](output/m1-overview.png)

在「版本历史」中选中旧版本，可以预览恢复前后的变化。恢复会追加新版本。角色仓库支持收藏、复制、归档、回收站、列表与卡片视图。本机别名和标签可用于搜索，不会改变角色姓名，也不会写入备份或 PDF。

**保存历史请选择完整备份。** 完整备份包含规则包、正式历史和未提交的编辑。快照只保留当前角色状态，导入后独立起算版本。两种文件都不加密。编辑期间只允许同一角色的一个窗口写入，其他窗口可查看正式版。

## 导出可填 PDF

打开正式角色，点「导出可填 PDF」。默认显示整页预览，下载文件名形如「林澈-星灯档案-V1.pdf」。点顶部「导出选项」后可逐项勾选，点定位图标查看字段位置。遇到缺字或文字溢出，点铅笔调整本次 PDF 的文字，或取消该项。关闭窗口后调整即丢弃，原角色不变。

「分享预设」排除自由文本，在星灯档案中会留空姓名和背景，文件名也隐藏姓名。数值、勾选状态和模板原有内容仍可能透露角色信息，分享前请检查预览。导出不附带角色档。只使用来源可信的模板。

![导出窗口](output/studio/compact.png)

[完整示例](output/pdf/adjusted.pdf) · [分享示例](output/pdf/share.pdf) · [手机宽度预览](output/studio/compact-mobile.png) · [导出实测与限制](docs/20-M1预设PDF导出验证.md)

## 从源码启动

在项目根目录使用 Node.js 24 和 npm。首次安装需要联网，已安装的工作区可直接执行 `npm run dev`。PowerShell 若限制脚本，可将 `npm` 写作 `npm.cmd`。

```sh
npm ci --ignore-scripts
npm run dev
```

打开 [本地工坊](http://127.0.0.1:5173/)。开发与预览固定同一来源，不能同时占用 5173。用 Ctrl+C 停止服务。需要验证静态构建时运行 `npm run build`，然后运行 `npm start`。可以将 `dist/` 整体托管到 HTTPS 静态站点。源码目录和开发服务器只供本机开发使用。

**请先用测试角色。** 角色保存在当前浏览器、用户配置及站点来源下的 IndexedDB 中。清理站点数据会删除角色。改域名、端口、协议或浏览器会进入独立的存储空间。请提前在「角色仓库」选「备份角色」，导出未加密的 .trpgchar 文件，换浏览器后导入副本。快照备份需要另装原规则包才可续建。完整备份附带规则包，请确认有保存与分发权限。PDF 只含映射的表单内容，无法用它还原草稿。

## 打包

运行 `npm run release` 构建发行包，需要 Go 1.25 或更高版本。产物在 output/studio/release/。验证实际压缩包可运行 `npm run verify:release`，本机环境准备和复测步骤见[便携与静态部署验证](docs/21-M1便携与静态部署验证.md)。

## 修改与测试

- [独立样包源文件](examples/starlight/manifest.json) 指向角色字段、技能和身份、效果与预算、流程、页面、表单映射。修改后用 `npm run sample` 重新打包，再导入生成的文件。已有角色保持原包摘要。
- 将允许分发的基础包放到 public/mods/，在 [预设清单](presets.json) 里登记相对于 public/ 的 file 路径，cover 为可选的 PNG 或 SVG。只使用英文、数字、下划线和短横线命名目录和文件主名。构建时自动生成目录 public/catalog.json 和摘要。预设只提供安装来源，玩家需要确认安装。public/ 会随静态站点整体发布，请勿放入私人角色档。
- [规约](src/contracts.ts) 定义可执行子集，[载入器](src/loader.ts) 负责跨文件引用，[引擎](src/engine.ts) 负责动作与投影，[存储](src/storage.ts) 提交事务，[角色档](src/backup.ts) 负责快照与恢复，[PDF 适配器](src/pdf.ts) 接受正式版本。
- `npm run check` 检查类型，`npm test` 运行无界面测试，`npm run e2e` 构建后使用本机 Chrome，4173 端口须可用。Edge 复测时先在 PowerShell 中执行 `$env:TCW_BROWSER="msedge"`。
- 依次执行上述测试后，可用配有 pypdf 的 Python 运行 `python scripts/verify.py`，核对测试生成的表单。测试会重写 `output/` 中同名示例文件。

[设计总纲](docs/00-项目总纲.md) · [开发路线](docs/14-开发路线图与验收标准.md) · [M0 实测报告](docs/17-M0技术验证报告.md) · [M1 第一批实测](docs/18-M1玩家端第一批验证.md) · [M1 角色与版本实测](docs/19-M1角色与版本验证.md)

## 授权

项目代码及原创样例使用 [Apache-2.0](LICENSE)。构建时在站点目录附带项目许可、第三方声明 THIRD-PARTY.md 和 [字体许可](public/OFL.txt)。字体 TCW Form SC 为独立改名的 OFL 衍生字体。来源和制作方法见验证报告。
