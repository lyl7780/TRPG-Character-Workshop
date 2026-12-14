# TRPG 车卡工坊 · 首批视觉评审

> 第十轮 C　·　v0.1　·　2026-12-13　·　整体方向已认可

[继续查看第二批视觉原型](../v0.2/README.md)

本批对应 [UI 与交互设计规范](../../11-UI与交互设计规范.md) 中的 Logo、首页和 Studio 工作区。评审使用静态图，按钮、保存状态和校验消息均为示意。看图优先使用 PNG，若修改 SVG 请让同目录的 `01-Logo.png` 保持相对位置。字体使用微软雅黑，跨平台显示可能有细微差别。

## 01　品牌

![打开的书页与二十面骰，主标及多尺寸测试](01-品牌组合.png)

[透明原稿](01-Logo.png) · [组合排版源稿](01-品牌组合.svg)

四角星沿用到观星台及星灯场景。按这张组合稿的原始尺寸检查，40 px 及以上更容易分辨书页、骰面和星点。16 至 24 px 细节趋于粘连，建议单独设计简化版图标。透明原稿是位图，组合稿仅文字、排版和形状为矢量。浅色背景版与小尺寸专用标志尚未定稿。

## 02　玩家首页

![以继续林澈的草稿为主入口的玩家首页](02-玩家首页.png)

[查看原尺寸](02-玩家首页.png) · [SVG 源稿](02-玩家首页.svg)

常用操作固定在抬头区域，已有草稿时以当前步骤与进度作为主卡。60% 代表流程进度，和本页剩余点数无关。最近角色使用规则场景作为未上传头像时的封面。星灯档案、远海手记、雾林行记皆为演示名称，不代表内置规则。

## 03　Studio 工作区

![在页面设计器中选择观测技能行](03-Studio工作区.png)

[查看原尺寸](03-Studio工作区.png) · [SVG 源稿](03-Studio工作区.svg)

左侧是工程资源和图层，中间画布展示玩家看到的页面，右侧属性显示当前选中组件的绑定。琥珀金表示玩家主操作或活动页签，蓝色表示当前编辑对象及其数据来源，绿色用于正向修正和检查结果。画布选中框仅在编辑时出现。

示例沿用 [星灯档案](../../00-项目总纲.md)。研习点投入 4 和 2，余额为 0。观测为 2 + 1 + 4 = 7，记录为 1 + 2 = 3。右侧目标为 `skill.observe`，资源池为 `study`。如需增加投入，需先退回另一项投入。

## 评审重点

1. 玩家首页能否迅速找到“继续”“创建角色”“导入角色”？
2. 插画集中于 MOD 内容区，工坊外壳保持克制，这个比例是否合适？
3. Studio 三栏信息密度及蓝色选框是否清楚？需要优先调整字号、面板宽度或画布空间吗？

上述页面及手机、异常状态已在[第二批原型](../v0.2/README.md)中细化。两批视觉方向均已认可。

## 素材记录

Logo 由内置 imagegen 生成，未使用 CLI。下方为最终生成提示。界面图为直接排版的 SVG 设计稿，PNG 来自同一版 SVG。界面生成请求遇到网络错误，未使用其产物。

~~~text
Use case: logo-brand. Make a single polished vector-style logo mark for TRPG Character Workshop, a premium tabletop RPG character creation app. Square canvas, TRANSPARENT BACKGROUND. Icon only, no text. Centered bold, almost heraldic, geometrically precise, perfectly bilateral silhouette. A perfectly recognizable point-up hexagonal D20 polyhedral die FLOATS just above the gutter of an OPEN BOOK viewed straight on. The D20 has carefully joined straight lines making clear triangular facets, an inverted central triangle; no numbers. The open book is a sculpted silhouette of two slightly arcing upward-swept pages with just one echoing heavy cover stroke beneath each, center tapering to a single point. Integrate the book and die in one visually balanced compact symbol like a master-crafted printer's mark. A single small four-point north star punched out in the die's center as negative space. The icon fills 80 percent of square, generous transparent margin all around. ONE flat uniform ink color warm amber gold #D6AD60, use transparent cutouts and bold chunky strokes to work at 32px. Clean crisp corners. Flat 2D artwork only. No outline box, background, framing circle, gold texture, gradients, shadows, highlights, bevels, lens glow, feathers, words, page writing, digits, lettering or mockups.
~~~
