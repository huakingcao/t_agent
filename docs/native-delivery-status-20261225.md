# 新客户端交付条件与本轮验收记录

状态：开发与验收继续，未交付。保留 `.state/delivery-hold`，内嵌网络配置仍标记为 `architecture-prototype-not-deliverable`。

## 崩溃后续接的实装验证

- Windows 更新后的工作任务注册曾出现 TaskCache 存在、任务 XML 缺失的状态。安装器现在仅对已经核对归属的孤立注册先撤销再创建，卸载和更新停止服务后都持久化注册变更。新版自有验收变体 SHA256 为 `bcb0db196a88f5607b02ecc21279c0072ed9464083ec1879463951172f0fbc58`，仍是旧包基底加当前源码补丁，不能作为最终发布包。服务停止、旧目录移走、新目录就位、更新提交后四个外部硬重启检查点全部通过；配置哈希、配对身份、认证就绪及恢复任务清理均核对通过。前三者恢复旧版本，提交后保留新版本。
- Ubuntu 实际安装暴露了 electron-builder 输出目录继承 `0775` 权限的问题，安装器正确拒绝。新增 Linux 打包后权限处理，清除组/其他用户写权限、保留执行权限、不跟随符号链接；负向边界测试通过。CI 增加 Linux 打包归档，使用 tar 保留权限及链接。
- Ubuntu 限制用户命名空间时，Chromium 因沙箱助手不是 root/4755 拒绝启动。受保护安装器现在核对普通文件、root 所有权及无组/其他写权限后配置该助手，未关闭 Chromium 沙箱。
- 安装当前构建并补入最新 Linux 安装器后，实际 Ubuntu VM 通过认证就绪、网络服务、暂停/配置/恢复、重启、配对身份及 Electron UI 附着验证。真实重启该 VM 后，网络和工作服务自动启动，配对与配置哈希不变，同组认证和界面检查再次通过。该证据限于有自有图形会话夹具的 VM，不代表未登录桌面、物理设备或端到端视频验收。
- 电脑端回归 30 项通过。Android 去除视频与主线程额外呈现同步的方案仍在单独实验，未经通过不得写成性能修复。

四个 Windows 断电案例后，当前补丁变体的错误校验、路径穿越、不完整包、启动就绪失败回滚、正常更新均再次实际通过。受保护事务日志的原子替换及 9 个非法/权限案例再次通过，PowerShell 解析通过。提交 `07cf41d97f0f3cf33676d40b12c99b82620f2572` 的 Linux / Windows CI `51653210825` 已全部成功，精确 CI 包下载和运行验证仍须完成。

Android 去除额外主线程呈现同步的实验 `4c8518f2-5c8b-4af4-b221-c509eb20bd14` 已判失败并撤回：两分钟耐久 126149 ms，解码 29.0054 fps、呈现 29.0212 fps，24 个采样无五秒冻结或原生模式丢失；交互 P95 27.620891 ms 失败。证据保留为 `.state/source-clock-product-native-*`，不得混作当前构建通过结果。下一项独立遮罩缓存实验仍未通过验收。

新增原生核心验收入口，先核对已安装主/测试 APK 哈希，并逐套保存结果。七套共 26 项实际通过：几何 4、多电脑 2、迟到响应与状态隔离 6、地址切换 1、手机文件 1、本地协议与 harness 11、原生手机任务审批/文件/历史交互 1。实际生产网关文件预览/导出、历史导航和服务恢复分别复验通过；手机实际 force-stop 后加密配置、历史和草稿保留且中断任务未重放。协议夹具不代表真实 DeepSeek/GLM 账号请求已验收。

`release-check.mjs` 默认转到新原生测试总入口，不再用旧 APK/旧 Activity 的回归替代。旧路径必须显式设置 `TARS_RELEASE_CLIENT=legacy`。新入口串行执行状态隔离、实际网关文件/工具、恢复、进程死亡、两套布局图库、媒体故障/画质/十分钟联合负载及真实开发机任务；每步失败立即阻断并保留私有结果。最终签名在线、内嵌电脑 VPN、平台安装与精确提交 CI 仍是独立交付条件。

## 最终停止条件

1. 三个执行域完整可用：开发机原 Codex 任务与历史；原生远程桌面；使用手机独立 DeepSeek / GLM 配置的本地 agent。保留已有聊天、工作目录、模型配置和 skills。
2. Android、Ubuntu、Windows 无需额外安装 Tailscale；多电脑选择、身份隔离、实际内嵌网络直连和 DERP、断线与重启恢复有对应实测。
3. 范围内已发现的问题修复并回归；功能、异常、界面、实际触摸、键盘与持续媒体性能门禁全部通过。不得降低流畅度门槛或把模拟协议、旧构建、截图通过当作最终验收。
4. 最终签名原生 APK 完成新装、实际在线任务和桌面验收；大小至少 50 MiB，来自真实功能与依赖。发布包、源码提交、Linux / Windows CI、校验值一致。
5. 交付 Android 和电脑端产物、部署配置、验证范围与使用说明，源码推送；移除授权的临时验收节点及仅由测试创建的聊天，保留用户主聊天和真实工作内容。

进度询问不取消任务。单条测试通过、构建成功、CI 成功或输出进度，都不是最终停止条件。未经验证的范围不能写成“零 bug”或“超越 TeamViewer”。

## 续跑中的更新断电缺陷

Windows 更新增加独立受保护的恢复目录、持久化事务日志和 SYSTEM 启动恢复任务后，普通失败回滚及成功更新已通过实际 VM 回归；一次 `old-moved` 外部强制重启也通过。但随后 `new-moved` 重启复测失败：日志和备份保留、任务 XML 文件存在，Task Scheduler 注册记录却消失，自动恢复没有执行。手动恢复能够还原旧版本及原身份，不能据此把自动恢复写成通过。

正在验证的修复在停止旧服务前强制刷新恢复脚本、任务 XML 和 TaskCache 注册表缓存。使用只读查询句柄调用 `RegFlushKey`，不修改系统任务缓存权限；实际 Windows 刷新调用已通过。后续仍需完整断电矩阵通过。验收等待改用单调计时器，避免启动后校时改变等待预算。

补充：带注册持久化、有限重试及有界本地错误记录的版本，`new-moved` 外部硬重启已自动恢复通过；旧版标记、认证就绪、网络服务、配对身份与恢复任务清理均通过。该次恢复由启动触发器执行，登录触发器因单实例策略被忽略（任务码 `0x800710E0` / 事件 322）；不能把这个瞬时码单独当作恢复失败。`services-stopped`、`committed` 及新源码的其他回归仍在执行。当前事务日志测试再次通过原子替换和 9 个非法/权限案例，身份未变化。

`services-stopped` 随后通过。同轮 `committed` 的新版本与身份保留、网络启动和恢复任务清理已发生，但认证就绪断言失败：实际 Windows 无交互用户，验收镜像的自动登录次数耗尽（`AutoAdminLogon=0`），工作机任务从未运行。已恢复仅限自有 VM 的测试登录配置，再复测 `old-moved` 与 `committed`。登录前只有网络运行不等于 Agent/桌面全部可用；该场景必须单独记录，不能以测试自动登录代替产品的无人值守能力证明。

恢复自有镜像登录后继续发现实际数据落盘问题：`workstation.json` 长度 672 字节，672 字节全部为零，导致工作服务反复退出；原代码的临时文件替换没有先刷盘。损坏文件已在自有 VM 中隔离保留，配对身份未变。源码 `36f876df501242e0c8aa7c4aafdc398864ad0d3c` 增加共享 `writeDurable`：先刷盘完整内容，再发布；独占任务占位使用原子硬链接，Windows 另刷盘已发布文件元数据，POSIX 刷盘父目录。工作机配置/身份/待处理记录、任务派发标记、回执、会话及恢复记录均已接入。Linux 主/电脑端共 113 项测试：111 通过、2 项 Windows 专属跳过。实际 Windows 的独占并发、刷盘失败及真实杀进程三项通过。新的跨平台 CI 仍须检查。

系统注册持久化还扩展到正常安装与更新提交：工作机任务 XML、启动器、注册元数据及 SCM 的 SYSTEM hive 在撤销恢复日志前刷新。更新中断脚本增加配置哈希核对，不能只看配对 token 保留。正用完整自有验收变体重跑四个断电检查点，变体 SHA256 `21123f46b5016aed171dda25646782e76429151e8607b74e493e4ca8e0606727`，471599579 字节；其基底为旧 CI 包，补丁及哈希另存 provenance，明确不是最终精确源码发布包。最终仍需当前提交 CI 产物重验。

Android 对视频重复垂直同步等待的单独实验未通过：运行 `d21e5869-85cb-4a4d-b924-0ec628afca27` 的 P95 为 16.873706 ms、P99 为 17.526368 ms，超过 33.3 ms 与丢失回调均为 0。126100 ms 耐久期间解码 28.9770 fps、呈现 28.9374 fps，24 次采样。该实验不能解决原门禁，源码修改已撤回，原始证据保留为 `.state/single-pacer-product-native-*`；原门槛及交付锁保持有效。

恢复原始源码及 APK 后，实际产品测试入口另采集一轮 Perfetto 诊断（没有使用伪造功能回执的旧诊断脚本）。运行 `bc23314b-f184-430c-88a2-3019a176b36f` 的八轮触摸交互 P95 7.687497 ms、P99 10.875004 ms、无超过 33.3 ms 或丢失回调，管线为 Skia OpenGL、HWUI override 为空；但同段解码只有 23.4146 fps，且跟踪会改变负载。这不是未跟踪健康 30 fps 联合负载通过证据，不能解除性能阻塞。原始跟踪为 `.state/current-product-diagnostic.perfetto-trace`，报告为 `.state/traced-current-product-native-*`。

## 远程桌面面板修复与界面验收

此前画质和键盘面板共用滚动状态。在紧凑屏幕、系统字体 2 倍时，滚动画质设置后打开键盘，输入框上半部会被裁在面板上沿。新版本按面板类型隔离滚动状态，并将未发送键盘文字保留在当前桌面连接的状态中；切换画质、键盘及全屏不清空未发送文字。回车键使用中文标签，避免窄屏大字体下把 Enter 拆成两行。

`DesktopVisualGalleryTest` 使用真实隔离桌面 `:98`、原生 Activity 和物理注入触摸，覆盖：

- 全屏工具隐藏与展开；画质面板及四种模式实际切换，连接保持同一 lease。
- 实际读取显示模式；该隔离显示器只提供一个模式，不能据此声称分辨率切换已通过。
- 键盘面板、真实 Android IME、输入框滚动定位、未发送文字跨面板保留、退出全屏。
- 文字排版边界及省略检查、按键不换行、触摸目标完整边界和系统栏 / IME 排除、一个 Activity 窗口。

8 组配置 × 7 个截图状态通过：320 dp 紧凑屏、紧凑屏 2 倍字体、Xiaomi 截图比例、393 dp、480 dp、横屏、横屏大字体、关闭系统动画。脚本实际保存并恢复屏幕尺寸、密度、字体与动画配置。本轮增加未发送文字保留后的 8 组 contact-current 截图已逐组人工检查。最终签名构建仍须重新归档，不能复用旧包截图作为新包证据。

本轮被测非调试优化 APK：

| 文件 | SHA256 |
| --- | --- |
| client-benchmark.apk | a3ae0cbf4e1020e482e61656c872d99784c41025357ab58256b57bd92a72c49f |
| client-benchmark-androidTest.apk | cbe0a33543dede5c639cea896c7d2d591ca87a3bfd1efa8beae195191c1f15c9 |

随后在带呈现冻结监测的构建上完成独立十分钟检查：603883 ms，解码 29.2209 fps、实际呈现 29.2043 fps，115 次采样无五秒级解码 / 呈现冻结，未意外转为兼容模式。PSS 从 122570 KiB 到 137365 KiB，峰值 138500 KiB。该运行的严格交互 P95 16.82195 ms、P99 17.057101 ms、超过 33.3 ms 为 0%、丢失回调为 0；P95 仍失败，整项测试最终为失败。

这次运行 ID 为 `2a5db079-e44d-4e32-813b-08aaffbe4863`，主 APK SHA256 `d3c82f232818bb4276015e3bd670dc0fd4bc06b32486a7fb64b8b0a0d13209f1`，测试 APK SHA256 `a2cccf15d62153e6932f0b92e09c3f053dc63bbb06203ff8f75211490d4710fc`。耐久记录在此版中没有内嵌 runId，通过同次测试的帧与 APK 记录关联；后续版已增加耐久 runId 校验，拒绝归档旧轮次数据。它不是最终签名包验收。

渲染器初始化失败、注入不呈现、实际释放正在运行的 EGL 渲染器和渲染线程这三个单点场景均通过：解码保持运行，客户端自动转为兼容画面，同一 lease 上的物理点击仍改变真实隔离桌面的像素。这不等于 GPU 驱动崩溃或进程崩溃的完整验证。

运行时会核对实际安装 APK 与文件哈希，再保存报告。负向验证确认旧安装包在改变模拟器显示或启动测试前被拒绝。签名旧客户端测试入口也限制为显式可丢弃的 `TarsAgentReleaseSmoke` / emulator-5558，拒绝已配对模拟器及物理手机，并拒绝将新原生 launcher 当作旧界面验收。

原入口与设置界面另有 8 × 21 个状态通过；这些均为指定模拟器条件的检查，不是 Xiaomi 真机或产品全部界面的普遍像素验收。

## Windows 指定 CI 包实际验收

源码 `41a2802a5683451e55b7086398dd63c567d1f3c3`，CI `51625666318` 的完整 Windows 包在隔离的 `TARS-ACCEPTANCE` VM 中实测。重新封装传输压缩包 SHA256：`88d4a5c57a4777a1c204a3ec25d24fa97e3eca4d22b1278c9eeb81f71a4df29a`。SHA256 建立包完整性关联，不替代发布者身份签名。

- 从既有受保护安装更新，服务与认证就绪，工作机配对身份不变。
- 实际杀死工作进程三次，各次恢复并认证就绪；第四次耗尽预算后保持停止，显式重启后恢复，身份不变。
- 错误校验、路径穿越、不完整包均被拒绝。
- 新包就绪失败时回滚旧版本并认证；随后完整更新成功，身份不变。

真实运行日志保存在私有 `.state/windows-vm/exact-41a2802-*.log`。本记录不证明后续提交、断电中断更新、电脑端更新 UI、物理 Windows 11 或最终端到端媒体验收通过。任务提交 `8742266f85543847d85b8c4e361b0db7a6fe4b6a` 的 Linux / Windows CI `51627983229` 也成功，但尚不能替代上述指定包的运行证据。

## 仍阻止交付的项目

