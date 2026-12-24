# 新客户端可行性分析与技术验证

状态：分析阶段。新Android、Windows/Ubuntu客户端及内嵌组网尚未完成；不能因已有旧版APK或模拟测试通过而称新产品完成。

## 需求可行性分层

| 需求 | 判断 | 前提与验证 |
| --- | --- | --- |
| 保留原Codex历史、配置和skills | 可行，保留原执行域与兼容adapter | 不覆盖数据库；真实已有大聊天只读分页与新/旧任务操作验证 |
| 手机与电脑同时操作同一聊天 | 可行，但共享同一物理桌面 | 控制租约、目标ID与输入回执必须一致，需模拟电脑手动换页的竞态 |
| 手机独立DeepSeek/GLM agent | 可行，官方HTTPS+手机harness | 用户自己账号的Key与模型权限；工具受Android能力限制 |
| 全屏低遮挡、点击/拖动/缩放、键盘 | 可行 | 统一坐标变换、输入Actor、IME/insets/旋转生命周期测试 |
| 画质自适应和真实分辨率切换 | 可行，平台能力有差异 | 网络统计、硬件能力、驱动模式、事务回退实测 |
| 三端无需另装Tailscale | 源码与接口层面可行，集成未完成 | 见ADR 0002；内嵌网络和媒体必须全链路PoC |
| Windows与Ubuntu一体化电脑应用 | 可行，有平台工程量 | 托管网络/媒体、用户桌面进程、安装权限、开机/登录、升级卸载 |
| 添加多台电脑并选择远程 | 可行，需每设备独立状态与控制租约 | 双独立实例、切机输入/回执竞态与身份隔离验证 |
| 所有设备零bug、无条件超越成熟产品 | 不能预先保证 | 用范围明确的功能、延迟、流畅与恢复比较证据替代口头承诺 |

## 已核查证据

- Compose、Activity/Lifecycle、OkHttp依赖已成功解析，新独立client与phone-agent技术实验已构建debug APK，证明依赖和编译路线成立；正式完整UI尚未实现。
- 新手机harness技术实验验证了官方Bearer/SSE/tool_calls协议、手机实际文件/sh操作、审批、停止、重启不重发。它不是新客户端完整验收；两家真实API账号调用尚无用户手机Key可验证。
- Android官方MediaCodec支持硬件编解码接口；当前发布WebRTC SDK150.7871.10在Maven存在。依赖可下载不等于GPU/编解码、VPN和外网已通过。
- 官方Android核心已用Go1.27.5构建x86_64 JNI/AAR（19MiB压缩，libgojni约39MiB）；Tailscale核心及Android源码许可证允许集成；tsnet API提供用户态拨号与服务。官方系统VPN路线与应用专用UDP桥各有不同限制，不能混算。
- 宿主FFmpeg列出libx264、NVENC、VAAPI编码器。设备实际硬件编码尚未核验；当前Python3.8不足以无条件采用现代媒体库，需要独立受支持运行时。
- TeamViewer官方Android支持入口可访问；完整竞品同环境性能测试尚未进行，不能据此宣称超过。

## 实现前PoC闸门

| PoC | 需要完成的实验 | 通过标准 | 当前状态 |
| --- | --- | --- | --- |
| P1 新原生UI | Compose长聊天/大字体/横竖屏/IME/Sheet独立负载 | 无裁切/遮挡，主线程不做I/O，60Hz目标下帧预算符合验收 | 新独立工程构建通过，交互/性能PoC待验收 |
| P2 官方手机API | 两provider协议、碎片工具调用、断流/401/429/停止、手机工具 | 不泄露Key、不重放副作用、工具与消息组正确 | 协议实验通过，真实账号认证未验证 |
| P3 内嵌组网 | 三端独立核心登录/私有DNS/HTTP/WSS、无外部Tailscale | 不依赖已有守护进程；拒绝/过期/重启可处理 | 官方x86_64核心编译与包内启动/状态/加密PoC通过；三端登录与VPN媒体待验证 |
| P4 媒体链路 | 原生WebRTC经内嵌网络直连/DERP；H264解码与呈现 | 目标帧率/输入延迟/内存合格，弱网可恢复 | 隔离本机UDP/H264/控制回执/错误证书/实际Surface呈现PoC通过；VPN/DERP与持续性能未验证 |
| P5 双媒体切换 | 相同lease上WebRTC→RFB→WebRTC、旋转与缩放 | 无旧画面输入、无悬挂按键、目标不变 | 未验证 |
| P6 电脑托管 | Windows/Ubuntu安装、网络/媒体崩溃、开机/登录/升级卸载 | 无需手工Tailscale配置，正确用户会话，有限自愈 | 未验证 |
| P7 原任务兼容 | 原始历史/新任务/继续/停止/模型/skills，切页竞态 | 数据保持、回执正确、手机电脑并发可用 | 旧adapter回归有效，新客户端未验证 |

