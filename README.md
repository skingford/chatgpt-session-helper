# ChatGPT Session Helper

自用 Chrome Manifest V3 扩展，用于在浏览器（含指纹浏览器）中快速通过 Session JSON 登录 `chatgpt.com`，或从当前登录态导出包含 `sessionToken` 的完整 Session JSON。

## 功能

- **导入一键登录**：
  - 支持直接选择本地 `.json` 文件或粘贴文本（完整 ChatGPT / AutoPup Session JSON、Cookie-Editor 导出的 Cookie 数组、或原始 `sessionToken`）。
  - 自动处理超长 `sessionToken`（如 >3800 字节自动拆分为 `__Secure-next-auth.session-token.0` / `.1` 分片 Cookie，写入前自动清理旧分片）。
  - 可选同步写入 `oai-did`（读取 `statsigContext.deviceId`）。
  - 写入后自动激活并刷新已打开的 `chatgpt.com` 标签页（或新建标签页）。
- **导出当前 Session**：
  - 自动读取 `https://chatgpt.com/api/auth/session` 并合并浏览器中的 `__Secure-next-auth.session-token`（含分片）与 `oai-did`，一键复制或下载 `.json`。
- **登录态检测与一键清 Cookie**：
  - 顶部实时显示当前登录邮箱、套餐与 Cookie 分片状态，方便测试时快速切换账号。

## 安装方式（无需构建）

1. 打开 Chrome / 指纹浏览器的扩展管理页：`chrome://extensions/`
2. 打开右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择扩展目录：
   `/Users/kingford/workspace/github.com/chatgpt-session-helper/extension`
4. 在工具栏固定 **ChatGPT Session Helper**，点击图标即可使用。

## 运行单测

```bash
node --test tests/session.test.mjs
```
