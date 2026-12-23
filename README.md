# Tars Agent

Android/PWA 远程使用开发机上的 Codex。手机与电脑共享同一聊天，任务与工具在电脑执行；支持任务创建、实时消息、文件预览和桌面操作。保留 AWR 浅灰蓝风格及弹入弹出动效。Android 包内预置工作台与桌面组件，减少弱网启动请求；配对有效期 30 天。

[部署与配置](docs/deployment.md) · [Windows 指南](docs/windows.md) · [架构](docs/architecture.md) · [0.1.6 验收](docs/acceptance-0.1.6.md) · [下载 APK](https://github.com/huakingcao/t_agent/releases/latest)

## 快速部署

新电脑需安装并登录 Codex 桌面应用，安装 Node.js 24、Python 3、Chrome、Tailscale 和 Codex CLI。桌面应用须提供兼容的 App Tools 本地接口，CLI 单独运行不能共享桌面聊天。

```bash
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
npm ci
# 在新电脑 Codex 中创建配置用聊天，复制它的 ID；工作目录先加入桌面项目
node scripts/setup.mjs --context YOUR_DESKTOP_THREAD_ID --root /absolute/workspace
npm start
```

Linux 可用 `scripts/deploy-linux.sh` 与 `scripts/start.sh`，Windows 可用 `scripts/deploy-windows.ps1` 与 `scripts/start.ps1`。安装登录启动服务详见指南。新电脑加入手机所在 Tailscale 网络并启用 HTTPS Serve 后，在**同一 Android App 的连接设置中换成新电脑地址**，用新电脑 `.state/access-token` 配对；不用重编 APK。

## 包含的配置

- `config.example.json`：无密钥的工作台模板；setup 根据当前系统生成实际 `config.json`。
- `config/codex.example.toml`：模型服务与完全访问权限模板；密钥从环境变量读取，需与原 Codex 配置手工合并。
- Linux systemd / Windows 当前用户交互计划任务、Tailscale Serve 与 Android 构建脚本。
- 私人技能迁移：`node scripts/portable-profile.mjs export` 和 `import /private/path`，只通过私人通道传输，导出目录不提交 Git。
- GitHub Actions Linux/Windows 验证，包括 Windows PowerShell、命名管道与 Win32 截图。

原账号、认证、工作台 Cookie、配对密钥、APK 签名私钥和聊天数据库均不随源码上传。新电脑需重新登录模型、飞书、Git/SSH 与 Jenkins。复制代码不会自动迁移旧聊天历史；旧电脑的工作仍保留，可在 App 中切回旧地址。

## 能力与验证边界

Linux 桌面控制当前支持 X11；Windows 使用 PowerShell/.NET/Win32，需当前用户登录。支持虚拟屏幕、窗口切换、鼠标、拖动、Unicode 输入、按键和滚动；锁屏/UAC 与更高权限窗口无法由普通输入接口控制。

模型列表读取新电脑的 Codex 配置；列表可见不等于提供商授权可用。技能知识可迁移，工具登录需重新核验。会话页通过 noVNC 操作桌面真实输入区、附件、模型、权限和发送/停止按钮；历史页只读。Linux 需 x11vnc，Windows 需另配仅监听本机的兼容 VNC 服务。App Tools 为安装版本的本地接口，桌面升级后需复验。

本机已验证 Linux + Android 同一聊天收发、执行中追加消息、桌面控制和原生 PDF。Windows Runner 检查不等于真实 Windows Codex + 手机全链路验收，部署时需按指南逐机核验。

```bash
npm test
npm run doctor
node scripts/build-android.mjs
```

构建 APK 需要 JDK 17、Android SDK 37、build-tools 36.1.0；支持 Windows/Linux，签名资料保存在忽略目录 `.state/android-signing`。保留原签名才能给现有 App 覆盖升级。Happy 旧兼容补丁保留，运行时不包含，Windows 默认桌面模式不依赖 Happy。