P3/P4若不能达到性能和恢复要求，先调整网络/媒体方案，再正式实现。不能以截图轮询或未实测的用户态UDP桥代替完成。

## 风险与对应决策

Android系统只允许一个活动VPN，用户拒绝或撤销授权要有清晰状态，本地Agent仍可工作。后台长任务受前台服务时限/省电限制，使用可停止的任务和持久记录，不承诺进程永不被杀。标准WebRTC无法自动使用tsnet进程内虚拟IP，优先成熟VPN路径，桥接路线单独PoC。

Windows安全桌面和Ubuntu Wayland授权不能绕过；电脑应用要发现并显示实际能力。图形捕获与网络系统服务分开，不能以root/service session盲目控制用户桌面。真实Windows图形/编解码链路不能由GitHub Windows Runner单测代替。

APK50MiB下限由真实字体和媒体核心满足；Go/WebRTC原生库增加体积具有明确用途。手机本地代码生成、文件管理与Android命令是可实现基线；完整LinuxSDK、任意桌面工具和电脑私有账号不属于手机天然能力。

## 工程实施顺序

先冻结架构、选型和PoC成功条件；完成关键验证后，按network-core→desktop-host→媒体与输入→三个状态仓库→统一原生界面→单点/异常/竞态测试→布局像素图库→持续性能/外网→签名与全新安装→跨平台CI和发布校验顺序实现。当前技术实验代码只用于验证，不作为已完成正式产品。


## 技术实验进展（非交付验收）

2026-12-24：独立client/phone-agent/network-core Android工程构建成功；真实官方Android核心已构建ARM64+x86_64，x86_64模拟器包内启动、NeedsLogin状态、独立加密通过。新UI三模块/原生Sheet交互、多电脑固定endpoint/草稿/pending隔离与内嵌核心共3项PoC测试通过。没有加入私有网络，不冒称VPN/DERP已验证。

官方电脑核心源码已构建Linux与Windows x64二进制。Linux隔离桌面Electron应用成功启动/读取/停止自己的包内用户态核心，状态NeedsLogin；未借用系统Tailscale。Windows仅交叉编译，未实机运行。后台核心4项单测通过；长Unix socket路径问题已修复并复测。媒体依赖在隔离Python3.12环境安装，AndroidWebRTC SDK编译通过，原生媒体接收实验正在进行。

正式实现须待内嵌VPN/媒体/三端安装恢复关键PoC通过。以上实验没有完整新任务、像素图库、持续负载、公网DERP或签名发布验收结果；delivery hold保持。

### 原生媒体局部验证与修复

`scripts/test-native-media-poc.mjs`使用自己的loopback信令服务、模拟器UDP和已有隔离`:98`桌面，不加入tailnet，不访问真实桌面。验证真实原生接收端解码至少60帧1280宽视频、RTC统计实际codec为H264、DataChannel双向标记回执、错误fingerprint无帧/无控制、实际compositor截图中桌面窗口及动画像素。错误JSON/SDP/候选数量上限独立检查400与无peer泄漏。所有出站视频/握手数据报限制1200字节，已观察H264最大约1132字节。该局部实验不等于远程输入、完整UI或手机公网验收。

发现并修复：SDK先报告一轮gathering complete但尚无候选，不能仅等待该事件便发送空SDP；改为实际候选事件与显式候选传递。codec preference须在应用remote offer前设置，SDP“含H264”不足以证明实际编码。当前OpenSSL4.1与aiortc1.14的BIO固定1500字节读取可切断DTLS记录；采用受限DTLS1.2兼容路径、MTU与完整记录缓冲，保留fingerprint验证，超限失败而不切片发送。四项记录边界单测覆盖分段/合并/半个头/超限与非法输入。版本全部固定于`media/requirements-lock.txt`，该私有API适配仍需持续回归与正式服务审计。

