# HkAagent 1.0：Android 手机 + Ubuntu / Windows 电脑

本文件随 1.0 候选开发更新。正式发布前，以 `docs/usability-1.0-progress.md` 的验收状态为准；不把候选构建当作正式交付。旧 0.4.0 安装指南保留原发布文件名。

## 三种用途

| 模块 | 运行位置 | 首次需要配置 |
| --- | --- | --- |
| 开发机任务与历史 | 所选电脑上的原 Codex | 电脑自己的 Codex 登录、模型与工具接口 |
| 远程桌面 | 所选 Ubuntu / Windows 电脑 | 电脑服务注册、内嵌网络登录、手机配对 |
| 手机本地 Agent | Android 手机 | 独立 DeepSeek / GLM 官方 API 配置 |

Windows 只使用远程桌面时无需安装 Codex、配置模型 Key 或填写 Codex 上下文 ID。手机可添加多台电脑；每台电脑分别保存名称、地址、配对身份、桌面画质和最近选择。

## Ubuntu：首次安装

支持 x64 Ubuntu 的 Xorg 桌面。首次安装使用日常工作用户的图形终端，安装程序会注册独立系统网络和登录画面网关；后续开机无需先登录用户。Ubuntu 的 GDM 登录画面需要 Xorg，安装器保存原配置后设置 `WaylandEnable=false`，首次完成安装后重启生效。它不会开启自动登录。

安装依赖：

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl tar x11vnc xdotool wmctrl xclip python3-tk
```

下载正式发布页中的 Ubuntu 完整归档和 `SHA256SUMS`，核对哈希。解压位置保留内部升级兼容路径 `/opt/tars-agent/`，桌面显示名称为 HkAagent。下面的下载文件路径替换为实际文件；不要覆盖正在运行的旧安装，应使用应用内签名升级入口。

```bash
archive="$HOME/Downloads/HkAagent-ubuntu-x64.tar.gz"
installation=/opt/tars-agent/HkAagent
sudo mkdir -p "$installation"
sudo tar -xzf "$archive" -C "$installation"
sudo chown -R root:root "$installation"

sudo env ELECTRON_RUN_AS_NODE=1 "$installation/tars-agent-desktop" \
  "$installation/resources/tars-install/linux-services.mjs" install \
  "$installation" "$(id -u)" "$HOME" "$DISPLAY" \
  "${XAUTHORITY:-$HOME/.Xauthority}" "$HOME/.local/share/tars-agent/workstation"

"$installation/tars-agent-desktop"
```

系统服务是 `tars-agent-network.service`、`tars-agent-desktop-gateway.service`；普通用户服务是 `tars-agent-workstation.service`。HkAagent 图形应用在用户登录后自动启动，导入当前实际 `DISPLAY` 和 `XAUTHORITY`，无需重填配对与目录。

在电脑 HkAagent 的“私有组网”启动内嵌核心，登录自己的网络账号，授权本电脑，然后启用私有 HTTPS。记录显示的 `https://…ts.net/` 地址。在“桌面服务”查看配对密钥，可切换明文或复制。手机连接同一私有网络后，添加这台电脑并输入此密钥。

## Windows：首次安装，仅远程桌面

支持 x64 Windows。电脑包是完整目录，不能只复制 EXE。首次以日常工作用户登录，记录 `whoami` 和 `$env:USERPROFILE`。在管理员 PowerShell 将正式 ZIP 解压到新的受保护目录，并注册一次系统服务。

```powershell
$installation='C:\Program Files\HkAagent'
Expand-Archive -LiteralPath 'C:\Users\alice\Downloads\HkAagent-windows-x64.zip' `
  -DestinationPath $installation

& "$installation\resources\tars-install\windows-services.ps1" `
  -Action Install -InstallDirectory $installation `
  -InteractiveUser 'MYPC\alice' `
  -UserStateDirectory 'C:\Users\alice\AppData\Roaming\Tars Agent\workstation'
```

将 `MYPC\alice` 和用户目录替换为实际工作账号。已有版本继续使用原安装位置与用户状态目录，不另建身份。Windows 安装器校验受保护目录与捕获组件，注册：

| 名称 | 用途 | 启动时机 |
| --- | --- | --- |
| `TarsAgentNetwork` | 内嵌私有网络 | 系统开机 |
| `TarsAgentCapture` | 系统登录画面捕获与输入 | 系统开机 |
| `TarsAgentDesktopGateway` | 认证、桌面租约与恢复 | 系统开机 |
| `TarsAgentWorkstation` | 普通用户桌面与工作服务 | 工作用户登录 |
| `TarsAgentDesktop` | HkAagent 图形界面 | 工作用户登录 |

安装器启用服务发送安全注意序列所需的 Windows `SoftwareSASGeneration` 策略，并记录原值；卸载只在当前值仍匹配本应用设置时恢复原值。它不使用自动登录。

