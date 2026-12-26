# 原生三模块客户端使用与部署

全新电脑的完整步骤见 [Windows / Ubuntu / Android 安装 README](../INSTALLATION_README.md)。Windows 仅远程桌面无需 Codex，也无需填写 Codex 上下文。

本文对应原生 Android 和内嵌网络电脑端；发布状态以同版本验收报告为准。旧版 PWA 部署说明不能替代本流程。

## 执行位置

| 手机入口 | 任务执行位置 | 模型与文件来源 |
| --- | --- | --- |
| 开发机 | 选中的电脑、原 Codex | 该电脑原模型配置、聊天、skills 与授权工作目录 |
| 桌面 | 选中的电脑 | 手机显示原生视频并发送鼠标、键盘输入 |
| 手机 | Android App 内 | 手机独立 DeepSeek / GLM Key 与 App 私有工作目录 |

开发机与桌面模块需要电脑在线。手机模块不依赖电脑配对或 VPN。手机权限中的“完全访问”仅指 Android App 自身能访问的工作空间。

## Ubuntu 电脑端

使用 Xorg 图形会话。视频与输入依赖 X11；系统服务在开机时启动网络，工作服务需要正确的用户图形会话。未登录或没有图形会话时不应把桌面显示为可控。

电脑包包含产品独立网络核心、Python、浏览器和工作服务。无需另装 Tailscale；首次仍需登录并授权私有网络设备。电脑与 Android 应加入同一获授权的私有网络，账号登录、网络设备授权和工作台配对是独立步骤。

安装由受保护的 `desktop/install/linux-services.mjs` 完成，电脑 UI 根据注册文件附着到现有服务。安装目录与服务归属必须合法；更新通过签名清单验证，失败恢复保留身份和工作机配置。正式版本以对应安装说明和清单中的路径、版本为准，不使用验收 VM 的路径。

电脑任务适配器连接本机 Codex App Tools。已有聊天留在原 Codex；历史读取不需要先关闭电脑聊天。外部飞书、GitHub、Jenkins 等能力仍取决于该电脑的 skills、工具与登录身份。迁移源码和公共配置不会自动迁移这些私有认证状态。

## Android 配对与多电脑

1. 在“连接与设置”启动应用内私有网络，完成账号登录、设备授权与 Android VPN 授权。
2. 添加电脑的可信 HTTPS 地址，在电脑端获取工作台配对密钥并完成配对。
3. 为每台电脑保存独立名称、地址和身份；切换电脑后，任务、桌面租约及草稿按目标隔离。

网络断开时先检查应用内 VPN、电脑服务和地址。新接入设备的 DNS 更新可能短暂滞后；连接有有界恢复。已提交但结果未知的任务应查询原回执，避免重复创建。

## 远程桌面

点击画面直接操作电脑；双指缩放和平移，工具栏提供适应屏幕、滚动模式与键盘。全屏只保留一个可拖动入口；按需展开工具，点击画面或超时后收起。返回键先关闭弹层，再退出全屏。

键盘文字输入发送到电脑当前焦点。发送前确认目标应用的原始输入框已获得焦点。任务输入、附件、模型与权限可通过电脑原始输入框操作。

画质支持自动、清晰、均衡、省流。原生视频不可用时可以切换兼容画面，同一电脑控制租约保持。显示分辨率取自电脑驱动实际提供的模式；改变后需在倒计时内确认，否则自动恢复。驱动没有多个模式时，不生成虚假的分辨率选项。

## 手机本地模型

在“手机模型与 Key”分别配置账号和模型。DeepSeek 使用 `https://api.deepseek.com`，GLM 使用 `https://open.bigmodel.cn/api/paas/v4`；不复制开发机 provider 地址或认证头。

2026-12-25 的真实官方验收覆盖 DeepSeek `deepseek-flash` 与 GLM `glm-5.4`：Android 直接流式回复及 agent 调用本地写文件、读文件通过。模型目录和账号权限会变化，使用账号实际可用的模型。

Key 由 Android Keystore 加密保护，不发给工作机。移除配置后不会继续使用该 Key。任务可读写、搜索 App 工作文件及执行 App 权限下的 Android shell，审批、停止与错误状态有独立处理。App 被系统强制停止后保留记录并标记中断，不自动重放任务。

## 发布与验收边界

签名 APK、源码提交、电脑包、CI 和校验值必须一致。模拟器截图与网络塑形不等于所有实体手机、网络或 Windows 环境通过。Ubuntu 为本轮优先场景；Windows 尚未实测的范围必须在最终报告中单独列明。交付锁存在时，私有候选 APK 不是正式发布版本。

## 电脑包首次安装命令

Ubuntu 下载同版本 `tars-agent-ubuntu-x64.tar.gz`，核对 SHA256 后解压到 `/opt/tars-agent/current`。安装目录及其父目录须由 root 所有且禁止普通用户写入。先在已登录的 Xorg 终端记录 `id -u`、`$HOME`、`$DISPLAY`、`${XAUTHORITY:-$HOME/.Xauthority}`，再以当前用户归属安装服务：

```bash
sudo env ELECTRON_RUN_AS_NODE=1 /opt/tars-agent/current/tars-agent-desktop \
  /opt/tars-agent/current/resources/tars-install/linux-services.mjs install \
  /opt/tars-agent/current "$(id -u)" "$HOME" "$DISPLAY" \
  "${XAUTHORITY:-$HOME/.Xauthority}" "$HOME/.local/share/tars-agent/workstation"
/opt/tars-agent/current/tars-agent-desktop
```

`x11vnc xdotool wmctrl xclip python3-tk` 是 Ubuntu X11 控制所需的系统依赖；网络核心、Python媒体运行时与浏览器已随电脑包提供。仅启用开发机任务时，在界面“服务与恢复”填写本机 Codex 上下文聊天 ID 和允许的工作目录，保留原 `.codex`；界面没有 CLI 路径输入框，媒体运行时默认使用随包版本；“私有组网”登录并启用手机 HTTPS 入口。首次账号与系统设备授权不能自动代替用户确认。

Windows 将同版本ZIP解压到受保护的 `C:\Program Files\TarsAgent`，在管理员PowerShell运行（普通工作用户身份需按实际填写）：

```powershell
& 'C:\Program Files\TarsAgent\resources\tars-install\windows-services.ps1' `
  -Action Install -InstallDirectory 'C:\Program Files\TarsAgent' `
  -InteractiveUser '电脑名\工作用户名' `
  -UserStateDirectory 'C:\Users\工作用户名\AppData\Roaming\TarsAgent\workstation'
& 'C:\Program Files\TarsAgent\tars-agent-desktop.exe'
```

从应用“应用更新”选择同平台签名清单，可下载校验并由系统完成更新。不要手工覆盖运行中的安装目录。两平台服务注册都绑定原用户，不能把管理员的认证配置覆盖给工作用户。