- 持续原生视频和实际弹入弹出并发时的严格帧耗时门禁仍失败。面板修复后一次测量 P95 20.281214 ms、P99 33.395834 ms、超过 33.3 ms 为 1.020408%，丢失 FrameMetrics 回调为 0。之后增加按真实呈现计数检测冻结的恢复逻辑：解码继续、Surface 不呈现的注入场景已实际回退并验证点击和 lease 保留。这是恢复验证，不能称为流畅度已解决。下一轮在保留全部原阈值的前提下，先收集独立耐久记录，再做严格交互断言；耐久同时检查实际呈现帧率、冻结及是否意外回退，不能只看解码计数。
- 新电脑内嵌核心与 Android 内嵌 VPN 的真实 HTTPS / 媒体直连和 DERP 全链路及故障恢复，不能用宿主已有外部 Tailscale Serve 代替。
- 最终原生签名包完整在线验收、最终精确源码 CI 与电脑包、电脑升级 UI 和断电中断恢复、其余功能和异常覆盖仍须完成。旧签名脚本不是新原生客户端的完整验收入口。

因此本轮代码检查点和验收记录不构成交付，不移除发布门禁。

## Windows 内嵌登录链路修复

真实 Windows VM 发现每次短生命周期 LocalAPI 桥接退出后，后台返回未登录，授权地址始终为空。对照上游后台配置解析及实际对照试验，根因为未启用 Windows 后台常驻模式。设置 `ForceDaemon` 后，同一包内服务实际生成授权地址，无需另外安装 Tailscale。电脑应用现在在启动系统核心和登录前建立这一模式。

同时修复一次读取异步授权状态的交互：限时等待授权地址、并发点击共享同次请求、已经连接时不重复授权，停止时取消等待及底层连接，失效地址不能再打开浏览器。该修改不代表真实 Windows 节点已获入网授权；当前停在最终授权按钮，新增设备权限待用户确认。

电脑登录相关回归共 29 项通过，包含实际 Unix LocalAPI 挂起连接取消。源码 `91cd9d97e52b461329f77d85faec54a1183b0b5d` 的 Linux / Windows CI `51633904708` 已成功；不代表本节后续改动已完成精确提交 CI。

新轮次 `66a6653a-6ae9-4204-9fb6-8dc40baa04fd` 已实际验证耐久 runId 一致性：126117 ms，解码 28.9969 fps、呈现 29.0365 fps、24 次采样无五秒级冻结或模式丢失，PSS 峰值 135821 KiB。该轮交互 P95 24.773 ms、P99 33.403 ms、超过 33.3 ms 为 1.276%，仍失败。原始证据为 `.state/runid-two-minute-product-native-*.json`，不得把耐久通过写成整项通过。

## 接续执行检查点

最终交付停止条件已独立记录于 `docs/delivery-exit-criteria.md`，当前发布锁继续保留。源码 `58c5a010ef04fcb12dcd652c43b5792f21c3fb40` 的 Linux/Windows CI `51655406190` 均成功。

完整原生回归本轮完成核心、任务交互、历史导航、多电脑面板、RFB 握手延迟、恢复控制器、实际文件及浏览器审批、进程死亡、入口/桌面布局、四种媒体故障及实际弱网画质检查，随后在严格性能门禁失败。独立实际任务步骤随后通过：原生界面通过 HTTPS 创建并读回开发机实际 Codex 标记任务；它是单独运行，不改写原套件失败结论。完整逐步日志保存在私有 `.state/native-client-suite/59d782fa-a3f4-4324-ae0c-e0be830d4aa9/`。

同轮运行 `d24bc734-1140-4bd2-8ef7-05a9297150c6` 持续 604073 ms：解码 29.1637 fps、实际呈现 29.1521 fps、115 次采样无五秒级冻结、无模式丢失；PSS 122958 → 138092 KiB，峰值 140282 KiB。八轮真实交互 P95 **17.399406 ms（失败）**、P99 24.387142 ms、超过 33.3 ms 占 0.510204%、丢失回调 0。同轮原始记录已复制至该套件的 `video-evidence/`，不使用后续覆盖的通用文件替代。测试时两台自有 VM 暂停、未运行 Gradle 构建；默认 Skia OpenGL 与原始 APK 均保留。持续视频通过不表示整体流畅度通过。

此前移除同步器和缓存全屏 scrim 图层的两次实验均失败并撤回，不能作为性能修复交付。Linux 事务更新正在自有 VM 验证；新增解包前日志、受限复制、提交后新运行时恢复，相关单测与 33 项电脑端测试通过，真实中断验收未完成。

Linux 当前更新器使用精确 `07cf41d` CI 归档进行实际更新，通过坏哈希、路径越界、不完整包拒绝及完整更新，配置/配对哈希不变。首次五点硬重启在提交后发现 systemd 生成绝对启动链接被误拒绝，已修复并新增真实文件系统回归，电脑端现为 34 项通过。修复后五点硬重启从头通过（暂存、服务停止、旧目录移走、新目录就位、提交），每次核对新 boot ID、实际认证、原版本标记、身份/配置哈希及 guardian 清理。私有证据 `.state/linux-vm/fixed-activation-interruption-matrix.log`。更新器及服务辅助程序来自当前未提交源码，归档为精确旧 CI 包，不能冒称最终精确源码安装包验收。随后新版本实际认证就绪失败的注入也通过：旧版本标记保留、原配置/配对哈希不变、原服务重新认证；日志 `.state/linux-vm/current-readiness-rollback-acceptance.log`。

`c7258f5` CI `51659919081` 的 Linux 通过，Windows 在 Linux 日志格式单测失败：校验误用宿主 Windows path 规则。改为明确 POSIX 路径解析；没有跳过该跨平台格式校验或降低条件，修复后的 CI 仍需确认。

两个后续 Android 性能实验均已撤回：按 UI traversal 之后提交视频（`f6f1b267-ceb9-448e-a68c-98f0a02006da`）P95 18.783278 ms，126188 ms 实际呈现 28.9489 fps；Android 34 Surface alpha 调暗（`3f99bd2f-f26b-4ace-8d23-eee05144e5b0`）P95 24.732282 ms，126126 ms 实际呈现 29.0820 fps。两轮均无五秒级冻结、无原生模式丢失，但均未达到严格交互门禁。证据分别为私有 `.state/ui-phase-product-native-*`、`.state/surface-scrim-product-native-*`，不能作为发布通过记录。

另补独立登录顺序验收：自有 Ubuntu VM 关闭测试用户 linger，在 `new-moved` 检查点强制重启；只通过临时 root SSH 检查，确认没有 `/run/user/1000/bus`、没有 X98、user@1000 未启动，网络服务已就绪且工作服务保持待登录注册。之后真实普通用户 PAM 登录，工作服务自动启动并认证，配置/配对哈希不变。临时 root authorized_keys 及 linger 已恢复；证据 `.state/linux-vm/before-login-recovery-acceptance.log` 和 `before-login-recovery-report.json`。这证明该自有 Linux fixture 的登录顺序，不表示 Windows 登录前交互桌面或所有显示管理器支持。

VP8 优先的解码对照实验也失败且撤回：运行 `a713c175-83a0-433a-b0f8-4e3405984f4b`，P95 22.931727 ms、P99 33.407609 ms、长帧 1.27551%；126261 ms 实际呈现 29.0034 fps，无五秒级冻结/模式丢失。证据 `.state/vp8-first-product-native-*`。Android 源码恢复原始实现，再构建并计划轻量图形跟踪；没有放松门禁。

元数据耐久复核增加系统/用户启动链接目录 fsync 和 chrome-sandbox 模式变更后的文件 fsync。当前辅助程序再次通过坏哈希、路径越界、不完整包与完整 CI 包更新；六个真实硬重启点全部通过，额外覆盖提交后旧备份的 libffmpeg/ICU 文件已清理后断电，仍由已认证新版本完成恢复。日志 `.state/linux-vm/final-fsync-six-phase-interruption.log`，脚本 `scripts/test-installed-linux-update-interruption.py` 要求显式自有 VM 开关和已核验归档哈希。

同版还通过登录前只有网络、登录后实际工作服务认证的重验；可复用入口 `scripts/test-installed-linux-before-login.py`，私有日志 `.state/linux-vm/final-fsync-before-login.log`。脚本拒绝非预期初始 linger 状态，并恢复临时 root SSH 公钥配置，防止测试改变用户登录策略。测试归档 SHA256 `a63fabab87ff8864239b9c5df4895ab15818cd9874424121a81acac7ef928848` 是旧 `07cf41d` CI 包，不表示当前源码最终安装包。

`ae07ffb` 的 Linux/Windows CI `51661231550`、`cfefa00` 的 CI `51662287982` 均通过。当前元数据补充仍需新精确提交 CI。

弹层阴影取消实验 `3d31dad6-e362-4f89-92ee-d03c0ae84ffd` 失败后撤回：P95 21.530463 ms、P99 33.423163 ms、长帧 1.27551%，126170 ms 实际呈现 28.9530 fps、无五秒冻结及模式丢失；证据 `.state/flat-sheet-product-native-*`。轻量 gfx 跟踪的原始构建 `b2d4298e-38cb-4330-9873-43dbaab0f603` 也未通过，P95 18.633292 ms；跟踪 `.state/owned-gfx-minimal.perfetto-trace` 仅供诊断，不代替未跟踪验收。

Surface 内容帧率提示实验 `89f2da62-9c9a-44ef-adfd-09fd837eea93` 失败并撤回：P95 22.577732 ms、P99 33.455078 ms、长帧 1.27551%，126133 ms 实际呈现 29.0249 fps，无五秒冻结/模式丢失。证据 `.state/surface-frame-hint-product-native-*`。没有把系统刷新率、阈值或动画改为更容易通过的配置。后续继续使用原始 Android 源码诊断。

更新签名清单验证模块已加入：独立 Ed25519 验签后解析受限发布身份，校验目标平台/架构/渠道、递增序列、时间窗、源码提交、归档大小/SHA256 和本仓库 HTTPS Release 地址；含篡改/不同签名者/过期/降级/错目标等负向测试，电脑端当前 37 项通过。它还没有正式发布者信任根、受保护的已安装序列、发布签名工具或特权更新入口接入，因此不能称自动更新安全链已完成。实现边界记录于 ADR 0004。

## 本轮继续实施

精确提交 `96386d39eef3b9d13645c6fedd8c642efc5320f7` 的 Linux/Windows CI `51664442265` 均已成功。继续保留发布锁；进度询问不作为停止指令。

更新下载准备已实现并通过 43 项电脑回归：先验签、受限 HTTPS 重定向、限长流式下载、SHA256/大小核验、取消与超时、失败清理以及保留已有文件。验证了篡改、截断、超长流、连接失败、外站重定向和取消；这些是下载准备单测，不是已接入特权安装器或完整更新 UI 的验收。日志 `.state/desktop-update-download-tests.log`。

视频 EGL 缓冲区按解码尺寸限制的实验 `09fcad58-8afb-4e83-b963-407caed4dde9` 失败并撤回：P95 21.840684 ms、P99 33.735472 ms；126108 ms 持续解码 29.05446 fps、呈现 29.01481 fps，无五秒冻结或原生模式丢失。原始证据 `.state/fixed-buffer-product-native-*`。没有将耐久成功替代严格交互失败。

发布者签名模块及显式离线签名 CLI 已补充：直接读取实际受限归档计算大小及 SHA256，拒绝读入期间变化和非法发布身份，使用客户端同一验证策略复核输出；不生成或导出正式私钥。电脑端当前 45 项测试通过。正式信任根部署、受保护序列与特权安装强制验证仍未接通。

原生视频按显示刷新窗口提交的实验 `604ee15d-dfce-48da-91a2-d391d62571ea` 失败并撤回：P95 19.607273 ms、P99 24.027239 ms；126078 ms 解码 28.91067 fps、呈现 28.94240 fps，无五秒冻结或原生模式丢失；证据 `.state/display-window-product-native-*`。后续独立 raster 视频呈现方案仍在实验，未计入通过结果。

Linux 签名更新特权入口已接入并完成自有 VM 实测：坏归档、同序列替换、降级、更新中 new-moved 真实硬重启回滚、同清单重试成功、已安装重放拒绝，配置/配对保留。报告 `.state/linux-vm/signed-update-report.json`，夹具归档 SHA256 `91f42e799a77b5d45fe4132d32a56a205be38d5ba2fdc4360d7cdc4b96a5ceaa`。该归档是旧精确包加当前辅助源码及独立测试策略，不是最终产物。正式公钥已固定在源码，私钥只保留在仓库外用户私有目录；测试签名不使用正式私钥。

电脑端 53 项回归通过。更新页选择/取消和原工作服务 IPC 实际 Electron 检查通过；后续新增 1180/800/620 宽度布局检查仍在重跑。图形更新页到系统提权/应用重启的端到端流程、Windows 签名流程、启动状态恢复及清理仍需继续实现和验收。交付锁保留。

独立 raster 解码/呈现试验 `cdcf01a5-43db-4f86-a915-d51da90d73a4` 同样失败并完整撤回（含 JNI 与构建配置）：P95 24.162017 ms、P99 36.178283 ms；126193 ms 解码 29.02697 fps、呈现 29.00319 fps，无五秒冻结/模式丢失。像素颜色、奇数尺寸、填充 stride 与非法边界 2 项原生单测通过，但不构成交互通过。原始证据 `.state/raster-product-native-*`，候选源码仅留私有实验归档。

验收模拟器另装于私有测试目录升级为官方 37.3.10，未更改用户 Android SDK 工具或清空原 AVD/网络身份。相同 Android 原始实现的新构建在该环境运行 `c076792c-1f55-4ca8-b488-d85470782943` 仍失败：P95 21.219052 ms、P99 33.413473 ms；125976 ms 解码 28.94996 fps、呈现 28.97377 fps，原生无丢失/冻结。门槛和 1080×2220、60 Hz、NVIDIA 硬件 GLES 条件保留。证据 `.state/emulator-37-product-native-*`；这不是性能修复。

Windows 已接入签名更新特权验证、受保护序列与精确归档大小/SHA256，采用有界本地归档句柄防止无界复制。实际 VM 首先揭示暂停时钟滞后导致清单未来时间拒绝；只对自有 VM 同步宿主时间，未放宽清单校验。随后发现 GUI 子系统 Electron 通过 PowerShell `&` 不能可靠等待/取得退出码，改为 ProcessStartInfo 显式等待和捕获响应。

修复后的 Windows 签名 VM 验收通过：错误大小、同序列替换、签名降级、new-moved 真实硬重启回滚、同一已授权清单精确重试成功、完成后重放拒绝、身份/配置保留。报告 `.state/windows-vm/signed-update-report.json`，夹具 SHA256 `bc4a59e1a28c70af7f08122728add22bff665b9a566e3d12d85c6a5746c09aba`；仍为旧精确包和当前辅助源码/测试策略的混合夹具，不是最终源码包。Windows 真实内嵌网络入网确认仍未完成。

