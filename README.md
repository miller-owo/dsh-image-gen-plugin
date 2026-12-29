# <img src="icon.svg" width="36" alt=""> dsh-image-gen-plugin

[![npm 版本](https://img.shields.io/npm/v/dsh-image-gen-plugin?style=flat-square&logo=npm&logoColor=white&label=npm&color=CB3837)](https://www.npmjs.com/package/dsh-image-gen-plugin)
[![npm 月下载量](https://img.shields.io/npm/dm/dsh-image-gen-plugin?style=flat-square&label=Downloads&color=087F8C)](https://www.npmjs.com/package/dsh-image-gen-plugin)
[![npm 累计下载量](https://img.shields.io/npm/dt/dsh-image-gen-plugin?style=flat-square&label=Total&color=0B7285)](https://www.npmjs.com/package/dsh-image-gen-plugin)
[![GitHub 最新发布](https://img.shields.io/github/v/release/miller-owo/dsh-image-gen-plugin?style=flat-square&logo=github&label=Release&color=2563EB)](https://github.com/miller-owo/dsh-image-gen-plugin/releases/latest)
[![DSH 兼容范围](https://img.shields.io/badge/DSH-0.2.1--rc.2%20to%200.4.x-7057C7?style=flat-square)](#安装)
[![MIT 许可证](https://img.shields.io/badge/License-MIT-168267?style=flat-square)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/miller-owo/dsh-image-gen-plugin?style=flat-square&label=Stars&color=B9770E)](https://github.com/miller-owo/dsh-image-gen-plugin/stargazers)

在 **DeepSeek Harness** 的对话里用 GPT Image 生成和编辑图片。插件把成品保存到本地，你可以直接预览、查看参数，再用原图继续修改。

[安装](#安装) · [生成第一张图](#生成第一张图) · [继续改图](#继续改图) · [常见问题](#常见问题) · [参数与设置](docs/REFERENCE.md) · [更新记录](CHANGELOG.md)

## 安装

**从 [npm](https://www.npmjs.com/package/dsh-image-gen-plugin) 安装：**

```sh
dsh plugin --profile web add dsh-image-gen-plugin
```

从插件 `2.1.3` 起支持 DeepSeek Harness `0.4.x`，并保留 `0.2.1-rc.2` 起的旧版支持。`0.4` 系列已验证 `0.4.0-rc.1`。如果 npm 上仍是插件 `2.1.2`，请按下方步骤安装新版源码。如果你使用其他 profile，请将 `web` 换成对应名称。

<details>
<summary>从 GitHub 或本地源码安装、升级与卸载</summary>

**GitHub Release**：可按标签安装。使用 DSH `0.4.x` 时，请选择 `v2.1.3` 或更新版本。

```sh
dsh plugin --profile web add "github:miller-owo/dsh-image-gen-plugin#v2.1.3"
```

**本地源码**：从 [GitHub Releases](https://github.com/miller-owo/dsh-image-gen-plugin/releases) 下载源码并解压。在包含 `package.json` 的插件根目录用 PowerShell 执行下方命令，无需构建。DSH 会链接这个目录，请保留它。

```powershell
dsh plugin --profile web add "$($PWD.Path)"
```

**升级**：先备份插件设置和保存在旧插件目录里的原图。如果提示 `already-installed`，请核对安装来源。安装的是独立副本时，修改另一份源码不会更新插件；需要切换来源时，先移除旧包，再按选定方式安装。

**卸载**：

```sh
dsh plugin --profile web remove dsh-image-gen-plugin
```

</details>

## 生成第一张图

安装后按 DSH 提示重载，刷新已打开的页面。进入 **设置 → 图片生成 → 模型连接**，配置兼容 OpenAI Images 接口的服务。图片由该服务生成，费用按服务商规则计算。

| 填写项 | 怎么填 |
| --- | --- |
| 模型 | 选择预设，或填服务商提供的模型 ID。默认是 `gpt-image-2.6-flare`。 |
| API 地址 | 填接口基地址，例如 `https://api.openai.com/v1`。插件会自动追加 `/images/generations` 或 `/images/edits`。 |
| API 密钥 | 填对应服务的密钥，点击「保存」。密钥保存在本机配置里，不要贴到对话、网址或截图中。 |

保存后打开新会话，直接说：

> 画一只在窗边晒太阳的小橘猫，歪着头吐舌头。画面右边留出窗外的树影。横图，1536×1024，保存到项目的 `images` 目录。

![DSH 对话里的生图结果：一只在窗边晒太阳的小橘猫，右侧可复制路径、打开文件夹、展开提示词和参数](assets/gpt-image-preview.png)

Agent 会调用 `generate_image`。点击缩略图或文件名可以查看原图；展开「提示词」和「参数」可以核对这次用了什么设置。

| 想要的结果 | 可以这样说 |
| --- | --- |
| 比较几个方案 | 为同一家咖啡店画 3 版海报，标题都是“慢半拍”，分别尝试不同构图。 |
| 做透明素材 | 画一枚蓝色搪瓷咖啡壶贴纸，保留白色描边，输出透明背景 PNG。 |
| 做循环动图 | 让壶嘴冒出一缕蒸汽，升起、消散后回到首帧。输出 8 帧 GIF，每帧 120 毫秒。 |
| 做可编辑图标 | 用两条曲线画出咖啡杯和热气，只用黑色，输出单张 SVG。 |

GIF、SVG 和构图复杂度需要模型与服务端支持。想调整默认尺寸、数量或格式，打开 **设置 → 图片生成 → 默认参数**。不想看等待动画，可在「主题设置」中选择「简约」。

## 继续改图

在结果卡片上点 **复制路径**，把路径粘贴到下一条消息里。说明要改什么、哪些地方保持不变：

> 把这张图里猫身下的毯子改成浅蓝色。保留猫的姿势、毛色、光线和窗外的树影。

提供原图后，插件会把图片提交到配置的编辑接口，另存结果，不覆盖原件。可以一次提供多张参考图，也可以用**蒙版**指定重绘区域，或用**标注图**圈出要改的位置。详见[编辑示例与限制](docs/REFERENCE.md#图像编辑)。

## 常见问题

**图片存在哪里？** 本次指定的目录优先，其次是「文件保存」里的输出目录，默认使用会话工作区。相对路径从工作区算起。「打开文件夹」定位的是运行 DSH 的那台机器上的文件。

**历史对话里的图片打不开？** 会话记录的是原文件路径，不是图片备份。先确认原图仍在该路径、DSH 有读取权限。将原图放回后点预览区的「重试」，只会重新读取文件，不会再次生图。

**接口返回成功，却没看到文件？** 先查输出目录、错误详情和服务商任务记录，避免重复付费。旧版处理大图时若报 `Maximum call stack size exceeded`，请确认 DSH 实际加载的插件已升级至 `2.1.2` 或更高版本。

**网关提示不支持某个字段？** 到「高级设置 → 请求字段」关闭网关不接受的 `complexity`、`moderation` 或 `output_compression`。如果服务只返回图片网址，请改用支持 [Base64 图片响应](docs/REFERENCE.md#接口与返回值)的接口。

---

[工具参数](docs/REFERENCE.md#工具参数) · [设置项](docs/REFERENCE.md#设置项) · [开发与自检](docs/REFERENCE.md#开发与自检) · [报告问题](https://github.com/miller-owo/dsh-image-gen-plugin/issues)

使用 DeepSeek Harness 制作 · [MIT](LICENSE) © MELLER_OwO
