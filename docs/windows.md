# Windows 使用指南

1.0 提供窗口式安装器，已完成自有 Windows 验收机的实际安装、取消、卸载/重装与无人登录重启验证，详见 [验收记录](acceptance-1.0.0.md)。

Windows 用户的完整安装、配对、远程操作、开机运行和卸载步骤见 [HkAagent 1.0 安装使用](HkAagent-1.0-安装使用.md#windows首次安装仅远程桌面)。1.0 使用可双击的 Setup.exe 和开始菜单快捷方式，不要求 PowerShell、额外安装 Tailscale、Node、Python 或 Codex。首次只在 Windows 桌面运行安装向导，并接受一次管理员授权；网络授权在应用按钮打开的浏览器中完成。

仅远程 Windows 桌面无需模型 Key 或 Codex 上下文；手机保存每台电脑各自的 HTTPS 地址和配对密钥。系统开机服务支持未登录时连接登录画面，用户登录任务恢复完整桌面。切勿照旧原型文档配置 Session 0 用户工作进程或额外 VNC/Tailscale 服务。

旧发布安装流程和原始文件名见 [0.4.0 验收记录](acceptance-0.4.0.md)；旧 ZIP 不是新版图形安装程序。开发者源码和服务维护命令见 [部署文档](deployment.md)，普通用户不需要执行。