SurfaceViewRenderer的fit选项无法抵消父容器exact全屏尺寸导致的底层crop；debug实验Surface改为按视频比例测量、居中布局。失败截图和修复后的真实compositor均保留在私有`.state`，没有把改变源画面或停止动画作为通过条件。正式远控应让媒体坐标变换与输入共用同一几何模型。

### 服务与手机执行域局部验证

Android真实官方Go核心的服务注册、重复启动、手动停止、系统销毁、重新启动和权限拒绝PoC已通过；未登录时不假报VPN流量可用。核心引用释放放在独立核心scope，避免服务销毁同时取消清理；连接/释放串行化，过时service ID不能更新新服务状态。`EmbeddedVpnLifecyclePocTest`只改变自有模拟器的AppOps并恢复原值，不使用用户手机。

电脑核心六项单测及隔离Electron启动/停止通过。`scripts/test-desktop-network-recovery-poc.mjs`验证真实自带tailscaled进程崩溃后恢复、重复启动不新增进程、停止取消等待重启、手动恢复及连续失败限频。尚不包含Windows真实系统服务或开机验收。修复重复prepare泄漏进程，并使不同Windows配置使用独立named pipe；IPC限制到主窗口的主frame。

独立phone-agent模块的六项协议/手机工具实验及一项网络通知边界测试通过。包括DeepSeek/GLM各自官方HTTPS/Bearer/SSE与碎片工具协议、错误状态、手机实际文件/sh、审批、停止子进程和重启不重发。测试使用协议fixture，用户真实两家Key仍未验证。API Key在发HTTP头前验证换行与长度；SSE行有读取边界；任务最终落盘与释放run状态在同一锁内，避免完成回调覆盖下一条任务。前台服务进程死亡、完整新UI/文件导入/多任务公平调度仍待验证。

临时Android节点登录实验发现通知的JSON null被optString转成字符串"null"；改为类型解析，测试覆盖null、事件遗漏字段及非法官方域名伪装。授权与真实VPN局部验证结果见下方新增记录，完整产品闸门仍未通过。
# 2026-12-24 续作证据与限制

本节只记录新增验证，不构成新产品交付结论。发布状态继续为 `architecture-prototype-not-deliverable`，保留 delivery hold。

- 手机 harness：11项仪器测试通过，新增200KB命令输出溢出、命令启动前停止和32任务队列上限；超限不会保存下一条消息。工具启动握手先登记PID，再放行命令，输出溢出明确失败。测试创建的记录与文件在测试结束后清理。证据：私有运行目录 `phone-bounds-poc.log`。
- 开发机状态：旧历史/模型迟到响应、忙碌状态计数、快速重复创建、多电脑独立状态通过仪器测试。修改目录立即使旧catalog失效，正在提交的创建/回执操作不会并发修改pending。证据：`state-isolation-poc.log`。
- 可取消HTTP：真实loopback socket在读取取消后关闭，不等待60秒读取超时。坐标变换覆盖横竖视口、源像素反向映射、留白拒绝输入、缩放锚点、平移边界和分辨率变化使旧手势失效；共6项仪器测试通过。数学组件尚未接入最终远程桌面界面，不能据此宣称触摸端到端验收。证据：`geometry-cancellation-poc.log`。
- 远程关闭协议：客户端发送controllerId/seq/lease，并在页面scope取消后用5秒有界清理释放；服务端支持匹配lease的旧客户端关闭，并为先到的cancel保留序号墓碑，拒绝迟到open。7项服务端回归通过；Android的真实HTTP fixture确认取消页面scope后仍发送完整关闭参数，连同状态测试共4项通过（`desktop-close-client-poc.log`）。真实桌面输入与按键释放尚需联合验证。
- 本轮主服务测试68项：66通过、2项Windows专属跳过。电脑核心6项通过。这不包含Windows真实安装、桌面捕获或锁屏验证。
- 新增真实Android私网验收测试：本节初次记录时尚未执行；临时节点停在最终授权按钮。后续授权与执行记录见下方，不能将不同时间的状态混作完整验收结果。

仍需完成：新Compose完整界面及布局/真实操作验收、原生视频到产品控制通道整合、持续联合负载、Android内嵌私网与DERP、电脑系统服务与Windows Wintun/服务名称隔离、签名全新安装和跨平台精确提交CI。不得发布本阶段APK，也不得以源代码checkpoint替代产品完成。