更新准备缓存新增重启后的验签、文件大小与实际 SHA256 复核；失效/丢失缓存要求重新准备，已安装的签名版本清理旧缓存，不能恢复为可安装更新。电脑回归现为 56 项通过，实际 Electron 更新页选择/取消及原服务 IPC 重验通过。下一步继续验证更新进程异常退出的自动恢复以及最终图形交接/重启体验，不能把已有断电重启证明当作这些场景的替代。


## 持续视频与自愈续验 — 2026-12-25

电脑更新器加入不重启的周期恢复，Linux 六个进程强杀点及六个外部硬重启点通过。Windows 五个强杀点已验证服务、正确版本、身份、配置及恢复任务清理；重启分类随后发现 VM 的 LastBootUpTime 会随校时移动，BootEnvironment GUID 在 warm reset 后也可能不变。现使用最新内核启动事件 RecordId 和持久 BootId 双重核对，配合真实 QMP 确认，并刷新验收收据/检查点。staging 的强杀与硬重启新判据均已通过，其他中断回归继续；详见 ADR 0004。上述夹具仍不是最终精确源码包。

Android emulator 37.3.10 上的 swapInterval=0 实验 `7e3838ec-9f23-4f64-9a95-1cc469538026` 失败，P95 17.954148 ms、P99 20.711231 ms、>33.3 ms 0.188324%、无丢失回调；125959 ms 期间实际呈现 28.9856 fps，无冻结/模式丢失，源码已撤回。证据 `.state/emulator-37-async-swap-product-native-*`。

将 EGL 呈现时间统一为手机本地单调时钟的实验 `80081e2c-bb33-4a73-8e53-aa8d5e258926` 也失败：P95 19.581273 ms、P99 29.101601 ms、>33.3 ms 0.763359%、无丢失回调；125982 ms 期间呈现 28.9724 fps，无五秒冻结/原生模式丢失，最大 PSS 134063 KiB。源码已撤回，证据 `.state/local-presentation-product-native-*`，不能把视频耐久正常当成交互门禁通过。

去除主线程 RenderSynchronizer 且关闭第二层 swap 节拍的实验 `4fa54637-7cf3-4900-a345-9c5ced5731a8` 失败：P95 20.244653 ms、P99 30.922220 ms、>33.3 ms 0.934579%、无丢失回调；125945 ms 期间呈现 29.0206 fps，无冻结或原生模式丢失，最大 PSS 133865 KiB。源码已撤回，证据 `.state/independent-presenter-product-native-*`。下一项有界、错开 UI 截止期的视频呈现实验尚未通过，不纳入交付源码；源视频帧率、动画与性能门槛均不变。

## 扩展硬重启矩阵续跑结果

Windows 新启动判据下 services-stopped、old-moved、new-moved、committed 四个实际外部硬重启场景已逐项通过。每项均核对 Kernel 启动事件与持久 BootId 变化、认证就绪、网络运行、身份及配置不变、恢复任务与事务目录清理；提交前恢复旧版本，提交后保留新版本。日志 `.state/windows-vm/boot-record-hard-reset-expanded.log`。此前 staging 独立检查仍单独留档。此处使用验收变体，不是最终精确 CI 包证明；图形更新生命周期与最终包验收仍未完成。

续接时确认 Windows 故障回归完成后，两台自有 VM 已暂停，再运行 Android 分相位呈现实验，避免同时执行硬重启负载。该 Android 实验仍在测试，不能记为性能通过。发布锁保留。

分相位呈现实验 `f356bcc8-7d0d-49dc-9fc9-0ef35cdb5097` 最终失败：交互 P95 18.284595 ms、P99 21.184544 ms；持续 125993 ms，实际呈现 28.922241711841135 fps。候选源码及逐帧证据私有归档为 `.state/phase-separated-presenter-*`，实验已撤回。逐帧数据主要延迟在交换缓冲和 GPU 完成阶段；不能仅凭此断言所有设备的根因。复核历史记录发现 Surface 帧率提示已有失败实验，因此没有重复执行该方案，候选修改也已撤回。下一步恢复基准构建，并验收当前精确 CI 产物；不降低源帧率、动画或门槛。

基准源码恢复后重新构建优化主包与测试包，并以保留数据的方式安装到既有自有模拟器。七组核心套件共 26 项再次通过，实际报告按运行目录独立保存。电脑端 56 项回归再次通过。当前提交 `5aeb890c9140e7183464408f6aa79f5fd66d8de0` 的 Linux / Windows CI `51678473538` 已核对成功，Windows 完整打包产物正在下载用于真实安装验收。

发现并修复电脑更新界面竞态：原生文件选择仍待处理时，300 ms 状态轮询会重新启用准备按钮。按钮现在分别保留异步操作占用与业务可用状态，轮询不能覆盖占用；操作结束也不能覆盖业务禁用。实际 Electron 隔离显示 `:98` 检查包含保持选择窗口待处理跨越多轮轮询、取消后重试及安装入口仍禁用，并复验原服务 IPC 和三种宽度的按钮布局，全部通过。日志 `.state/companion-ui-pending-dialog.log`。这是开发源码界面验证，仍须对应精确包的完整验收。

## 精确 Windows 包及界面竞态续验

已下载 CI `51678473538` 的完整 Windows 产物，对 46 个安装器、服务和适配器源文件按 `.gitattributes` 的 LF / CRLF 规则逐字节核对，未把源码补丁混入该归档。重新封装用于 VM 传输的 ZIP 为 471633634 字节，SHA256 `bb42044300829d1ba390a08a4cca0768cf2c2d6ea2183c19d073d610b9615957`，来源提交 `5aeb890c9140e7183464408f6aa79f5fd66d8de0`。

该精确包在自有 Windows VM 实际更新成功，认证就绪，配对身份及配置哈希不变。随后完整有界进程崩溃恢复通过：三次自动恢复、第四次耗尽预算后保持停止、显式重启恢复、身份保持。日志分别为 `.state/windows-vm/exact-5aeb890-update.log` 与 `exact-5aeb890-recovery.log`；本次不是签名发布路径、全部断电矩阵或 Windows 实机验收。

更新界面的新回归还使用旧实现作负向对照，准确拒绝待处理文件选择被轮询重新启用的旧缺陷；修复和回归已推送 `52e4ca25e4f73676ba72f8d57274f6fb9cff0ccc`。该提交的 Linux CI 已通过，Windows CI 仍在执行；以上精确 5aeb890 包不包含这次界面修改。

下一项 Android 交互预算实验正在运行：面板/工具栏动画时优先控件，被遮挡桌面仍持续呈现，面板收起后恢复原呈现预算，采集和解码不降帧。仍须以原始完整交互及持续像素测试判定，不把调度方案本身当作修复证明。

交互预算实验 `c9650530-7315-440b-b70f-3f15f6fd9d17` 最终失败：P95 19.013743 ms、P99 39.156346 ms、超过 33.3 ms 为 1.5180265654648957%，丢失回调为 0；125915 ms 持续期实际呈现 28.495413572648214 fps，无五秒冻结或原生模式丢失。候选源码和证据归档 `.state/interaction-budget-*`，三处候选修改均已撤回，恢复原始连续呈现逻辑；未降低任何验收门槛，发布锁仍在。

恢复基准源码后，优化主包及测试包重新构建成功。本次重建 APK 的完整哈希与上轮不同，因此没有复用上轮通过结论；重新安装并完整执行七组核心回归，26 项再次通过，记录 `.state/post-interaction-baseline-core.log` 和对应独立 report。Windows 安装中 exe、app.asar、服务入口、安装/更新/恢复脚本及运行时 manifest 七个关键文件均与下载的精确 CI 产物哈希相同，记录 `exact-5aeb890-installed-hashes.log`。

界面竞态修复提交 `52e4ca25e4f73676ba72f8d57274f6fb9cff0ccc` 的 CI `51681758382` 现已核对 Linux / Windows 均成功。发布锁仍在；当前明确下一步是重新设计并定位持续原生视频下的 UI 合成瓶颈、完成图形更新交接生命周期及真实内嵌网络最终签名验收，不能以本轮通过项替代这些未通过项。

## Windows 与 Android 真实内嵌网络续验

用户确认后，临时 Windows 节点已实际加入私有网络。宿主到该节点的真实连接使用 DERP(hkg)，没有替代成宿主的外部 Serve。首次 HTTPS 连接实际失败；受限 LocalAPI 诊断返回 `no TailscaleVarRoot`。根因为上游仅按原 Tailscale 目录名推导证书根目录，重命名后的产品目录未被识别。现修复此推导，并隔离日志、日志迁移和默认策略目录，避免使用独立 Tailscale 应用的路径。

实际 Windows Go 测试验证默认产品证书根目录、显式目录保留与外来目录不推导。修复后的核心实际完成 DNS 证书申请，真实校验证书的 HTTPS 返回 HTTP/2 200。最终候选核心 SHA256 `b2a3743b138aad4d9436b0888db90d001ace9922b8d397d66647e3520dc1a7c0` 已安装到自有 Windows VM，服务重启后保留原网络身份和证书；重启瞬间一次读取为 NoState，稍后复测为 Running。这个安装包含候选核心及更新后的运行时哈希，不能继续称精确旧 CI 包。

Android `EmbeddedWindowsNetworkTest` 已真实通过：实际 VPN transport、Windows HTTPS 信任校验、应用配对与认证状态、停止隧道后重新启动、Android 地址身份保留及再次认证访问。运行耗时 13.89 秒，日志 `.state/windows-vm/android-windows-network-restart.log`。此项独立验证网络，不代替 Windows 实际 Codex 任务或视频输入验收；原历史测试仍因自有 Windows VM 没有配置桌面 Codex 上下文而失败，不伪造历史或模型结果。

电脑端 HTTPS 启用现在等待真实产品 health 与可信证书就绪，使用核心 IP 路由并保留证书域名/SNI；首次证书等待最多两分钟，失败保留转发配置供重试。当前源码模块在实际 Windows 核心上返回 `httpsReady:true`，记录 `.state/windows-vm/verify-private-ready-candidate-retry.log`。电脑 60 项回归通过，包含真实 TLS 的不可信证书、错误域名、503、超限响应和总超时检查；配置失败重试不覆盖原转发。

本轮仍保留交付锁。下一步取得这些改动的精确源码 CI 产物，继续原生视频严格性能、图形更新生命周期、Windows 原生媒体和实际 Codex 验收；已通过网络专项不代表整项交付。

## 原生遮罩失败实验与 Windows 图形交接续验

网络修复提交 `aaf0b8d4a73c97582f977d5df53b522acab729b2` 的 Linux / Windows CI `51707511243` 均成功，包含 Windows 原生 Go 状态根目录测试。完整 Windows 精确产物正在下载，不将进行中的下载算作实际包验收。

独立原生 Surface 遮罩的透明度、透明像素格式和缓冲区透明绘制三次候选均未通过持续桌面实际像素检查，没有进入性能验收。失败截图显示桌面区域被遮挡；候选已全部撤回，私有归档 `.state/native-scrim-rejected/`。没有用持续解码替代可见画面或降低门槛。验收脚本现在为每次尝试记录独立 runId、源码/安装 APK 身份，并在功能失败时保存当次实际屏幕，提前删除旧失败截图防止误归档。

恢复基准后重新构建/安装，七组 Android 核心共 26 项再次通过，记录 `.state/post-scrim-baseline-core.log`。电脑端当前 64 项回归通过，真实隔离 Electron 服务操作、待处理文件选择和三种宽度布局检查通过，记录 `.state/windows-handoff-desktop-tests.log`、`windows-handoff-companion-ui.log`。

Windows 图形更新新增独立 SYSTEM 任务交接、受保护收据、UI 交接身份持久化与原用户重启。实际 VM 首次暴露短路径规范化差异，后续暴露 PowerShell 5.1 将 .NET File.Replace 的 null 备份路径转换为空路径；已修复。错误签名与四组非法输入实际拒绝，原身份/网络保留、临时任务清理通过，记录 `.state/windows-vm/verify-handoff-final-negative.log`。后续路径/命令长度边界补充仍需对应最终包重验。

合法签名候选更新初次因已暂停 VM 时钟滞后十四分钟被拒绝；仅校准自有 VM，未放松签名时间校验。复测完成真实 SYSTEM 更新、原用户 GUI 重启、配置/身份保留、实际服务认证及两个临时任务清理。日志 `.state/windows-vm/verify-handoff-positive-clock-retry.log`。候选归档为旧 `5aeb890` CI 包加当前核心/辅助源码与独立测试策略，SHA256 `8b6f3497473cfdf41224fa42b954b6e452c3f076b99ff3acb7267a2c6ee44390`，429073174 字节。该结果不是当前 main.mjs 精确包的完整 UAC 图形验收，也不覆盖最新开机触发和状态重开全部场景。

更新后 Windows 网络身份/证书继续保持，实际 HTTPS readiness 通过。Android 内嵌 VPN → Windows HTTPS 配对/停止重启再次通过，13.393 秒，记录 `.state/windows-vm/android-windows-after-signed-handoff.log`。发布锁保留；剩余严格流畅度、最终包跨平台/图形/媒体/实际 Windows Codex 及测试设备清理继续。

## 精确网络修复包与后续交互实验

`aaf0b8d` 完整 Windows CI 产物已下载，对 46 个安装/服务/适配器源文件按 Git EOL 规则逐字节核对一致。传输 ZIP 为 471636377 字节，SHA256 `90a113d1579579a61e289b6294719a0db7349ba5cfaa2a0361e23de93bff91eb`。该精确包在自有 Windows VM 实际安装并认证就绪，身份/配置保持；安装模块实际 HTTPS readiness 通过，Android 内嵌 VPN 的证书校验、配对、停止重启再次通过，12.775 秒。日志 `.state/windows-vm/exact-aaf0b8d-update.log`、`exact-aaf0b8d-private-https.log`、`exact-aaf0b8d-android-network.log`。安装后核心来自该 CI 产物，不再混入此前交叉构建候选核心。

Windows 更新交接提交 `d1e8092` 的 Linux / Windows CI `51711728506` 均通过，完整 Windows 包正在下载。这不是更新交接最后精确包的实际验收。

视频 RGBX_8888 缓冲区匹配实验 `e68207db-3c8b-4d62-93b0-29dfe328a432` 未通过：P95 22.050069 ms、P99 34.529561 ms、长帧 1.6791044776119404%、丢失回调 0。126055 ms 耐久实际呈现 28.93975 fps，无五秒冻结/原生模式丢失，峰值 PSS 135904 KiB。候选已撤回，证据 `.state/rgbx-product-native-*`。基准源码重建/安装后已再次完成上述真实 Android 网络专项。

