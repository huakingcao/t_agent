# Windows 部署

推荐 Windows 11、Node.js 24、Python 3.12、PowerShell 5.1/7、Git、Chrome、Tailscale、Codex 桌面应用和 CLI。Codex 桌面需提供与本机已验证版本相容的 App Tools 插件/本地命名管道；仅安装 Codex CLI 不会提供同一桌面会话接口。

可通过官方安装器或 winget 安装依赖：

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Python.Python.3.12 -e
winget install --id Google.Chrome -e
winget install --id Tailscale.Tailscale -e
npm.cmd install -g @openai/codex
# Codex 桌面应用另从 OpenAI 官方分发安装并登录
```

重新打开终端，检查 `node --version`、`python --version`。办公文档预览另装 LibreOffice。用普通登录用户运行服务，禁止作为 SYSTEM 或 Windows Session 0 服务运行：这些会话没有用户交互桌面。

```powershell
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
# 在新电脑的桌面 Codex 添加 C:\work 项目，创建配置用聊天并复制其 ID
.\scripts\deploy-windows.ps1 -Context 'YOUR_DESKTOP_THREAD_ID' -Workspace 'C:\work'
.\scripts\start.ps1
```

若脚本执行被组织策略限制，按组织允许的方式运行 PowerShell；无需关闭系统保护或设置全局 Bypass。安装了 CLI 的部署脚本尝试定位 npm 内的原生 codex.exe；没找到时用 `-Codex 'C:\path\to\codex.exe'` 指定实际二进制，不能填写 `.cmd` 包装器。

命名管道自动发现失败时，用 `-Pipe '\\.\pipe\ACTUAL_CODEX_APP_TOOLS_PIPE'` 指定桌面插件提供的真实管道（对应插件 `CODEX_APP_TOOLS_PIPE_PATH`）；不得伪造、使用示例管道或另起 CLI 后端来冒充桌面会话。先运行 `npm run doctor` 核对 `codexApp.connected`，再验证打开/发送消息。工具协议不兼容会明确报错。

需要登录时启动：`.\scripts\install-windows-task.ps1 -Start`。它注册 `TarsAgentLocal` 当前用户交互计划任务，不保存管理员密码。停止：`Stop-ScheduledTask -TaskName TarsAgentLocal`；移除任务：`Unregister-ScheduledTask -TaskName TarsAgentLocal -Confirm:$false`。

登录 Tailscale、启用网络 HTTPS 后运行 `.\scripts\connect-private.ps1`，将输出的本机 HTTPS 地址填入 Android App 的连接设置，并使用新电脑的配对密钥。

Win32 支持虚拟屏幕截图、窗口枚举、鼠标、拖动、Unicode 文本、快捷键和滚动；坐标相对整个虚拟桌面，DPI 与负坐标显示器做转换，布局变化时拒绝旧截图输入。中文用 SendInput，不改剪贴板。普通权限无法控制管理员窗口、UAC 或锁屏；电脑必须登录并保持桌面可用。

GitHub Windows Runner 可验证脚本解析、Win32 截图、命名管道和路径限制。真实 Windows Codex 双端交互、中文 IME、不同缩放和手机网络仍需目标机器验收。不能仅凭 CI 截图声称真实 Windows 全链路已验证。


## 原始桌面远程画面

0.1.3 的原始桌面输入界面使用 noVNC/RFB，因此 Windows 另需兼容的本机 VNC 服务（例如 UltraVNC）。使用它的设置将服务限制为 loopback、端口 5903，并配置随机强密码；用 `Get-NetTCPConnection -LocalPort 5903` 核实只监听 127.0.0.1/::1。不要开放公网或 tailnet 的 VNC 端口。设置运行工作台进程的环境变量 `TARS_VNC_PASSWORD`（或私有 config.json 的 vncPassword），重启工作台；vncPort 可调整本机端口。密码不得提交仓库。

Windows CI 验证了认证代理、租约竞态及 Win32 适配，尚未验证真实 UltraVNC + Windows Codex + Android 的完整链路。普通 Win32 截图工具仍保留给 Agent；手机会话主界面使用 RFB。VNC 缺失时明确报错，不静默换为另一套 Agent 后端。


## 独立恢复任务

新版 install-windows-task.ps1 同时注册 TarsAgentLocal 和 TarsAgentRecovery，均以当前普通用户在交互登录时启动。恢复任务通过固定脚本 restart-work-service.ps1 停止/启动当前用户的 TarsAgentLocal，不运行任意命令。connect-private.ps1 将 `/control` 代理到 loopback3090。Windows 的桌面能力必须等用户图形登录后才可用，不能把登录触发器描述为 Windows 无人登录前即可操控桌面。任务操作和真实重启恢复尚需 Windows 实机验证，Linux 的故障测试不能代替它。