在普通工作用户 PowerShell 打开电脑应用：

```powershell
& 'C:\Program Files\HkAagent\tars-agent-desktop.exe'
```

按 Ubuntu 相同的“私有组网 → 网络登录 → 私有 HTTPS → 桌面服务配对密钥”流程连接手机。关闭图形界面不会关闭系统网络与登录桌面服务。

## Android：首次连接与多电脑切换

1. 安装正式签名 `HkAagent-1.0.0.apk`；已有版本直接升级，保留原应用身份与数据。
2. 打开私有网络设置，登录同一网络并允许 Android VPN；无需另装 Tailscale。
3. 在工作台选择“管理电脑”，添加电脑名称、私有 HTTPS 地址和电脑显示的配对密钥。
4. 工作台列出所有已保存电脑，点击任意电脑切换。添加第二台电脑不会覆盖第一台，退出或强制结束 App 后记录保留。
5. 选择这台电脑的“桌面”，直接点击电脑目标窗口或输入位置。打开“键盘”输入文字，点击“填入电脑当前焦点”；文字作用于当前窗口，包括编辑器、浏览器、终端。先选 Ctrl / Shift / Alt / Win，再点字母或功能键发送组合；常用快捷键包含 Win+L 锁屏；Ubuntu GNOME 中 Win 键对应 Super，默认 Super+L 锁屏，若你改过系统快捷键则发送你配置的组合。锁屏后在远程画面选择账号、点击密码框，使用“填入电脑当前焦点”输入密码并发送回车即可解锁。无需从 Codex 对话进入，历史页面“打开电脑桌面”同样打开整台电脑，不会替你激活 Codex。

私有网络 GitHub 登录与电脑配对是两件事；电脑配对使用该电脑显示的密钥，不使用 GitHub 密码。手机本地 DeepSeek / GLM Key 与电脑 Codex Key 分开保存。

## 远程桌面操作

点击画面直接操作电脑，双指缩放与平移用于手机查看。全屏仍保留一个可拖动的工具柄，点击展开工具；全屏工具闲置 5 秒后自动收起，触摸远程画面也会收起。浏览时不会常驻大块按钮。

| 工具 | 操作 |
| --- | --- |
| 键盘 | 发送文字到电脑当前焦点；选 Ctrl / Shift / Alt / Win 后点按键组成快捷键，发送后自动释放 |
| Fn / F1–F12 | 展开功能键，直接发送 F1–F12；Fn 本身由实体键盘硬件处理 |
| 安全界面 | Windows 使用 Ctrl+Alt+Del 打开系统登录/安全界面 |
| 清晰度 | 自动、清晰、均衡、省流；可切换原生视频与兼容画面，设置按电脑保存 |
| 分辨率 | 读取电脑实际可用模式；修改后需确认，否则自动恢复 |
| 适应屏幕 | 恢复完整桌面缩放，区别于修改电脑分辨率 |
| 滚动 | 切换滚动手势与直接操作 |

键盘页面可滚动；重新打开从页面顶部开始，未发送文字草稿保留。电脑未登录时使用系统兼容画面，可以完成系统登录；登录后重新连接以切换到普通用户原生视频与显示设置。驱动没有提供可切换显示模式时，会明确显示提示，不能把视频编码尺寸当作电脑分辨率。

## 开机与异常恢复

配置完成后，电脑上电开机，系统网络、认证网关和登录桌面服务自动启动；工作用户登录后，普通用户服务和电脑 UI 自动启动。配对身份、网络身份、目录与任务回执保存在独立持久目录。

手机连接失败时先区分“私有网络未连接”“电脑未在线”和“工作服务未就绪”。手机的服务恢复入口可以请求重启工作服务；系统网关提供独立恢复路径，捕获服务重启不会停止认证网关。系统服务有有界重启策略，网关定期检查捕获状态。电脑尚未登录时，开发机任务、用户文件和显示模式设置等待用户会话就绪；远程登录画面仍可用。

检查 Ubuntu 服务：

```bash
systemctl status tars-agent-network.service tars-agent-desktop-gateway.service
systemctl --user status tars-agent-workstation.service
```

检查 Windows 服务：

```powershell
Get-Service TarsAgentNetwork,TarsAgentCapture,TarsAgentDesktopGateway
Get-ScheduledTask -TaskName TarsAgentWorkstation,TarsAgentDesktop
```

## 升级与保留数据

使用同一发布渠道的签名升级清单，保留原安装路径及用户状态目录。Android applicationId、桌面 userData、内部服务名及网络命名空间继续沿用旧值，这是为了让升级后的 HkAagent 接续原电脑和手机身份。项目/显示名称变化不会重建旧聊天、电脑目录、模型 Key 或 skills。

正式发布的哈希、签名包和受测条件以同版本发布资产及验收文档为准。本指南中的验收不冒充 Xiaomi 实体机或所有 Windows 驱动组合的实测。