下一项候选使用真实 Activity FrameMetrics 完成通知协调视频提交，有界八毫秒等待与最新一帧队列；保持视频、原动画和全部门槛。它仍在构建/验收，不计入已通过实现或发布结果。两台自有 VM 在性能运行前暂停，避免引入 VM 负载。发布锁继续保留。


## 用户批准本轮 P95 例外（2026-12-25）

用户明确接受运行 `42527283-44a3-4e64-be46-00d029c86f2b` 中 P95 18.753658 ms 与原 16.7 ms 门槛的差距，解除该轮仅 P95 的阻断。P99 23.8242 ms、>33.3 ms 0%、126044 ms 期间实际呈现 28.8471 FPS、无五秒停流/原生丢失。原始失败报告保留，不改写成原门槛通过，不自动放宽其他构建。

已恢复该运行所对应的 FrameMetrics 完成通知协调候选源；私有证据和源码哈希位于 `.state/approved-performance-42527283/`。TextureView 实验仅完成构建、未安装测试，已归档并撤回；不纳入交付。接受的候选仍须核心、故障、布局和最终匹配签名包验证；其他交付项及 `.state/delivery-hold` 保留。


## Ubuntu 优先续验与接受候选回归

用户将 Android → Ubuntu 作为优先交付场景；Windows 性能可放宽不超过 20%，未验证功能仍独立记录。Windows 自有 VM 已暂停，Ubuntu VM 已恢复，用于最终包及内嵌链路验收。

接受的 FrameMetrics 协调实现重建并安装后，七组核心 26 项、任务/历史/多电脑隔离、RFB 握手、实际恢复、生产网关文件/浏览器工具及手机 force-stop 回归全部通过。入口八组×21状态、桌面八组×7状态、四种媒体故障、实际 UDP 丢包画质恢复以及真实本机 Codex HTTPS 标记任务均通过；原始日志 `.state/approved-native-functional-regression.log`、`approved-native-layout-and-faults.log`。紧凑/最大字体图库已视觉检查；仍需剩余图库及最终签名在线构建。

Windows d1e8092 精确 CI 包核对 48 个源码文件一致，ZIP SHA256 `c20b5595c8331d1b824c87d8b63f5a8d7afdf093787179a6295ef9520d8eb290`、471645250字节；实际安装、认证、配置与身份保持、内嵌 HTTPS readiness通过。未将其当作 Windows 完整任务/媒体/GUI升级验收。官方 Codex MSIX正在下载，后续 Windows工作适当延后。

Ubuntu 自有 VM 验收发现持久化注册文件在 restrictive umask 下成为 root:root/0600，原用户桌面无法读取。写入器现在在发布前显式设置调用方指定模式，秘密状态默认0600保留。实际独立子进程 umask0077回归通过；84项根测试及64项电脑回归通过。候选补入自有VM并使用该写入器重写原注册内容后，实际普通用户安装服务接入、暂停/配置/恢复、重启及配对保持再次通过。该VM包含候选源码，尚不是最终精确CI包；Ubuntu内嵌网络为NeedsLogin，真实公网/媒体验收待临时节点授权。

## Ubuntu 精确包与签名客户端续验

提交 c264d39 的 Linux/Windows CI 51717134649 均成功。Linux 完整归档 SHA256 `566c8db4c5ffefc111d7f597fc70362bdb91a31c94fb4c49c99b7185c859cdae`，53 个源码文件按 Git EOL 规则一致；实际升级后认证就绪、身份保持、注册文件 root/0644，普通用户服务接入和实际 Electron UI 接入通过。证据 `.state/ci-c264d39/linux/provenance.json`、`.state/linux-vm/exact-c264d39-update.log`、`exact-c264d39-installed-ui.log`。

用户当场确认后 Ubuntu 临时节点实际接入。第一次授权恰逢升级核心重启而未落盘，使用同一节点重试后实际 Running、100.81.188.39，宿主实测 DERP(sin) 309/147 ms；重启后身份保持且从 Starting 转为 Running。公网可信 HTTPS 实际 health 返回正常，宿主当前 DNS未接管，验证使用显式 IP 路由并保留域名/SNI。电脑自身 HTTPS 就绪探针未通过：netstack 核心不创建本机内核 Serve listener，直接访问自己的私有地址无法命中服务。候选增加仅 PermitWrite、自己的数值地址、TCP/443、已配置 Serve 的 LocalAPI 内部连接，再执行原 TLS/域名/health 检查；不增加公网暴露、不允许任意目标。Go 真实负向测试及 Node 真实升级通道 TLS（不可信证书、外来域名、503、非升级、超时）通过，实际 VM 候选仍在验收，不能称最终精确包。

签名 release APK SHA256 `33e52d62c80263ceffe67c573e9984c5dbc2c0b58ffba71db56a64566e8dc539`，202127968 字节，启动不依赖 WebView。自有5558通过保持TLS校验的180ms/262144bytes/s代理实际配对并加载开发机历史。实际原生创建页已接收标记任务 `01a2ab63-48da-7451-8960-5be958170686`，后续界面回执检查因自有模拟器内存压力/ADB失败中断，尚不能计入完整任务闭环通过；ASCII测试路径为允许根目录内自有目录的/tmp别名，没有扩大正式服务权限。临时目录与测试任务待最终清理。

## Ubuntu 自身 HTTPS 与 Android DNS 恢复修复

受保护 LocalAPI 自身 HTTPS 通道实际验收已通过。修复 HTTP ServeTLS 将连接交给处理协程后提前关闭管道的问题；仍限制 PermitWrite、自有数值地址、TCP/443、已配置 Serve，并保留完整 TLS 信任和域名校验。实际 VM 返回 `httpsReady:true`，证据 `.state/linux-vm/self-https-lifecycle-fixed.log`；Go 真实负向测试通过，电脑 68 项回归通过，根测试 84 通过、2 跳过。当前 VM 包含候选核心，仍需新提交精确 CI 包替换。

首次 Android 连接暴露私有节点加入后 DNS 更新竞态。HostGateway 仅对请求发出前的 UnknownHostException 作有界重试；不重放已发送请求的模糊失败，保留取消。Java 构造方法兼容已修复，benchmark 与 instrumentation 构建通过，DNS 两项实际 Android 回归通过；实际 Android 内嵌 VPN 到 Ubuntu 可信 HTTPS、配对、停止/重启和身份保持再次通过。证据 `.state/native-dns-recovery-instrumentation.log` 与 `.state/linux-vm/android-ubuntu-dns-fixed.log`。此前签名 APK 不包含此修复，不能作为最终候选。

实际 Ubuntu 媒体验收机补齐 X11 输入/分辨率依赖，使用自有 :98 的 1920×1080 动态目标；跨内嵌 VPN 原生视频、实际像素触摸、同租约兼容切换、前后台与画质的专项正在验收，未提前计为通过。发布锁仍在。手机官方 DeepSeek/GLM 密钥真实调用待用户提供私有凭据文件；协议模拟测试不能代替官方 API 验收。

## Ubuntu 跨机媒体、完整重启与签名任务闭环

实际 Android 内嵌 VPN → Ubuntu 内嵌网络原生媒体专项通过，63.915 秒；729 个实际合成像素变化，直接触摸改变隔离目标颜色，同租约兼容/原生切换、快速切换、前后台恢复通过。清晰/均衡/省流实际呈现 29/22.4/11.6 FPS，视频宽度 1920/1280/852。16:9 图像在480像素高度约束及偶数对齐后为852，修正此前错误的854预期；未改变编码或性能阈值。证据 `.state/linux-vm/android-ubuntu-native-media.log` 与 `android-ubuntu-native-media-result.json`。

自有 Ubuntu 完整重启后内嵌网络自动恢复，可信自身 HTTPS 就绪，配置及配对身份哈希保持；证据 `.state/linux-vm/embedded-network-reboot-result.json`。此项使用含候选核心的安装，仍待最终精确 CI 包重验。

DNS 修复签名 APK `3a257dc1ed822d75419a6d932da87d34b68cbbbd38475181c4a7cdaf1996a025`（202127968字节）实际禁用 WebView 的首次启动/重启、可信 HTTPS 配对/历史及原生 UI 创建并读取真实标记任务 `01a2ab85-5d29-7960-9504-eacd9cb85229` 通过。首次 UI 自动化进程因内存被杀，保留失败记录；恢复原已接受任务，没有重发。入口位于长表单顶部导致脚本不能向下滚动找到，恢复向上滚动后任务结果读取得到验证。七组26项核心回归第一轮手机完成状态超时，单独复测与完整复跑通过，失败日志保留。

进一步修复真实操作体验：将成功回执和“打开已创建任务”置于提交区，并自动滚动显示。新的实际触摸回归不调用 performScrollTo 找成功按钮；旧安装负向对照在显示断言处失败，新安装通过桌面及任务两项。证据 `.state/task-receipt-negative-control.log`、`.state/receipt-negative-RemoteTaskInteractionTest.log`、`.state/task-receipt-visible-interactions.log`。benchmark、测试和 release 构建通过，新签名 APK `81033093b79ae24a035a9b692b4aeee398fb5ba9147afef327ad9605f4112bba`（202127968字节）尚待在线重验，不复用上一个签名包结论。

Windows CI 卡在新增 TLS 测试的 Unix socket fixture；改为本机命名管道并显式处理监听错误，Linux 10项专项和68项电脑回归通过。旧 CI 的 Linux成功、Windows未完成，已取消过期运行；新提交需要独立 CI，不把取消视为通过。最终持续视频严格门禁、最终包精确安装/布局、官方手机API及清理仍未完成，发布锁保留。

十分钟耐久第一/二轮在前置交互分别 P50 18/25 ms 失败，未进入耐久，旧耐久记录被runId拒绝；没有复用旧证据。第三轮 `eab8032e-99d9-4f84-9b68-b23c91e119ce` 已进入十分钟采样，交互P50 7ms、gfx P95 19ms/P99 27ms；完整FrameMetrics P95 19.605157ms、P99 39.148929ms、长帧1.5267%，该轮不满足用户仅P95例外，不能作为通过。两台VM暂停、备用模拟器关闭、本任务闲置Gradle daemon停止；原SDK及原AVD身份保持。发布锁继续保留。

## 防火墙隔离及正式压缩包 JNI 修复

Windows 内嵌核心仍使用独立 Tailscale 的全局防火墙规则名，已在固定上游版本中按明确出现次数改为 TarsAgent-In / TarsAgent-Process，新增上游漂移拒绝与实际 Windows 原生子进程参数回归。69 项电脑回归通过；真实自有 VM 在候选核心启动和停止时创建产品规则并保留两条独立 Tailscale 名称的测试规则，随后清理测试规则。证据 `.state/windows-vm/firewall-native-command-test-final.log`、`firewall-isolation-installed-candidate.log`。提交 b747bda 的双平台 CI 51729438734 均成功。完整 Linux 归档 SHA256 `6516c521558d956d0c0ca8de0777912dda7cc2d077a66c67892f64d1d5ed8d40`，53 个源码文件按 Git EOL 规则一致；尚未在 VM 替换此前的精确 a0422dd 基线。

精确 a0422dd 包已在 Ubuntu VM 升级，配对身份保持，普通用户服务暂停/配置/恢复与自身可信 HTTPS通过。完整重启自动恢复内嵌网络并保持配置/身份；实际 Android 内嵌 VPN 视频与触摸复验通过。第一次复验在测试主体返回成功后因宿主模拟器 xcb 多线程断言退出而丢失最终输出，保留失败并重启原 AVD 后复验，不复用旧测试成功输出。证据 `.state/linux-vm/exact-a0422dd-*`。两台自有 VM 完成这轮专项后正常关机，后续精确最终包仍需重启重验。

十分钟视频运行 f3c38f46-ea92-4787-be8d-13fd9eacac17 实际呈现 29.1583 FPS，无五秒停流或原生丢失，峰值143808 KiB；交互 P95 21.319548 ms / P99 29.594681 ms / 长帧0.2551%，P95 超出用户批准的具体例外。真正硬件 Vulkan 对比 1a0144d4-ce7e-4f8b-a2d0-384125ddbdd2 为 P95 20.816631 ms / P99 45.190462 ms / 长帧2.5773%，更差，已恢复原 OpenGL。独立原始证据 `.state/task-receipt-gl-f3c38f46/` 与 `.state/task-receipt-vk-rejected-1a0144d4/`；均不作为通过。

签名 81033093 包完成无 WebView 首次启动、可信 HTTPS 配对与真实任务闭环，但首次进入远程桌面触发 JNI_OnLoad 崩溃：正式 R8 删除了 WebRTC 动态调用的 org.jni_zero.JniZero。benchmark 保留全部类，因此未暴露。现显式保留实际原生入口，新增精确 DEX 类定义/方法校验；旧签名包负向对照准确失败，新签名包通过。修复提交 ebb388d；CI 51731052369 仍在执行。

新签名 APK SHA256 `d3ab68d3c9b24e6e035603061ba6ba9d9c8f204b7a1df6bf416800a076cb6b52`，202127968 字节。实际禁用 WebView 下 WebRTC 初始化、可信 HTTPS8443 隔离桌面、全屏隐藏/直接触摸/键盘弹层/退出通过。首次系统全屏提示需由验收工具关闭；此前点击留白的负向像素复核为0变化，修正到真实目标后29142像素改变。新增可复用 `scripts/test-native-release-desktop.mjs`；证据 `.state/jni-bridge-signed-desktop-reusable.log`、`.state/native-release-desktop/`。新包首次启动/重新配对、当前 benchmark 性能与最终精确包仍待后续检查；手机官方 API 密钥未提供。发布锁保留。


## 6162ed2 精确 Ubuntu 包与关闭动画续验

提交 `6162ed2877d5398397081215db21de19787d4446` 的 Linux / Windows CI `51731817833` 均成功。Linux 完整 ZIP SHA256 `38b1834c965af405fbc035c9d7d4012cefc7d2bc50efadfa31011da725d8ce34`；内部 Linux 归档 SHA256 `29f2b4f1934df7a36108156f14b68b4ac25eea7fb318a86b05b3a7d3959261e4`，53 个源码文件按 Git EOL 规则一致。自有 Ubuntu VM 实际升级、认证就绪、配置/配对身份保持、服务暂停/配置/恢复/重启及可信自身 HTTPS 通过。随后实际完整重启，内嵌网络和可信 HTTPS 自动恢复，原配置/身份保持；证据 `.state/linux-vm/exact-6162ed2-network-reboot.log` 与 `embedded-network-reboot-result.json`。Windows 完整包仍在下载，不记作已安装。

