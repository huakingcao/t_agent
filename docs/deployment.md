> 普通用户请使用 [HkAagent 1.0 安装使用指南](HkAagent-1.0-安装使用.md)。本文包含源码开发、历史版本和维护命令；Windows 1.0 用户使用 Setup.exe，不执行本文的 PowerShell 部署步骤。1.0 仍在验收。

# 在新电脑快速部署

原生三模块客户端和内嵌网络电脑端参见[原生客户端操作说明](native-client-operations.md)。下文保留旧工作台部署与回归说明；新客户端发布必须使用对应版本的签名包及验收记录。

开发机任务与远程桌面在电脑运行，使用电脑的Codex配置。手机本地Agent独立在Android执行，手机保存自己的DeepSeek/GLM Key并直接访问官方API，无需部署工作机。部署代码不会拷贝旧电脑的身份、模型 Key 或聊天数据。

## Linux

准备 Node.js 24、Python 3、Git、Google Chrome、Tailscale、Codex 桌面应用及 Codex CLI。Ubuntu/Debian 的 X11 桌面另需 `x11vnc xdotool wmctrl xclip python3-pil python3-tk`；办公文档转 PDF 另需 LibreOffice。Wayland 暂不支持现有 X11 控制，使用 Xorg 会话。

```bash
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
# 此 ID 是新电脑 Codex 中专门用于配置远程工作台的聊天 ID
scripts/deploy-linux.sh --context YOUR_DESKTOP_THREAD_ID --root /absolute/workspace
scripts/start.sh
```

将工作目录先加入 Codex 桌面项目，保持桌面应用打开并完成模型登录。CLI 位置与 Node 不在同一目录时增加 `--codex /absolute/path/to/codex`。使用第三方模型时，合并 `config/codex.example.toml`，私下设置 `TARS_API_KEY`；不要覆盖已有 `~/.codex/config.toml`。

新电脑与手机加入相同 Tailscale 网络，启用该网络 HTTPS 后执行 `scripts/connect-private.sh`。脚本只启用 tailnet Serve，不使用 Funnel。手机在原 App 的连接设置中填写新电脑的 `https://NAME.TAILNET.ts.net/` 地址，输入新电脑 `.state/access-token` 的配对密钥。**同一 APK 不需要重编译**。

常驻运行：`node scripts/install-service.mjs` 安装 systemd 单元，再执行 `sudo systemctl enable --now happy-local-core`。服务以当前用户运行；图形桌面须登录，Codex 桌面应用须保持打开。部署脚本不自动安装/配置外部账号，不自动覆盖已有服务。

## Windows

见 [Windows 部署](windows.md)。有 PowerShell 安装和启动脚本、当前用户登录时启动的计划任务、Win32 桌面控制适配。代码与 CI 检查不等于任何 Windows 版本已通过真实 Codex 双端验收。

## 配置与迁移边界

`config.example.json` 是工作台字段模板。`node scripts/setup.mjs` 根据当前电脑生成实际 `config.json`，默认只允许 checkout 目录；`--root` 指定任务与预览目录。必须重新填写新电脑的上下文聊天 ID，不能沿用旧电脑 ID。Unix socket 自动发现；Windows 可自动发现 Codex App Tools 命名管道，必要时用 `--pipe` 指定本机插件实际提供的管道。

`CODEX_HOME` 可指定本机 Codex 配置根目录，工作台会读取相同配置和技能。GitHub 只包含无密钥模板；新机器需重新认证模型、Git/SSH、飞书和 Jenkins。原电脑的全局 AGENTS.md 与个人 skills 可私下复制到新电脑 `.codex`；先检查脚本路径和登录方式。飞书文档仍要求个人身份创建，不能改用机器人代替。不要把这些私人资料自动提交到公共仓库。

私人技能迁移：旧电脑运行 `node scripts/portable-profile.mjs export`，私下传输 `.state/portable-profile`；新电脑运行 `node scripts/portable-profile.mjs import /private/path/portable-profile`。脚本不导出认证、SSH、聊天数据库或签名私钥，不覆盖已有技能和 AGENTS.md。模型配置只导出允许字段模板，需手工合并。技能文件和 AGENTS.md 本身可能包含私人信息，导出目录必须保持私有。

