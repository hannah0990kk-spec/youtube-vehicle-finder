# Automotive Vehicle Finder | 车型雷达

**Free YouTube creator research Chrome extension for automotive influencer marketing.** Identify vehicles mentioned by YouTube creators, distinguish ownership from customer or review vehicles, and find related automotive parts and accessory videos with source evidence.

[Download v1.1.1 (ZIP)](https://github.com/hannah0990kk-spec/youtube-vehicle-finder/releases/download/v1.1.1/youtube-vehicle-finder-v1.1.1.zip) · [Releases](https://github.com/hannah0990kk-spec/youtube-vehicle-finder/releases) · [Report an issue](https://github.com/hannah0990kk-spec/youtube-vehicle-finder/issues) · [中文介绍](#中文介绍)

**Chrome 116+ · No API key setup · No account required · MIT-licensed code · Public beta**

## 🎬 Live Demo | 功能演示

![Automotive Vehicle Finder — real YouTube channel walkthrough](docs/demo.gif)

*Recorded walkthrough of v1.1.1: open a YouTube channel, launch the extension, browse detected vehicles and related product videos. Results are based on the videos successfully collected and require verification against original evidence.*

真实操作录屏：打开 YouTube 频道 → 启动插件 → 查看车辆档案与相关汽配视频。识别结果以实际采集的视频为限，具体车辆及归属需结合原始证据核实。

## English overview

Built for automotive brands, aftermarket parts marketers and influencer outreach teams researching YouTube channels.

- Detect the current YouTube channel automatically in a Chrome side panel.
- Extract vehicle make, model, year, trim and engine when supported by textual evidence.
- Distinguish owned vehicles, project cars, customer vehicles and vehicles featured in reviews.
- Discover related automotive product videos across 21 categories, with links to the original videos.
- Process analysis locally and cache results in IndexedDB; the extension requests public YouTube data. No external AI API is required for the main workflow.

### Quick install

1. [Download the ZIP](https://github.com/hannah0990kk-spec/youtube-vehicle-finder/releases/download/v1.1.1/youtube-vehicle-finder-v1.1.1.zip) and extract it.
2. Open `chrome://extensions/` in Chrome and enable Developer mode.
3. Click **Load unpacked** and select the folder that directly contains `manifest.json` (not its parent folder).
4. Open a YouTube channel and click the extension icon.

**Language:** The current extension interface and analysis output are in Chinese; vehicle names remain in English. This is a public beta, not a Chrome Web Store listing. The extension analyzes available textual evidence, not video images, and results may be incomplete or incorrect. Verify important findings against the original videos. YouTube page changes may affect collection.

## 中文介绍

> 面向海外汽车品牌红人营销人员的 Chrome 侧边栏插件。打开任意 YouTube 频道，自动识别「这个达人有哪些车」以及「他为这些车做过哪些汽配视频」，并以中文结构化呈现，每条结论都附真实视频证据。

![侧边栏界面预览](docs/preview-ui.png)

> 界面截图使用离线演示样例，不代表该频道的真实车辆、订阅量或视频分析结果。

---

## ✨ 它能做什么

- **零配置**：安装即可用。不用输入频道 URL、不用填 API Key、不用装 Python、不用跑命令行或本地服务器。
- **自动识别**：打开 YouTube 频道页 → 点插件图标 → 侧边栏自动开始分析；切换频道会自动更新。
- **车辆档案**：年份 / 品牌 / Model / Trim / 发动机 / 代际 / 车辆归属关系 / 首次与最近出现 / 原始证据。品牌、Model、Trim 保留英文标准名，其余说明用中文。
- **归属关系区分**：本人拥有、日常驾驶、长期改装项目车、客户车辆、家人朋友的车辆、仅展示评测、归属未确认。**维修过某辆车 ≠ 该车属于博主**。
- **汽配内容**：21 个品类（LED 大灯、雾灯、倒车灯、刹车灯、转向灯、内饰灯、越野灯、应急启动电源、充气泵、电瓶电气、维修工具、行车记录仪、内外饰、悬挂、排气、轮胎轮毂、发动机性能、越野改装、清洁养护、其他），每个品类都关联博主**实际制作过**的视频，而不是按车型推荐可能适配的产品。
- **证据可核对**：每条结论都挂原视频标题、原链接、发布时间、原文片段与来源（标题 / 描述 / 字幕），点击即可跳转。
- **中文界面**：车辆档案、汽配视频、全部视频、分析概览四个区域。
- **本地隐私**：分析结果缓存在本机 IndexedDB，不发送给项目作者或第三方分析服务，可一键清空缓存。插件仍需向 YouTube 请求页面、分页数据和可用字幕。

---

## 🚀 安装

要求 **Chrome 116+**（Side Panel API）。

1. [下载 v1.1.1 ZIP 安装包](https://github.com/hannah0990kk-spec/youtube-vehicle-finder/releases/download/v1.1.1/youtube-vehicle-finder-v1.1.1.zip) 并解压；开发者也可以克隆本仓库。
2. 打开 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点 **加载已解压的扩展程序**，选择解压后直接包含 `manifest.json` 的这一层目录，不要选择其外层文件夹。
4. 在 Chrome 右上角「拼图块 🧩」菜单里找到 **车型雷达**，点 📌 固定到工具栏。
5. 打开任意 YouTube 频道页 → 点击图标（或按 `Alt + Shift + V`），右侧会滑出约 380px 宽的侧边栏并开始分析。

> 更新代码后，记得回 `chrome://extensions/` 点该扩展卡片上的 **⟳ 重新加载**，否则浏览器仍用旧版本。
> 想先看看界面：直接用浏览器打开 `sidepanel/panel.html` 会进入「离线演示模式」，用样例数据渲染完整 UI，不联网、不读取真实频道。

---

## 📖 使用流程

| 步骤 | 插件做了什么 |
|---|---|
| 打开频道页 | 自动识别频道名、头像、频道 ID / handle、订阅数与视频数 |
| 采集公开内容 | 首屏 `ytInitialData` + `youtubei/v1/browse` continuation 分页（默认最多 25 页 / 800 个视频），再对候选视频补抓 watch 页描述与公开字幕 |
| 本地分析 | 车辆实体抽取 → 归属关系判断 → 去重聚类 → 汽配品类归类 |
| 呈现结果 | 按车辆关系分组展示卡片；点击展开明细；按车辆 / 品类列出汽配视频 |
| 缓存 | IndexedDB 缓存 24 小时，命中后秒开；过期后台增量刷新 |

界面会显示**实际分析的视频数量**。任何拿不到的数据都会明确标为「不可用 / 未确认」，不会伪造，也不会根据常见配置自行补全。

---

## 🧠 技术方案：为什么不需要 API Key

插件只读取**当前用户本来就能公开访问**的页面数据，密钥不硬编码、不申请账号、不经过第三方服务。

| 环节 | 做法 |
|---|---|
| 频道识别 | `link[rel=canonical]` / `og:title` / `og:image` / 页面 `ytInitialData` |
| 分页 | 用页面自带的 innertube key 与 client context 调用 `youtubei/v1/browse` continuation（**运行时从公开页面 HTML 读取，不硬编码**），与手动滚动加载下一页等价 |
| 描述 / 字幕 | 候选视频补抓 watch 页 `playerResponse`，只取公开可访问的字幕轨道 |
| 页面切换 | 监听 `yt-navigate-finish` / `yt-page-data-updated` / `popstate` + 定时兜底，以及标签页切换 |
| 车辆识别 | 内置静态库：**129 品牌 / 559 车型 / 1188 别名 / 469 Trim / 21 汽配品类 / 135 配件品牌**，确定性规则引擎 |
| 去重 | 按「品牌 + 车型 + 年份」聚类；Trim 或 Engine 冲突标「待确认」；不同年份不合并；缺年份证据按视频维度合并并标注「可能为同一辆车」 |
| 存储 | IndexedDB：`channels`（整包结果）、`videos`（描述/字幕增量）、`meta`（设置） |

**可选的浏览器本地 AI**：Chrome 138+ 提供 Prompt API（Gemini Nano，本地推理、无需密钥）。由于需要约 22 GB 磁盘 / 16 GB 内存 / 4 GB 显存、首次下载约 4 GB 模型，且中文支持与上下文长度有限，它**默认关闭**，只用于辅助判断车辆归属，失败自动回退到规则引擎，输出会标注「建议人工复核」。主链路完全不依赖 AI。

插件**不绕过任何平台访问权限**，不破解签名、不绕过登录墙、不伪造字幕、视频画面或识别结果。

---

## 📁 项目结构

```
youtube-vehicle-finder/
├── manifest.json                 Manifest V3 清单
├── background/service-worker.js  后台编排：频道检测、采集调度、缓存、消息
├── content/collector.js          频道识别、分页采集、描述/字幕补全、SPA 切换
├── lib/
│   ├── yt.js                     ytInitialData / ytcfg / continuation / 字幕解析
│   ├── dict.js                   品牌车型别名库、汽配词库、关系线索
│   ├── analyzer.js               车辆实体识别、关系判断、去重、品类归类
│   ├── db.js                     IndexedDB 封装
│   └── ai.js                     可选浏览器内置 AI 探测与辅助判断
├── sidepanel/                    中文 UI（HTML / CSS / JS）
├── icons/                        16 / 32 / 48 / 128 / 256 图标
├── assets/logo-source.jpg        原始品牌图（Logo 唯一图源）
├── tools/make-icons.js           从原图裁剪生成图标（不重绘）
├── docs/preview-ui.png           界面预览截图
├── LICENSE                       MIT
└── README.md
```

---

## 🎨 关于 Logo

插件图标**直接使用仓库中的原始品牌图** `assets/logo-source.jpg`（1254×1254），只做裁剪与缩放，**没有重绘**：

- `tools/make-icons.js` 用 Chrome 的 canvas 裁出圆角方块区域（像素实测 bbox `(256,128) → (990,818)`），按正方形外接、四周外扩约 3% 保留原有光晕，生成各尺寸 PNG；不拉伸、不改色、不重画任何元素。
- 重新生成：`node tools/make-icons.js`；只查看边界：`node tools/make-icons.js --analyze`。需要本机 Chrome，无第三方依赖。
- 源图里的 *Automotive Vehicle Finder* 与「汽车达人车辆识别助手」文字保留在素材中；侧边栏标题为 CSS 文本，以保证在深蓝渐变头部上清晰可读。

---

## ⚠️ 已知限制

1. **发布时间是近似值**：频道列表页只提供「3 years ago」这类相对文本，插件按相对时间推算，不是精确日期。
2. **部分数据可能取不到**：Cookie 同意页、地区限制、无字幕、页面结构变化等会导致描述或字幕不可用；这些情况一律标记「不可用」，不会猜。
3. **依赖公开页面结构**：YouTube 改版可能影响解析，需要相应更新 `lib/yt.js`（解析采用递归按 key 取值，已降低写死层级带来的风险）。
4. **真实频道端到端采集未在本项目的开发环境中验证**：开发环境无法访问 youtube.com，因此请在有网络的 Chrome 上按下方清单自行确认。
5. **识别边界**：纯数字配置名（如 `Defender 110`、`2500`）暂不提取；一条标题出现多个配置时只保留一个；`Taco` / `4R` / `Vette` 等圈内昵称尚未全部收录；只在画面里出现、文字完全不提的车无法识别。
6. 只覆盖 Videos tab，未单独采集 Shorts / Live / 会员专属内容。
7. 本项目仅供学习与合法研究使用。使用时请遵守 YouTube 服务条款及所在地法律法规，尊重内容创作者的权益；分析结果用于营销线索初筛，重要决策请以原始视频证据人工复核。

---

## ✅ 验收自查

| # | 检查项 | 期望 |
|---|---|---|
| 1 | `chrome://extensions/` 加载已解压目录 | 无报错，卡片显示版本 1.1.1 |
| 2 | 打开任一汽车频道 → 点图标 | 顶部立刻显示频道名 / 头像 / handle，无需输入 URL |
| 3 | 首次自动分析 | 不点任何按钮，进度条自动开始：采集 → 补全 → 分析 → 结果 |
| 4 | 分析概览 | 显示实际分析视频数、分页是否可用、是否被上限截断 |
| 5 | 车辆档案 | 按归属分组；年份/品牌/Model/Trim 与原文一致；无证据字段显示「未确认」 |
| 6 | 汽配视频 | 每个品类关联真实视频，点击可跳转原 YouTube 视频 |
| 7 | 切换频道 / 标签页 | 自动重新识别并更新；重复访问命中缓存 |

> 若「分析概览」里分页不可用或视频数偏少，多为页面结构 / 同意页 / 地区限制导致，可在设置中调整分页上限后刷新分析。

---

## 🧪 本地测试

在完整源码目录中运行 `node tests/run-tests.js`。随附的样例测试共 79 项；规则与解析测试不等于真实频道的端到端验证。

---

## 🤝 贡献

欢迎提 PR，尤其是：

- `lib/dict.js`：补充真实频道里遇到但未被识别的品牌、车型、Trim、圈内昵称与配件说法；
- `lib/yt.js`：适配 YouTube 页面结构变化；
- `lib/analyzer.js`：改进归属判断与去重规则。

请遵循「宁缺勿滥」原则：不要为了让数字好看而补写未经证据支持的字段。

---

## 📄 许可与免责

代码采用 [MIT License](LICENSE)。

`assets/logo-source.jpg` 及其衍生图标的品牌版权归项目作者所有；本仓库的 MIT 许可不延伸至该 Logo 的商标性使用。

本插件不隶属于 YouTube 或任何汽车品牌。
