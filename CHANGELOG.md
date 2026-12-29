# 更新记录

[返回首页](README.md) · [GitHub Releases](https://github.com/miller-owo/dsh-image-gen-plugin/releases)

## 2.1.3

- 放宽 DSH 与 `@deepseek-ai/dsh-tools` 版本范围，允许 `0.4.0-rc.1` 和 `0.4.x` 正式版，保留旧版支持；`0.5` 的预发布和正式版仍不在兼容范围内。
- 接受 DSH `0.4.0-rc.1` 随附的 Schemastery `3.21.x`，并用自检覆盖候选版、正式版和兼容上限的版本判定。
- 保留客户端关联服务的点号写法。DSH `0.4.0-rc.1` 会转成新键名，旧版仍可读取设置和打开图片所在文件夹。

## 2.1.2

- 修复接口已返回大图、插件却在校验 Base64 时偶发 `Maximum call stack size exceeded` 而无法保存图片的问题。单张图片仍限 50 MiB，重试规则不变。
- 读取配置时只处理插件声明的字段，避免额外数据中的循环引用导致栈溢出。设置变更仍可动态生效。
- 修复工具参数尚未接收完整时，超长文本可能导致生成卡片报错的问题。完整参数的解析方式不变。
- 新增大图保存、循环引用和超长流式参数的离线回归测试，补充对话生图示例和社区插件市场预览图。

## 2.1.1

- **放宽 DSH 兼容上限**：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 从 `>=0.2.1-rc.2 <=0.3.0` 改为 `>=0.2.1-rc.2 <0.4.0`。0.3 这一行的后续预发布与正式版都能直接安装，`0.4.0` 起拒绝。
- 对照最新 DSH 源码（0.3.0-rc.4 及其后的 master）复核：`defineTool`、`ctx.tools.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`remote.desktopFiles`、`exec.agent.session.header.cwd` 与 `api/file` 仍保持兼容，没有需要修改插件代码的变化。
- 实测：把 `DSH_PACKAGE_ROOT` 指向 0.3.0-rc.4 的安装后，Host、Client、Live、Pressure 四套自检全部通过，与 0.3.0-rc.2 的结果一致。

## 2.1.0

- 「主题设置」作为图片生成设置的首个标签，包含现代、简约和经典，切换立即生效。「生成动效」提供毛玻璃配色，新增默认配色「彩虹」和紫色「幻觉」。
- 提高设置和生成卡片错误文字的对比度，修正圆形控件在 DSH 中的轮廓，并集中管理生成动效的装饰色。

## 2.0.1

- 生成和编辑接口正确保留基地址的查询参数。空白密钥或模型不再发起请求，设置页可直接定位缺失项。单次指定 SVG 不再受默认多张设置影响。
- 在请求前检查输出目录和源图基本结构，已取消的编辑不再因找不到源图而误报失败。
- 相对 `outputDir` 改为从会话工作区解析，Windows 根相对路径补全盘符。`{prompt}` 保留中文，修复设备名、控制字符和过长文件名导致的保存或预览失败。
- 多图复制按最后一次点击显示反馈。旧的复制或打开文件夹操作返回时，不再覆盖最新提示或手动复制框。

## 2.0.0（破坏性变更）

- 收到 HTTP 状态后若响应体读取中断，不再自动重发生图请求。批量保存中取消时保留已写完的图片并报告路径，不再开始下一张。结果 `format` 按实际文件类型返回，不同类型混合时为 `mixed`。
- 同源标签页同步毛玻璃配色；远程配置读取失败时仍可选色。复制路径成功提示只保留最近一项，2 秒后消失。
- 修正编辑输入相对路径、蒙版校验、显式尺寸优先级、空批次与部分写入错误、取消和超时。卡片区分失败原因，设置页拦截不兼容的默认值。
- 重建预览：普通会话、子会话和历史回放都按本次结果中的原路径显示；支持侧栏打开、打开文件夹、复制路径和失败恢复。
- 工具返回值及 schema 移除 `images[].url`，保留 `index`、`path`、`bytes`、`mime` 与可选 `revisedPrompt`。展示元数据使用 `previewVersion: 2`，不保存预览网址。
- 移除 `/dsh-image-generation/file`、`/dsh-image-generation/records`、文件名索引、目录扫描和「清除图片记录」。外部调用方须改读 `path`。回退写端时请保留支持路径回放的客户端；1.2.4 客户端无法显示新版结果。

## 1.2.4

- **支持 DSH 0.3.0**（最新 `0.3.0-rc.2`）：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 的上限从 `<=0.2.3` 提到 `<=0.3.0`，`0.3.0` 这一行的预发布与正式版都能装，`0.3.1` 起仍然拒绝；`@deepseek-ai/schemastery` 的 3.20 线已覆盖 0.3.0 随包的 `3.20.0`。
- 对照 0.3.0-rc.2 源码复核：`defineTool`、`ctx.tools.register`、`webServer.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`exec.agent.session.header.cwd` 与 React 19 客户端都还在，不需要改代码。
- 实测：在安装好的 0.3.0-rc.2 上 `--dump-config` 正常组合出插件行、Web 客户端正常启动、设置页「图片生成」正常渲染；四套自检对着 0.3.0-rc.2 与 0.2.2-rc.5 全绿。

## 1.2.3

- **支持 DSH 0.2.3**（最新 `0.2.3-alpha.4`）：`engines.dsh` 与 `@deepseek-ai/dsh-tools` peer 的上限从 `<=0.2.2` 提到 `<=0.2.3`，`0.2.3` 这一行的预发布与正式版都能装，`0.2.4-alpha.1` 起仍然拒绝。
- `@deepseek-ai/schemastery` peer 补上 0.2.3 随包的 3.20 线：`~3.18.5 || ~3.19.0 || >=3.20.0-alpha.1 <3.21.0`。
- 对照 0.2.3 源码复核接口：`defineTool`、`ctx.tools.register`、`webServer.register`、`settings.section`、`tool.call.toolview`、locale、`ctx.remote.settings`、`exec.agent.session.header.cwd` 都还在；客户端换成 React 19，本插件手写 `createElement`、只用 State / Effect / Ref 这些保留 API，不需要改代码。
- 实测：在安装好的 DSH 0.2.3-alpha.4 上 `--dump-config` 正常组合出插件行、Web 客户端正常启动、设置页「图片生成」正常渲染；四套自检分别对着 0.2.3-alpha.4 与 0.2.2-rc.5 全绿。

## 1.2.2

- **修复 DSH 兼容性判定**：兼容范围改成 `>=0.2.1-rc.2 <=0.2.2` 区间，不再逐个枚举精确版本，所以 `0.2.2-rc.5`（以及 `0.2.2` 这一行后续的预发布与正式版）能直接装上，`0.2.3` 起仍然拒绝。
- 兼容声明同时写进 `engines.dsh`（Host 只认这个字段）和 `@deepseek-ai/dsh-tools` 的 peer 区间（peer 名还负责把裸包名路由到宿主那一份），两边保持一致。
- 复核了 0.2.2-rc.5 上实际用到的接口：`defineTool`、`webServer.register`、`settings.section`、`tool.call.toolview`、`exec.agent.session.header.cwd`、locale 与 settings remote 都还在；插件早先依赖的 `toolCallArgumentsPartial` 流式 hook 在 0.2.2-rc.5 的包里已经找不到，卡片按既有兜底改读 `block.argsRaw`，生成中的提示词照常显示。四套自检直接对着本机 0.2.2-rc.5 全绿。
- `checks/host.mjs` 增加 `engines.dsh` 与当前 DSH 运行时版本的一致性断言；此前只校验 peer。

## 1.2.1

- 支持 DSH 0.2.1-rc.5 与 0.2.2-rc.1；peer 依赖按精确版本逐个列举，`0.2.2-rc.5` 因此被 Host 判定为不兼容并跳过。

## 1.2.0

- **支持 GPT Image 2.6**：模型快捷选项加入 `gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`，默认模型跟着升级到 2.6-flare。
- 新增 `complexity`（`auto` / `low` / `medium` / `high`）与「发送 complexity」开关；设置页可配默认值，调用可覆盖。
- 新增 `format` 调用参数与设置项，支持 `gif`（`frames` / `frameDurationMs`）和 `svg` 输出；落盘扩展名、Content-Type、图片路由按实际格式处理，SVG 附带 CSP 与 nosniff。
- 新增 `markup` 标注图编辑：透明 PNG、同尺寸、带 alpha、≤16,777,216 像素，本地先校验再出网；与 `mask` 互斥。
- 新增 `safetyIdentifier`（`safety_identifier`），优先于已弃用的 `user`。
- 透明背景规则收紧为 png / webp；`svg` 单图、生成端点限定；`gif` 不支持 `mask`。
- 输出结果新增 `format`，gif 调用额外带回 `frames` / `frameDurationMs`，带复杂度的调用带回 `complexity`。
- 对齐 DSH 0.2.2-rc.1：peer 依赖更新为 `@deepseek-ai/dsh-tools@0.2.2-rc.1` 与 `@deepseek-ai/schemastery@~3.19.0`。
- 四套自检同步扩充，新增 gif / svg / markup / complexity / 安全标识的契约与压力断言。

## 1.1.0

- 支持 DSH 0.2.1-rc.2。
- 设置保存缺陷修复。