旧工作保持在旧电脑。切换工作台地址后看到的是新电脑自己的聊天与项目；复制这份应用源码不会自动迁移 Codex 历史。迁移历史需单独完整备份并验证桌面数据格式，不覆盖正在运行的 `.codex`。手机端切回旧地址可继续旧电脑工作。

忽略文件：`config.json`、`.state`（配对/会话/签名）、`.env`、`runtime`、构建产物、日志和本机验收截图。`.state/android-signing` 需私下备份才能在另一电脑签出可覆盖当前 APK 的更新包。GitHub Release 提供已签名 APK；第一次自行生成签名会产生不同身份，不能直接覆盖原签名应用。

## 构建 APK

安装 JDK 17、Android SDK platform 37、build-tools 36.1.0。设置 `JAVA_HOME`、`ANDROID_HOME` 后执行 `node scripts/build-android.mjs`。Windows/Linux 均直接使用 Java Gradle Wrapper 和 apksigner JAR；首次允许下载 Gradle/依赖，离线缓存齐全时设置 `TARS_ANDROID_OFFLINE=1`。输出 `dist/Tars-Agent-0.2.0.apk`，安装包不内置模型密钥、配对密钥或 GitHub 凭据。

## 验证

`npm test` 检查路径限制、认证、历史、模型、桌面输入、IPC 和重复消息。GitHub CI 使用 Linux 和 Windows Runner，Windows 额外解析 PowerShell 并验证截图/窗口枚举。真实桌面 App Tools、模型、浏览器登录、手机 Tailscale 与后台桌面必须逐机验证。

`npm run doctor` 查看状态。打开会话使用原桌面实例，不关闭原对话；执行中追加消息由桌面处理。复杂审批可操作远程桌面。锁屏/UAC 安全桌面不能通过普通 Win32 输入控制。


## 原始桌面界面与统一 UI（0.1.3）

打开会话会导航到同一电脑上的 Codex 原始聊天，并建立经过工作台认证的 noVNC/RFB 连接；模型、附件、审批、发送及停止按钮使用桌面真实控件。“只读记录”仅查看历史，不提供第二套发送输入框。手机填入文字前先点击桌面输入框，文字通过保留原剪贴板的本机粘贴通道填入；点击桌面原始 ↑ 发送。适应画面、实际大小和拖动画面用于大屏桌面。

Linux 首次连接由当前用户启动 x11vnc，仅监听 loopback 5903，使用随机 VNC 密码；它由工作台服务管理退出。不要将 VNC 端口映射到公网。Tailscale Serve 只代理工作台 HTTP/WebSocket 端口。切换会话会关闭旧连接；迟到请求和旧输入租约被拒绝。手机和电脑共享当前物理桌面，电脑手动切换画面也会同步显示在手机上。锁屏属于操作系统界面，需要按电脑自身登录机制解锁。

应用自绘窗口、设置字段、提示、JS alert/confirm/prompt、模型列表与 PDF 预览使用 AWR 浅灰蓝、圆角和弹入弹出；系统安装器、文件选择器和原始 Codex 桌面保留各自风格。网页过渡只动画一层 transform/opacity，不复制历史 DOM；Android 阴影按尺寸缓存，PDF 下载与渲染在工作线程。启用减少动画后关闭相关过渡。

Android 验收需要专用测试聊天，不要把正在工作的聊天 ID 交给测试：`TARS_TEST_THREAD=DEDICATED_TEST_THREAD node scripts/test-android.mjs`。本机验证覆盖 Android 模拟器上的弹窗、取消、设置错误、模型选择、连续开关、实时桌面及 PDF；Xiaomi 实机的 HyperOS、120 Hz 和蜂窝网络性能仍需实机验收，不能用模拟器成绩承诺所有环境零卡顿。


