# Tars Agent：Android + Windows / Ubuntu 安装与使用

本指南对应 [0.4.0 正式发布](https://github.com/huakingcao/t_agent/releases/tag/v0.4.0)，从全新电脑开始部署。Windows 按**仅远程桌面，无需安装 Codex**使用；Ubuntu 可同时提供远程桌面和原 Codex 开发机任务。Android 可保存多台电脑并随时切换。

## 1. 选择用途与下载安装包

| 用途 | 电脑要求 | 是否需要 Codex |
| --- | --- | --- |
| 手机控制 Windows 桌面 | x64 Windows，工作用户已登录图形桌面 | 不需要 |
| 手机控制 Ubuntu 桌面 | x64 Ubuntu，已登录 Xorg 图形会话 | 不需要 |
| 手机操作 Ubuntu 原开发机任务与历史 | 上述 Ubuntu + 兼容的 Codex 桌面、登录与本机工具接口 | 需要 |
| 手机独立 DeepSeek / GLM agent | Android，配置手机自己的官方 API Key | 不需要电脑 |

发布页下载对应文件：

- 手机：`Tars-Agent-0.4.0.apk`。
- Ubuntu：`tars-agent-ubuntu-x64.tar.gz`。
- Windows：`tars-agent-windows-x64.zip`。
- 校验：`SHA256SUMS`。升级时另下载对应平台的 `.update.json` 签名清单。

电脑包包含应用、网络核心、媒体 Python 运行时和浏览器；Windows 还包含桌面捕获组件。无需另装 Tailscale 或 VNC 软件，也无需为了运行电脑包安装 Node.js。首次仍需自己完成网络账号登录、设备授权和系统权限确认。

Windows 包是解压后注册服务的完整目录，**不是 MSI / setup.exe 安装器**。不要只复制其中的 EXE。

受测环境为 Ubuntu Xorg、Windows Server 2025 和 Android GPU 模拟器。Windows 10/11 实体机及 Xiaomi 实体机尚无全链路验收结论；本指南不等于这些设备已实测。当前电脑包为 x64，不适用于 ARM Windows、macOS 或 Ubuntu Wayland 远程控制。

## 2. 全新 Windows：仅远程桌面

### 2.1 下载、校验、解压

在普通工作用户下登录 Windows 桌面，先在**普通 PowerShell**记录：

```powershell
whoami
$env:USERPROFILE
```

记录结果，例如 `MYPC\alice`、`C:\Users\alice`；后面的管理员安装应绑定这个工作用户，而不是另一个管理员账号。

从发布页下载 ZIP 与 `SHA256SUMS`。在下载目录校验：

```powershell
Get-FileHash .\tars-agent-windows-x64.zip -Algorithm SHA256
```

与同版本 `SHA256SUMS` 中该文件的值逐字比较，不一致时重新下载。0.4.0 Windows 包的 SHA256 为：

```text
90be0779c247a26446219bbbe62f4ab288459b6c885bc8d4b70f5010012283ae
```

打开**管理员 PowerShell**，将 ZIP 解压到全新的安装目录（将下载路径换成自己的）：

```powershell
Expand-Archive -LiteralPath 'C:\Users\alice\Downloads\tars-agent-windows-x64.zip' `
  -DestinationPath 'C:\Program Files\TarsAgent'
Test-Path 'C:\Program Files\TarsAgent\tars-agent-desktop.exe'
```

最后应返回 `True`。不要多嵌套一层目录，不要安装在普通用户可修改的下载目录；不要用此步骤覆盖正在运行的旧版本。

### 2.2 注册开机网络服务与登录工作服务

保持普通工作用户已登录，在管理员 PowerShell 执行，替换实际电脑名、用户名和用户目录：

```powershell
& 'C:\Program Files\TarsAgent\resources\tars-install\windows-services.ps1' `
  -Action Install `
  -InstallDirectory 'C:\Program Files\TarsAgent' `
  -InteractiveUser 'MYPC\alice' `
  -UserStateDirectory 'C:\Users\alice\AppData\Roaming\TarsAgent\workstation'
```

若本机执行策略阻止脚本且组织策略允许，可仅在这次 PowerShell 进程中执行 `Set-ExecutionPolicy -Scope Process Bypass` 后重试，不修改全机执行策略。

安装器校验目录权限及随包组件，并注册：

| 名称 | 类型 | 何时运行 |
| --- | --- | --- |
| `TarsAgentNetwork` | 系统服务 | 开机启动网络 |
| `TarsAgentWorkstation` | 普通用户计划任务 | 指定用户登录后提供桌面与工作服务 |

随后在**普通工作用户 PowerShell**打开应用：

```powershell
& 'C:\Program Files\TarsAgent\tars-agent-desktop.exe'
```

不需要安装 Codex，不需要模型 Key，也不用填写“本机 Codex 工作上下文 ID”。电脑界面保留“开发机任务”入口；无 Codex 时该入口不可用，**不影响手机的通用“桌面”功能**。不要从 Codex 聊天的“在电脑打开”入口启动纯桌面控制。

继续执行第 4 节组网与第 5 节手机配对。Windows 桌面应用安装在 Windows 本身，不安装到 WSL。

## 3. 全新 Ubuntu

### 3.1 图形会话与依赖

用日常工作用户登录图形桌面并打开终端：

```bash
echo "$XDG_SESSION_TYPE"
printf 'DISPLAY=%s\nXAUTHORITY=%s\n' "$DISPLAY" "${XAUTHORITY:-$HOME/.Xauthority}"
sudo apt-get update
sudo apt-get install -y curl ca-certificates tar x11vnc xdotool wmctrl xclip python3-tk
```

会话类型需为 `x11`。若为 `wayland`，退出登录，在登录界面的会话选项选择“Ubuntu on Xorg”，重新登录后操作。不要在 root 图形会话、纯 SSH 会话中安装，也不要把 DISPLAY 写死为 `:0`。

### 3.2 下载、校验、安装服务

在普通工作用户的图形终端执行：

```bash
mkdir -p "$HOME/Downloads/tars-agent-0.4.0"
cd "$HOME/Downloads/tars-agent-0.4.0"
curl -fL -O https://github.com/huakingcao/t_agent/releases/download/v0.4.0/tars-agent-ubuntu-x64.tar.gz
curl -fL -O https://github.com/huakingcao/t_agent/releases/download/v0.4.0/SHA256SUMS
sha256sum tars-agent-ubuntu-x64.tar.gz
```

与 `SHA256SUMS` 对比。0.4.0 Ubuntu 包应为：

```text
b8f496af5262f9d329457f2994616c9228c2e11c8fc7f6f8859f8319502d6dae
```

确认正确后，安装到全新的目录：

```bash
sudo install -d -m 755 /opt/tars-agent/current
sudo tar -xzf tars-agent-ubuntu-x64.tar.gz -C /opt/tars-agent/current
sudo chown -R root:root /opt/tars-agent
sudo chmod go-w /opt/tars-agent /opt/tars-agent/current
sudo env ELECTRON_RUN_AS_NODE=1 /opt/tars-agent/current/tars-agent-desktop \
  /opt/tars-agent/current/resources/tars-install/linux-services.mjs install \
  /opt/tars-agent/current "$(id -u)" "$HOME" "$DISPLAY" \
  "${XAUTHORITY:-$HOME/.Xauthority}" "$HOME/.local/share/tars-agent/workstation"
/opt/tars-agent/current/tars-agent-desktop
```

命令中的用户信息由普通用户终端在 sudo 前展开。安装目录必须是 root 所有的真实目录，不能是符号链接；安装器配置随包 Chromium 沙箱，不要添加 `--no-sandbox`。XAUTHORITY 文件应属于该用户的家目录或 `/run/user/<UID>/` 图形会话。

安装后系统服务 `tars-agent-network.service` 托管网络，用户服务 `tars-agent-workstation.service` 在图形会话中提供桌面。继续执行第 4、5 节。

### 3.3 可选：启用 Ubuntu 开发机任务

**仅远程桌面可跳过本节。** 如要操作原 Codex 任务，需要安装并登录兼容的 Codex 桌面，添加自己的项目、保留一个本机聊天，并使本机 Codex App Tools 接口可用。官方安装入口见 [Codex 桌面文档](https://developers.openai.com/codex/app/) 和 [Codex CLI 文档](https://developers.openai.com/codex/cli/)。本产品不安装或迁移 Codex 账号；只有 CLI 不足以连接原桌面聊天。

在该 Codex 聊天中询问“请告诉我当前对话的 thread ID，用于本机 Tars Agent 配置”，保留这个上下文聊天。该 ID 不是 GitHub Token、Happy 账号或模型 Key。

Tars Agent →“服务与恢复”：

1. 停止电脑工作服务。
2. 填写已存在的“电脑工作目录”（并已添加到 Codex 项目）。
3. 填写“本机 Codex 工作上下文 ID”。
4. “媒体 Python 运行时完整路径”留空，使用随包版本。
5. 保存工作服务配置，然后启动电脑工作服务。

界面没有 CLI 路径输入框。原 `.codex`、聊天与 skills 保留。飞书、Git、Jenkins 等能力需要在这台电脑各自完成登录和工具配置；复制源码或 skills 不会复制另一台电脑的账号授权。

## 4. 两种电脑通用：内嵌网络与 HTTPS

电脑应用 →“私有组网”，依次：

1. “启动包内核心”。
2. “登录私有网络”，在打开的官方网页登录自己的 Tailscale 账号并授权这台电脑；可使用 GitHub 登录。
3. “读取核心状态”，确认已连接。
4. “启用手机私有 HTTPS 入口”，首次证书准备可能约两分钟。
5. 记录返回的 `endpoint`，同时应有 `privateNetworkOnly: true`、`httpsReady: true`。

若账号未启用 MagicDNS / HTTPS，先在 Tailscale 管理后台启用，再重试。此入口仅私有网络访问，无需开放路由器公网端口或启用 Funnel。

**每台新电脑都有自己的 HTTPS 地址**，例如 `https://my-pc.<自己的tailnet>.ts.net/`。`https://tars-system-product-name.tail83106a.ts.net/` 只对应之前那台开发机，不能作为所有电脑的固定地址。

“服务与恢复”→“读取工作服务状态”，确认工作服务运行；“显示电脑配对密钥”后复制密码框里的密钥，仅交给自己的手机。纯桌面用途无需保存 Codex 配置。

## 5. Android 安装、组网、配对

1. 用手机浏览器从正式发布页下载 APK，按系统提示允许该安装来源并安装。下载与安装不能只依据包大小判断是否成功。
2. 打开 Tars Agent →右上角设置→“连接与设置”。
3. “启动内嵌网络核心”→“登录私有网络账号”→“打开账号授权页面”，登录与电脑相同的私有网络并完成设备授权。
4. “连接应用内 VPN”，接受 Android 系统 VPN 提示。Android 同时只允许一个普通 VPN；若独立 Tailscale 或其他 VPN 正在连接，先断开，再使用本 App 的 VPN。
5. 填写第 4 节得到的“开发机 HTTPS 地址”，点击“保存工作机地址”。
6. 进入“开发机”→“配对开发机”，输入电脑端显示的“工作台配对密钥”，完成配对。
7. **Windows 纯桌面使用：配对后进入“桌面”模块，直接连接通用电脑桌面。无需创建聊天，也无需登录 Happy 移动账号。**

手机使用流量也可访问；前提是手机内嵌 VPN 和电脑网络都在线，且属于同一获授权私有网络。GitHub 登录、设备授权、工作台密钥配对是三件独立的事。

右上角电脑选择入口可保存并选择多台电脑。每台电脑分别填写名称、HTTPS 地址并配对，操作前核对当前选中的电脑。

## 6. 日常操作

### 远程桌面（Windows / Ubuntu）

直接点击画面操作目标电脑；双指缩放、平移，工具栏提供适应屏幕、滚动及键盘。全屏保留可拖动入口，需要操作工具时展开，点击画面或超时后收起；返回键先关闭弹层再退出全屏。

键盘输入发送到电脑当前焦点，先点击目标输入框。画质可选自动、清晰、均衡、省流；原生视频不可用时可切换兼容画面。分辨率选项来自电脑驱动实际支持的模式，修改后须在倒计时内确认，否则恢复；没有可用模式时不能凭空增加分辨率。

电脑需要保持在线、唤醒并登录指定图形用户。开机网络就绪不等于已登录可控桌面；不要依赖本版本远程操作 Windows 登录屏、UAC 安全桌面或 Ubuntu 未登录界面。

### Ubuntu 开发机任务

选择电脑后查看原聊天或创建任务，使用该电脑的模型配置与工具。工作目录必须存在且在授权范围内。提交后若网络中断、结果未知，先查询原回执，不反复创建；只有确认未开始后才释放旧请求并重试。无需关闭电脑端原聊天才能在手机继续操作。

### 手机独立 agent

在“手机模型与 Key”中分别填写手机自己的 DeepSeek / GLM 官方配置：DeepSeek `https://api.deepseek.com`；GLM `https://open.bigmodel.cn/api/paas/v4`。选择账号实际可用的模型，不复制开发机 provider 地址或 Key 配置。

工具执行和工作文件位于 Android App 权限范围，推理请求发往提供商 API，需要互联网；不是在手机离线运行大模型。Key 经 Android Keystore 加密，不传给工作机。无需电脑、工作台配对或 VPN即可使用这个模块。

## 7. 服务恢复、升级与卸载

### Windows

管理员 PowerShell 检查和重启：

```powershell
Get-Service TarsAgentNetwork
Get-ScheduledTask -TaskName TarsAgentWorkstation
& 'C:\Program Files\TarsAgent\resources\tars-install\windows-services.ps1' `
  -Action Restart -InstallDirectory 'C:\Program Files\TarsAgent'
```

重启后仍需指定普通工作用户登录。网络服务状态不代表远程视频已就绪。

卸载服务（管理员）：

```powershell
& 'C:\Program Files\TarsAgent\resources\tars-install\windows-services.ps1' `
  -Action Uninstall -InstallDirectory 'C:\Program Files\TarsAgent'
```

### Ubuntu

```bash
systemctl status tars-agent-network.service --no-pager
systemctl --user status tars-agent-workstation.service --no-pager
sudo systemctl restart tars-agent-network.service
systemctl --user restart tars-agent-workstation.service
journalctl -u tars-agent-network.service -n 80 --no-pager
journalctl --user -u tars-agent-workstation.service -n 80 --no-pager
```

卸载服务：在原工作用户图形终端执行第 3.2 节安装命令，将 `install` 改为 `uninstall`，其余路径与用户参数保持原值。

### 通用

电脑“应用更新”选择对应平台的正式 `.update.json`，准备、验证后安装。不要手工覆盖运行中的目录、修改签名或绕过版本回退限制。已有服务属于不同路径或用户时安装器会拒绝覆盖，应先确认原归属再迁移。

卸载服务保留用户身份、配对和任务记录，不自动删除原 Codex 数据。私有状态目录：Windows 为安装时指定的 `UserStateDirectory`；Ubuntu 为 `~/.local/share/tars-agent/workstation`。这些目录含敏感配置，不上传仓库。旧源码部署的 `.state/` 不等于新电脑包的状态目录。

## 8. 首次连接排错

| 现象 | 检查与处理 |
| --- | --- |
| Windows 安装器报工作服务未就绪 | 确认绑定的普通用户已登录、身份和状态路径正确；检查服务和计划任务，勿改用管理员账号运行桌面 |
| Ubuntu 安装失败 | 确认 Xorg、有效 DISPLAY / XAUTHORITY、用户会话总线、`/dev/net/tun` 与 root 保护的安装路径 |
| 工作台等待配对 | 手机保存正确电脑地址，再用该电脑当前密钥配对；网络账号登录不能代替配对 |
| 流量下打不开地址 | 检查手机 App VPN、同一 tailnet、电脑在线、MagicDNS / HTTPS；新节点 DNS 可能短暂延迟 |
| HTTPS 证书或 DNS 错误 | 重读电脑核心状态并重新启用私有 HTTPS；不使用旧电脑 IP 或关闭 TLS 验证绕过 |
| Windows 提示 Codex 不可用 | 纯远程用途正常，进入“桌面”；不要点击开发机聊天操作 |
| 桌面黑屏或不能输入 | 确认图形工作用户已登录、电脑未睡眠、Ubuntu 为 Xorg；输入前点中目标焦点 |
| Ubuntu 原任务不可读 | 确认 Codex 桌面已打开、兼容工具接口可用、上下文聊天 ID 和项目目录正确 |
| 手机切后台断开 | 检查系统电池策略；Xiaomi 可为本 App 开启后台运行/自启动并取消过度省电，返回后重新连接 |
| 手机官方模型报错 | 检查手机独立 Key、余额、模型权限及网络；不改用电脑凭据掩盖错误 |

可在联网设备浏览器访问自己的 `https://<电脑地址>/api/health` 检查基础服务。返回 `ok` 只证明健康接口响应，不证明配对、桌面输入或 Codex 任务已经成功。新电脑包本机工作端口为 3188、恢复端口为 3190；旧开发机源码部署的 3088 / 3090 不适用于所有新电脑。

不要公开配对密钥、API Key、VPN 状态或完整私有日志，不要通过关闭防火墙、TLS 校验或应用沙箱解决连接问题。

更多说明：[原生客户端操作](docs/native-client-operations.md) · [0.4.0 验收范围](docs/acceptance-0.4.0.md) · [架构设计](docs/new-client-architecture.md)。
