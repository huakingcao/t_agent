# 在新电脑快速部署

手机只负责远程入口；新电脑运行工作台服务、Codex 桌面应用和全部工具。模型服务使用新电脑的 Codex 配置。部署代码不会拷贝旧电脑的身份、模型 Key 或聊天数据。

## Linux

准备 Node.js 24、Python 3、Git、Google Chrome、Tailscale、Codex 桌面应用及 Codex CLI。Ubuntu/Debian 的 X11 桌面另需 `xdotool wmctrl xclip python3-pil python3-tk`；办公文档转 PDF 另需 LibreOffice。Wayland 暂不支持现有 X11 控制，使用 Xorg 会话。

```bash
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
# 此 ID 是新电脑 Codex 中专门用于配置远程工作台的聊天 ID
scripts/deploy-linux.sh --context YOUR_DESKTOP_THREAD_ID --root /absolute/workspace
scripts/start.sh
```

将工作目录先加入 Codex 桌面项目，保持桌面应用打开并完成模型登录。CLI 位置与 Node 不在同一目录时增加 `--codex /absolute/path/to/codex`。使用第三方模型时，合并 `config/codex.example.toml`，私下设置 `TARS_API_KEY`；不要覆盖已有 `~/.codex/config.toml`。

新电脑与手机加入相同 Tailscale 网络，启用该网络 HTTPS 后执行 `scripts/connect-private.sh`。脚本只启用 tailnet Serve，不使用 Funnel。手机在原 App 的连接设置中填写新电脑的 `https://NAME.TAILNET.ts.net/` 地址，输入新电脑 `.state/access-token` 的配对密钥。**同一 APK 不需要重编译**。

常驻运行：`node scripts/install-service.mjs` 安装 systemd 单元，再执行 `sudo systemctl enable --now happy-local-core`。服务以当前用户运行；图形桌面须登录，Codex 桌面应用须保持打开。部署脚本不自动安装/配置外部账号，不自动覆盖已有服务。

## Windows

见 [Windows 部署](windows.md)。有 PowerShell 安装和启动脚本、当前用户登录时启动的计划任务、Win32 桌面控制适配。代码与 CI 检查不等于任何 Windows 版本已通过真实 Codex 双端验收。

## 配置与迁移边界

`config.example.json` 是工作台字段模板。`node scripts/setup.mjs` 根据当前电脑生成实际 `config.json`，默认只允许 checkout 目录；`--root` 指定任务与预览目录。必须重新填写新电脑的上下文聊天 ID，不能沿用旧电脑 ID。Unix socket 自动发现；Windows 可自动发现 Codex App Tools 命名管道，必要时用 `--pipe` 指定本机插件实际提供的管道。

`CODEX_HOME` 可指定本机 Codex 配置根目录，工作台会读取相同配置和技能。GitHub 只包含无密钥模板；新机器需重新认证模型、Git/SSH、飞书和 Jenkins。原电脑的全局 AGENTS.md 与个人 skills 可私下复制到新电脑 `.codex`；先检查脚本路径和登录方式。飞书文档仍要求个人身份创建，不能改用机器人代替。不要把这些私人资料自动提交到公共仓库。

私人技能迁移：旧电脑运行 `node scripts/portable-profile.mjs export`，私下传输 `.state/portable-profile`；新电脑运行 `node scripts/portable-profile.mjs import /private/path/portable-profile`。脚本不导出认证、SSH、聊天数据库或签名私钥，不覆盖已有技能和 AGENTS.md。模型配置只导出允许字段模板，需手工合并。技能文件和 AGENTS.md 本身可能包含私人信息，导出目录必须保持私有。

旧工作保持在旧电脑。切换工作台地址后看到的是新电脑自己的聊天与项目；复制这份应用源码不会自动迁移 Codex 历史。迁移历史需单独完整备份并验证桌面数据格式，不覆盖正在运行的 `.codex`。手机端切回旧地址可继续旧电脑工作。

忽略文件：`config.json`、`.state`（配对/会话/签名）、`.env`、`runtime`、构建产物、日志和本机验收截图。`.state/android-signing` 需私下备份才能在另一电脑签出可覆盖当前 APK 的更新包。GitHub Release 提供已签名 APK；第一次自行生成签名会产生不同身份，不能直接覆盖原签名应用。

## 构建 APK

安装 JDK 17、Android SDK platform 37、build-tools 36.1.0。设置 `JAVA_HOME`、`ANDROID_HOME` 后执行 `node scripts/build-android.mjs`。Windows/Linux 均直接使用 Java Gradle Wrapper 和 apksigner JAR；首次允许下载 Gradle/依赖，离线缓存齐全时设置 `TARS_ANDROID_OFFLINE=1`。输出 `dist/Tars-Agent-0.1.2.apk`，安装包不内置模型密钥、配对密钥或 GitHub 凭据。

## 验证

`npm test` 检查路径限制、认证、历史、模型、桌面输入、IPC 和重复消息。GitHub CI 使用 Linux 和 Windows Runner，Windows 额外解析 PowerShell 并验证截图/窗口枚举。真实桌面 App Tools、模型、浏览器登录、手机 Tailscale 与后台桌面必须逐机验证。

`npm run doctor` 查看状态。打开会话使用原桌面实例，不关闭原对话；执行中追加消息由桌面处理。复杂审批可操作远程桌面。锁屏/UAC 安全桌面不能通过普通 Win32 输入控制。