0.1.3 性能记录：本次 headless Android 模拟器因驱动警告自动切换到 Google SwiftShader 软件渲染。相同冒烟流程中优化前/后全窗口帧耗时中位数为 69/36 ms，掉帧计数比例约 62%/42%。这些是混合流程采样，含页面初始化、自动化与截图开销；不代表 Xiaomi 实机或 120 Hz 性能，也不足以判定“零卡顿”。当前已消除 28 份 DOM 克隆、大面积 backdrop blur 和重复阴影绘制，真实设备仍需采样确认。


## 0.1.4 启动、网络与性能验收

Android 包内预置工作台及 noVNC 源文件，通过 WebView 的同源资源拦截供给；API、文件、登录和 WebSocket 仍连接用户指定的开发机。弱网和断网时无需重新下载静态模块。源码 checkout 构建前运行 `node scripts/stage-android-assets.mjs`；正式 APK 脚本自动执行，不包含私人凭据。

工作台先独立启动，桌面组件按需加载。noVNC 可选 H.264 检测的异常和超时回退为不支持 H.264，继续使用图片解码。该兼容修改位于 src/novnc-assets.mjs；升级 noVNC 时需复验。启动脚本失败显示可操作的重载卡片，认证过期、连接失败和 Codex 未连接分别提示。新配对有效期 30 天，退出立即撤销；旧的已过期配对不自动恢复。历史读取失败不会撤销认证或锁住其他功能。

Android 只保留一组原生底部导航，旧 Happy WebView 按需创建。移动端减少大阴影、移除背景装饰和重复页面过渡，弹窗保留局部阴影和单层合成的弹入弹出。

发布前由开发者运行 Node 回归、启动异常 UI、任务异步 UI、真实 Tailscale HTTPS/WSS 的 2 Mbps/180 ms 代理场景、断网重连、专用任务实际执行、Android 仪器化及独立弹窗性能测试。测试入口：scripts/test-connection-ui.mjs、scripts/test-web-ui.mjs、scripts/test-mobile-network.mjs、scripts/test-tailnet-ui.mjs、scripts/test-task-roundtrip.mjs、scripts/test-android.mjs。网络代理仅监听 loopback；测试聊天使用专用 ID。

性能采样须说明运行环境，功能混合流程与独立动画分别记录。不能将软件渲染模拟器视为实体手机 GPU 性能，也不能用浏览器结果替代 Android 窗口结果。未经验证的异常不得计入“全部通过”。用户不承担发布前测试职责。


0.1.4 发布检查入口为 `TARS_TEST_THREAD=专用测试聊天 TARS_TEST_ENDPOINT=真实HTTPS地址 node scripts/release-check.mjs`，需要预先构建 debug/instrumentation APK、启动 GPU 模拟器及测试网络代理。Node 回归、认证/启动异常、任务异步、弱网断连恢复、实际任务执行、网页动画、Android 功能与原生动画检查全部成功后，才允许构建签名并等待 CI。

独立性能门槛：网页动画 P95≤20 ms、P99≤34 ms、超过33 ms帧≤1%；Android 原生弹窗 P50≤17 ms、P95≤25 ms、P99≤34 ms，HWUI deadline missed 比例≤15%。这是本项目 GPU 模拟器的发布门槛，保留原始帧计数并明确环境；不宣称所有实体硬件零掉帧。0.1.4 本轮网页 P95≈16.8 ms，360 帧中超过33 ms为1；Android 独立弹窗 P50/P95/P99=16/24/32 ms，HWUI deadline missed=12.41%，全部门槛通过。功能混合流程不能作为独立动画成绩。


## 独立恢复服务

`node scripts/install-recovery.mjs` 安装工作服务和独立恢复服务，并启用 systemd 开机运行、崩溃重启和 15 秒停止超时。两者均以当前普通用户运行。恢复服务通过精确的 sudoers 规则只能执行 `/bin/systemctl restart happy-local-core.service`；不保存管理员密码、不提供任意 shell 或整机重启接口。Ubuntu/Debian 需要安装时已有管理员 sudo 认证。

