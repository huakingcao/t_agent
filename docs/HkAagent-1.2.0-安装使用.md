# HkAagent 1.2.0：Android 手机 + Ubuntu / Windows 电脑

本指南对应 [1.2.0 发布资产](https://github.com/huakingcao/t_agent/releases/tag/v1.2.0)，受测范围见 [1.2.0 验收记录](acceptance-1.2.0.md)。旧 0.4.0 安装指南保留原发布文件名。

已有 1.0 Ubuntu 安装请先阅读本文末尾“Ubuntu 从 1.0 升级到 1.2.0”，使用新包内的更新助手；首次安装才执行下面的首次安装流程。Android 和每台电脑均需升级，旧电脑服务不能只靠升级手机获得整机重启能力。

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

下载正式发布页中的 Ubuntu 完整归档和 `SHA256SUMS.txt`，核对哈希。解压位置保留内部升级兼容路径 `/opt/tars-agent/`，桌面显示名称为 HkAagent。下面的下载文件路径替换为实际文件；不要覆盖正在运行的旧安装，应使用应用内签名升级入口。

```bash
archive="$HOME/Downloads/HkAagent-1.2.0-ubuntu-x64.tar.gz"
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

系统服务是 `tars-agent-network.service`、`tars-agent-desktop-gateway.service`、`tars-agent-power.service`；普通用户服务是 `tars-agent-workstation.service`。HkAagent 图形应用在用户登录后自动启动，导入当前实际 `DISPLAY` 和 `XAUTHORITY`，无需重填配对与目录。

在电脑 HkAagent 的“私有组网”启动内嵌核心，登录自己的网络账号，授权本电脑，然后启用私有 HTTPS。记录显示的 `https://…ts.net/` 地址。在“桌面服务”点击“显示电脑配对密钥”，再点击“显示/隐藏配对密钥”查看完整文字，或直接点击“复制电脑配对密钥”。手机连接同一私有网络后，添加这台电脑并输入此密钥。

## Windows：首次安装，仅远程桌面

支持 x64 Windows。1.2.0 的正式用户入口是 **`HkAagent-1.2.0-windows-x64-Setup.exe` 安装向导**，无需解压 ZIP、安装 Node/Python、打开 PowerShell或手写账号/路径。旧 0.4.0 ZIP 不具备此图形安装流程。

1. 用日常工作账号登录 Windows，下载同版本 `Setup.exe`，双击打开。
2. Windows 询问是否允许修改设备时，确认管理员授权；这是注册开机服务所需的一次授权，不收集或保存管理员密码。
3. 按向导选择“安装”。安装器自动识别当前桌面账号，将完整程序安装到受保护的 Program Files，注册系统服务和该账号的登录任务，创建桌面与开始菜单快捷方式。
4. 安装完成打开 **HkAagent**。在“私有组网”启动内嵌核心，点击网络登录并在浏览器授权本电脑，启用私有 HTTPS。
5. 在“桌面服务”先点击“显示电脑配对密钥”，再点击“显示/隐藏配对密钥”或“复制电脑配对密钥”；在 Android 添加这台电脑的名称、HTTPS 地址和配对密钥。
6. 重启电脑验证：无需先在电脑登录，手机可以连接登录画面；登录后可操作完整桌面。Windows 仅远程桌面无需安装 Codex 或配置模型 Key。

首次网络授权需要网络服务本身的账号登录，不等于安装器管理员授权。若 Windows 报未识别的应用，核对 GitHub 发布来源和 SHA256；未签名安装器不应被描述为已取得 Windows 发布者信任。公司管理策略阻止运行时需要管理员处理。

安装时若没有唯一可识别的桌面账号，向导会报失败；使用日常工作账号的 Windows 桌面重新运行，不使用无人登录的远程命令首次安装。失败详情在向导的安装详情区域，不显示配对或模型密钥。

升级保持原安装路径与服务所属账号，保留原用户状态目录，不另建身份。Windows 安装器校验受保护目录与捕获组件，注册：

| 名称 | 用途 | 启动时机 |
| --- | --- | --- |
| `TarsAgentNetwork` | 内嵌私有网络 | 系统开机 |
| `TarsAgentCapture` | 系统登录画面捕获与输入 | 系统开机 |
| `TarsAgentDesktopGateway` | 认证、桌面租约与恢复 | 系统开机 |
| `TarsAgentPower` | 独立整机重启 | 系统开机 |
| `TarsAgentWorkstation` | 普通用户桌面与工作服务 | 工作用户登录 |
| `TarsAgentDesktop` | HkAagent 图形界面 | 工作用户登录 |

安装器启用服务发送安全注意序列所需的 Windows `SoftwareSASGeneration` 策略，并记录原值；卸载只在当前值仍匹配本应用设置时恢复原值。它不使用自动登录。

日常使用通过桌面或开始菜单的 **HkAagent** 快捷方式打开。关闭图形界面不会关闭系统网络与登录桌面服务。卸载通过 Windows“设置 → 应用 → 已安装的应用 → HkAagent → 卸载”，停止本应用服务并移除程序，保留配对与用户数据供重新安装恢复；不会删除 Codex 历史。

## Android：首次连接与多电脑切换

1. 安装正式签名 `HkAagent-1.2.0.apk`；已有版本直接升级，保留原应用身份与数据。
2. 点击右上角“连接与设置”，选择“登录私有网络账号”，然后“连接应用内VPN”并允许 Android VPN；无需另装 Tailscale。
3. 在工作台选择“选择或添加电脑”，添加电脑名称、私有 HTTPS 地址和电脑显示的配对密钥。
4. 工作台列出所有已保存电脑，点击任意电脑切换。添加第二台电脑不会覆盖第一台，退出、强制结束 App 或手机重启后记录保留。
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
systemctl status tars-agent-network.service tars-agent-desktop-gateway.service tars-agent-power.service
systemctl --user status tars-agent-workstation.service
```

检查 Windows 服务：

```powershell
Get-Service TarsAgentNetwork,TarsAgentCapture,TarsAgentDesktopGateway,TarsAgentPower
Get-ScheduledTask -TaskName TarsAgentWorkstation,TarsAgentDesktop
```

## 升级与保留数据

使用同一发布渠道的签名升级清单，保留原安装路径及用户状态目录。Android applicationId、桌面 userData、内部服务名及网络命名空间继续沿用旧值，这是为了让升级后的 HkAagent 接续原电脑和手机身份。项目/显示名称变化不会重建旧聊天、电脑目录、模型 Key 或 skills。

正式发布的哈希、签名包和受测条件以同版本发布资产及验收文档为准。本指南中的验收不冒充 Xiaomi 实体机或所有 Windows 驱动组合的实测。


## 1.2.0 独立整机重启

## 首次升级

手机和每台需要重启的电脑都需要升级到 1.2.0。只升级手机不会为旧电脑增加电源管理服务。保留原安装路径，用原渠道签名包升级；不要删除数据目录，不需要重新创建私有网络身份或重新配对。

Windows 使用图形安装向导并允许管理员权限。Ubuntu 按完整安装指南安装系统服务。安装后，电源管理服务由 SYSTEM/root 在开机时启动，独立于远程桌面采集、桌面网关和用户任务服务。

## 从手机重启电脑

1. 选择需要操作的电脑，核对名称与 HTTPS 地址。
2. 在首页或设置中打开“电脑电源与重启”。即使桌面画面无法连接，仍可从这里访问独立管理服务。
3. 查看电脑状态，选择整机重启，并在确认页再次核对目标。重启会终止正在运行的程序，未保存内容可能丢失。
4. 确认后等待。电脑断开连接属于重启过程；应用只在确认系统开机身份变化后显示重启完成。
5. 恢复后进入远程桌面。系统未登录时，系统管理服务仍可用；完成原有首次配置的电脑无需重新配置，即可再次发起重启。

“重启工作服务”只恢复任务服务，与“整机重启”不同。请根据目的选择。

## 网络中断与未知结果

请求提交后超时不代表未执行。应用保存该电脑的原请求，只查询执行回执，不自动重复发送重启。手机应用被关闭后，重新进入该电脑的电源管理页可继续查询。

等待期间不要反复提交新请求。结束等待仅停止本地跟踪，不能撤销已提交给操作系统的重启。服务限制频繁操作，遇到限制时等待后再尝试。

切换电脑会切换对应的状态与请求记录；确认页不会沿用另一台电脑的目标。原设备、配对、任务和手机本地模型配置继续分别保存。

## 可恢复范围

桌面采集、桌面网关或用户任务进程失效时，只要操作系统、私有网络和独立电源服务仍可达，就可以请求整机重启。整机完全断电、网络完全中断或内核死锁时，软件无法收到指令，需要现场操作或带外电源管理。此时应用会报告不可达，不会把“已发送”当作重启成功。

Ubuntu 的登录画面远程操作继续遵循安装指南的 Xorg/GDM 配置要求。磁盘解密或固件口令等发生在操作系统服务启动之前的画面，需要另行配置带外管理。

## Ubuntu 从 1.0 升级到 1.2.0

旧版的更新恢复助手缺少一项依赖。首次从 1.0 升级时，使用新包内的更新助手进行签名升级；不要直接覆盖正在运行的安装，也不要删除配对目录。此流程仍由原安装内的信任策略验证签名、序号和完整包哈希。

先从同一个正式发布页下载 Ubuntu 完整包、`HkAagent-ubuntu-x64.update.json` 和 `SHA256SUMS.txt`，在下载目录核对校验值。以下命令在原工作用户的图形终端执行，将下载目录及原安装目录换成实际路径；`installation` 必须指向原程序，不能改成新目录。不要在 root 登录会话执行。

```bash
archive="$HOME/Downloads/HkAagent-1.2.0-ubuntu-x64.tar.gz"
manifest="$HOME/Downloads/HkAagent-ubuntu-x64.update.json"
installation=/opt/tars-agent/HkAagent
upgrade_helper=/opt/tars-agent/HkAagent-update-1.2.0

(cd "$(dirname "$archive")" && sha256sum --ignore-missing -c SHA256SUMS.txt)
sudo install -d -o root -g root -m 0755 "$upgrade_helper"
sudo tar -xzf "$archive" -C "$upgrade_helper" \
  ./resources/tars-install ./resources/tars-service
sudo chown -R root:root "$upgrade_helper"
sudo env ELECTRON_RUN_AS_NODE=1 "$installation/tars-agent-desktop" \
  "$upgrade_helper/resources/tars-install/linux-update.mjs" update-signed \
  "$installation" "$archive" "$manifest" "$(id -u)" "$HOME" "$DISPLAY" \
  "${XAUTHORITY:-$HOME/.Xauthority}" "$HOME/.local/share/tars-agent/workstation"
```

成功结果包含 `updated:true`、`authenticatedReady:true`、`identityPreserved:true`。该电脑原私有网络和配对保留，新增 `tars-agent-power.service`。后续可从手机的“电脑电源与重启”查询。升级失败时保留原日志及恢复目录，不通过删除配置来重试。


## 电脑声音播放（1.2.0）

手机和电脑都升级到本版本。连接电脑桌面后，展开工具栏，打开“电脑声音设置”，启用“播放电脑声音”；状态显示“电脑声音已连接”后，声音沿手机当前媒体路由播放。手机系统媒体音量和本页的播放音量共同影响最终声音，静音时先检查两者。扬声器、耳机和蓝牙选择遵循 Android 系统路由。

连接、断开、声音开关、切换画面模式和 App 前后台只影响远程接收与手机播放，不控制电脑播放器，不改变电脑的默认输出、音量、播放速度或暂停状态。电脑原本在播放则继续播放；原本暂停则保持暂停。兼容画面模式不播放电脑声音，切回原生视频后恢复保存的声音偏好。

Ubuntu 不需要实体音箱：采集现有默认输出的 monitor；没有输出时，工作服务独立准备虚拟输出。虚拟输出不会随手机断开卸载。Windows 不需要外接音箱，但必须存在可供应用渲染的系统音频端点；“电脑音频输出不可用”时检查系统声音输出和音频驱动。完全没有音频端点的电脑不能把空静音当作捕获成功。音频设备暂时不可用时会重试，远程画面和输入继续独立工作。

## 恢复范围

一次配置后，正常重启自动恢复系统网络、桌面网关与独立电源服务；未登录时仍可连接系统登录画面。系统进入 BIOS、Windows 恢复环境、磁盘解锁或操作系统无法启动时，应用服务尚未运行，软件远程重启不能替代硬件带外管理。