前一次关闭系统动画桌面图库崩溃发生在 Compose 销毁 SlotTable 时，可能掩盖原始异常。新增独立原始错误保存，不改产品动画、不绕过断言。重建 benchmark / instrumentation 后关闭动画专项通过；随后完整 8 组×7 状态图库全部通过，记录 `.state/reduced-motion-original-error-run.log`、`jni-bridge-final-desktop-layout-retry.log` 与 `desktop-client-layout/report.json`。保留原始失败，不将复测解释为已定位并修复间歇性框架异常。紧凑/最大字体/Xiaomi 比例/横屏及关闭动画截图已视觉审查。

视觉审查另外发现退出全屏后深色桌面上的系统状态栏使用深色文字，降低可读性。当前候选为桌面设置浅色状态栏图标，导航栏按深色桌面/浅色弹层切换，并在退出桌面后恢复原外观；正在构建与复验。根回归 84 通过、2 跳过；电脑端 69 通过。新增 `test-installed-ubuntu-native.py` 以安装 APK 哈希、可信 HTTPS 和实际内嵌 VPN 验证精确 Ubuntu 安装，尚待当前候选运行。

当前仍未交付，保留 `.state/delivery-hold`；持续视频性能、候选匹配签名包在线验证、官方手机独立 API 凭据验证及最终临时节点/测试聊天清理仍未完成。已向用户请求私有凭据文件路径，未索要聊天明文密钥。


状态栏候选 benchmark/instrumentation/release 构建成功。候选在精确 `6162ed2` Ubuntu 安装上完成 Android 内嵌 VPN → 可信 HTTPS/配对/停止重启及跨机原生媒体、实际触摸改变目标像素、同 lease 兼容/原生切换、前后台恢复及三种画质宽度专项；两项测试均通过。证据 `.state/linux-vm/installed-ubuntu-native-run.log`、`installed-ubuntu-network.log`、`installed-ubuntu-media.log` 与 `installed-ubuntu-native-result.json`。新签名候选私有存放 `.state/desktop-bars-native-signed.apk`，精确 DEX JNI 校验通过；未发布、未复用旧签名包启动结论。状态栏候选完整图库正在重跑。

Windows `6162ed2` 完整 ZIP 已下载，437818091 字节，SHA256 `bb1ffe7ac29d5c168d46df72226be4796cfe9fc3e692ddf598a13cc90ab9dbec`；53 个打包源文件与提交按 Git EOL 规则核对一致，证据 `.state/ci-51731817833/windows/provenance.json`。未将下载/源码匹配视为该包 Windows 实际安装与完整媒体验收。


状态栏修正后的完整 8 组×7 状态图库通过，`.state/desktop-bars-full-layout-fixed.log`。第一轮在启动第二台模拟器时因系统旧 ADB 与 SDK ADB 冲突中断，失败记录 `.state/desktop-bars-full-layout.log` 保留；修正测试模拟器启动 PATH 后完整重跑，不复用中断测试结果。签名测试新增显式等待 boot_completed，避免 ADB transport 先就绪但 PackageManager 仍启动中时安装/卸载失败。

当前签名候选 SHA256 `65ced6d3d0d3befc23d8405c4996b8af1491011bc11ebfc9e0ba55022b7004d4`、202127968 字节，首次启动/配置/文件/冷重启无 WebView 检查通过，`.state/desktop-bars-signed-startup-fixed.log` 和 `native-release-startup/result.json`。在 180 ms / 262144 bytes/s 保持完整 TLS 验证的代理上，原生 UI 配对并读取工作机历史，再创建专用标记任务并读取实际模型结果通过，`.state/desktop-bars-signed-online.log`、`desktop-bars-signed-task.log`。原生七组核心共26项再次通过，`.state/desktop-bars-core-regression.log`。精确签名桌面像素、十分钟持续性能仍在续验。

源码 `fafa3aaf465579f9aded37e051545e9e9f9282cf` 已推送 GitHub main，双平台 CI `51734701642` 正在执行。正式交付仍未完成；签名测试等待启动就绪的后续工具改动尚未提交。原已授权 Ubuntu 节点仍用于验收，无需重复授权。


签名 `65ced6d3` 的可信 HTTPS8443 隔离远程桌面直接触摸改变实际目标像素、全屏进入/隐藏/键盘/退出通过；日志 `.state/desktop-bars-signed-desktop.log`，实际当次截图时间为2026-12-25 13:56，位于 `.state/native-release-desktop/`。真实多模式嵌套显示器 :96 的分辨率切换、PNG尺寸、旧坐标拒绝、当前坐标点击、确认及未确认回退通过，`.state/desktop-bars-real-display-modes.log`。

签名专项后已恢复自有5558的代理/WebView设置并关闭该测试模拟器；移除仅测试用 HTTPS8443（正式443保留），停止自有媒体夹具、暂停自有Ubuntu VM。当前候选十分钟原生联合性能已启动，日志 `.state/desktop-bars-ten-minute-native.log`；未把进行中的耐久当作通过。fafa3aa 的Linux CI已成功，Windows仍在执行，Linux完整包正在下载。

`installed-ubuntu-native-result.json` 的那次 sourceCommit 是构建前 HEAD 6162ed2，APK包含当时未提交的状态栏候选；安装APK哈希明确保留，不将其伪称旧6162ed2 Android构建。脚本补充记录未提交状态及完整 tracked diff 哈希，便于后续独立核对构建身份。


## 显示节奏专项及模拟器 Xlib 崩溃

状态栏首个候选运行 `314a7a72-cb75-4e97-9649-d96ed1d46526` 在前置gfx P99 38ms失败，原始完整 FrameMetrics P95 29.202004ms / P99 42.983121ms / 长帧4.0816%。控制器复用候选 `e036722f-6ebf-45e2-8d3b-993a8c134a65` 仍失败，P95 26.258897ms / P99 38.428434ms / 长帧4.8469%；确认交互失败后主动中止耐久，不能算耐久完成。两者私有归档 `.state/desktop-bars-rejected-314a7a72/`、`remembered-bars-rejected-e036722f/`，未发布。

独立候选将 EglThread 的 RenderSynchronizer 从固定30Hz改为工作显示器刷新率（30..144Hz），采集仍<=30fps、队列仍保留最新帧，不复制视频帧。两分钟运行 `089e5f69-bd65-4bb8-af43-c35a23ff522d` P95 18.126446ms / P99 20.358867ms / 长帧0、丢失回调0；126167ms持续实际呈现28.94576FPS，无5秒停流/原生模式丢失，峰值141908KiB。原P95仍失败，新渲染器不套用原用户例外；不是可交付候选。证据 `.state/display-cadence-cold-089e5f69/`。

同一APK的ART speed预编译对照 `095b8336-0980-4069-adb1-452af79edc89` 在功能阶段被宿主模拟器XCB断言退出打断；没有可用交互结果，不能当成产品恢复/性能通过。宿主日志 `.state/jni-bridge-gpu-emulator.log` 明确包含XInitThreads未初始化的多线程提示。新增仅测试宿主使用的Xlib启动初始化辅助，不进入产品/手机；正用原AVD、原37.3.10模拟器、隔离NVIDIA :99恢复，保留原网络身份与APK，不请求用户复测。首次安装verify与cmdline speed编译条件分别记录，不能将后者当成首次使用。

fafa3aa双平台CI `51734701642`、ededffc双平台CI `51735687520` 全部成功。fafa3aa完整Linux ZIP SHA256 `6334aeb3162d762f84f5f3f2177d73b3b16e1df8f98879621324b4c34d45e440`，内部归档SHA256 `33b90d7cb325490c98d6bde5c89d96057b8df37f6b2bad79e58b8260677f93ee`；Windows ZIP SHA256 `482145b2bbdd65d871819ea90088d59669dcccd6bf58c5637526e99087fbb3f3`。两包均53个源码文件匹配，不替代实际安装。显示节奏/控制器复用候选尚未提交，发布锁保留。


Xlib初始化后ART speed对照 `cc7eeb04-58fc-4596-9ddd-9a9c4024c767` 完整126003ms实际呈现28.8723FPS、无5秒停流/原生丢失，峰值141336KiB；交互P95 24.134304ms / P99 37.044926ms / 长帧2.4482%，失败。证据 `.state/display-cadence-aot-cc7eeb04/`。Xlib宿主未重复触发该XCB断言，但单轮稳定不构成全面稳定保证。

下一项独立候选基于显示刷新率给UI完成等待最多一个显示帧（4..16ms），仍保留最新帧队列，原视频采集与全部门槛不变。benchmark/instrumentation构建成功，`.state/frame-budget-native-build.log`；两分钟专项 `.state/frame-budget-two-minute-native.log` 正在执行。该候选、控制器复用及Xlib测试辅助均未发布。内嵌节点清理与官方API实测仍待最终验收完成/凭据。


一个显示帧等待候选 `ac6e81d9-3dd7-447a-b09a-00162fc3b14f` 完整126144ms呈现28.8242FPS、无5秒停流/原生丢失，峰值143079KiB；交互P95 18.490084ms / P99 22.479784ms / 长帧0.3752%，仍因新渲染器严格P95失败。独立归档 `.state/frame-budget-ac6e81d9/`，不套用旧渲染器用户例外。下一候选去掉EglThread的第二层RenderSynchronizer，仅由有界UI完成队列控制提交，构建 `.state/completion-pacing-native-build.log` 正在进行；未发布。


单层UI完成调度候选 `ed618f7a-e77b-41a3-806b-741a93c3f380` P95 16.989027ms / P99 20.870419ms / 长帧0.3738%、无丢失回调；126039ms呈现28.8561FPS、无5秒停流/原生丢失，峰值143259KiB。仍严格P95失败；证据 `.state/completion-pacing-ed618f7a/`。下一项将有界等待预算延长为不超过24ms，benchmark/instrumentation构建成功，尚待性能验证。

用户已提供两套手机独立测试凭据。仅暂存私有`.state`，不进入代码/报告；官方模型目录真实认证均200。DeepSeek返回deepseek-flash及deepseek-v4-pro，已按实际目录改正测试模型名称；GLM目录包含glm-5.4。新增Android真实官方流式回复与本地write_file/read_file工具测试，恢复原加密配置并清理临时任务/文件/凭据，不经过工作机传输。当前官方Android专项正在执行，未提前计通过。


官方Android专项完成，18.979秒，两个provider均流式回复、实际Android本地任务完成及write_file/read_file通过：DeepSeek deepseek-flash、GLM glm-5.4。原加密配置恢复、两个临时本地任务/文件及宿主/模拟器凭据文件清理。证据 `.state/official-phone-provider-instrumentation.log`、`official-phone-provider-result.json`，无凭据/请求体。已告知用户可撤销或轮换临时Key；聊天正文副本不由文件清理删除。当前两帧有界等待性能候选专项 `.state/two-frame-completion-two-minute-native.log` 在运行，官方API通过不解除性能/精确签名/最终包等交付锁。


两帧预算候选 `2f2b0abd-50f7-4856-bf00-ec03e5771a7a` 交互P95 19.324509ms / P99 36.075511ms / 长帧1.8975%，失败；确认失败后中止耐久，归档`.state/two-frame-rejected-2f2b0abd/`。独立显示节奏/有界等待候选均撤回，恢复`NativeVideoSurface.kt`与用户批准原渲染器源码SHA256严格一致，仅保留控制器复用及状态变化更新。正在重建该完整候选，以同一渲染器现行用户例外及全部其他门禁复验，不给新渲染器扩大授权。


原渲染器+控制器复用完整候选 `d1e82473-d20d-4ee4-918a-940adda156c8` P95 18.034909ms，但P99 37.498013ms/长帧1.5267%，仍失败，不能使用P95例外。归档`.state/approved-renderer-bars-rejected-d1e82473/`。新增基于实际Android采样且过滤R8生成名的344条产品Baseline Profile规则，AGP remap的benchmark/instrumentation/release构建通过，`.state/product-baseline-clean-native-build.log`。APK内baseline.prof已包含产品规则，但尚未证明首次安装预编译或性能通过。新装该APK十分钟专项`.state/product-baseline-ten-minute-native.log`已启动，仍保留原渲染器和门槛。


产品Baseline完整APK首轮 `c8f9fb43-fda5-47e9-bd7c-8230a430d1e3` 在功能视频健康FPS检查测得27.994401失败，未进入性能/耐久；不四舍五入通过，归档 `.state/baseline-functional-failed-c8f9fb43/`。同一构建复测 `.state/product-baseline-ten-minute-native-retry.log` 已启动，保留该首次失败与当前安装verify编译条件；未调整视频门槛。


同一Baseline构建复测 `b0592f16-8469-484e-b06f-f37030f340ac` 功能视频通过并已进入十分钟耐久。交互完整FrameMetrics P95 16.763105ms / P99 16.818492ms / 长帧0 / 丢失回调0，原渲染器源码与批准哈希一致，因此若最终测试只有原P95失败可按既有例外独立处理；耐久仍在执行，不提前算通过。`.state/product-baseline-ten-minute-native-retry.log`，安装哈希见当次attempt。未改写第一轮功能FPS失败。


十分钟 `b0592f16-8469-484e-b06f-f37030f340ac` 完成604026ms：实际呈现29.101396FPS，解码29.11795FPS，115采样无停流/原生丢失，初始131032KiB、最终/峰值146604KiB。交互P95 16.763105ms按原同渲染器例外独立接受，P99 16.818492ms/长帧0/丢失回调0均通过；原严格P95失败仍保留。脚本成功返回，不覆盖首轮健康FPS失败。证据`.state/baseline-ten-minute-passed-b0592f16/`。当前完整候选功能/异常/布局及匹配签名在线验收继续，发布锁尚未解除。

## 最终包续验与性能复现（2026-12-25 下午）

完整原生套件 `01f06604-c790-465a-b233-123c6d93d918` 的核心、导航、多电脑隔离、文件/工具、服务恢复、进程死亡、两组图库、四种媒体异常和实际 UDP 画质恢复全部通过。十分钟复验 `5cf610a7-8936-4c26-b6fe-2f9c8ed8ce77` 实际呈现29.1304FPS、604043ms、无停流/模式丢失，峰值143947KiB；交互P95 24.111162ms、P99 33.403430ms、长帧1.020408%失败，完整套件没有通过，后续真实任务专项单独执行通过。证据`.state/final-suite-rejected-5cf610a7/`。不以之前通过的十分钟结果覆盖这一轮失败。