Tailscale Serve 通过 `/control` 代理 loopback3090，主服务仍通过 `/` 代理 loopback3088。运行 connect-private.sh/ps1 配置两个入口。主服务不可用时，独立入口仍能验证持久化的配对 Cookie 或工作台密钥。恢复服务不解析主服务 config.json，避免主配置错误使恢复入口也崩溃；可用 TARS_CONTROLLER_PORT 与 TARS_WORKBENCH_PORT 指定端口。

恢复服务启动后保留 60 秒宽限期；每 5 秒检查主服务健康，连续 3 次失败才重启。每分钟最多一次、每小时最多 3 次，失败也计入限制，结果和请求 ID 保存在私人 .state/service-recovery.json 中。健康的主服务不会因手机断网被重启。正常关闭 systemd 单元不会触发 Restart=always，但独立守护会对停止的主服务进行恢复；维护时先停止 happy-local-recovery，再停止 happy-local-core。

手机页面连续连接失败后调用独立入口核查，只有确认主服务异常才请求自愈；“连接设置”提供状态和带确认的“重启工作服务”。它会断开远程画面，原桌面 Codex 进程和聊天数据保持原位。首次配对时主服务不可用，已输入的有效工作台密钥可用于独立恢复后重试配对。手机、网络或整台电脑离线时无法靠远程请求唤醒物理机器；电脑重新启动后 systemd 拉起服务，桌面工具仍需要用户图形会话可用。

本机故障测试需使用私人的 .state 脚本/日志，避免上传桌面内容。检查强制结束主进程、强制结束恢复进程、停止主服务、恢复入口认证/同源限制、请求去重/频率限制以及 systemd enabled 状态。不要把 enabled 检查称为已经实际重启了整台电脑。


## 0.1.5 验收与隔离测试

所有桌面测试窗口都运行于独立 Xvfb，禁止向用户 DISPLAY=:1 创建测试窗口、点击、输入或导航。`node scripts/test-desktop-quality.mjs` 自建 :97、3440×1440 的独立桌面，以每向 2 Mbps、80 ms 延迟检查 RFB 画面、点击坐标、拖动、旋转、断线重连及关闭后取消重试。初次 5 次操作与后续 40 次稳定样本分别记录，不把稳定采样称为首次连接延迟。

手机默认按桌面实际大小显示，滑条与“适应屏幕”提供缩放，“拖动画面”临时停用远程点击以支持本地滚动。断线重试最多 5 次，按 1、2、4、8、15 秒退避，保留原有租约；不能重连旧租约时要求重新打开当前会话，避免自动重新导航到旧会话。

Android 功能验收先运行 `node scripts/start-isolated-desktop.mjs`（:98），再使用 `TARS_TEST_THREAD=isolated-desktop TARS_TEST_ENDPOINT=http://127.0.0.1:3098/ TARS_TEST_AUTH_ENDPOINT=http://127.0.0.1:3097 TARS_TEST_ISOLATED_DESKTOP=true node scripts/test-android.mjs`。此流程不需要改变真实 Codex 桌面。完整检查入口还使用真实 Tailscale HTTPS 检查认证、目录与无副作用模型任务；模型任务仅要求回复标记且不调用工具，不打开它的实际桌面页面。

`node scripts/test-recovery-ui.mjs` 用浏览器接口故障注入验证主服务正常不误重启、主服务异常自愈、恢复入口缺失和首次配对恢复。它不会重启实际服务。主进程/恢复进程的强制退出以及 systemd 停止恢复另用本机故障注入检查。

部署前参见 [0.1.5 验收记录](acceptance-0.1.5.md)。Xiaomi 实体设备和 Windows 用户桌面全链路未实测，不能从模拟器或 CI 推断这些环境已全部通过。代码保留原工作机配置、身份与技能；外部飞书/Jenkins 账号本身的登录状态不属于自动迁移内容。


## 0.1.6 发布门槛与恢复

