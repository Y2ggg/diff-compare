# DiffCompare

简体中文 | [English](README.en.md)

[![CI](https://github.com/Y2ggg/diff-compare/actions/workflows/ci.yml/badge.svg)](https://github.com/Y2ggg/diff-compare/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/website-y2ggg.github.io%2Fdiff--compare-7aa2f7)](https://y2ggg.github.io/diff-compare/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: macOS arm64](https://img.shields.io/badge/platform-macOS%20arm64-lightgrey)](#立即体验)
[![Tests: 200 unit + 15 E2E](https://img.shields.io/badge/tests-200%20unit%20%2B%2015%20E2E-brightgreen)](#测试与验证)

> 让每一处差异，清晰可见。

项目官网：[y2ggg.github.io/diff-compare](https://y2ggg.github.io/diff-compare/)（[关于](https://y2ggg.github.io/diff-compare/about.html)）

**DiffCompare** 是一款受 Beyond Compare 启发的轻量文本对比桌面工具（独立开源项目，非官方关联，见[声明](#声明)）。它只专注一件事——把两份文本的差异看清楚、改顺手、存回去。

![DiffCompare 工作台（浅色）](docs/screenshots/workspace-light.png)

## 为什么是它

- **左右窗口始终可见**：无论是否开启自动换行，左右文本窗格都固定并排显示；长行不折行时各自横向滚动，行号固定，纵向滚动同步对齐。
- **直接在文本上改，实时对比**：对比区的每一行文本都是可编辑文本框——无需编辑按钮、无需弹窗、无需「应用」。点击任意一行直接输入或粘贴，差异行、词级高亮、统计与导航立即实时更新。
- **行级对齐 + 词级高亮**：修改行成对对齐，英文按词（支持 camelCase 拆分）、中文按字高亮变化；新增 / 删除 / 修改 / 末尾换行差异一目了然。
- **专业对比工具式的导航**：上一处 / 下一处差异、右侧差异概览条、按需展开的差异导航列表；可选「仅显示差异」并逐个展开被折叠的相同内容。
- **真正能合并与保存**：一键把当前差异块复制到左侧或右侧，支持撤销 / 重做；保存时写回原文件，并保留原始编码与换行符。
- **中文环境友好**：自动识别 UTF-8、UTF-16、GB18030 / GBK、Big5 等编码与 LF / CRLF / CR 换行；遇到二进制或超大文件会明确提示。
- **双栏搜索**：`⌘F` 在左右两栏同时查找，命中叠加在差异高亮之上；折叠的相同区段会在跳转时自动展开。
- **拿得出手的导出**：一键导出自包含的 HTML 对比报告，或标准 Unified Diff（`.patch`）。
- **克制的首页与原生窗口体验**：首页只保留「选择两份文件 / 粘贴文本」一个主焦点；正常模式下窗口按钮、品牌、文件名与操作同处一行。全屏时不再显示关闭 / 最小化 / 最大化按钮，也不残留 icon 与软件名，但「新建 / 撤销 / 重做 / 快捷键 / 主题」等操作保留在 38px 精简栏里，随时可用。
- **从零开始**：首次启动不预置示例或历史记录；最近对比只来自你真正打开过的文件，并可一键清空。

## 立即体验

### 方式一：下载预构建应用（推荐）

前往 **[GitHub Releases](https://github.com/Y2ggg/diff-compare/releases/latest)** 下载最新的 macOS arm64 安装包：

- `DiffCompare-<version>-macOS-arm64.dmg`：挂载后把 DiffCompare 拖进「应用程序」；
- `DiffCompare-<version>-macOS-arm64.zip`：用 Finder 双击解压（或 `ditto -x -k <zip> <dir>`）后直接双击 `DiffCompare.app`；不建议用命令行 `unzip`，它可能丢失扩展属性导致签名校验失败；
- `SHA256SUMS`：用于校验下载文件（`shasum -a 256 -c SHA256SUMS`）。

首次启动是空白首页：点击「选择两份文件」、把两份文本拖进窗口，或点「粘贴文本」直接在对比区输入。

> 预构建应用做了 ad-hoc 重签名（`codesign --verify --deep --strict` 通过），在本机可直接双击或 `open` 启动；未做 Apple Developer 签名与公证。若复制到其他 Mac 后被 Gatekeeper 拦截，请右键选择「打开」，或执行 `xattr -dr com.apple.quarantine /path/to/DiffCompare.app`。
>
> 如果你刚从源码构建，产物位于 `release/`（不纳入版本库）：`open release/DiffCompare-darwin-arm64/DiffCompare.app`。

### 方式二：从源码运行

需要 Node.js ≥ 22.12（开发环境使用 Node 26；`.nvmrc` 固定为 22）。仓库使用 `package-lock.json` 锁定依赖版本。

```bash
npm ci
# 首次安装 Electron 如遇网络缓慢，可指定镜像：
# ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm ci
npm run dev        # Vite + Electron 开发模式（默认端口 5299，可用 DIFFCOMPARE_DEV_PORT 覆盖）
npm start          # 构建后启动 Electron
npm run dev:web    # 仅在浏览器中预览界面
```

> 提示：如果终端环境设置了 `ELECTRON_RUN_AS_NODE=1`，请先 `unset ELECTRON_RUN_AS_NODE`，否则 Electron 会以 Node 模式运行。项目脚本已自动处理该变量。

### 本地打包

```bash
npm run package    # 生成 release/DiffCompare-darwin-arm64/DiffCompare.app、zip、dmg 与 SHA256SUMS
```

`examples/` 下保留了一对发布说明文本，用于 README 截图、命令行演示与回归测试；它不是应用内功能，首次启动不会加载。

## 使用指南

### 打开与开始对比

| 场景 | 操作 |
| --- | --- |
| 打开两份文件 | 首页点击「选择两份文件」，或把两份文件拖到首页拖放区（按顺序作为左 / 右侧） |
| 只打开一份 | 只拖入一份文件会先载入左侧并等待；从空文件卡或提示区选择剩余文件 |
| 粘贴文本 | 首页点击「粘贴文本」：直接打开左右两个空白可编辑窗格（左栏已聚焦），粘贴或输入即实时对比 |
| 替换某一侧 | 点击文件卡片上的文件夹图标；也可以直接把文件拖到该侧。该侧有未保存修改时会先确认 |
| 最近对比 | 首页列出最近打开过的文件对，点击即可重新载入；可一键清空。文件不存在时自动移除并提示 |
| 命令行打开 | `DiffCompare --open-left=/path/a.txt --open-right=/path/b.txt`，或直接传入两个文件路径 |

窗口初始尺寸会根据屏幕可用工作区自适应（设计尺寸 1440×900，最小 1080×700）；内容区随窗口缩放。首页与工作区都不再提供「对比示例」功能。

### 差异视图

- 左右窗格**固定并排**，各自占据一半宽度；无论自动换行开启与否，两侧文件始终同时可见。
- **自动换行（默认开启）**：长行在各自窗格内折行，左右同一行保持对齐；两栏行高自动匹配。
- **关闭自动换行**：长行不折行；每个窗格独立横向滚动，行号固定在窗格左侧；拖动任一窗格滚动条时，另一侧保持原位，两个文件窗口都不会被挤出视野。
- **纵向滚动同步**：在任意一侧用滚轮 / 触控板滚动，另一侧同步跟随，行始终对齐。
- 红色代表左侧 / 删除，绿色代表右侧 / 新增；行内更深色的片段是词级 / 字级变化。
- 只差末尾换行时，会显示一行特殊的「文件末尾有换行 / 无换行」差异，并可像普通差异一样合并。
- 点击任意差异行、概览条色标或差异列表条目，都会选中该差异块并同步定位。
- 当前差异块首行会在中缝浮出 `←` / `→` 快捷按钮；也可使用工具栏按钮或快捷键合并。
- 「差异列表」默认收起，让文本获得最大宽度；可通过工具栏按钮或 `⌘B` 展开。

### 直接编辑文本（实时对比）

- **每一行都是文本框**：对比区的左右文本行都可直接点击编辑，不需要点击铅笔、不需要进入编辑模式，也没有「应用 / 重新对比」按钮。输入或粘贴的瞬间，差异块、行背景、词级高亮、块计数、概览条与统计立刻重新计算并更新。
- **保留完整对比视图**：编辑时的文字下方仍有词级 / 字级高亮、搜索命中与行背景；红色 / 绿色行背景随内容变化实时调整，行对齐与填充行继续工作。
- **换行与合并**：
  - `Enter` 会在光标处拆出新行，光标自动进入新行；
  - 行首 `Backspace` 与行尾 `Delete` 会把相邻两行合并（也可用 `Backspace` 删除末尾空行 / 结尾换行）；
  - 粘贴多行文本会按行拆开；`
` / `
` 会规范为 LF。
- **末尾空行**：以换行结尾的文件在底部显示一个可编辑空行；空文档则在顶部显示第 1 行。你可以直接在这个空行输入内容，或按 `Backspace` 去掉结尾换行；只差末尾换行时仍保留「文件末尾有 / 无换行」差异行。
- **粘贴文本**：首页点「粘贴文本」直接打开两个空白可编辑窗格（左栏聚焦）；在左右窗格分别粘贴文本即可实时对比，未输入时文档保持干净，输入后自动标记未保存。
- **仅显示差异**：在该模式下点击文本会自动切回完整视图并保持光标位置，避免正在编辑的行因变成相同内容而突然消失。
- **撤销 / 重做**：同一窗格内连续输入约 1.2 秒内的修改合并为一步撤销；合并、交换、撤销 / 重做与打开文件会开启新的撤销段。离开文本框后可用标题栏撤销按钮恢复整段修改；文本框内的系统原生撤销 / 重做、复制 / 粘贴仍可用。
- 文档修改后标记为「未保存」；保存时保留原文档编码与换行并写回原路径（无路径时弹出保存框）。有未保存修改时离开 / 替换文件仍会确认。
- 说明：这是面向对比的「按行文本编辑」，适合直接更新行内容、增删行与粘贴多行文本；不支持跨行拖选或富文本 / 语法高亮，超长文件在每次输入时会同步重算差异。

### 合并、撤销与保存

- **复制到右侧 / 复制到左侧**：让目标侧与源侧当前差异块保持一致。对纯新增 / 纯删除块同样成立（复制空区域即删除目标侧对应内容）。
- **撤销 / 重做**：`⌘Z` / `⌘⇧Z`（输入框内保留系统原生文本撤销），或使用标题栏按钮。合并与编辑都可以撤销。
- **保存**：`⌘S` 保存所有有修改的文档；文件卡片上的保存按钮只保存该侧。
  - 有原路径时直接写回，保留原始编码（如 GBK）与换行（如 CRLF）。
  - 粘贴 / 尚未保存的文档会弹出系统保存对话框，保存后卡片更新为新文件名与路径。
  - 应用菜单「文件」提供「另存为左侧…」「另存为右侧…」。
- 有未保存修改时离开当前对比（新建、打开最近记录、覆盖当前侧）会先确认。
- 最近对比记录只会在两侧文件都已打开且都有路径时写入；开发环境使用独立配置目录，不会污染正式安装后的首次启动。

### 搜索

- `⌘F` 打开搜索条；在两栏中同时查找当前文档内容。
- 默认不区分大小写，`Aa` 切换区分大小写；`Enter` 下一处，`Shift+Enter` 上一处，`Esc` 关闭。
- 命中会叠加在差异高亮之上，当前命中使用更醒目的强调色；若命中位于「仅显示差异」折叠的相同区段中，跳转时会自动展开对应区段。

### 窗口与全屏

- **正常模式**：自定义窗口按钮（关闭 / 最小化 / 全屏）、品牌 icon 与「DiffCompare」、当前文件名、右侧操作按钮位于同一行，不再预留原生红绿灯空白。
- macOS 上绿色按钮进入全屏（其他平台为最大化）；双击标题栏在最大化与还原之间切换；菜单「查看 → 切换全屏」同样可用。
- **全屏模式**：
  - 关闭 / 最小化 / 最大化按钮组**完全不渲染**，左侧不再预留任何按钮位置；
  - 应用 icon 与「DiffCompare」软件名**完全不渲染**，只保留当前对比的文件名；
  - 「新建、撤销、重做、快捷键、主题」等操作按钮继续保留在 38px 精简标题栏中，不会随全屏消失；最右侧提供「退出全屏」按钮；
  - 标题栏仍占据布局高度，内容紧贴其下开始，不遮挡文件卡片；按 `Esc` 或点击「退出全屏」即可返回正常模式；触控板 / 鼠标拖拽标题栏空白处移动窗口。

### 导出

工具栏「导出」菜单（或「文件」菜单）提供：

- **HTML 对比报告**：单文件、内联样式、无脚本、无外链；包含生成时间、差异横幅、统计卡片、忽略选项、左右文件信息、逐行对齐表格（含词级高亮与 EOF 行）与打印样式（A4 横向），可离线打开、分享或打印。
- **Unified Diff (.patch)**：标准补丁格式（`---` / `+++` / `@@` hunk，含 `\ No newline at end of file`），可直接交给 `git apply` / `patch`。两侧完全一致时不会生成空补丁，而是提示无需导出。

### 快捷键

macOS 使用 `⌘`、`⌥`，其他平台对应 `Ctrl`、`Alt`。应用内「键盘快捷键」面板（标题栏键盘图标、菜单或按 `?`）可随时查看。

| 操作 | 快捷键 |
| --- | --- |
| 打开左侧 / 右侧文件 | `⌘O` / `⌘⇧O` |
| 保存全部修改 | `⌘S` |
| 查找 | `⌘F` |
| 上一处 / 下一处差异 | `⌥↑` / `⌥↓`，或 `⇧F7` / `F7` |
| 复制到左侧 / 右侧 | `⌘⌥←` / `⌘⌥→` |
| 交换左右 | `⌘⇧X` |
| 仅显示差异 | `⌘⇧D` |
| 自动换行 | `⌘⌥W` |
| 撤销 / 重做 | `⌘Z` / `⌘⇧Z`（文本框内为原生文本撤销；离开后用标题栏按钮） |
| 关闭搜索 / 关闭弹窗 / 退出全屏 | `Esc` |
| 编辑当前行（直接输入） | 点击文本 → 输入；`Enter` 换行、`Backspace` / `Delete` 合并相邻行 |
| 放大 / 缩小 / 重置代码字号 | `⌘=` / `⌘-` / `⌘0` |
| 新建对比 | `⌘N` |
| 差异列表 | `⌘B` |
| 导出 HTML 报告 | `⌘⇧E`（或菜单 / 导出下拉） |
| 快捷键面板 | `?`（非输入状态）或菜单 |

## 截图

| 首页（浅色） | 首页（深色） |
| --- | --- |
| ![首页浅色](docs/screenshots/welcome-light.png) | ![首页深色](docs/screenshots/welcome-dark.png) |

| 工作台（深色） | 直接在文本中修改，实时对比 |
| --- | --- |
| ![工作台深色](docs/screenshots/workspace-dark.png) | ![直接编辑实时对比](docs/screenshots/live-edit.png) |

| 长行不换行：双栏固定 + 独立横向滚动 | 仅显示差异 |
| --- | --- |
| ![双栏不换行](docs/screenshots/dual-panes-nowrap.png) | ![仅显示差异](docs/screenshots/diff-only.png) |

| 搜索 | 末尾换行差异 |
| --- | --- |
| ![搜索](docs/screenshots/search.png) | ![末尾换行差异](docs/screenshots/eof-newline.png) |

| 全屏：隐藏按钮与软件名，保留操作与退出全屏 | 差异导航（按需展开） |
| --- | --- |
| ![全屏](docs/screenshots/fullscreen.png) | ![差异导航](docs/screenshots/workspace-sidebar.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)：已一致状态、忽略选项、未保存确认、GBK/CRLF 保存、保存全部、导出菜单、快捷键面板、单侧等待、窄窗口、二进制错误等。

## 技术架构

```
diff-compare/
├── electron/               # Electron 主进程、preload、原生菜单、自定义窗口控制、编码工具
├── src/
│   ├── lib/                # 纯函数 diff 引擎、合并、Unified Diff、HTML 报告
│   ├── ui/                 # React 界面、状态、组件、直接可编辑双栏差异视图、样式
│   ├── shared/             # 渲染进程 / 主进程共享契约与数据模型
│   ├── styles/             # 设计令牌与全局基础样式
│   ├── platform.ts         # 平台门面：Electron bridge + 浏览器回退
│   ├── assets/             # 品牌标识
│   └── main.tsx            # 渲染入口
├── scripts/                # 构建、开发、启动、打包与官网组装脚本
├── tests/
│   ├── fixtures/           # 单元测试夹具（examples/ 中的演示对）
│   ├── unit/               # Vitest：diff、报告、编码、行编辑辅助
│   └── e2e/                # Playwright + Electron 端到端测试
├── docs/                   # 设计说明、发布指南、截图
├── site/                   # GitHub Pages 官网（首页、关于页、样式、本地字体与品牌资源）
├── examples/               # 演示与测试用文本（非应用内功能）
├── build/                  # 应用图标资源
├── licenses/               # 第三方许可全文
└── .github/                # CI、GitHub Pages 部署、Issue/PR 模板
```

### 差异视图

- `DiffTable` 渲染为两个固定宽度的滚动窗格（左 / 右），共享同一套对齐行数据。
- 纵向：任一窗格滚动时按 `scrollTop` 双向同步；导航、搜索、概览、合并后的定位同时作用于两侧。
- 横向：关闭自动换行后，每个窗格各自 `overflow-x` 滚动；行号 gutter 使用 `position: sticky; left: 0` 与不透明行背景，滚动时保持可见且不串字。
- 行高：自动换行开启时，测量左右对应行的自然高度并统一设置 `min-height`；自动换行关闭时所有行高度一致，天然对齐。
- 折叠占位：仅显示差异时，两侧同步渲染折叠行；左栏显示完整「已折叠 N 行相同内容 · 展开」，右栏显示轻量 `⋯`，两侧均可点击展开。
- 当前差异块的操作胶囊按活动块首行在视口内的位置浮于中缝，滚动时跟随并自动避让上下边缘。
- 直接编辑：每个文本行由「高亮层 + 透明白字 textarea」叠成，textarea 透明字形、可见光标与选区，保证点击定位、输入、粘贴、IME 与原生选择都正常；高亮层在输入时实时重算。行组件按文档行号作为 key，行对齐变化时复用同一输入框，并通过布局副作用恢复焦点与光标。文档以「编辑器行」建模，末尾换行 / 空文档额外渲染一条可编辑的 ghost 行，因此回车、退格合并与结尾换行都符合文本编辑器直觉，而 diff 引擎仍保持原有 EOF 模型。

### Diff 引擎

- 行级 diff 基于 Myers 算法（jsdiff `diffArrays`），对变更块内左侧删除行与右侧新增行做相似度对齐（字符 bigram Dice + 单调 DP；超大块使用有界前瞻贪心），生成成对「修改行」与单侧「新增 / 删除行」。
- 成对行做 token 级内联 diff：英文单词（支持 camelCase / `HTTPServer` 拆分）、数字、空白、标点独立成 token，中文 / 日文 / 韩文按字对齐，emoji 不拆代理对。
- 支持 `ignoreCase` 与 `ignoreWhitespace`，行级判断与内联高亮共用同一套归一化规则。
- 末尾换行差异被建模为独立差异块：可导航、可合并修正，在 Unified Diff 中输出标准 `\ No newline at end of file`。
- 所有行号、块范围、预览与统计都由引擎一次性产出；UI 只负责渲染与交互。
- 3000 行级性能：零散修改约 3–5 ms；最坏情况 3000 行全部改写约 0.6–0.8 s。

### 编码与换行

- 读取：BOM 检测（UTF-8 / UTF-16 LE / UTF-16 BE）→ 严格 UTF-8 校验 → `jschardet` 探测 + `iconv-lite` 解码（GB18030、GBK、Big5、Shift_JIS、EUC-JP、EUC-KR、Windows-125x 等）。
- 写入：文本以 LF 规范化参与比较；保存时按文档原始编码、BOM 与 EOL 重新编码。合并只改变内容，不改变目标侧的编码与换行习惯。
- 安全护栏：单文件上限 10 MB；PNG / ZIP / PDF 等二进制文件与含 NUL 字节的未知二进制会被识别并拒绝，给出中文原因。

### 直接编辑与状态

- 没有独立编辑状态或编辑弹窗：`DiffTable` 的每个文本行即输入控件。`src/ui/utils/liveEdit.ts` 提供纯函数处理「编辑器行」拆分 / 合并、光标定位、CRLF 规范化与 ghost 行判断，并由 18 项单元测试覆盖。
- 输入事件立即更新 `docs` 状态并触发 `computeDiff`；`App.handleEditText` 按窗格把连续击键合并进一个历史快照（约 1.2 秒空闲窗口）；行数变化时 `activeBlock` 自动收敛，首次出现差异时自动选中但不滚动。
- 编辑导致行对齐变化、行拆分 / 合并或 ghost 行转正时，`DiffTable` 在布局副作用中按文档行号找回对应 textarea 并恢复光标；`diffOnly` 模式下首次聚焦会先退出该模式再恢复焦点。
- 粘贴流程直接创建两份空白文档（`savedText: ''`，未输入时不脏）并打开工作区，左侧第 1 行自动聚焦；不再有「开始对比」步骤。

### 桌面集成与窗口

- 窗口使用 `frame: false` 的无边框模式，渲染层绘制关闭 / 最小化 / 全屏按钮；主进程通过白名单 IPC 执行 `minimize`、`maximize/restore`、`setFullScreen`、`close`，并在全屏、最大化、焦点变化时向渲染层广播 `WindowState`。
- 全屏时标题栏仍在文档流中，但高度收窄为 38px，且**不渲染**窗口按钮组、品牌 icon 与软件名；左侧直接从文件名开始（没有为红绿灯预留空位），右侧保留全部操作按钮与「退出全屏」。主内容从 38px 下方开始；`Esc` 在无弹窗 / 搜索时退出全屏。`Titlebar` 通过 `fullscreen` 状态条件渲染两套内容，而不是用 `transform` 隐藏整条栏，因此操作按钮不会消失。
- 开发环境（`!app.isPackaged` 且未显式传入 `--user-data-dir`）使用独立的 `DiffCompare Dev` 配置目录，避免把测试时的最近记录带入正式应用；首次启动不会出现历史对比。
- 渲染进程启用 `contextIsolation`、禁用 `nodeIntegration`，文件操作经 preload 白名单 IPC；生产构建启用严格 CSP；禁止页面跳转与新窗口。
- 原生中文菜单（文件 / 编辑 / 对比 / 查看 / 窗口 / 帮助）；单实例；支持 macOS `open-file` 与 CLI 文件参数；撤销 / 重做与复制到左/右采用「菜单显示快捷键但不注册系统拦截」方案，保证输入框内原生撤销可用。

## 测试与验证

```bash
npm run typecheck     # tsc --noEmit
npm test              # Vitest 单元测试：200 项（diff 引擎 / 报告 / 编码 / 行编辑辅助）
npm run test:e2e      # Playwright 启动真实 Electron，跑 15 项端到端测试并生成截图
npm run build         # 构建渲染层与 Electron 产物
npm run package       # 打包 macOS .app + zip + dmg + SHA256SUMS
```

CI（`.github/workflows/ci.yml`）会在 Ubuntu 上运行 typecheck、单元测试、构建与 `npm run site:build`，并在 macOS runner 上运行 Electron E2E 测试；E2E 截图会作为构建产物上传。官网由 `.github/workflows/pages.yml` 在 `main` 上构建并发布到 GitHub Pages。

- **单元测试 200 项全绿**：diff 行对齐、内联高亮、忽略选项、EOF 换行、块复制合并与收敛、随机不变量 fuzz、Unified Diff 回放验证、HTML 转义与结构、编码检测 / 回写，以及行拆分 / 合并 / 光标 / ghost 行（18 项）。引擎测试额外与 GNU `diff -U3` 对 400 组随机输入做了逐字节 hunk 对照。
- **E2E 15 项全绿**：空白首页与首次启动无历史、自定义窗口按钮与标题栏同行、深浅主题、1440×900 / 1180×760 响应式、固定双栏与长行独立横向滚动 + 固定行号 + 纵向同步 + 行高对齐、导航与合并、撤销重做（按钮与快捷键）、忽略选项、仅显示差异与折叠展开、双栏搜索、**直接实时编辑**（逐字输入、匹配后差异块实时合并、标题栏撤销、脏状态与未保存确认）、粘贴实时编辑、回车拆行 / 退格合并、ghost 空行与末尾换行编辑、GBK + CRLF 原地保存、`⌘S` 批量另存为、EOF 换行、HTML / patch 导出、原生打开对话框、最近记录与清空、拖拽两文件、单侧等待与交换、`?` 帮助、Alt 方向键、原生菜单与菜单命令、**全屏精简标题栏**（无按钮组 / icon / 软件名、操作可用、显式退出与 `Esc` 退出）、二进制文件错误提示。
- 截图由 E2E 在真实 Electron 窗口中自动生成（2× Retina），路径统一落在 `/tmp/diffcompare-demo`，不包含本机用户名。全屏截图的自动化断言需要能聚焦窗口的桌面会话；无法聚焦时会跳过全屏子断言并打印日志，标题栏布局与控件仍在其他用例中覆盖。

## 已知边界

- 仅支持文本文件对比，不比较文件夹、图片或二进制；单文件上限 10 MB。
- 超长文件（数万行）未做虚拟滚动，极端大文件可能影响交互流畅度；日常文档与代码体量没有问题。
- 混合换行符文件在保存时统一为读取时识别到的主导换行符；未修改时读取与对比不受影响。
- 忽略空白时按「首尾空白去除 + 连续空白合并为一个空格」处理，不等同于删除所有空白。
- 英文内联高亮按词（含 camelCase 拆分），不做词内字符级细化；中文逐字。
- 直接编辑按行进行：支持单行内选择、`Enter` 拆行、`Backspace` / `Delete` 合并、多行粘贴与 IME 输入；不支持跨行鼠标拖选，也不是富文本 / 语法高亮编辑器。超长文件（数万行）每次输入都会同步重算差异，可能感到卡顿。
- 「仅显示差异」模式下点击文本会自动退出该模式后再编辑，以保证正在编辑的行不会因变成相同内容而消失。
- 预构建产物与自动化测试以 **macOS arm64** 为准；Windows / Linux 未经验证。自定义窗口按钮与全屏交互按 macOS 设计，其他平台仅提供基础最大化等行为。
- 应用使用 ad-hoc 签名（打包脚本在生成 `.app` 后重新签名），未使用 Apple Developer 证书签名 / 公证；对外分发前建议按 [docs/RELEASING.md](docs/RELEASING.md) 完成签名与公证。
- 打包产物 `release/`、构建产物 `dist/` 与 `dist-electron/`、官网构建输出 `_site/` 不纳入版本库；请通过 Releases 分发二进制。

## 项目官网

项目官网是 `site/` 下不依赖框架的静态站点，通过 GitHub Pages 发布：

- 首页：<https://y2ggg.github.io/diff-compare/>
- 关于页：<https://y2ggg.github.io/diff-compare/about.html>
- 本地预览：`npm run site:preview`（组装 `_site/` 后默认在 <http://localhost:4173/> 提供服务）

官网截图在构建时由 `scripts/build-site.mjs` 从 `docs/screenshots/` 并入，不在 `site/` 中重复保存；页面文案中的版本号、直接下载链接与测试数量随版本更新。部署、截图流转与发布维护见 [docs/RELEASING.md](docs/RELEASING.md#website-github-pages)。

## 参与贡献与文档

欢迎提交 Issue 与 Pull Request！参与前请阅读：

- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发环境、测试、代码约定与 PR 流程
- [docs/DESIGN.md](docs/DESIGN.md) — 产品与工程设计（diff 模型、双栏布局、直接实时编辑、窗口与全屏、权衡）
- [docs/RELEASING.md](docs/RELEASING.md) — 版本发布、打包、签名、官网与仓库设置
- [SECURITY.md](SECURITY.md) — 安全问题报告方式
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — 社区行为准则
- [CHANGELOG.md](CHANGELOG.md) — 版本变更记录
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — 第三方组件与字体许可

## 声明

- **Beyond Compare** 是 Scooter Software, Inc. 的商标。DiffCompare 是独立开源项目，与 Scooter Software 无任何关联或背书；提及该名称仅用于说明工具类型。
- 项目中出现的其他产品名称与商标归各自权利人所有。
- 本项目与仓库中同名或相似名称的其他项目无关。

## License

本项目以 [MIT License](LICENSE) 开源。打包分发时请同时保留 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `licenses/` 中的第三方许可（`npm run package` 会自动将其复制进应用包）。