签名APK SHA256 `01c426714b0de6271df7e561615191523c5b54ff3b49b33d325e67207b0c4b2c`，202127968字节，完成无WebView首次启动/冷重启、180ms/262144Bps代理下可信HTTPS配对/原历史/实际任务标记、可信HTTPS8443隔离桌面的实际目标像素触摸、全屏隐藏/键盘/退出。证据单独固定在`.state/final-signed-native-evidence/`。首次桌面配对未设置代理时DNS失败；设置后通过。测试HTTPS8443已关闭、5558代理/WebView恢复并关闭该模拟器，正式443保留。不是交付批准。

精确源码`ae46108761d0eae467b070c125a52e047f8489b5`的双平台CI `51744411741`全部成功。Linux ZIP SHA256 `0dea8285b3b149a16570fb86d738cb379157d9fc2da66881b8f39ff9ac1ba545`，内部归档SHA256 `9d6014322af84a640f48f72365c06481c72b6a222a6d89036bc0d383c9479e70`；Windows ZIP SHA256 `d20746e060b21b757d441fac2b289b910f896ae6ba462a87a6b3c8e49cf4c10e`。两包各53源码文件与该提交按EOL规则一致。Ubuntu实际升级、身份配置保持、普通用户服务/安装UI/可信内嵌HTTPS、真实整机重启恢复通过，`.state/linux-vm/final-ae46108-install-result.json`。Android内嵌VPN到该Ubuntu的网络和实际媒体触摸复验通过；首次媒体轮次因另一个旧SSH后台夹具链继续启动仪器测试产生“Process crashed”，复验单独通过，原失败保留。Windows实际升级也通过，认证就绪/身份配置保持，`.state/windows-vm/update-final-ae46108.log`。

Windows官方桌面安装改用官方文档中`ChatGPT-x64.msix`，包身份OpenAI.Codex 26.1218.6710.0，855231348字节，SHA256 `d98ac5f5b85e76103f81706838c31a6efb944c6ae358f1cfad10b2970bbdf912`。签名验证通过，WinRM非交互Add-AppxPackage初次拒绝，真实交互用户任务安装成功。App Tools命名管道实际存在。GPU启动黑屏后使用软件GPU回退实际显示初始问答；尚未完成初始问答/原始桌面历史联动。官方CLI实际标记任务通过，线程`01a2ac33-5832-7450-a8b2-72cfd1636b40`，`.state/windows-vm/bootstrap-standard-env-key-trimmed.log`；临时认证使用DPAPI加密文件与Windows原生helper。Linux专属auth.command不可直接复制；标准env_key测试通过。不是手机DeepSeek/GLM凭据，也不迁移用户聊天。App Tools read仍超时，不能算完整Windows任务通过。

性能独立候选全部撤回：弹层背景层`9144b971` P95 23.989078ms；非阻塞交换`c63a4237` P95 18.614534ms；单层等待`f108a47a` P95 21.505445ms；交互预算`d7b0a8d2` P95 21.963506ms；真实FrameMetrics交互预算`80d9849b` P95 22.750478ms/P99 35.414156ms/长帧2.0408%。各自失败证据在对应`.state/*rejected-*`。恢复NativeVideoSurface与批准哈希一致，新增交互期间实际呈现>=8FPS检查；原渲染器复验`9f5f42c5` P95 22.543220ms仍失败。发布锁保持；未发布候选或声称全部验收完成。

## 官方 Windows 同一会话闭环与性能继续定位

Windows 官方应用完成初始设置后，最终 ae46108 安装的 App Tools 真实读取原 CLI 标记任务通过。原桌面对话实际追加消息并返回 `WINDOWS_ORIGINAL_DESKTOP_ROUNDTRIP_OK`，回读该 turn 状态 completed；证据 `.state/windows-vm/setup-context-post-onboarding.log`、`test-original-send-no-restart.log`。首次复用初始化脚本连续重启触发每小时3次恢复保护，未禁用保护；后续只发送消息而不重复服务重启。此闭环尚不覆盖原桌面项目新建与跨机媒体。

原渲染器同一构建暂停两台自有 VM 后运行 `243f0eaf-556f-4152-8589-81ebba870eea` 仍失败，P95 29.455253ms / P99 60.453395ms / 长帧4.1237%，未进入耐久。宿主 GPU 采样记录含运行时频率变化，仅作诊断，未证明根因。完整失败归档 `.state/baseline-isolated-rejected-243f0eaf/`。独立弹层离屏缓存候选 `e03215d1` P95 35.340268ms / P99 42.282132ms / 长帧7.142857%失败，已撤回，归档 `.state/cached-sheet-rejected-e03215d1/`。

下一独立候选改为 Activity 合成的视频 TextureView，实际呈现计数来自 `onSurfaceTextureUpdated`，而非 EGL 提交数；原动画、编码和全部门槛保持。构建 `.state/texture-actual-presentation-build.log`，尚未验收，不纳入交付。最终签名升级还需包内 installedSequence 与签名序号一致；ae46108 包内序号1不能拿序号2清单升级，不修改归档伪称精确 CI 包。最终产物需重新构建对应序号并实测。发布锁保留。

TextureView 实际功能轮 `649dede1` 在健康画质呈现测得27.8FPS，未达到28FPS，保留原断言失败。仅用于定位的独立性能轮 `fb7bc4f3` P95 26.703102ms / P99 33.493296ms / 长帧1.740812%，交互实际纹理消费23.373FPS；该独立诊断没有通过功能门禁，不能算整项验收。候选已撤回，原源码恢复。下一独立候选使用上游 EglRenderer 自身有界最新帧队列及原生 BufferQueue，取消额外 UI 完成时钟，尚未通过构建/测试，不属于正式实现。

提交 `db22644175d5f38617a5fa88361949f67d045942` 将最终电脑包内安装序号更新为2，14项签名/发布/授权/控制器专项通过并已推送；匹配双平台CI `51757032858`仍执行。该提交不包含实验Android渲染器。Windows项目选择第一轮原生控件操作实际选中Documents，后续已从未提交的项目表单移除，未计作所需目录添加通过；正通过真实原生键盘导航重选专用验收目录。

Windows实际原生目录选择与官方桌面项目创建最终通过，专用目录 `C:\TarsAcceptance\native-task` 与真实项目ID核对。该官方Windows应用实际公开的模型目录是DeepSeek四种，验收CLI先前复制的gpt-6.1-sol默认不在其model/list中被产品正确拒绝；仅调整自有VM的临时CLI默认为该桌面实际deepseek-flash，不用手机Key替代。产品CodexApp.create据真实项目与模型创建线程 `01a2ac54-e0da-7cb2-ac8b-6df23096274f` 成功，证据 `.state/windows-vm/test-create-aligned-task.log`；模型结果尚在回读验收。不是Windows GPT模型已全面验收，临时配置最终需恢复。

Windows新建的真实任务已返回 `WINDOWS_NATIVE_NEW_TASK_OK` 且状态completed，原产品接口回读通过，`.state/windows-vm/read-created-native-task.log`。当前电脑源码db22644的双平台CI `51757032858`均完成成功。

上游有界EGL队列候选 `cef6a10c` 的功能（实际点击、兼容切换、画质）通过，联合交互P95 23.462211ms / P99 29.511420ms / 长帧0.765306%仍失败，实际交互呈现23.433FPS。候选已撤回，`.state/upstream-bounded-rejected-cef6a10c/`保留完整耐久与原始失败；恢复批准渲染器，不能套用其P95例外为该候选放行。当前APK仍为该失败候选，后续必须重建或重新安装匹配基线，不能把源码恢复当作APK恢复。

最终db22644 Linux与Windows归档分别SHA256 `b171dcff51301328ab7107712e30faf9c164197a1125a3cc9561f41fbf0ff4ad` / `a88696620670e729a6fb25fb7a12402b838784469120eb257f9a17dd1ac60ea4`，两包各79源码文件按Git EOL核对，均内置序号2。Ubuntu实际正式发布者签名更新、普通用户服务/GUI/内嵌HTTPS、真实整机重启恢复通过，身份与配置保留；`.state/linux-vm/final-db22644-install-result.json`。第一次被此前序号2的独立测试签名fixture高水位正确拒绝；按原fixture envelope SHA精确确认，保留旧ledger备份后重新建立官方基线测试状态，未修改产品防降级代码。Windows旧测试fixture序号100也已精确识别，其清理仅用于自有验收机，不作为生产升级操作。

新的原生属性动画弹层候选在同一Activity窗口实际视频、弹层、直接触摸、兼容切换、前后台与画质功能通过，`.state/native-property-function-b0a891f4-7919-45d4-b1e2-bd0119dc3eef/`。视频仍使用批准原渲染器；原生弹层候选尚未通过性能及完整布局，未提交，不发布。性能定位开始前暂停两台自有VM。

Windows最终db22644精确签名包的真实SYSTEM任务交接、原用户GUI重启、服务认证、身份/配置保留与临时任务清理全部通过，`.state/windows-vm/final-sequence-system-handoff-clock-fixed.log`。第一次由暂停VM滞后的时钟正确触发发布签名时间窗拒绝，保留失败；仅同步自有VM时钟后用原封不动的同一签名清单复验通过。旧独立测试签名fixture序号100经原envelope SHA精确核对后保留备份、建立干净官方基线，未改产品防降级。

首轮原生属性弹层定位 `ad42c215` P95 35.633629ms / P99 117.713766ms / 长帧13.656388%失败，原始证据包含连续三帧117..121ms。候选改为保留弹层硬件层而不是每次动画申请/释放；构建与安装通过，正在独立性能定位，不记作正式性能/图库通过。渲染器源码仍为批准哈希。

遗留手机官方API密钥问题再次弹出；用户确认此前已经通过。本项以已有真实DeepSeek/GLM专项与清理记录为准，不再请求密钥、不重复调用或使用工作机Key代替。

保留原生硬件层候选 `299143f1` 仍失败，P95 34.659996ms / P99 85.130778ms / 长帧5.701754%。原始分阶段数据定位到首轮弹层的commandIssue 80.6ms，随后延迟传播；上一候选同位置commandIssue106.5ms。当前试验保持弹层可见且平移到窗口之外，避免闭合时销毁缓存，仍由根可访问性与z顺序隔离输入；正在构建，未通过。全部门槛保持。

第三个保留可见弹层候选`42b38f45-efb8-4a24-893e-215eb8b7bf9f`在预热实际触摸闭合后仍暴露“电脑原始输入”，未进入帧耗时采样；定位脚本拒绝了旧runId的指标，不计性能结果。候选已撤回并归档源文件，恢复原PersistentAwrSheet与批准视频渲染器。原GPU模拟器在17:18发生宿主QEMU线程挂起后退出，保留`.state/xlib-initialized-gpu-emulator.log`；按原AVD/37.3.10/:99/host GPU/XInitThreads恢复，首轮未设置SDK环境启动失败记录保留。发现宿主可用内存约6.9GiB且swap满、近期memory PSI存在压力；正关闭自有验收VM释放内存后对恢复基线采样，不改用户程序或性能门槛，不将该环境现象未经对照认定为全部卡顿根因。

恢复基线重建的benchmark APK `3e430fc9492280edfaca9050cc0f82f509b3be8fc6df2353d6a77ac8ec65f06b`、instrumentation `b0f3866c1bafbd090e3a85c607eb39b28f84a36e2f64e131a6200ad3f6ef78dc`与原基线严格一致。关闭两台自有VM后的定位`6a41ea19-b656-47d8-90c1-4abf0ee4c951` P95 16.788962ms / P99 29.177606ms / 长帧0.9487666%，实际交互呈现12.4945FPS；原严格P95断言仍失败，可按同渲染器既有例外单独评估，其余门槛通过。采样期间vmstat无swap-in/out，memory PSI即时值0。仅定位结果，不替代完整功能与十分钟耐久。正在按未改的产品功能与600秒耐久脚本复验，仍保留此前失败和发布锁。

随后的完整测试尚未启动：旧隔离desktop fixture PID 3253144已退出，启动前安全检查ESRCH拒绝，`.state/approved-sheet-memory-isolation-ten-minute.log`保留；不是功能或十分钟结果。正在用标准脚本重建自有:98夹具并继续，用户:1不参与。

重建:98后的完整轮`e2f3fdd2-695a-4132-b7a2-15626970848e`实际功能先通过，但交互P95 19.245309ms / P99 35.043232ms / 长帧1.119403%失败；在指标已确定失败后主动force-stop自有测试目标，十分钟未完成且不计耐久通过，证据`.state/memory-isolated-rejected-e2f3fdd2/`。内存压力排除未消除失败，不能把环境归为唯一根因。下一独立视频合成候选仅在实际UI绘制未完成时，将有界最新帧提交节奏限制到15fps；采集、解码、输入及实时Surface继续，空闲30fps保持。新渲染器不能套用原P95例外，全部原门槛保持，构建中未提交。

UI完成回调触发的15fps候选`6b43034a-a771-40db-8230-c06eadc20b18`仍失败：P95 18.9419ms / P99 33.673022ms / 长帧1.325758%，实际呈现20.2307FPS。保留源文件与全部阶段数据，未通过且未提交。下一候选改为桌面工具/弹层状态变化时显式发送600ms动画优先期限，在该期限内保持最新帧15fps，避免用滞后的GPU完成计数猜测动画开始；其他时候30fps。正常采集/解码/输入与动画不变，新渲染器仍须严格P95，不套旧例外。

显式600ms动画优先候选`99f1bad8-4fe5-41f1-b3c7-693ddc74bf59` P95 24.406908ms / P99 40.602991ms / 长帧2.646503%失败，实际呈现14.941FPS；候选已撤回，三份产品源文件与原基线恢复，归档`.state/performance-only-99f1bad8-4fe5-41f1-b3c7-693ddc74bf59/`。这些定位均不是功能与耐久通过。下一步回到系统时序追踪定位真实调度/GPU等待，不继续依靠频率猜测。安装的APK仍为该失败候选，必须重建安装基线后再验收。

恢复原基线后系统跟踪运行`39bcb762-3646-411e-b4a4-7f33f43d9a56`诊断P95 22.598332ms / P99 36.838189ms / 长帧1.486989%，带跟踪不作为验收。`.state/restored-baseline.perfetto-trace`和基于真实async process_track限定八次交互的`.state/restored-baseline-thread-scheduling.txt`显示：主线程Runnable最长2.48ms、RenderThread Runnable最长2.43ms，绘制平均7.21ms/最长33.72ms，buffer交换最长22.14ms；捕获单次shader_compile25.86ms。该证据将主要成本指向图层绘制/图形队列，而不是CPU线程抢占。下一独立候选合并PersistentAwrSheet动画层与Surface的圆角/阴影层为单个RenderNode，保留28dp圆角、2dp阴影、颜色和原动画。原视频渲染器严格恢复，候选只改弹层，构建中未验收未提交。