当前检查入口为 `scripts/release-check.mjs`：要求真实 Tailscale HTTPS、独立 Xvfb 桌面、保序限速代理和 GPU 模拟器。检查实际模型任务、本机工具读取指定技能的存在性、运行中同一聊天追加、任务回执恢复、120 秒桌面更新、视口坐标及 Android 生命周期。Android 额外检查真实 renderer 终止、进程 force-stop 后草稿恢复，以及持续桌面传输时原生弹窗动画；不能用空闲弹窗替代联合负载。完整结果见 [0.1.6 验收](acceptance-0.1.6.md)。

远程画面保留完整桌面帧缓冲，仅将当前可见矩形合成到手机 canvas，减少大面积 GPU 绘制；不裁掉网络中的其他桌面区域。noVNC 固定为 1.7.0，升级时必须重验其 Display 内部接口、点击坐标、平移、缩放与重连。原生弹窗使用位置和缩放动画，保留灰蓝遮罩，减少整面板透明度及额外硬件层。

草稿按聊天隔离并存储到当前端点的本地存储；任务提交后先核查原请求回执，再允许使用相同请求 ID 重试。WebView renderer 连续 5 分钟超过 3 次失败时显示可操作的重试面板，避免无限恢复循环。PDF 下载与渲染使用有界线程池、独立取消线程和 24 MB 页面缓存；关闭预览释放连接、临时文件及位图。


## 0.2.0 原生 Android 验收

签名包主入口为原生 Android。新装使用同一个工作台密钥配对，已有工作和技能仍留在电脑；升级保持同一签名，可迁移旧配对 Cookie，不移动电脑聊天。新电脑依旧通过 App 设置修改地址。

原生 RFB 要求 VNC 服务支持 RFB 3.8 与密码认证，编码从 Zlib、Hextile、CopyRect、Raw 中协商；VNC 只监听工作机 loopback，由工作台认证的 WSS 转发。Android API 26 起支持原生路径，不要求 WebView 提供 UI。TLS、Tailscale 和工作机权限规则保持有效。

完整发布检查在旧 PWA 检查之后执行原生客户端检查。先运行 `scripts/start-isolated-desktop.mjs`（:98）和 `scripts/start-native-fixture.mjs`（loopback3101）。原生 fixture 只模拟任务回执与异常响应；桌面流和坐标操作来自实际隔离 RFB 服务。真实模型、原 Codex 活动会话及技能另外通过 tailnet 验证。原生 API 包括任务结果丢失、创建中回执、损坏 PDF、配对过期及异常 JSON，Android 进程 force-stop 单独执行。原生桌面持续 120 秒和弹窗/桌面联合负载保留原 FPS、stall、heap 和 HWUI 门槛。

发布前签名包需全新安装经真实 Tailscale 配对，APK 源码/资源、签名与 versionCode 一致，Linux/Windows CI 必须对应精确源码提交。模拟器、保序限速和 Windows Runner 仍不等于 Xiaomi 或 Windows 整套实机链路的验证。

签名包验收脚本 `scripts/test-signed-android.mjs` 要求专用模拟器、自有 :98 隔离桌面、真实 HTTPS 工作台及独立 HTTPS 测试桌面入口。使用 `TARS_TEST_ISOLATED_DESKTOP=true`、`TARS_TEST_ENDPOINT`、`TARS_TEST_SIGNED_DESKTOP_ENDPOINT`、`TARS_TEST_ANDROID_PROXY` 和 `ANDROID_HOME`；桌面入口必须转发自有隔离 fixture，绝不能转发用户桌面。脚本新装签名 APK，临时禁用 WebView provider，通过 CONNECT 代理验证配对、工作机模型回复、WSS/RFB 全屏和实际指针像素变化，最后恢复代理和 provider。测试输出只保留在私有 `.state/candidate-results`；需要 Python Pillow 做像素核对，ADB 失败不回显含配对密钥的参数。该脚本会在电脑新建专用 `NATIVE_SIGNED_OK` 测试聊天，发布完成后应清理。

## 0.2.1 构建与已有聊天检查

