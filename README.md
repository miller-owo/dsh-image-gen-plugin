# dsh-image-generation

![dsh-image-gen-plugin](assets/dsh-image-gen-plugin-logo.png)

这个 DeepSeek Harness 插件专注于 **GPT Image**，力求还原 **Codex 的生图体验**。在对话里描述想画的内容，或提供原图并说明要改哪里。Agent 会调用 `generate_image`，将结果保存到本地并直接在对话里展示。

在「设置 → 图片生成」中可以配置模型、接口地址、密钥和输出格式。

**2.0.0 升级注意（破坏性变更）**：卡片改用生成时的绝对路径，取消 `images[].url` 和旧的文件、记录路由。调用脚本请读 `images[].path`。请一起更新 Host 和客户端，刷新已打开的 DSH 页面。已有结果只要保留了绝对路径就不需要迁移；只有旧网址的记录不能反查原件。

请求走的是 **OpenAI 兼容的 `POST {apiUrl}/images/generations`**，参数名与 Dasipaint 的 `openai.rs::build_request` 一致（`model` / `prompt` / `n` / `size` / `quality` / `output_format` / `background`），所以官方 OpenAI、各种中转网关、自建反向代理都能用。

`1.2.0` 起支持 **GPT Image 2.6**（`gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`）：构图复杂度 `complexity`、标注图编辑 `markup`、动图 `gif`、矢量 `svg` 四种新能力，以及取代 `user` 的 `safety_identifier`。详见 [GPT Image 2.6](#gpt-image-26)。

这个工具不挑模型类型：端点背后是自然语言驱动的自回归绘画模型时，提示词会原样透传，不做任何 GPT-image 风格的模板包装；端点背后是别的图片模型时，也照发不误。真正只有 OpenAI 图片接口才认的字段（`moderation`）默认就不发，还给了开关，见「设置项」。

**目录**

- [安装](#安装)
- [使用](#使用)
- [工具参数](#工具参数)
  - [图生图](#图生图)
  - [自定义分辨率的规则](#自定义分辨率的规则)
  - [画质档位](#画质档位)
  - [文件名模板](#文件名模板)
- [GPT Image 2.6](#gpt-image-26)
- [怎么写提示词](#怎么写提示词)
- [设置项](#设置项)
- [工具卡片](#工具卡片)
- [自检](#自检)
- [文件](#文件)
- [安全](#安全)
- [行为说明](#行为说明)
- [更新记录](#更新记录)
- [关于源码里的两处约定](#关于源码里的两处约定)
- [许可与来源](#许可与来源)

## 安装

`dsh plugin add` 会把包装进 profile，并对照包里的 `dsh.bundle.patch` 把它追加到 profile 的 bundle 栈上，不需要手改任何配置文件。

```powershell
dsh plugin --profile web add dsh-image-gen-plugin
```

Harness 里也可以让 Agent 执行 `plugin_manager` 的 `install_bundle`，`target` 填包名 `dsh-image-gen-plugin`。

或者从源码安装 —— 这个目录本身就是完整的包，不需要构建，把上面的包名换成本目录的绝对路径即可：

```powershell
dsh plugin --profile web add "D:\MyProject\deepseek-image-generation\dsh-image-gen-plugin"
```

装完按 DSH 插件管理器返回的生效提示操作。已链接的本地源码更新后，重新启用插件以触发重新加载，再刷新已打开的页面。重复添加同一路径不代表已加载新代码。如果提示 `already-installed` 且原来装的是独立副本，请先备份插件设置和存放在旧安装目录里的原件，再通过插件管理器移除旧包、添加本地目录。

卸载：

```powershell
dsh plugin --profile web remove dsh-image-gen-plugin
```

## 使用

1. **设置 → 图片生成**：填 API 地址、API 密钥，选模型。
2. 在新会话里试试「画一只在窗边晒太阳、歪头吐舌的小橘猫」。出图后可以直接预览、打开文件夹，或展开查看提示词和参数。
3. 想继续改图，点「复制路径」，把路径发给 Agent 并说明修改要求，例如「把毯子换成浅蓝色，保留小猫的姿势和窗边的光线」。

![对话中预览生成的小橘猫，右侧可打开文件夹、复制路径、查看提示词和参数](assets/gpt-image-preview.png)

## 工具参数

`generate_image` 暴露 13 个参数：

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `prompt` | 是 | 提示词，用自然语言写。要求图里出现文字时，把文字原样引号写清楚，并说明位置和排法 |
| `resolution` | 否 | 省略时继承设置里的默认尺寸；显式 `auto` 让模型选比例；自定义写 `宽x高`，如 `1536x864`。显式值不受错误默认尺寸影响 |
| `quality` | 否 | 画质：`low` / `medium` / `high` / `xhigh` / `max`，对应 低画质 / 标准画质 / 高画质 / 超高画质 / 顶级画质 |
| `format` | 否 | 输出格式：`png` / `jpeg` / `webp` / `gif` / `svg`。后两个需要 GPT Image 2.6；`svg` 只出单图、不能带源图，`gif` 和 `svg` 都不走压缩 |
| `complexity` | 否 | 构图复杂度：`auto` / `low` / `medium` / `high`。仅 GPT Image 2.6，控制渲染前的规划量，和画质无关 |
| `count` | 否 | 本次生成几张，1–10；省略时使用设置里的默认值。例外：`svg` 省略时固定请求 1 张，显式指定多张会报错 |
| `background` | 否 | `auto` / `transparent` / `opaque`。透明背景只支持 png / webp |
| `frames` | 否 | 仅 `gif`：循环帧数 2–16，默认 9 |
| `frameDurationMs` | 否 | 仅 `gif`：每帧停留毫秒 20–2000，按 10 取整，默认 200 |
| `location` | 否 | 本次输出目录，优先于 `outputDir`。相对路径以会话工作区为基准，绝对路径直接使用；目录不存在会自动创建 |
| `images` | 否 | **图生图**：源图路径数组。最多 16 张，每张 ≤50MB |
| `mask` | 否 | 必须是带 alpha 通道、与唯一源图等尺寸的 PNG。透明像素允许重绘，不透明像素保留。`gif` 不支持，且不能和 `markup` 同用 |
| `markup` | 否 | **标注图编辑**：一张和首张源图同尺寸、带 alpha 通道的透明 PNG，把要改的地方圈出来或画出来；提示词说明改完要变成什么。GPT Image 2.5 / 2.6 |

后几个不传时都取设置页里的默认值；**画质不在设置里**，它是纯调用参数，省略时按 `high` 出图。

**没有 `mode` 参数**：「生成」还是「编辑」由 `images` 有没有值决定——**这一个开关就够了**，多一个参数只会多一种自相矛盾的可能（声明 edit 却不给源图、声明 generate 却给了源图）。传 `images` 就是编辑，不传就是生成。

### 图生图

`images`、`mask` 和 `markup` 的相对路径都以**本次会话工作区**为基准，不跟随输出目录。无会话工作区时才回退到进程目录。源图数组中每一项都是一条完整路径，包括文件名中的分号；空路径或无效条目不会被当作纯文本请求发送。

传 `images` 就把调用从「生成」变成「编辑」：

| | 无 `images`（文生图） | 有 `images`（图生图） |
| --- | --- | --- |
| 端点 | `POST /images/generations` | `POST /images/edits` |
| 编码 | `application/json` | `multipart/form-data` |
| 源图 | — | `image` 字段，可多张（**API 硬上限 16 张**） |
| 蒙版 | — | `mask` 字段，**恰好 1 张 PNG，且只配 1 张源图** |
| 标注图 | — | `markup` 字段，同尺寸透明 PNG，作用在**首张**源图上；不能和 `mask` 同用 |
| 动图 | `output_format=gif` | 同样可用；`mask` 不参与（接口不支持带蒙版的 GIF） |
| 矢量 | `output_format=svg` | 不支持（接口只允许生成端点出 SVG） |

提示词写法要跟着换：文生图描述整幅画面，图生图描述**改动**（"把背景换成纯色影棚墙"、"把毛色改成姜黄"、"加一条红围巾"）。

两条链路都有回归测试：断言传源图时确实打到 `/images/edits` 且是 multipart，以及**纯文本调用仍然走 `/images/generations` 的 JSON**（防止我把所有调用都塞进编辑分支）。

multipart 是**手写编码**，不是 `FormData`：boundary、CRLF、每个 part 的头部都由本插件控制。网关对 multipart 的挑剔远超 JSON，用 `FormData` 只能拿到一句「400 Bad Request」，手写能让失败指到具体位置。断言逐字节检查了开头的 boundary、结尾的 `--boundary--`、每个 part 的 `Content-Disposition`、`image` part 的 filename 与 Content-Type、数字字段以文本传输、以及**源图字节原样嵌入**。

### 自定义分辨率的规则

尺寸校验照抄 Dasipaint 的 `openai.rs::validate_size` 与 OpenAI 图片接口的文档，按同样的顺序校验：

1. 宽和高都必须是 **16 的整数倍**；
2. 长宽比不超过 **3:1**（即 1:3–3:1）；
3. 最长边不超过 **3840**；
4. 总像素在 **655,360 – 8,294,400** 之间。

第 4 条是关键：**3840×3840 反而超限**（14,745,600 像素），能被接受的尺寸里最大的正方形是 2880×2880；3840×2160 是合法且可用的。批量出图时注意这一点。

工具描述里附了一份全都合法的现成尺寸，覆盖竖版（知识卡、海报）、横版（导图、幻灯片）和超宽（时间轴、横幅）三种版式，例如 `1024x768` / `768x1024` / `2048x1536` / `3840x2160` / `2160x3840` / `3840x1920` / `3696x1584` / `2048x1024`。

### 画质档位

`quality` 五档，从低到高：`low`（低画质）、`medium`（标准画质）、`high`（高画质）、`xhigh`（超高画质）、`max`（顶级画质）。这五档沿用 Dasipaint `genspec.ts::GEN_QUALITIES` 的划分，直接映射到请求体的 `quality` 字段。

### 文件名模板

设置页里可配 `fileNameFormat`，四个占位符混搭随意：

| 占位符 | 渲染成 | 用途 |
| --- | --- | --- |
| `{time}` | `2026-10-07T08-14-43-188` | 时间排序 |
| `{prompt}` | `海边日落`、`a-cat-in-a-hat`（保留中文等文字和数字，用短横线分隔，最多 60 个 UTF-16 单元） | 一眼看出内容 |
| `{index}` | `1`、`2`… | 区分数张 |
| `{uniq}` | `4a9ea17a` | 保证不重名 |

默认 `{time}-{prompt}`。**同名不会覆盖**：写文件用排他创建（`wx` 标志），撞名自动加 `-2`、`-3` 后缀——所以像 `{prompt}` 这种不含身份信息的模板也安全，只是可排序性差一点。

## GPT Image 2.6

OpenAI 在 2026-11-04 发布 Images 2.6，API 上是两个模型：`gpt-image-2.6-flare`（快，适合海报、产品图这类要排版的活）和 `gpt-image-2.6-sunburst`（细，编辑一致性更好）。两者都接受 2.6 的四个新能力，插件全部支持：

**1. `complexity`（构图复杂度）** —— 模型渲染前花多少时间规划，和画质是两个旋钮。`low` 适合「只改背景/招牌」这种聚焦编辑，`high` 适合密集文字和复杂版面。省掉时不发该字段，模型默认 `high`。它不是画质：`quality` 管渲染精细度，`complexity` 管规划。规划越多可能越慢，也可能改到没人要求的地方，所以改图建议先用 `low`。设置页和调用都能配，调用优先。

**2. `markup`（标注图编辑）** —— 把透明 PNG 叠在首张源图上，圈出或画出要改的位置，提示词说明改成什么。插件在本地先校验：必须是 PNG、必须带 alpha 通道、必须和首张源图同尺寸、不超过 16,777,216 像素；不合格的内容不会出网。和 `mask` 二选一。

**3. `gif`（动图）** —— `format: gif` 出循环动画，`frames` 2–16（默认 9）、`frameDurationMs` 20–2000（默认 200，按 10 取整）。生成和编辑端点都支持；不支持流式、局部图、自定义压缩和蒙版。GIF 的帧尺寸比静图宽松：像素下限不再适用（API 只要求每条边是 16 的倍数），总量预算交给接口判断。

**4. `svg`（矢量）** —— `format: svg` 拿可编辑路径、形状和颜色，适合图标、logo、插画。插件按 UTF-8 文本落盘 `.svg`。卡片通过宿主文件通道将其作为图片显示，不嵌入 SVG 源码或 iframe。`svg` 只走生成端点、只出 1 张、不能带源图，也不支持压缩和流式。

**`safety_identifier`**：Images API 已弃用 `user`，推荐每个请求带一个稳定的、做过哈希的终端用户标识（≤128 字符）。设置页新增「安全标识」，填写后只发 `safety_identifier`；留空时才退回老的 `user`，给还不认新字段的网关留余地。

**注意**：这些都是模型侧能力。网关背后如果是 2.5、2 或更早的模型，它会自己拒绝 `complexity` / `gif` / `svg` / `markup`，插件会把那段错误原样带回来。真遇到不认 `complexity` 的端点，设置页的「请求字段」里可以把它关掉。另外 2.6 目前没有带日期的快照版本，也不支持 Batch API。

## 怎么写提示词

这个工具把提示词原样交给端点背后的模型，不做任何模板化包装。这个模型的自然语言控制力强、**会渲染文字、会排版、审美在线**，知识导图 / 知识卡 / 海报 / 信息图 / 幻灯片这类「有版式、有信息密度」的活正是它的主场。所以：

- **不要**堆风格形容词、权重语法（`(word:1.2)`、`::`）、质量咒语（`masterpiece, 8K, ultra detailed`）、参数旗标（`--ar 16:9`、`steps: 30`）。它自己的审美够用，这些只会挤掉真正的内容。
- **要**说清楚「这是什么、要说什么内容」：格式、分栏/分区/层级数量，每块放什么；图里必须出现的文字用引号原样给出，并说明位置和层级。
- 视觉语言和配色只在调用方明确要求时才指定，否则交给模型决定。
- 画场景、出照片同样可以，用描述场景的普通句子说就行。
- 图生图描述「改什么」，不要重新描述整幅画面。

想按场景切分得很细（构图/镜头/光线/材质分开写）也完全可以，但那是可选项，不是本插件的格式要求。

## 设置项

「设置 → 图片生成」默认打开排在首位的「主题设置」，其后是「模型连接」「默认参数」「文件保存」「高级设置」。切换标签会保留配置草稿并重新遮挡密钥。后四个标签的配置通过「保存」一次写入。若有未保存的修改，点击「重新读取」会先要求确认；读取失败时保留草稿。

设置页里的字段直接对应插件的 Config（存在 profile 的 `cordis.patch.yml` 里）：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `apiUrl` | `https://api.openai.com/v1` | HTTP(S) 基地址，不要在地址里嵌入用户名或密码。插件在查询参数前追加 `/images/generations` 或 `/images/edits`，忽略 `#` 片段 |
| `secret` | 空 | Bearer 令牌。保存时会写入输入框当前的值，清空后保存会清除密钥 |
| `model` | `gpt-image-2.6-flare` | 模型 id，任意端点支持的都行，输入框可以直接改成你自己的模型名 |
| `count` | `1` | 默认张数 |
| `outputFormat` | `png` | `png`/`jpeg`/`webp`/`gif`/`svg`；透明背景只支持 png / webp，gif / svg 需要 2.6 |
| `outputCompression` | `100` | 只对 jpeg / webp 生效 |
| `background` | `auto` | 默认背景 |
| `moderation` | `auto` | 只有你显式选了 `low` 才会发这个字段（`auto` 是双方的默认值，不发） |
| `complexity` | `auto` | 默认构图复杂度：`auto`（不发，模型默认 high）/ `low` / `medium` / `high` |
| `safetyIdentifier` | 空 | 可选终端用户标识，随 2.6 请求作为 `safety_identifier` 发送，最长 128 字符 |
| `user` | 空 | 已弃用；只在安全标识留空时发送，兼容老网关 |
| `defaultResolution` | `auto` | 调用没写分辨率时用的尺寸。`auto` 让模型自己决定比例 |
| `maxEdge` | `3840` | 自定义分辨率的最长边上限 |
| `outputDir` | 空 | 未指定 `location` 时使用。相对目录从会话工作区算起，没有工作区时从进程目录算起。留空用会话工作区，无工作区则用插件 `assets/`；只读安装请指定可写目录 |
| `fileNameFormat` | `{time}-{prompt}` | 文件名模板，四个占位符见上 |
| `requestTimeoutSec` | `600` | 本次调用的请求与重试等待共用的时间预算，单位秒；设置页最少允许 30 秒 |
| `sendsModeration` | `true` | 关掉后永远不发 `moderation`，给不认这个字段的模型用 |
| `sendsOutputCompression` | `true` | 关掉后永远不发 `output_compression` |
| `sendsComplexity` | `true` | 关掉后永远不发 `complexity`，给不认这个字段的模型用 |

API 地址、密钥或模型留空时，设置页会提示并提供跳转到对应输入框的按钮，仍可保存其他设置。调用时会去掉这三项首尾的空白，缺少任意一项都不会发出请求。

设置页会提示并阻止保存无效尺寸、SVG 多图、透明背景与不兼容格式等组合。GIF 帧不受静图像素下限约束。已有配置中的无效默认尺寸只会影响省略 `resolution` 的调用。若保存时设置已经在别处变动，会重新读取当前版本，请核对并重新填写本次修改后再保存。

### 主题设置

- **现代**（默认）：保留现有界面和生成时的毛玻璃动效。
- **简约**：生成时只显示状态、静态进度指示和提示词，不显示生成动画；结果预览也不加过渡动画。
- **经典**：恢复 1.2.4 的中性灰底、边框和紧凑圆角，保留现代毛玻璃动效。

「现代」和「经典」均可在「主题设置 → 生成动效」中选择彩虹（默认）、琥珀、海盐、森林、莓果和以紫色为主的幻觉（Illusion）。已有配色选择会保留。主题和配色即时生效、随当前浏览器保存，并在同源标签页之间同步。不写入 profile，不需要点击「保存」，即使配置只读或读取失败也能切换。三种主题均跟随 DSH 的浅色/深色外观。

## 工具卡片

工具写完文件就把最终路径放进 `presentationMeta.images`，由 DSH 随本次工具结果保存。模型看到的仍是文字摘要和绝对路径列表。即使完成时没有打开会话，重新显示卡片也只需要该次结果，不需要重新生图、打开 Markdown 或先查看父会话。

- **预览**：与聊天 Markdown 一样，使用当前 DSH 应用基址下的 `api/file` 读取原件。图片懒加载，按原图比例完整显示，不裁切。单图在窄栏中改为上下排列，多图按可用宽度分列。
- **文件操作**：缩略图和文件名在 DSH 右侧栏打开原图；成品操作区只保留「打开文件夹」和「复制路径」。「打开文件夹」由运行 DSH 的主机在文件管理器中定位这张图片；没有可用桌面时，可以用「复制路径」取得原图的绝对路径。多图各自操作，不会打开其他图片的目录。
- **文件变动**：覆盖原件后重新打开会话或刷新页面。移动、删除或读取失败时，卡片保留路径；将文件放回原路径后点「重试」。不会搜索同名文件。图片重新可见或恢复联网时，失败项至多自动重试一次；前台可见等待 15 秒后也可手动重试。重试只取文件，不调用生图接口。
- **能力限制**：内联预览要求宿主支持该文件通道并能读原件；侧栏另受文件读取权限和大小限制。两者的上限可能不同，缩略图能显示不保证侧栏能打开。不能内联时仍可查看、复制原路径，若宿主提供 `openFile` 也可以尝试在侧栏打开。
- **生成中**：直接显示提示词的前 5 行，超出时显示省略号。现代和经典主题展示白底毛玻璃、所选配色、星点和循环进度条。动效只表示仍在等待，不是生成中的图片，也不代表完成百分比。已知尺寸时按请求画幅显示，预览加载完成后渐显原图。开启系统「减少动态效果」后动效静止；简约主题则不显示毛玻璃等待画面。
- **失败或停止**：区分生成失败、取消、中断、超时、图片保存失败和空结果。保留可选中的多行错误详情，仍能展开提示词和参数；不会从错误文本推断图片或重发生图请求。保存失败时请先核对已保存路径，避免重复生图。
- **出图后**：提示词收起，换成两个展开按钮。
  - **展开提示词** —— 这次调用实际用的**完整**提示词（**全文，不是节段**），仅限高 260px 可滚动，正文一字不裁。
  - **参数** —— 显示本次的尺寸、画质、格式、复杂度、张数、背景等。尺寸优先显示结果记录的实际请求值；历史记录未保留该值且调用省略尺寸时标为「使用设置默认值」，不猜测当时的配置。
- 运行时支持读取 DSH 的 `PartialArguments` 参数视图、流式前缀和 `argsRaw`；完成后只使用该次调用绑定的参数，不复用其他调用的流式文本。
- 展开状态由 DSH 的 `useDisclosure` 托管（所属 Turn 重置时自动收起）；该 hook 缺失、抛错或返回畸形对象时**自动退回本地状态**，按钮照常可用。空提示词则不显示提示词区块。
- **旧会话**：兼容对象和 JSON 字符串元数据，忽略旧 `url`。缺少绝对路径的条目会提示无法定位，不会拖累其他图片。生成失败显示原错误摘要，与空结果、单张预览失败分开提示。如果宿主还没有加载到与结果配对的工具调用，可能暂时显示通用卡片，请先加载更早的历史。

## 自检

```powershell
cd D:\MyProject\deepseek-image-generation\dsh-image-gen-plugin

# 在 DSH 当前运行环境中，或已能解析相应的 DSH 依赖时
npm run check

# 依赖还没装时，指向本机 DSH 安装里的 @deepseek-ai 目录
$env:DSH_PACKAGE_ROOT = "C:\Users\<你>\AppData\Local\nvm\v22.22.1\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai"
npm run check

# 想看模型实际读到的工具描述（改完提示词先跑这个）
node show-prompt.mjs
```

`npm run check` 使用临时插件副本、独立工作区和模拟图片响应，不复制或操作真实索引，不会请求真实生图接口。测试进程只为夹具写盘，结束后移除临时目录。需支持 `module.registerHooks` 和 `--permission` 的 Node.js，建议使用当前 DSH 配套版本。

- `checks/host.mjs`：Config 默认值、尺寸、请求体、multipart、工具注册和输出契约、文件名、源图与标注图校验、SVG 解码；无需 Web 服务器。
- `checks/client.mjs`：设置页、流式提示词、参数、双语文案、错误边界、历史与混合结果、侧栏打开入参。
- `checks/replay.mjs`：跨进程保存与回放、不同目录同名图、覆盖和移走后恢复、可见性和迟到回调。可用时对照本机 DSH 的 `fileMediaUrl` 与 `SessionMediaReferences`；不可用时打印提示。这是离线契约验证，不代替实际 Web/桌面端切换会话与点击侧栏验收。
- `checks/live.mjs`：用假的 fetch 跑完整调用链——落盘、gif / svg 输出、markup 编辑、错误信息、取消、重试、编辑和生成端点、输出 schema 校验。
- `checks/pressure.mjs`：**极端压力套件**。上千条合成畸形输入打向尺寸规则、base64 解码（含 SVG）、文件名模板、源图规范化、multipart 编码、生成入口（含新参数），**任何引擎级异常（TypeError / ReferenceError / Cannot read / is not iterable）都算失败**（「用文字拒绝」是正确结果）。这套件把手写 fetch 桩设为**先记录再抛错**，所以**结构上不可能产生 API 费用**，并会把「出网尝试次数」报出来。

## 文件

```
dsh-image-gen-plugin/
├── package.json          包清单：dsh.bundle.patch + dsh.client
├── cordis.patch.yml      插入插件行，带一份默认 config
├── index.js              Host 侧：Config schema + generate_image 工具 + 结果元数据
├── client.js             浏览器侧：设置页 + 工具卡片（原生 JS，无构建）
├── icon.svg              插件管理页的图标
├── screenshots.json      社区插件市场的预览图清单
├── show-prompt.mjs       打印模型实际读到的工具定义全文（不是测试，是查看器）
├── LICENSE               MIT
├── assets/               插件自己的资源目录
│   ├── dsh-image-gen-plugin-logo.png   项目 logo
│   ├── gpt-image-preview.png           对话生图示例
│   └── <生成的图>.png                   没有工作区或其他输出设置时的最后回退位置
└── checks/               自检脚本，与插件运行无关
    ├── all.mjs           创建、运行并清理隔离测试副本
    ├── dsh.mjs           让自检和工具示例使用本机 DSH 依赖
    ├── replay.mjs        跨进程回放与媒体通道对照
    ├── host.mjs          Host 契约
    ├── client.mjs        浏览器契约
    ├── live.mjs          完整调用链（假 fetch）
    └── pressure.mjs      极端压力套件（零出网）
```

## 安全

- **密钥**：`secret` 是本机 profile 中的普通配置字段。设置页可读取和显示它，默认遮挡只用于防止旁观。请求时会作为 Bearer 令牌发送到配置的接口。请把密钥填在此字段，不要放在接口地址的查询参数中；请勿分享含密钥的配置、截图或日志。
- **文件名处理**：Windows 禁止的字符 `\ / : * ? " < > |` 和控制字符换成 `-`。保留设备名会追加 `-image`，例如 `NUL.1` 变成 `NUL-image.1`。文件名主体不超过 120 个 UTF-16 单元和 240 个 UTF-8 字节，截断时不拆开 Unicode 码点，给扩展名和重名后缀留出空间。
- **文件名不会注入 multipart 请求头**：文件名写在带引号的 header 行里，只转义 `"` 是不够的——CRLF 能提前结束该行并**伪造出一整个 part**。现在控制字节、`"`、`\`、`/` 全部替换为 `_`，并且**先取 basename 再剥前导点**（顺序反了的话，`..` 在被归一化后会留下一个 `_` 开头的名字）。字段名也按 RFC token 校验，拒绝任何可能伪造 header 的名字。
- **图生图先校验再上传**：最多 16 张，每张必须是非空文件且不超过 50 MiB。按内容识别 PNG、JPEG、WebP、GIF，检查基本文件结构，拒绝只有签名的残缺文件。这不是完整的像素解码，不能发现所有损坏。符号链接会被跟随，指向目录的链接仍被拒。调用已取消时不再读取编辑素材。

## 行为说明

**请求与响应**

- **整批验证通过后才开始写盘**：空数组、缺失图片、无效 Base64、无法识别的格式或单张超过 50 MiB 都会报错，不会提前写入第一张。格式按字节识别，检查不等于完整的像素解码。写盘中途失败不删除已经保存的原件，错误里会列出本次已保存的张数和绝对路径。
- **矢量输出**和其他格式一样，由 DSH 管理文件访问和响应头。请勿在不受信任的环境中直接执行或嵌入生成的 SVG 源码。
- **瞬时故障会自动重试**：408/409/425/429/500/502/503/504/522/524 和连接层故障最多尝试 3 次（含首次），优先采用 `Retry-After`。用户取消或总超时会中止进行中的请求或等待，不再发起下一次请求。响应内容错误和写盘失败不会触发自动重试。
- 工具不发送 `stream`；`partial_images` 因此也不会出现。

**文件**

- **请求前预检目录**：检查目标目录或最近已存在的上级目录。路径被文件占用、含控制字符或系统报告不可写时，不发送生成或编辑请求。整批响应验证通过后才创建目录；预检不能保证之后仍有权限和足够的磁盘空间。
- **写文件是排他创建**，不是「先检查再写」，所以两次生成同时完成也不会互相覆盖（消毒规则见「安全」）。
- `location` 为相对路径时以会话工作区为基准；没有工作区时才以配置输出目录或插件 `assets/` 为基准。卡片只使用最终写盘路径，不根据当前工作区或设置重新拼接。
- 会话里没有图片备份，插件也不建缩略图库或扫描磁盘。新预览器不清除原图和旧会话，不再读写已有的 `served-index.json`。管理或备份图片请直接操作原文件，避免将需要长期保留的原件放在插件安装目录里。

## 更新记录

### 2.1.2

- 修复接口已返回大图、插件却在校验 Base64 时偶发 `Maximum call stack size exceeded` 而无法保存图片的问题。单张图片仍限 50 MiB，重试规则不变。
- 读取配置时只处理插件声明的字段，避免额外数据中的循环引用导致栈溢出。设置变更仍可动态生效。
- 修复工具参数尚未接收完整时，超长文本可能导致生成卡片报错的问题。完整参数的解析方式不变。
- 新增大图保存、循环引用和超长流式参数的离线回归测试，补充对话生图示例和社区插件市场预览图。

### 2.1.1

- **放宽 DSH 兼容上限**：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 从 `>=0.2.1-rc.2 <=0.3.0` 改为 `>=0.2.1-rc.2 <0.4.0`。0.3 这一行的后续预发布与正式版都能直接安装，`0.4.0` 起拒绝。
- 对照最新 DSH 源码（0.3.0-rc.4 及其后的 master）复核：`defineTool`、`ctx.tools.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`remote.desktopFiles`、`exec.agent.session.header.cwd` 与 `api/file` 仍保持兼容，没有需要修改插件代码的变化。
- 实测：把 `DSH_PACKAGE_ROOT` 指向 0.3.0-rc.4 的安装后，Host、Client、Live、Pressure 四套自检全部通过，与 0.3.0-rc.2 的结果一致。

### 2.1.0

- 「主题设置」作为图片生成设置的首个标签，包含现代、简约和经典，切换立即生效。「生成动效」提供毛玻璃配色，新增默认配色「彩虹」和紫色「幻觉」。
- 提高设置和生成卡片错误文字的对比度，修正圆形控件在 DSH 中的轮廓，并集中管理生成动效的装饰色。

### 2.0.1

- 生成和编辑接口正确保留基地址的查询参数。空白密钥或模型不再发起请求，设置页可直接定位缺失项。单次指定 SVG 不再受默认多张设置影响。
- 在请求前检查输出目录和源图基本结构，已取消的编辑不再因找不到源图而误报失败。
- 相对 `outputDir` 改为从会话工作区解析，Windows 根相对路径补全盘符。`{prompt}` 保留中文，修复设备名、控制字符和过长文件名导致的保存或预览失败。
- 多图复制按最后一次点击显示反馈。旧的复制或打开文件夹操作返回时，不再覆盖最新提示或手动复制框。

### 2.0.0（破坏性变更）

- 收到 HTTP 状态后若响应体读取中断，不再自动重发生图请求。批量保存中取消时保留已写完的图片并报告路径，不再开始下一张。结果 `format` 按实际文件类型返回，不同类型混合时为 `mixed`。
- 同源标签页同步毛玻璃配色；远程配置读取失败时仍可选色。复制路径成功提示只保留最近一项，2 秒后消失。
- 修正编辑输入相对路径、蒙版校验、显式尺寸优先级、空批次与部分写入错误、取消和超时。卡片区分失败原因，设置页拦截不兼容的默认值。
- 重建预览：普通会话、子会话和历史回放都按本次结果中的原路径显示；支持侧栏打开、打开文件夹、复制路径和失败恢复。
- 工具返回值及 schema 移除 `images[].url`，保留 `index`、`path`、`bytes`、`mime` 与可选 `revisedPrompt`。展示元数据使用 `previewVersion: 2`，不保存预览网址。
- 移除 `/dsh-image-generation/file`、`/dsh-image-generation/records`、文件名索引、目录扫描和「清除图片记录」。外部调用方须改读 `path`。回退写端时请保留支持路径回放的客户端；1.2.4 客户端无法显示新版结果。

### 1.2.4

- **支持 DSH 0.3.0**（最新 `0.3.0-rc.2`）：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 的上限从 `<=0.2.3` 提到 `<=0.3.0`，`0.3.0` 这一行的预发布与正式版都能装，`0.3.1` 起仍然拒绝；`@deepseek-ai/schemastery` 的 3.20 线已覆盖 0.3.0 随包的 `3.20.0`。
- 对照 0.3.0-rc.2 源码复核：`defineTool`、`ctx.tools.register`、`webServer.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`exec.agent.session.header.cwd` 与 React 19 客户端都还在，不需要改代码。
- 实测：在安装好的 0.3.0-rc.2 上 `--dump-config` 正常组合出插件行、Web 客户端正常启动、设置页「图片生成」正常渲染；四套自检对着 0.3.0-rc.2 与 0.2.2-rc.5 全绿。

### 1.2.3

- **支持 DSH 0.2.3**（最新 `0.2.3-alpha.4`）：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 的上限从 `<=0.2.2` 提到 `<=0.2.3`，`0.2.3` 这一行的预发布与正式版都能装，`0.2.4-alpha.1` 起仍然拒绝。
- `@deepseek-ai/schemastery` peer 补上 0.2.3 随包的 3.20 线：`~3.18.5 || ~3.19.0 || >=3.20.0-alpha.1 <3.21.0`。
- 对照 0.2.3 源码复核接口：`defineTool`、`ctx.tools.register`、`webServer.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`exec.agent.session.header.cwd` 都还在；客户端换成 React 19，本插件手写 `createElement`、只用 State / Effect / Ref 这些保留 API，不需要改代码。
- 实测：在安装好的 DSH 0.2.3-alpha.4 上 `--dump-config` 正常组合出插件行、Web 客户端正常启动、设置页「图片生成」正常渲染；四套自检分别对着 0.2.3-alpha.4 与 0.2.2-rc.5 全绿。

### 1.2.2

- **修复 DSH 兼容性判定**：兼容范围改成 `>=0.2.1-rc.2 <=0.2.2` 区间，不再逐个枚举精确版本，所以 `0.2.2-rc.5`（以及 `0.2.2` 这一行后续的预发布与正式版）能直接装上，`0.2.3` 起仍然拒绝。
- 兼容声明同时写进 `engines.dsh`（Host 只认这个字段）和 `@deepseek-ai/dsh-tools` 的 peer 区间（peer 名还负责把裸包名路由到宿主那一份），两边保持一致。
- 复核了 0.2.2-rc.5 上实际用到的接口：`defineTool`、`webServer.register`、`settings.section`、`tool.call.toolview`、`exec.agent.session.header.cwd`、locale 与 settings remote 都还在；插件早先依赖的 `toolCallArgumentsPartial` 流式 hook 在 0.2.2-rc.5 的包里已经找不到，卡片按既有兜底改读 `block.argsRaw`，生成中的提示词照常显示。四套自检直接对着本机 0.2.2-rc.5 全绿。
- `checks/host.mjs` 增加 `engines.dsh` 与当前 DSH 运行时版本的一致性断言；此前只校验 peer。

### 1.2.1

- 支持 DSH 0.2.1-rc.5 与 0.2.2-rc.1；peer 依赖按精确版本逐个列举，`0.2.2-rc.5` 因此被 Host 判定为不兼容并跳过。

### 1.2.0

- **支持 GPT Image 2.6**：模型快捷选项加入 `gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`，默认模型跟着升级到 2.6-flare。
- 新增 `complexity`（`auto` / `low` / `medium` / `high`）与「发送 complexity」开关；设置页可配默认值，调用可覆盖。
- 新增 `format` 调用参数与设置项，支持 `gif`（`frames` / `frameDurationMs`）和 `svg` 输出；落盘扩展名、Content-Type、图片路由按实际格式处理，SVG 附带 CSP 与 nosniff。
- 新增 `markup` 标注图编辑：透明 PNG、同尺寸、带 alpha、≤16,777,216 像素，本地先校验再出网；与 `mask` 互斥。
- 新增 `safetyIdentifier`（`safety_identifier`），优先于已弃用的 `user`。
- 透明背景规则收紧为 png / webp；`svg` 单图、生成端点限定；`gif` 不支持 `mask`。
- 输出结果新增 `format`，gif 调用额外带回 `frames` / `frameDurationMs`，带复杂度的调用带回 `complexity`。
- 对齐 DSH 0.2.2-rc.1：peer 依赖更新为 `@deepseek-ai/dsh-tools@0.2.2-rc.1` 与 `@deepseek-ai/schemastery@~3.19.0`。
- 四套自检同步扩充，新增 gif / svg / markup / complexity / 安全标识的契约与压力断言。

### 1.1.0

- 支持 DSH 0.2.1-rc.2。
- 设置保存缺陷修复。

## 关于源码里的两处约定

改这个插件的代码之前值得先看这两段，都是踩过坑之后写下来的。

### 为什么依赖必须写成 peerDependencies

`@deepseek-ai/dsh-tools` 和 `@deepseek-ai/schemastery` **只能放在 `peerDependencies`，不能放到 `dependencies`**。

从源码安装时，`dsh plugin add <目录>` 是把本包**符号链接**进 profile 的：

```
<profile>/node_modules/dsh-image-gen-plugin -> D:\MyProject\...\dsh-image-gen-plugin
```

所以运行时这个包的真实路径仍在它被克隆的盘上（这里是 D 盘）。Node 解析裸包名时是**沿真实路径**向上找 `node_modules`，于是会走到 `D:\node_modules` 然后失败——profile 里装没装都不影响它找不到。DSH 只对插件**自己声明为 peer** 的包，才把裸包名路由到宿主已经加载的那一份（`dsh-app-boot` 的 `routeLinked` + `readPeerNames`）。从 npm 装进来的是普通依赖，路径就落在 profile 的 `node_modules` 里，不存在这个问题——但两种渠道必须共用同一份 `package.json`，所以 peer 声明照旧。

写回 `dependencies` 的症状是：包安装成功、profile 里也看得见，但激活时 `import '@deepseek-ai/dsh-tools'` 抛 `ERR_MODULE_NOT_FOUND`，工具不会注册。

改完清单要**重跑一次 `add`**，让 profile 的依赖图重新计算：

```powershell
dsh plugin --profile web add "D:\MyProject\deepseek-image-generation\dsh-image-gen-plugin"
```

#### 版本要求为什么写成区间

`1.2.2` 之前 peer 里逐个列精确版本（`0.2.1-rc.2 || 0.2.1-rc.5 || 0.2.2-rc.1`），每出一个 rc 就得发一版，漏掉一个的代价不是警告而是**整包消失**：Host 引导时用 `evaluatePluginCompatibility` 检查每个 profile bundle，不满足就跳过它，症状是工具和设置页一起不见。

现在两处都写成 `>=0.2.1-rc.2 <0.4.0`：

- `engines.dsh` 是 Host 唯一认的兼容字段；声明了它，`@deepseek-ai/dsh-*` 的 peer 就不再参与兼容判定。判定用 `semver.satisfies(runtime, range, { includePrerelease: true })`，所以 `<0.4.0` 覆盖整个 0.3 线（含 `0.3.0-rc.2` 这类预发布与后续版本），而 `0.4.0-alpha.1` 会被拒绝。
- peer 区间保持同样的写法：peer 的**名字**是裸包名路由表（`readPeerNames` 只读键，不读值），值是一份给人看的同义声明。

升级 DSH 小版本时只改这两处区间，不用再列；`checks/host.mjs` 会把两边都对一遍当前装着的 DSH。

### 客户端插件的服务注入规则

客户端半边声明的 `inject` 是 **Cordis 服务名**，宿主按名字把服务挂到 `ctx` 上：

```js
inject: ['slots', 'locale', 'remote', 'remote.settings']
// 声明之后 ctx.remote.settings 才有值
```

两个已经踩过的坑，都写进了 `checks/client.mjs` 的断言，别再踩：

1. **`ctx.get('remote')?.settings` 拿不到东西。** `ctx.get('remote')` 返回的是 `remote` 服务对象本身，设置控制器是挂在它上面的命名空间。正确做法是把 `remote.settings` 写进 `inject`，然后直接读 `ctx.remote.settings`。漏声明时 `ctx.remote` 直接是 `undefined`，症状是设置页**永远停在「正在读取设置...」**。
2. **远程调用返回 `{ ok, value }` 信封，不直接返回结果、也不抛异常。** 失败是 `{ ok: false, error: { code, message } }`。所以 `describe()` 要读 `response.value.namespaces`，`mutate()` 要读 `response.value`（新的 namespace view）。照着普通 Promise 写，报错信息会全部丢失。

翻译不要自己嗅探 `document.lang`（页面设置该属性的时机晚于插件注册，标签会一直是英文），改用 locale 服务：

```js
const localeService = ctx.locale;
const t = (key) => (localeService.getSnapshot().active.startsWith('zh') ? ZH : EN)[key];
ctx.effect(() => localeService.register('dsh-image-generation', { zh: ZH, en: EN }));
```

## 许可与来源

本插件由 DeepSeek Harness 制作。

许可证：MIT（全文见 [LICENSE](LICENSE)）
作者：MELLER_OwO