单层弹层候选`25a4b66d-c7af-476f-abd0-4747e00478df` P95 22.06179ms仍失败，P99 32.413525ms / 长帧0.919118%通过；保留原始严格失败及源文件，不能据部分指标交付。下一单项对照移除远程桌面弹层随动画变化的GPU阴影遮罩，仍保留原圆角、纸面色、scrim与动效；深色桌面提供轮廓对比。此改动需性能与实际视觉验证，未提前保留为正式实现。

去除动态阴影对照`0c3ba7d5-bdb0-4d8a-aedb-01676b887db8` P95 20.570862ms仍失败，P99 31.587599ms / 长帧0.943396%通过；源文件与原始失败保留。弹层实验均撤回，正式源恢复原基线，当前安装仍是失败候选，正重建匹配基线。转向独立未验收的Windows媒体链路，新增测试明确限制自有Windows console、已授权Android内嵌节点与精确Windows HTTPS地址，尺寸来自实际console并按正式媒体比例计算各预设；不冒用Ubuntu/:98测试标记，不降低断言。自有Windows VM从已保存最终安装磁盘启动，待验证真实开机服务恢复、视频和点击。

Windows冷启动测试初次WinRM尚未就绪返回400；复验服务已恢复，但测试错误地要求登录启动的服务同时拉起--architecture-prototype图形客户端，失败保留。核查任务定义明确只启动工作服务，实际Administrator console已登录；修正服务专项后最终序号2、认证工作服务、登录任务及内嵌网络冷启动全部通过，`.state/windows-vm/final-cold-boot-service-health.log`。实际已授权内嵌Windows节点恢复到原DNS/IP，可信HTTPS原配置changed:false并健康通过，`.state/windows-vm/final-cold-boot-private-https.log`。这不等于图形客户端开机自启动通过。自有WinForms点击目标两次启动失败由测试Add-Type未显式引用Forms程序集引起，已修正测试并继续。

真实Windows媒体轮`fd8f09fe-e8d8-4747-a776-5eb9643a3588`收到实际800x600原生视频，但RFB控制通道出现“桌面连接超时”重连，45秒时帧计数仅25，首个60帧准备条件失败；不计视频/点击通过，全部失败记录保留。检查发现RFB读取会根据开始等待时的paused状态选择35秒poll，原生接收器在等待期间切换为input-only后无法及时重评模式，可能误触超时。修复为每秒重查模式且保留普通通道35秒数据超时、握手超时、原输入通道保活和连接错误保护；尚须真实复验，不提前认定该竞态为本轮唯一根因。

动态RFB等待修复构建通过；延迟握手回归`.state/rfb-deadline-handshake-regression.log`通过，认证前零几何包。真实Windows原生视频/点击复验`3f9f41c9-f38f-427d-b9bf-cafc9f1788ac`通过：Android内嵌已授权VPN→Windows最终序号2安装的可信HTTPS，实际800x600console变化像素、直接触摸改变目标、同lease原生/兼容模式切换、快速切换、前后台恢复、三档按真实尺寸计算画质均通过。证据`.state/windows-native-video-3f9f41c9-f38f-427d-b9bf-cafc9f1788ac/`含精确APK哈希。保留此前超时失败，不将该功能通过称为Windows性能/最终Android签名全项通过。临时凭据文件与模拟器副本由脚本清理，Windows target和临时网络节点仍需最终清理。

RFB竞态修复后的本地性能定位`fe61be7e-7332-41c2-8f00-4a0f764a5113` P95 19.939805ms仍失败，P99 30.899335ms / 长帧0.919118%通过，不能套P95例外。当前工作源中保留已真实Windows验收的RFB修复与Windows测试；原渲染器和原弹层恢复。下一单项候选仅把scrim从每帧drawBehind重绘改为静态黑色RenderNode的ModulateAlpha属性变化，避免全屏蒙层离屏纹理，保留原透明度和180ms动画，不改视频/门槛。

静态scrim候选`57a69a06-3b87-4ec5-95a8-5521effb65d2` P95 21.113506ms未达标，P99 29.489173ms / 长帧0.732601%通过；候选撤回并归档源码。下一单项仅将桌面顶部工具栏渐变指定为ModulateAlpha，避免默认全栏离屏纹理，保留原显隐时长/位移/圆角。未改视频和门槛，构建中不计通过。

工具栏ModulateAlpha单项`9faeff87-0c5a-4df3-baa0-2c9943902fd8` P95 18.845544ms仍未达到现行同渲染器例外上限18.753658ms；P99 26.597199ms / 长帧0.559701%通过。不能四舍五入放行。保留该源文件与失败，下一组合将工具栏属性合成与此前独立静态scrim合成一起构建；两者都避免默认离屏层，原视频、视觉参数/动画与门槛保持。组合尚未验收，不发布。

工具栏/scrim组合`6615ab3a-1449-4d97-9e2d-5bd1238e470f`仍失败：P95 19.203429ms / P99 26.075012ms / 长帧0.569260%。源文件与结果保留，scrim改动撤回。下一单项仅把工具栏的嵌套Surface换为同色同圆角的Row背景，动画继续由唯一外层RenderNode控制，保留180/150ms渐变、按钮与真实触摸；无阴影本来就是工具栏基线，未删功能。未验收不提交。

单一工具栏层`db69b76a-7710-4e70-8d07-6db55cba2ef3`定位P95 18.306978ms / P99 21.679814ms / 长帧0.186220%、实际交互呈现23.5284FPS；视频仍为批准哈希，该轮时延可按既有同渲染器P95例外独立评估，原严格失败保留。尚不替代功能、布局、耐久及签名验收。补齐原Surface提供的Awr.ink内容色，使IconButton原禁用颜色机制保留；重建该匹配候选后完整复验。

源码`2e838f12f5f2a77729e89e95dc02592bf4a1ccb2`已推送main，对应双平台CI`51768050383`全部成功。该提交包含已真实Windows验证的RFB动态等待修复及其跨平台媒体测试，未包含未通过的性能实验。保留原图标内容色的单工具栏候选构建并安装通过，当前完整实际功能+600秒耐久轮`c743e756-8eb1-480c-b49d-4852c427c7c4`正在执行，日志`.state/single-toolbar-product-ten-minute.log`；不把进行中任务或此前定位通过当最终通过。Windows临时媒体凭据宿主与设备副本已清理，自有Windows机已正常关机以隔离性能环境。

十分钟`c743e756-8eb1-480c-b49d-4852c427c7c4`完成604097ms，实际呈现29.132739FPS、解码29.136049FPS、五秒停流/原生丢失均0，初始133257KiB、最终147987KiB、峰值148526KiB；交互P95 17.89198ms按原同渲染器例外独立接受，P99 23.872833ms/长帧0/指标丢失0均通过，`.state/single-toolbar-ten-minute-c743e756/`保留原严格失败和独立接受。后续完整功能首轮`176d82e6-87ef-4e21-8150-fb43d1a36224`前6组25项通过，NativePhoneTaskTest在审批出现前10秒等待超时，同构建独立复测3.057秒通过。失败记录`.state/native-client-core/0c4edd8b-79f4-46d9-b627-7116199248e4/`与`.state/single-toolbar-phone-task-isolated-retry.log`均保留，不以独立通过覆盖首轮；继续检查前台服务生命周期与完整复验，发布锁保持。


## 单工具栏完整回归与精确签名候选续验

手机官方DeepSeek/GLM已经通过实际Android流式与读写工具验收，先前重复凭据问题撤回，不再索取。单工具栏候选完整功能轮`67e2c1e2-5985-4ae2-b93b-145777168dc9`全部通过：核心26项、实际RFB触摸/长按/滚轮/键盘、历史与创建、导航、多机隔离、握手、服务恢复、真实文件/工具、进程死亡、入口21屏与桌面7屏各8组布局、四媒体异常、UDP画质及实际开发机任务。原首帧超时保留；同APK冷启动与热启动各完成实际输入，新增首帧状态诊断，不扩大等待或改产品协议。冷启动复测另遇模型按钮仍禁用时测试点击被忽略；测试显式等待启用后注入。手机审批测试同样等待创建结束/发送启用，失败时记录非凭据状态，完整核心已通过；未宣称已证明服务生命周期根因。每轮交互日志改为唯一目录保留。

Node回归84通过、2条件跳过；桌面69通过；媒体quality/frame_source/codec专项通过。release构建与lint成功，新签名候选`30800ab91c0276dd098241dc1c74c822c2ffa9ba7cc2aac9276002df446329f3`，202127968字节，JNI精确DEX校验通过。5558无WebView首次启动与冷重启已通过，真实HTTPS/任务/触摸仍在进行；尚未发布，发布锁保留。

精确新签名APK无WebView桌面触摸与全屏/键盘/退出通过，`.state/single-toolbar-final-signed-desktop-no-webview.log`；此前第一次遗漏禁用provider的脚本拒绝单独保留。可信HTTPS首次配对因测试代理未先启动返回网络断流；启动既定蜂窝代理后显式重试通过，原失败保留。

交付审计发现电脑应用仍保留仅允许原型参数/隔离显示器的启动保护，不能用于正常电脑安装。现将已打包应用正常启动与源码实验启动分离；源码实验仍要求显式参数和隔离显示器，自动化仍只操作:98。新增普通Linux :0/:1与Windows启动策略回归，更新已打包UI验收为无原型参数启动。需对应新源码CI与Ubuntu/Windows精确安装再验收，不把策略单测当实际安装通过。

## 最终6ee3422序号3全平台验收完成，等待临时设备清理确认

已再次核对手机官方DeepSeek/GLM通过记录，重复凭据问题撤回。最终CI51775801517双平台成功。原始下载ZIP分别与GitHub artifact digest匹配；最终Ubuntu tar SHA `b8f496af5262f9d329457f2994616c9228c2e11c8fc7f6f8859f8319502d6dae`，WindowsZIP SHA `90be0779c247a26446219bbbe62f4ab288459b6c885bc8d4b70f5010012283ae`。每平台全部80个预期tracked运行源码文件、27个app.asar源码文件与6ee3422匹配。最初私有核对脚本的Python3.8 removeprefix/count假设不适用，改为覆盖全部tracked清单而非猜测文件数；Electron Builder package.json剥离开发元数据按其实际行为核对运行身份。

Ubuntu最终序号3实际签名升级、身份配置保持、普通用户无原型参数GUI启动、内嵌可信HTTPS和实际整机重启自动恢复全部通过，`.state/linux-vm/final-6ee3422-install-result.json`。最终Android到该安装的网络/隧道恢复及媒体触摸通过，`.state/linux-vm/final-sequence3-android-{network,media}.log`，1920×1080，清晰29.2FPS，均衡23.595FPS，省流11.8FPS。结果`.state/linux-vm/final-sequence3-android-media-result.json`在本轮完成后重新提取，未用之前相同路径的旧结果替代。

Windows最终序号3实际SYSTEM签名升级完成。外部验收脚本读回执一度遇临时占用，系统更新继续完成；精确事务ff787eb035034b94b1096741的completed回执、更新内部identity保持、安装序号3、清理状态、原上下文/目录/显示/端口及认证通过。原mtime假设被启动时相同默认值重写推翻，不用mtime推断内容丢失，保留失败。`.state/windows-vm/final-sequence3-completed-verification-retry.log`、`observe-final-sequence3-handoff.log`。最终无原型参数GUI与关闭后服务继续通过，`final-sequence3-normal-ui.log`；真实整机重启后网络/认证服务恢复通过，`final-sequence3-reboot-result.json`。最终Android→Windows媒体运行1328bdda-115b-4743-b54a-c567006bc4af通过，800×600、实际触摸、原生/兼容、快速/前后台及画质，清晰25.6FPS，均衡24.195FPS，省流11FPS。临时WindowsCodex配置/DPAPI辅助文件和视频目标已移除，`final-private-credential-cleanup-retry.log`；首次清理误用ScheduledTask对象作为位置参数被拒，按明确TaskName清理后通过。

所有图库余下regular393/wide480/reduced-motion人工复核完成。通过Codex App工具实际删除14个已核实专用测试对话，`.state/final-authorized-chat-cleanup.json`；原用户对话和归档保留。自有5556模拟器、Ubuntu/Windows VM、五个fixture/代理/传输服务已正常关闭，15985/15986/3097/3098/3099/3101/3106/18089无监听，正式服务和443保持。

候选已放到私有未发布dist/v0.4.0，APK仍SHA30800ab9/202127968字节。`.state/final-delivery-evidence.json`、`final-release-notes.md`、`verify-final-artifacts.mjs`、新增未提交`docs/acceptance-0.4.0.md`已准备。正式发布与release-approved元数据尚未执行；`.state/delivery-hold`保留。

唯一当前等待项：浏览器已打开Ubuntu临时节点的最终Remove machine对话，已向用户异步请求一次性确认移除Ubuntu/Windows/Android三个临时验收节点。浏览器规则要求永久删除当场确认；不能因为历史join后remove授权跳过此项。当前CUA变量`browser` Chrome4，`cleanupTab`1532933356；已markHandoff，截图`.state/temporary-node-removal-confirmation.png`。待用户确认后依次清理三个精确临时节点，保留原host100.100.168.73与Xiaomi100.104.23.72，截图证明只剩两台；完成CUA后下一调用只带completion_summary。随后更新最终文档/发布审批元数据，推送、等待相应CI并发布匹配产物/源码/校验值。无需重复provider密钥、功能、耐久或平台验收。当前没有后台验收或发布进程运行，不声称后台继续执行。

## 2026-12-26 最终清理与发布

用户已确认移除三个临时节点，浏览器实际完成Ubuntu/Windows/Android临时网络身份移除，清单只剩原host与Xiaomi，截图`.state/final-temporary-nodes-removed.png`。全部受测交付门禁与清理完成，发布审批元数据改为release-approved，保留全部历史失败与受测范围。二进制不变，源6ee3422及CI51775801517；main仅追加审批元数据/README/验收文档。内部manifest原acceptance-pending是固定schema身份，加载器要求该值，保留以维持已验收包一致性。正在上传最终产物，只有实际上传确认后才输出交付结果。

### 0.4.0 已正式发布（2026-12-26）

发布链接：https://github.com/huakingcao/t_agent/releases/tag/v0.4.0 。10个远端资产全部uploaded，大小和GitHub返回SHA256逐一与本地一致；APK实际下载HTTP200。tag对应已验收二进制源6ee34226ca5118aa8e0bf6638793534a769cb12c，精确构建CI51775801517双平台成功。main追加审批元数据ddd0768，全部运行代码与构建源一致；本段仅为发布完成记录。三临时节点已移除、14专用测试聊天已删除、原用户数据/服务保留，交付锁已解除。本轮受测0.4.0交付完成，不以此宣称所有环境零缺陷或已超过TeamViewer。

## 2026-12-28 HkAagent 1.0 后续交付仍在进行