APK 构建先 stage 原有公开工作台资源，再 stage `config/native-fonts.json` 固定提交和 SHA256 的四档 Noto Sans CJK 离线字体及 OFL 许可证。约 76 MB 字体在 `.state/native-fonts` 缓存，APK 内 TTC 保持不压缩以供映射读取；资源实际用于原生 UI。可先运行 `node scripts/stage-native-fonts.mjs`，有完整缓存后使用 `TARS_ANDROID_OFFLINE=1 node scripts/build-android.mjs`。签名后小于 50 MiB 会直接阻止交付；不得填充无效文件。

完整 release gate 新增 `scripts/test-real-history.mjs`：通过真实工作机 HTTPS 只读打开已有大聊天及其他历史聊天，检查 ID、响应上限、游标前进和最后一页。单条官方工具响应超限时本机仅建立 rollout 的换行索引，不修改聊天数据库。Android 首次失败保留重试及原始输入框入口。原生测试增加实际大聊天分页、错误历史恢复、真实工作机浏览器截图及离线字体映射。签名新装时先点击原有工作聊天并翻页，再发独立测试任务。测试中不要点击已有真实聊天的“原始输入框”，避免导航用户桌面。

## 原生 0.2.2 桌面与布局验收

`TARS_TEST_ISOLATED_DESKTOP=true TARS_TEST_DISPLAY=:96 node scripts/test-display-modes.mjs` 自行启动并清理 Xvfb :95 与 Xephyr :96；验证真实模式切换、截图尺寸、过时坐标拒绝、确认与失联回退，不占用用户显示器。原生功能测试使用独立 :98。两类检查可以顺序运行，无需手动创建 Xephyr。

`TARS_TEST_ISOLATED_DESKTOP=true node scripts/test-native-layout.mjs` 在同一个 GPU 模拟器中顺序完成五组屏幕/字体配置、每组24个界面，实际注入触摸、检查文字边界/裁切、等宽等高及最小触摸范围。测试结束恢复屏幕配置。完整发布入口已包含此项。模拟器上的 instrumentation、签名新装和布局检查必须串行，避免安装和 Activity 竞争。

桌面默认直接操作；双指缩放、适应/实际大小、拖动画面、全屏文字输入、右键/滚动/快捷键用于不同操作场景。画质可自动或手动选择；自动保持固定16位传输色深，按有效帧接收耗时调整压缩和更新频率。手动画质重新连接同一控制租约，避免混合色深数据帧。分辨率来自工作机实际驱动模式，20秒内未确认自动回退；服务重启从持久事务恢复，驱动恢复失败时保留错误并重试。


## 0.3.0 三模块与手机本地Agent

首页提供开发机任务、远程桌面、手机本地Agent三个执行域。手机本地模型在“手机本地Agent模型与Key”配置，独立加密且不经过工作台API；不要复制开发机的provider配置、认证Header或base URL。官方默认地址固定为DeepSeek `https://api.deepseek.com` 与GLM `https://open.bigmodel.cn/api/paas/v4`。Key和模型名称由用户自己的API账号提供；手机直接验证，不要求开发机配对。

本地会话保存在App私有空间，由前台服务执行流式工具循环。可读/写/搜索文件及运行Android sh；导入导出通过系统文件选择器授权。只读、逐次审批、App权限内完全访问是手机工具权限。操作系统结束进程后任务标为中断，保留历史与草稿，不偷偷重发有副作用的工具。模型请求认证、限流或连接中断会显示具体可处理状态；部分回复保留。

任务创建失败时，服务先记录验证结果与是否真正发起。明确未创建可以解除旧请求并修改草稿；结果未知必须查询原回执，避免重复创建。目录缺失可显式创建单级目录，仍受授权根限制。全屏桌面默认只显示一个可拖动入口，操作菜单按需弹出、点击画面或4.5秒后收起；画质与真实分辨率共用既有控制租约。

验收新增 `LocalAgentTest`：两家官方协议的手机客户端模拟传输、手机工具实际执行、密钥隔离、审批/拒绝、停止子进程、进程重启不自动发送、工作机离线的本地UI。模拟传输验证的是客户端行为，不能代表真实DeepSeek/GLM账号认证已通过。完整矩阵见 [重构架构](rebuild-architecture.md)。