新增UI局部验证：320dp视口、字体1/2倍的工作台→手机Agent→模型设置→关闭返回通过真实Compose操作。检查文字实际行边界、导航等宽/触摸高度、模型按钮等宽等高，并以故意裁切中文的控件作负向验证；私有截图逐张复核。产品sheet已改为同一Activity中的原生Compose覆盖层，实际WindowInspector确认只有1个窗口，具有弹入/弹出、遮罩与背景可访问性隔离。大字体模型按钮改为纵向，避免英文换行导致组内高度不同。证据：`single-window-sheet-poc.log`。这不包含所有界面、IME/旋转、持续媒体下动画与帧率，不能称完整像素验收。

源码检查点 `ebd171c` 的Linux/Windows CI均通过（GitHub run 51514214070）；其中Windows旧桌面worker捕获与独立窗口Unicode输入测试运行通过。此前失败是fixture使用Windows短路径别名而结果返回真实路径，已统一fixture为realpath；没有放宽目录权限或输入校验。该CI不包含新电脑应用的系统服务/Wintun安装与完整媒体互通。

### Android内嵌真实私网与中继局部验证

用户在实际授权按钮确认后，临时节点完成登录。测试中发现仪器进程退出会中断浏览器授权等待，现加入应用私有的前台登录服务、取消通知和10分钟等待上限。重复点击仅启动一个服务，已登录身份不会再次调用交互登录；登录失败保持明确错误，认证完成移除旧登录链接。服务与通知两项仪器测试通过，记录 `network-login-lifecycle.log`。未覆盖所有错误账号/ACL/进程死亡组合。

真实Android VpnService使用包内官方Go核心，MagicDNS通过正常系统解析、HTTPS保留证书校验，成功配对并读取工作机历史与模型；手动停用、重新启用保留身份。关闭模拟器Wi-Fi后等待Wi-Fi网络确实消失、确认蜂窝网络存在，再通过HTTPS读取状态成功。修复后1项测试11.529秒通过，记录 `real-vpn-network-switch-fixed.log`。VPN状态现在在真实FD接管后才标记连接，避免上游在空FD检查之前报告true造成假连接。该蜂窝模拟器结果不是实体手机公网运营商测试。

WebRTC原生接收端通过该VPN接收1280宽H264视频，实际RTC统计video/H264，双向DataChannel标记、错误fingerprint拒绝、实际Surface画面变化三项通过。SDK默认Android网络监控未提供VPN候选；PoC使用原生接口枚举，并仅导出临时节点私有候选，保留DTLS/fingerprint校验。正式产品必须从当前节点状态获取候选并处理网络变化，不能硬编码测试节点。

`scripts/test-embedded-vpn-relay-poc.mjs`只对获授权的临时Android模拟器eth0/wlan0设置IPv4+IPv6出站UDP阻断，保留DNS；不修改工作机或用户手机。阻断期间实际Tailscale ping确认DERP(sin)，延迟145/148ms；视频、错误fingerprint和实际Surface三项仍通过。私有证据 `embedded-relay-poc/` 包含路由、阻断计数、仪器结果与截图；finally移除本轮规则。该实验验证真实中继路径，但不是完整双端内嵌网络、持续1080p/30FPS、完整输入延迟、实体Windows/Xiaomi或最终签名APK验收。

检查点 `a6650c0` 的Linux/Windows CI通过（run 51515662022），本节后续源代码须以新的精确提交CI确认。新产品保持delivery hold，暂不发布APK。

### 新Compose远控与手机文件界面接入

新客户端桌面入口已接入独立RFB兼容流与原生Surface，画面绘制线程和UI分离，统一几何模型用于显示与输入。支持直接单击/双击、拖动、长按右键、双指缩放平移、滚动模式，退出/视口变化释放拖动；全屏保持同一租约，控制条空闲三秒或触摸画面收起，保留可拖动小型入口。键盘、快捷键、兼容流画质和真实显示模式/确认回退接口接入原生Sheet。WebRTC仍是独立实验，尚未作为产品主通道接入；不能把兼容流入口称作最终TeamViewer级体验。

