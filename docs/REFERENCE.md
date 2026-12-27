# 图片生成参考手册

[返回首页](../README.md) · [工具参数](#工具参数) · [图像编辑](#图像编辑) · [设置项](#设置项) · [保存与预览](#保存与预览) · [接口与返回值](#接口与返回值) · [开发与自检](#开发与自检) · [更新记录](../CHANGELOG.md)

日常使用直接在对话中描述需求即可。下文的 JSON 是 Agent 调用 `generate_image` 时的参数示例，不是发给图片服务的 HTTP 请求体。

## 工具参数

只有 `prompt` 必填。单次调用可以覆盖设置页里的默认值，不会改写已保存的设置。

```json
{
  "prompt": "为海边书店画一张竖版开业海报。顶部写「潮汐书屋」，中间是从打开的书页里涌出的海浪，底部写「周六 10:00 开门」。",
  "resolution": "1024x1536",
  "format": "png",
  "count": 2,
  "location": "images/posters"
}
```

| 参数 | 用途与约束 |
| --- | --- |
| `prompt` | 描述画面或改动。去掉首尾空白后不能为空，最多 32,000 个 UTF-16 代码单元。需要准确排版时，用引号标明原文，说明位置和层级。 |
| `resolution` | `auto` 或 `宽x高`，例如 `1536x864`。省略时使用设置中的默认尺寸；显式传 `auto` 则由模型选择。 |
| `quality` | `low`、`medium`、`high`、`xhigh`、`max`，默认 `high`。只能在调用时指定。 |
| `format` | `png`、`jpeg`、`webp`、`gif`、`svg`。默认 `png`。 |
| `complexity` | 构图规划量：`auto`、`low`、`medium`、`high`。与画质不同；`auto` 不发送此字段。 |
| `count` | 1–10 张。适合同一提示词的多个变体；不同内容请分开调用。SVG 只能生成 1 张。 |
| `background` | `auto`、`transparent`、`opaque`。透明背景只支持 PNG、WebP。 |
| `frames` | GIF 帧数，2–16，默认 9。 |
| `frameDurationMs` | GIF 每帧时长，20–2000 毫秒，取整到最接近的 10 毫秒，默认 200。 |
| `location` | 本次输出**目录**，不是文件名。可用绝对路径或相对工作区的路径。 |
| `images` | 编辑用的源图路径数组，最多 16 张。每个数组元素都是一条完整路径。 |
| `mask` | 蒙版 PNG 路径。仅限一张源图，不支持 GIF 输出。 |
| `markup` | 标注图 PNG 路径，叠在第一张源图上。与 `mask` 二选一。 |

### 尺寸与输出格式

自定义尺寸的两边都必须是 16 的整数倍，长边与短边之比不超过 3:1，最长边默认不超过 3840 像素。总像素范围是 655,360–8,294,400。GIF 按单帧计算，不受最低像素数限制。

| 用途 | 可直接使用的尺寸 |
| --- | --- |
| 方形头像、图标 | `1024x1024`、`2048x2048`、`2880x2880` |
| 横版封面、壁纸 | `1536x864`、`2048x1152`、`3840x2160` |
| 竖版海报 | `1024x1536`、`1152x2048`、`2160x3840` |
| 超宽横幅 | `2016x864`、`3696x1584` |

例如 `3840x3840` 虽然每边都未超限，但总像素超过上限；最大正方形是 `2880x2880`。

- **GIF**：可以生成或编辑。描述动作如何开始、变化、回到首帧。帧数和尺寸还受服务商总预算限制。
- **SVG**：只能从文字生成，不能传源图。省略 `count` 时固定生成一张，即使默认数量大于 1。不要在不可信环境中直接执行或嵌入返回的 SVG 源码。
- **模型支持**：插件为 GPT Image 2.6 提供 GIF、SVG 和 `complexity` 选项，标注编辑也可用于支持它的 2.5 模型。最终以模型和网关支持的字段为准。

## 图像编辑

提供一个或多个 `images` 路径即进入编辑模式，不需要 `mode`。相对路径从会话工作区解析，与输出目录无关。编辑会把源图和可选的蒙版或标注图上传到所配置的服务，请确认这些素材可以外发。

```json
{
  "images": ["photos/window-cat.png"],
  "mask": "photos/blanket-mask.png",
  "prompt": "把毯子改成浅蓝色针织毯，保留原有褶皱和光影，不改动猫和窗户。",
  "format": "png",
  "location": "images/edits"
}
```

| 何时用 | 怎么准备 |
| --- | --- |
| 整图调整或多图参考 | 只传 `images`。支持 PNG、JPEG、WebP、GIF。每张图片必须非空且不超过 50 MiB。 |
| 指定可重绘的像素 | `mask` 必须是与唯一源图同尺寸、含 Alpha 通道的 PNG。透明区域允许重绘，不透明区域保留。 |
| 圈出位置或绘制指引 | `markup` 是与第一张源图同尺寸的透明 PNG，最多 16,777,216 像素。在提示词中写明标记处应变成什么。 |

蒙版和标注图也受单文件 50 MiB 限制。插件在发送请求前检查文件、基本图像结构和尺寸，不做完整的像素解码。路径中的符号链接会被跟随。

## 设置项

打开 **设置 → 图片生成**。除主题外，切换标签会保留草稿，点「保存」才写入当前 profile。「重新读取」会要求确认是否放弃未保存的修改；若配置已在别处修改，请核对重新读取的值后再保存。

### 主题设置

- **现代**（默认）：生成时显示毛玻璃动效。**经典**使用灰色外观，保留动效。两者可选彩虹、琥珀、海盐、森林、莓果、幻觉六种配色。
- **简约**：保留状态和提示词，不显示等待动画。主题跟随 DSH 的明暗外观，并尊重系统的减少动态效果设置。
- 主题和配色即时生效，只保存在当前浏览器，在同源标签页间同步。

### 模型连接

| 配置字段 | 默认值 | 说明 |
| --- | --- | --- |
| `model` | `gpt-image-2.6-flare` | 可选预设（含 `gpt-image-2.6-sunburst`），也可填写服务商提供的模型 ID。 |
| `apiUrl` | `https://api.openai.com/v1` | HTTP(S) 基地址，建议使用 HTTPS。不要在网址中嵌入用户名、密码或密钥。 |
| `secret` | 空 | API 密钥。请求时作为 Bearer 令牌发送，保存空值会清除密钥。 |

三项都要填写才能发起请求。密钥存储在本机 profile 的配置中，界面遮挡不代表加密。不要分享带密钥的配置、截图或日志。

### 默认参数

| 配置字段 | 默认值 | 说明 |
| --- | --- | --- |
| `defaultResolution` | `auto` | 留空或自动时由模型选择；也可填[自定义尺寸](#尺寸与输出格式)。 |
| `maxEdge` | `3840` | 最长边上限，单位为像素。提高这个值不会解除总像素或网关限制。 |
| `count` | `1` | 默认生成数量。选择 SVG 时设为 1。 |
| `outputFormat` | `png` | 默认输出格式。 |
| `background` | `auto` | 背景模式。透明背景请配合 PNG 或 WebP。 |
| `outputCompression` | `100` | 0–100，仅 JPEG 和 WebP 发送 `output_compression`。 |
| `complexity` | `auto` | 构图复杂度。网关不支持时可关闭对应请求字段。 |

### 文件保存

| 配置字段 | 默认值 | 说明 |
| --- | --- | --- |
| `outputDir` | 空 | 不指定 `location` 时使用。相对路径从会话工作区算起。 |
| `fileNameFormat` | `{time}-{prompt}` | 不用写扩展名。可组合下方四个变量。 |

`{time}` 是时间戳，`{prompt}` 是保留中文的提示词片段，`{index}` 是从 1 开始的批次序号，`{uniq}` 是 8 位随机标识。若不希望文件名暴露提示词，使用 `{time}-{index}-{uniq}`。

### 高级设置

| 配置字段 | 默认值 | 说明 |
| --- | --- | --- |
| `requestTimeoutSec` | `600` | 请求和重试等待共用的超时预算，单位为秒，最少 30。 |
| `moderation` | `auto` | 在界面选择「低」才会请求发送 `moderation`。 |
| `safetyIdentifier` | 空 | 终端用户安全标识，最多 128 个字符。填写后发送 `safety_identifier`，不再发送 `user`。 |
| `user` | 空 | 仅用于兼容旧网关，未设置安全标识时才使用。 |
| `sendsModeration` | `true` | 允许发送 `moderation`。 |
| `sendsOutputCompression` | `true` | 允许发送 `output_compression`。 |
| `sendsComplexity` | `true` | 允许发送 `complexity`。 |

「请求字段」开关决定是否允许发送。开启不等于每次都发送，例如值为 `auto` 的 `complexity` 仍会省略。

## 保存与预览

1. **确定目录**：依次使用本次 `location`、配置的 `outputDir`、会话工作区。三者都没有才回退到插件的 `assets/`。不要把需要长期保留的原图放在插件安装目录里。
2. **校验与写入**：发请求前检查目录或最近的现有父目录。收到响应后先校验整批图片，再创建目录和写入文件。单张输出上限 50 MiB；同名文件追加 `-2`、`-3` 等后缀，不覆盖已有文件。写入中途失败或取消时，保留并报告已保存的路径。
3. **查看原图**：卡片从本次工具结果读取绝对路径，通过 DSH 文件通道预览。点击缩略图或文件名在侧栏打开。预览和侧栏的大小、权限限制可能不同。远程或无桌面环境中，可用「复制路径」代替「打开文件夹」。
4. **恢复预览**：移动或删除原件不会更新旧会话中的路径。放回原路径后点击预览区的「重试」，或刷新页面。预览重试只会读文件，不会调用生图接口。

## 接口与返回值

| 输入 | 请求 | 编码 |
| --- | --- | --- |
| 只有文字 | `POST {apiUrl}/images/generations` | `application/json` |
| 带源图 | `POST {apiUrl}/images/edits` | `multipart/form-data`，每张源图使用 `image` 字段，另可带 `mask` 或 `markup` |

插件保留基地址的查询参数、忽略 `#` 片段。基础字段为 `model`、`prompt`、`n`、`size`、`quality`、`output_format`、`background`。GIF 另发 `frame_count` 和 `frame_duration_ms`。不请求流式响应或中间图片。

**网关响应**必须是 JSON，`data` 为非空数组，每项在 `b64_json` 或 `b64Json` 中提供图片的 Base64 数据。仅返回 `url` 的网关不适用。文件类型按实际字节识别，不仅依赖请求格式。

**工具结果**的 `images[]` 含 `index`、`path`、`bytes`、`mime` 和可选的 `revisedPrompt`。`requested` 与 `returned` 分别是请求和返回的张数，混合格式批次的 `format` 为 `mixed`。

> 从 1.x 升级时，脚本请改读 `images[].path`，不再使用 `images[].url`。同时更新 Host 与客户端，并刷新已打开的页面。只有旧网址而没有绝对路径的记录无法反查原件。

### 何时重试

连接故障或 HTTP `408`、`409`、`425`、`429`、`500`、`502`、`503`、`504`、`522`、`524` 最多尝试 3 次（含首次）。优先采用 `Retry-After`，单次等待上限 30 秒。取消或超时会中止等待。

**已收到响应头但读取响应体中断、返回数据无效或保存失败时，插件不会自动重发生图请求。** 服务商可能已经完成任务并计费。手动重试前，请先核对服务商记录和本地文件。

## 开发与自检

本插件使用原生 JavaScript，无需构建。在源码根目录，使用支持 `module.registerHooks` 和 `--permission` 的 Node.js 运行：

```sh
npm run check
node show-prompt.mjs
```

第一条命令在临时插件副本和独立工作区运行离线测试，使用模拟响应，不请求真实生图服务。第二条只打印 Agent 看到的工具定义。若找不到依赖，将 `DSH_PACKAGE_ROOT` 指向 DSH 安装目录下的 `node_modules/@deepseek-ai` 后再执行。

| 源码位置 | 维护范围 |
| --- | --- |
| `index.js`、`cordis.patch.yml` | Host 配置、工具注册、接口请求、图片校验、写盘和结果元数据。 |
| `client.js` | 设置页、主题、双语文案、生成卡片和预览。 |
| `checks/host.mjs`、`checks/client.mjs` | 参数和配置契约、兼容范围、设置交互、流式参数和卡片。 |
| `checks/live.mjs`、`checks/pressure.mjs` | 模拟网关验证完整调用链，覆盖大图、重试、取消、畸形输入与栈溢出。 |
| `checks/replay.mjs` | 跨进程回放、同名文件、原图覆盖与恢复。离线验证不能代替真实宿主的侧栏和历史会话验收。 |
| `screenshots.json`、`assets/` | 社区插件市场预览清单、项目横幅和对话示例图。 |

### 宿主集成约定

- **依赖与兼容性**：在 [包清单](../package.json) 中保留 `@deepseek-ai/dsh-tools` 和 `@deepseek-ai/schemastery` 的 `peerDependencies` 声明，让本地链接安装也能解析宿主提供的依赖。维护 `engines.dsh` 时同步检查 `@deepseek-ai/dsh-tools` 的版本范围，并重新运行自检。
- **客户端服务**：模块 ID 与包名一致。`inject` 中声明 `slots`、`locale`、`remote`、`remote.settings`，通过 `ctx.remote?.settings` 或 `ctx.get('remote.settings')` 获取设置服务。`describe()` 和 `mutate()` 要先判断 `ok`，成功后分别读取 `value.namespaces` 和 `value`，失败时读取 `error`。
- **语言与卡片**：用 `ctx.locale` 注册并订阅中英文文案，不依赖页面初始化时的 `document.lang`。设置页注册到 `settings.section`，工具卡片注册到 `tool.call.toolview`，以 `generate_image` 为键。预览元数据只存本次文件的路径、字节数和 MIME 类型，不扫描输出目录。