0.4.0 的正式发布不表示新一轮 1.0 完成。当前交付锁 `.state/delivery-hold` 已重新启用；以 `docs/usability-1.0-progress.md` 为当前验收状态。显示品牌和产物名统一 HkAagent，旧 Android 与电脑身份保留。新需求的签名升级、完整界面/功能、严格视频和 Ubuntu 真实登录前后交接已通过；最终 Windows 精确包、实际内嵌网络与匹配产物发布/清理仍未完成。未经完整门禁不发布 1.0，不把状态询问或插入改名任务当作取消。

## 2026-12-29 1.1.2 正式交付

正式发布：https://github.com/huakingcao/t_agent/releases/tag/v1.1.2 。10个远端资产的字节数及GitHub SHA256与本地逐项一致，签名APK公开下载HTTP200且长度202160736；tag精确指向81ce31e7d657f2f0ed477802492ab3859b69a643，对应双平台成功CI52457562409。main仅追加安装指南、验收和发布记录，运行实现与二进制来源保持一致。临时四身份、专用测试聊天和自有测试进程已清理，正式设备和443保留。交付锁已解除；本轮受测1.1.2交付完成，不宣称所有环境零缺陷。


## 1.2.0 签名声音与播放保护续验（2026-12-31）

255479f 已推送 main。签名候选 `535f74fe6aa7bd0e2b5666e63b892b2e135d1a30dfe068e26f802b0cc098a33f` 的 API30 真实内嵌 VPN、可信 HTTPS、实际目标像素变化、全屏键盘及退出通过。独立私有扬声器六阶段：播放/恢复/前台有声（RMS 105.98..107.98），静音/后台/关闭全零；自制电脑视频持续推进、音量/状态/速度不变。独立暂停源六阶段全部零输出，电脑仍暂停，时间和帧数完全不变。源端生命周期保护这一项已通过两份精确签名证据。

新修复使媒体能力查询独立于保存的兼容模式；API36 新增 `compatibilityColdStartCanEnableNativeOnSameLease` 已实际通过（3.905 秒），从兼容冷启动切回同租约原生视频，并检查真实 Surface 呈现。API30 全屏入口的固定安全距离修复了空无障碍坐标；alpha/zIndex/忽略可见性 inset 的实验都已撤回。签名触摸脚本明确触屏来源，按连通目标选点并把颜色互换限定在目标区域，避免生成视频干扰。

Ubuntu 精确 2c4896e 序号 7 的签名更新完成，系统和用户服务均运行，原配对身份保持。最初从登录页执行的就绪失败与整个配置哈希断言失败均保留；实际登录自动将显示地址改成 :0，不能称为配对丢失。验收用自动登录配置已恢复，VM已关机以隔离后续性能。首次暂停源轮因联合夹具结束关闭网关失败，重建网关和重新配对后通过，保留失败。全部自有 API30 夹具与应用已结束；其临时网络身份仍需最终精确清理。

目前 API36 仅一台自有模拟器运行，新增回归通过后正在执行原门槛的完整 600 秒视频/交互验收；自有 Ubuntu/Windows VM 均停止。255479f 的 Ubuntu CI 成功，Windows CI 在运行。新增单测的真实呈现检查与本文尚待提交；完整布局、最终源码/签名/安装与跨电脑声音仍未完成，交付锁保留。Ubuntu 临时节点已到浏览器最终权限按钮，当前工具明确要求动作时确认，已异步请求；没有重复请求其他凭据。


## 当前较新平台十分钟通过及最终安装序号（2026-12-31）

API36 新鲜完整轮 `866301e9-ef2e-49bd-bd89-d373d2fa7102` 持续 604916 ms：实际呈现 11.87107 FPS、解码 11.86942 FPS，115 个采样中停流和原生丢失均为 0；初始 PSS 142747 KiB、最终 140719 KiB、峰值 146192 KiB。交互 P95 16.932716 ms 按已有同渲染器例外独立接受，P99 21.470403 ms、长帧占比 0.3642987%、丢失指标 0；保留原严格 P95 断言失败与单独接受决定。较新平台视频这一项通过，不用旧 runId 的文件代替。

当前完整入口/桌面图库、单点功能、四种媒体故障及实际 UDP 画质恢复另起唯一日志目录复验；不重复已完成的十分钟测试。Node 105 通过、2 原有条件跳过；电脑端 79 项和 Python 媒体 24 项通过。

电脑安装序号推进为 8，用于最终精确 CI 归档的合法发布者签名升级。已安装序号 7 的验收电脑不能用同序号替换新载荷，不清除防降级 ledger 绕过保护。此序号变更不改变 Android 产品实现；精确签名候选及两份播放保护证据保持。最终序号 8 安装、跨设备声音、完整回归、临时节点清理和正式发布尚未完成，交付锁保留。


## GDM 升级边界修复与最终序号 9（2026-12-31）

序号 8 的自有 Ubuntu 签名升级实测失败：验收准备把 `WaylandEnable=false` 改成带空格的同值设置，旧实现重新格式化后与受保护备份冲突，升级和回滚均被拒绝。原始失败和受保护恢复记录保留，不发布该候选。新的实现保持已为 false 的行及其空白，安装器和更新器均在修改服务前检查真实设置冲突；已有备份保持。两个单点回归与电脑端全部 81 项通过，尚须最终精确签名安装和中断恢复实测。为新载荷合法升级，最终安装序号推进为 9，不清除高水位记录绕过签名保护。

Android 产品代码与签名候选保持一致；较新平台的八组入口、八组桌面图库及核心/输入/导航/多机/握手/恢复通过。文件导出专项首次在系统 DocumentsUI 返回期间过早读取 Compose 树；修正测试只在应用实际返回后查询，必要时按真实 Back 关闭选择器键盘，保留原 5 秒/10 秒门槛，实际系统取消与保存均通过。文本、图片、PDF、损坏文件、缺失目录及大小限制，真实工具、进程死亡、四种媒体故障、实际 UDP 画质恢复通过；实际工作机内嵌网络标记任务仍是独立待验项，未把缺少授权环境标记的拒绝算作产品通过。

当前自有 Ubuntu 的已安装采集 worker 与打包 Python 在无物理音频硬件、PipeWire auto_null 输出上得到 30 帧，618.33/996.67 Hz，RMS 5785.17；关闭采集后原播放继续，输出选择、音量与静音不变。自有 Windows 在实际登录的独立 console、虚拟 HDA 且无物理音箱条件下得到 30 帧，618.33/996.67 Hz，RMS 5791.66，关闭采集后原播放继续。首次 Windows 运行处于安全注意序列的未登录界面，不能以无输出证明通过；登录后才通过。最终新安装及签名手机跨电脑仍需验证。


## 最终序号 9 安装、实际声音与源端保护续验（2026-12-31）

源码 `32a06d622af95cb3bbf24589da46936ca075d1f6` 的双平台 CI `52866746687` 全部成功。Ubuntu 和 Windows 官方产物经 GitHub artifact digest 校验，各 116 个运行和安装源码文件逐项匹配。Ubuntu 同一发布者签名序号 9 更新在 `new-moved` 处注入真实 QMP 硬重启，开机恢复器回滚至 7，配对与浏览器会话哈希保持、恢复 journal 清理；随后同一签名包升级至 9 成功。真实 GDM 设置冲突专项在修改服务前拒绝，原服务 PID 不变。最初验收准备错误地把 GDM 大小写敏感键转为小写，原失败保留，修正准备后才通过。

Windows 最终图形安装器经过自有 VM 的实际安装窗口操作完成，版本 1.2.0、精确 app.asar、四个系统服务及旧配对/浏览器会话哈希通过。Ubuntu 最终 9 和 Windows 最终安装包在无实体音箱条件下，包内 Python 与只读系统输出捕获均识别 619/997 Hz 的双声道测试音；关闭采集后源仍在播放。

同一正式签名候选 SHA256 `535f74fe6aa7bd0e2b5666e63b892b2e135d1a30dfe068e26f802b0cc098a33f` 通过真实内嵌 VPN 与可信 HTTPS，连接最终 Ubuntu 安装包。实际私有扬声器六阶段各采样 288000 样本，播放/恢复/前台 RMS 3946.59/4042.10/3698.97，静音/后台/关闭为 0；源持续推进，默认输出、音量与静音保持。手机系统媒体音量初始为 5/15 时 RMS 91..94 未达既定出声门槛，原失败保留；仅把测试手机系统媒体音量设为 15/15 后复验通过，没有改变电脑音量或降低门槛。

UI 导出专项发现并修正了测试在导出失败时读取过期 XML 的问题：使用本轮唯一文件、先删除旧数据，明确验证导出成功。自有模拟器的重叠 UiAutomation 会话失败保留。现有完整图库经 22 张 contact sheet 逐张复核，未发现文字截断与重叠；这不等同于 Xiaomi 实机测试。实际开发机 marker-only 任务通过，不打开用户真实桌面；旧 marker 指向已删除测试会话的失败保留。

Windows 最终冷启动与签名手机实际出声、临时节点和测试资源清理、正式文档及发布仍未完成，交付锁保留。API35/36 模拟器音频 HAL 失败仍独立保留，不把现代平台的视频通过写成现代平台实际声音通过。


发布版号核对发现工作服务仍上报 1.1.2 并引用旧 APK 文件名；已统一为 1.2.0。为保证新的电脑载荷可合法签名升级，安装序号推进到 10。Android 产品代码保持当前签名候选的已验证实现；序号 9 的安装/声音与恢复证据保持，但最终交付必须核对新 CI 的序号 10 安装包，不以旧包冒充。


系统桌面入口的独立健康响应也统一为 1.2.0，安装序号推进到 11，避免同序号载荷替换。节点/工作服务回归 105 通过、2 原有条件跳过；电脑端 81 项全部通过。Windows 在连续自有硬断电注入后进入操作系统 WinRE，原画面保留；选择继续系统后，实际未登录状态的四个服务、认证网关与重启前配对/浏览器哈希一致。不能把人工退出 WinRE 描述为任意操作系统故障的自动恢复；最终仍须用正常重启验证无人登录恢复。

Windows 首次声音复验仍持有登录前的系统桌面租约，提示登录后重连；独立新租约实测 executionOwner=user、音频能力为 true。通过实际工作台/桌面切换重新建立用户租约后，正在进行同一正式签名包的实际扬声器六阶段验收。此处不改变电脑播放器，也不让系统服务捕获未登录的用户音频。

## 1.2.0 最终序号 11 精确安装续验（2026-12-31）

6c1932f 的 CI 52874406521 双平台全部成功，最终 Ubuntu/Windows 归档经 GitHub artifact SHA256 校验，两平台各 116 个运行和安装源码逐项匹配。Windows 完整更新与图形安装器来自同次构建；签名序号 11 的真实更新通过，精确 app.asar、原系统/用户配对及浏览器会话哈希保持，四系统服务运行。图形安装器取消操作保持原序号 9；随后同版本正式窗口安装正在执行，尚不计为完成。

最终 Ubuntu 11 的签名手机六阶段实际声音通过，播放/恢复/前台 RMS 3930.98/4005.17/3991.85，其他阶段全零。恢复自有 VM 原 GDM 配置后，停止桌面网关，用独立产品电源 API 正常重启；无人登录时网络、登录桌面网关和电源服务恢复，开机回执变化、原配对/浏览器会话保持。本开发机已实际签名升级到 11，原配置与配对保持，未操作真实桌面或重启电脑。

Windows 的实际视频与正式签名手机通过强制 DERP(hkg) 六阶段测试，播放与音量状态保持，临时防火墙精确清理；暂停视频六阶段保持 currentTime/帧数与暂停状态，手机全静音。发现源报告中的输出基线是静态对象，不能用它证明实时系统输出不变；新增独立只读 Windows COM 查询，直接读取默认输出、gain、muted，已验证可用，最终 11 的播放中/暂停中复验须使用它。

已实际删除并核对本轮两个专用 marker 聊天 01a2c96e-6988-7991-a64e-c8fe1118de59、01a2c96f-1c2b-77b3-9706-58e5b3a610b9；旧客户端输出文件未更新的旧 ID 不作为本轮清理依据，原用户聊天保留。Windows 最终声音/正常重启、四临时节点与自有测试进程清理、公开文档及发布仍待完成；交付锁保持。


## 1.2.0 最终 Windows 播放隔离完成

精确最终序号11图形安装与签名更新均通过，原配对/浏览器会话保持。签名手机播放六阶段实际扬声器采样各288000样本：RMS3923.10/3952.10/2599.57，静音/后台/关闭0；暂停六阶段均0且原时间/帧数保持，逐阶段实时只读COM确认系统默认输出/增益/静音未变化。首次连接60秒等待失败保留，随后自动恢复，独立复测通过；未证明根因。暂停首次测试在夹具进度文件生成前失败，等待真实源就绪后独立复测通过。

手机完全停止进程、保留身份并恢复内嵌VPN后的独立冷连接六阶段也通过，RMS3758.16/3760.90/3112.75，其他阶段0，电脑视频持续推进且控制及系统输出状态不变。最新用户要求纳入实际源状态验收。自有Windows视频已正常停止并清理专用任务；正在以最终签名手机操作独立电源服务正常重启Windows。最终清理和发布仍未完成，交付锁保持。


最终Windows签名手机正常重启通过：桌面采集/网关停止后独立电源可操作，四服务在用户未登录时恢复，开机身份/电源回执变化，原配对与浏览器哈希保持。四临时网络身份均已实际移除，正式四节点保留；所有自有VM/模拟器/fixture与临时8443正常结束，正式443/开发机服务保持。首次清理在联合launcher退出竞态中发现空cmdline，被身份保护拒绝，检查其已正常退出后独立清理通过，原失败保留。全部最终门禁与精确产物核对通过，正在准备公开文档/源码/校验值与正式发布，交付锁到远端上传校验完成前保持。


## 1.2.0 正式交付完成（2026-12-31）

发布 https://github.com/huakingcao/t_agent/releases/tag/v1.2.0 已公开。十个远端资产的字节数与GitHub SHA256逐项匹配，公开APK实际下载HTTP200、长度202177120。tag精确对应运行源码6c1932fa6e2518e61927b5fae44646d70fa8e5b5，双平台CI52874406521成功，最终电脑序号11。main后续仅公开文档与验收元数据，运行代码和网络pins保持。精确签名手机的播放/暂停/冷连接、Ubuntu和Windows无实体音箱采集、两系统正常未登录重启、原配对/会话保持与本机部署全部通过；保留首次连接超时和现代模拟器HAL等原失败，不宣称Xiaomi实体音频或所有环境零缺陷。四临时节点、专用测试聊天与自有进程清理完成，正式四设备和443保持。交付锁解除，本轮受测1.2.0交付完成。