`DesktopInteractionTest`通过实际隔离`:98`的RFB图像、Android物理触摸、目标背景变色、长按实际右键事件、留白点击无事件、同租约全屏和单Activity键盘Sheet，修复后的1项9.079秒通过（`new-desktop-interaction-toolbar.log`）。测试曾在鼠标光标所在像素采样误判背景变化，现检查邻近背景及实际呈现前置条件；没有降低通过门槛。控制条动画初帧语义尚未出现时测试点击失败，改为等待真实入口出现。此前桌面/几何/状态/UI9项回归通过；随后生命周期/切电脑绑定与位图释放变更还需继续扩大验收。没有持续媒体与Sheet联合性能、全部手势/旋转/断流、硬件编码或实体设备结论。

手机工作文件入口已接入独立工作目录、SAF导入导出和文本预览，目录40项分页，独立会话模型/权限设置与Key移除。手机poll仅在记录版本/审批变化时发布新UI状态，避免无变化重绘。`PhoneFilesInteractionTest`验证实际导入、重名保留原文件、超限不产生文件、路径逃逸拒绝及原生文本预览；连同窄屏大字体和手机harness共12项6.557秒通过（`phone-files-regression.log`）。SAF系统选择器取消、撤权与实际导出目标还未完成全交互验收，不能称附件功能全部通过。

源码检查点 `2b09bfd` 的Linux/Windows CI通过（run 51532248516）。本机主服务68项回归为66通过、2项Windows专属跳过。后续新增界面需要新的精确提交与对应测试，不发布本阶段APK。

### 电脑网络核心标识隔离

基于固定上游 `71dd0c84df5ff1b85cbe07bf5bdcef1a51b48238`，采用精确源码变更隔离Windows服务名、默认网卡、Wintun类型/GUID、私有named pipe及用户开发模式管道。源码片段必须唯一匹配，否则构建失败，避免上游变化静默漏改。卸载路径不调用共享Wintun驱动卸载；系统安装器仍需实现仅移除本产品网卡与路由。原上游源码保持清洁，产品改动应用在独立构建目录，不使用宽泛字符串替换。

Linux与Windows amd64新二进制构建通过，分别约31.1MB/26.8MB；这不是安装包或已完成系统服务。Windows每用户私有管道显式使用上游 `--windows-mode=dev`，修复默认管理员管道校验拒绝原自定义管道的真实配置问题；Linux系统模式使用tarsagent0。8项适配器单测通过，Linux新二进制实际独立LocalAPI启动/停止与进程SIGKILL恢复、重复启动、取消恢复、有限失败通过。测试未加入任何新tailnet节点。

CI新增两平台固定Go构建与包内用户态核心实际启动/状态/停止；尚待精确新提交结果。新客户端检查点 `25667cd` Linux/Windows CI通过（run 51535622909），不包含本段新增系统适配。正式Windows SCM安装、Wintun权限、真正TUN/VPN、UAC/锁屏/卸载及Ubuntu开机托管未通过，delivery hold继续保留。

后续真实Windows CI发现两处问题并保持失败记录：Windows不支持POSIX0700验收，现通过whoami SID/icacls移除身份目录继承权限、明确授予用户/System/Administrators访问；随后Windows核心构建与8项适配器测试通过，但Node原生named pipe连接没有上游要求的identification impersonation，真实LocalAPI启动测试失败。新增Go私有管道桥使用上游ConnectCurrentUserContext，验证服务端owner/DACL并获得正确识别级别；接口限定已知LocalAPI、输入64KB/输出2MB/15秒/禁止重定向，错误不返回上游身份数据。辅助二进制交叉构建通过，仍待新WindowsCI真实运行结论，不能把修复代码当作已通过。

### 开发机历史与创建界面

新历史页展示用户/Agent/工具消息，提供更早记录分页与读取重试；任务列表支持当前结果搜索、刷新和空状态。创建界面显示真实工作目录模型及思考强度。回执必须包含有效threadId且未明确拒绝才清pending；成功后只清已提交原草稿，等待期间编辑的新内容保留。`RemoteTaskInteractionTest`在test-only服务验证真实Compose历史翻页、模型/思考强度与一次POST，连同旧请求隔离共5项4.302秒通过（`remote-task-accepted-regression.log`）；未新建真实Codex聊天，不冒称最终真实任务完成。测试曾将标题和按钮同名节点混用，以及清理草稿时先恢复endpoint导致清错地址，已明确点击Button并按原endpoint清理。
