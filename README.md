# HkAagent

1.0 重构与可用性修复仍在验收；新版包含多电脑直达、完整组合键、独立画质/分辨率入口和未登录系统桌面服务。新安装流程见 [HkAagent 1.0 安装使用](docs/HkAagent-1.0-安装使用.md)，当前正式发布仍为下述 0.4.0。

HkAagent 0.4.0 提供三个独立模块：操作开发机上的原 Codex 任务与历史、原生远程桌面、使用手机独立 DeepSeek/GLM 配置运行本地 agent。电脑任务在所选电脑执行；本地 agent 在 Android 执行，模型请求发往相应官方 API。保留已有电脑聊天、模型配置和 skills。

[下载安装包](https://github.com/huakingcao/t_agent/releases/tag/v0.4.0) · [Windows / Ubuntu / Android 安装与使用](INSTALLATION_README.md) · [架构](docs/new-client-architecture.md) · [可行性](docs/new-client-feasibility.md) · [0.4.0验收](docs/acceptance-0.4.0.md)

## 安装

Android 安装签名 APK；Ubuntu 下载同版本电脑包，按安装指南注册服务；Windows 1.0 使用窗口式 Setup.exe 自动安装和注册，通过快捷方式打开 HkAagent（1.0 安装器仍在验收，旧 0.4.0 ZIP 不具有该流程）。三端包含独立网络核心，无需另装 Tailscale；首次需要登录同一私有网络、授权新设备和系统 VPN/管理员安装权限。仅远程桌面无需安装 Codex；Ubuntu 开发机任务需要安装并登录兼容的 Codex 桌面、配置本机工具接口。Windows 可只提供远程桌面。Ubuntu 远程操作使用 Xorg，并需 x11vnc、xdotool、wmctrl、xclip、python3-tk。

手机可保存多台电脑并切换。将每台电脑自己的 HTTPS 地址与工作台配对密钥填入手机；仅 Ubuntu 开发机任务需另配置允许的目录和 Codex 上下文。新电脑使用自己的身份和模型/工具认证，不能仅复制代码就继承其他电脑的登录凭据；旧电脑任务仍保留，可切回查看。

## 功能

- 原任务历史、创建/追加任务、电脑手机共享同一对话、文件预览与工具操作；模型目录读取目标电脑实际配置。
- 实际原生视频、直接触摸/键鼠、缩放/平移、全屏工具自动隐藏、分辨率确认回滚、自动/手动画质及断线/进程恢复。
- 手机独立 DeepSeek/GLM 配置、Keystore加密、流式回复、本地文件与Android权限下的工具、审批/取消/中断记录恢复。
- Ubuntu/Windows 托管工作服务和网络、重启恢复、自愈与签名更新。Android采用原生界面及AWR浅灰蓝圆角弹入弹出动画，发布启动不依赖WebView。

## 构建与验收

```bash
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
npm ci
npm test
npm ci --prefix desktop
npm test --prefix desktop
```

Android 构建需 JDK、Android SDK 与网络核心工具链；`node scripts/build-android.mjs`执行资源准备、release构建、lint、签名与精确DEX检查。私钥仅保存在本机私有状态，不包含在源码或包内。跨平台电脑包流程见GitHub Actions；复制仓库不替代完整发布验收。

0.4.0签名APK约193MiB。完整功能/异常回归、224个屏幕/字体组合、实际触摸、无WebView新装、可信HTTPS与十分钟实际视频验收通过；最终Ubuntu/Windows包分别通过真实签名升级、普通启动和整机重启恢复。官方DeepSeek/GLM流式与Android文件读写工具已验证。

受测环境为Android GPU模拟器、Ubuntu Xorg与Windows Server 2025自有虚拟机；Xiaomi屏幕比例/大字体布局已覆盖，未宣称Xiaomi实体机、Windows10/11实体机或Wayland全链路通过。结果不构成普遍零缺陷或已超越TeamViewer的证明。详见验收报告。

PWA与旧版部署脚本仍保留，见[旧版部署说明](docs/deployment.md)。正式0.4.0使用原生客户端与配套电脑包。
