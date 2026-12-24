# ADR 0003：Windows与Ubuntu电脑应用基础

状态：选型建议，须验证安装/服务/媒体PoC后冻结。目标是一体化安装和操作，不再要求用户另装Tailscale或手工启动工作台。

## 比较

| 方案 | 与既有工作机服务的契合 | 平台与部署 | 工程代价 |
| --- | --- | --- | --- |
| Electron + 受限IPC + Go网络核心 | Node运行时已包含，可承载现有兼容adapter；渲染与执行分进程 | 固定Chromium避免系统WebView差异，Windows/Linux成熟打包；包较大 | 少一套额外Node分发，需严格限制渲染器权限和后台进程 |
| Tauri 2 + Go核心 | Go核心适合，但现有Node adapter仍需另带Node | 包小，Windows依赖WebView2或安装器自动带入，LinuxWebKit版本差异 | 新Rust桥接、系统WebView与独立Node三个边界，体积收益不是首要目标 |
| Qt6/PySide + Python/Go核心 | 需要重建Node工具桥或另带Node | 原生控件与跨平台成熟，Python/Qt依赖较大 | 与Android设计语言和现有JS适配复用较少 |
| Compose Desktop + JVM/Go核心 | 可复用部分Android设计概念，Node仍需单独分发 | 需JRE/Skia打包与平台验证 | 技术栈增加JVM，工程投入高于当前收益 |

推荐Electron作为电脑应用壳：本任务优先可靠部署、功能与使用体验，体积不作为优化目标；保留Node adapter可避免重写原Codex任务语义造成数据风险。网络核心、捕获/媒体、执行桥分别由受限后台进程承担，Electron渲染器只负责操作界面。

这并不意味着Android改用Electron或WebView。Android仍采用独立原生Compose和媒体Surface。旧电脑端Codex应用与历史数据保持原位；新电脑应用管理接入和服务，不擅自替代其原始聊天数据库。

## 模块与安全边界

- desktop-ui：连接/任务/媒体/日志/设置向导，统一产品设计token。
- desktop-main：受限IPC、安装更新、状态编排与用户会话进程，不使用root运行整个UI。
- network-core：内嵌官方核心、身份登录、私有DNS、直连/DERP、系统服务恢复。
- workstation-adapter：既有Codex IPC/CLI兼容、任务回执、技能与文件权限。
- media-host：捕获、编码、WebRTC、输入与显示事务；和系统网络服务分离。
- installer：随包管理运行时、签名/校验、服务注册、升级回滚与卸载清理。

固定Electron/Node版本，关闭nodeIntegration、启用contextIsolation与沙箱，preload仅暴露版本化的可验证IPC。远程网络不能调用任意shell的管理接口。工作机执行工具本身依据用户授权、skills和Codex权限完成，不通过网页渲染器放宽权限。

## 必须完成的验证

Ubuntu/Windows全新系统在没有独立Node/Tailscale应用时安装、授权、登录、启动服务、手机发现和操作；卸载后清理自身组件但不删除原Codex历史。网络服务/媒体进程的故障恢复分别测试。Windows真实用户桌面、UAC/锁屏边界与Ubuntu图形会话权限单独验收；CI只证明构建与自动测试，不能冒充真实桌面结果。
