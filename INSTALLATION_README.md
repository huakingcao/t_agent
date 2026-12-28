# HkAagent：Android + Ubuntu / Windows 安装与使用

1.0 正在最终验收，尚未正式发布。当前正式发布为 [0.4.0](https://github.com/huakingcao/t_agent/releases/tag/v0.4.0)；旧 ZIP 和旧 APK 不具备新版安装流程。

新版本的唯一统一用户指南：[HkAagent 1.0 安装使用](docs/HkAagent-1.0-安装使用.md)。包含 Android 多电脑保存与切换、Ubuntu 首次安装、Windows 窗口式安装、内嵌组网、配对、全桌面键盘输入、画质/分辨率、未登录远程连接、开机自动运行、恢复及升级。

- **Windows**：双击 `HkAagent-1.0.0-windows-x64-Setup.exe`，接受一次管理员权限，向导自动注册服务并创建快捷方式。通过应用内按钮完成网络授权和配对；仅桌面不需要 Codex。普通用户不执行 PowerShell、不解压程序目录。
- **Ubuntu**：按指南在 Xorg 工作用户会话安装完整包和系统服务，首次配置后上电启动即可远程连接登录画面，登录后恢复工作用户桌面与任务服务。
- **Android**：直接安装或升级同渠道签名 APK，应用内启用私有网络，分别添加电脑地址和配对密钥。设备列表、最近选择与配对按设备保存；手机本地 Agent 的 DeepSeek/GLM 配置独立于电脑模型配置。

新电脑必须完成一次自己的网络登录和配对，不复制另一台电脑的私有凭据。关闭电脑窗口不会关闭开机系统服务。卸载保留配对和任务数据；恢复同安装路径时接续原身份。

旧版本安装说明保留在 [0.4.0 安装归档](docs/installation-0.4.0.md)，仅用于该旧发布。源码维护命令见 [部署文档](docs/deployment.md)，不作为 Windows 用户安装步骤。
