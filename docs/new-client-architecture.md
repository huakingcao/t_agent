# 新 Android 客户端架构设计

状态：设计与可行性验证阶段，尚未工程验收，禁止作为新版本交付。本文优先于此前0.3增量改造方案。

## 目标与执行边界

用户要求的是三个独立模块，不能把第三个模块实现为开发机上的第三方模型入口。第一、二模块连接开发机；第三模块在Android执行agent harness与工具，模型推理由DeepSeek/GLM官方云API提供。手机不需要开发机在线就能使用第三模块。

| 模块 | 执行域与身份 | 主要能力 | 不得混用 |
| --- | --- | --- | --- |
| 开发机Agent | 开发机Codex、既有账号、配置和skills | 创建/查看/继续/停止任务，原始输入框、模型、附件、权限、审批 | 手机模型Key不能充当开发机认证；历史不复制为另一套聊天 |
| 远程桌面 | 开发机图形会话；Tailscale与工作台租约 | 全屏点击、拖动、缩放、键盘、剪贴板、画质、分辨率、恢复 | 输入必须绑定当前控制租约、会话和显示配置版本 |
| 手机Agent | Android应用UID、手机独立密钥库 | 本地会话、流式思考/回复、工具循环、文件、命令、审批、停止 | 不读取工作机的model provider配置，不自动继承电脑的飞书/Jenkins登录 |

“超越Codex+TeamViewer”以此使用场景的功能和操作体验为目标。重写和测试数量本身不证明超越；需有同设备、同网络、同任务的比较证据。商业会议、企业许可证管理等不属于本次远程Agent客户端范围。

## 新工程与依赖方向

建立独立`:client` Android应用模块，保留安装applicationId和签名身份，使用全新启动Activity、Compose导航和状态管理，不依赖旧`:app`的MainActivity、弹窗、页面、桌面SurfaceView或输入队列。旧客户端仅作为回归对照，不能成为新版本的发布入口。现有工作机服务接口保留兼容以保护历史任务；新增媒体服务通过版本化能力协商接入。

```mermaid
flowchart TB
  UI[client: Compose界面与设计系统] --> Router[类型化路由 / 返回栈 / Sheet Host]
  Router --> W[Workstation ViewModel]
  Router --> D[Desktop ViewModel]
  Router --> P[Phone Agent ViewModel]
  W --> WG[Host Gateway / 回执仓库]
  D --> DC[Desktop Controller / 坐标变换 / 输入Actor]
  DC --> RTC[WebRTC视频与DataChannel]
  DC --> RFB[独立RFB回退通道]
  P --> PA[phone-agent: Harness / 工具 / 前台服务]
  PA --> PK[手机Keystore密钥库]
  PA --> PF[手机私有文件 / SAF导入导出]
  PA --> API[DeepSeek / GLM官方HTTPS]
  WG --> HOST[开发机工作台与Codex adapter]
  RTC --> MEDIA[开发机媒体服务 / 捕获与编码]
  RFB --> HOST
```

状态与并发要求：三个模块分别拥有CoroutineScope、请求世代、取消令牌和不可变StateFlow；一个模块的错误不能重绘或关闭另一个模块。UI只观察状态，不执行磁盘、网络、编解码或大JSON解析。持久状态先写入再提交有副作用请求，短暂状态不持久化为成功。退出页面取消读取，不取消已经明确由用户发起的后台任务。

## 设计系统与交互

保持用户AWR附件的浅灰蓝、层次和弹入弹出意图，原生实现，不逐项照抄HTML。统一色彩、字体、圆角、间距、触摸范围、图标和动效token；所有应用弹窗由单一Compose Sheet Host绘制，禁止混入系统AlertDialog。Android权限框、文件选择器、安装器属于系统界面。

手机Agent和开发机Agent都有完整输入区，但分别显示清楚的执行域。开发机原始桌面输入框是同一聊天的实际控件；新客户端不能借“打开电脑”遗留全局目标，导致之后发送串到旧聊天。列表稳定key、分页和增量更新；草稿按执行域、工作机和会话隔离。

远程桌面进入全屏时仅保留小型可拖动操作入口。浏览时隐藏控制面板，操作或长按时展开，触摸画面和空闲超时收起。键盘、右键、滚动、快捷键、缩放、分辨率、画质各为可操作独立面板。平移模式与控制模式明确；双指缩放过程中必须释放远端鼠标，不能误拖动窗口。状态提示不能遮挡主要操作区域。

键盘面板分为“控制按键”和“文字输入”，切换保留未发送的文字。控制按键按基础、字母数字、F1–F12和快捷操作分组，避免同时展开整套长键盘；修饰键跨分组保留，实际发送后释放。文字发送到电脑当前焦点，不定位Codex。横屏输入法高度不足时保留固定的编辑、发送与收起行。分组只改变查找与绘制范围，不替代电脑应用本身的快捷键语义。

## 开发机Agent状态机

任务草稿包括目录、文本、模型、思考强度和请求ID。目录/模型变化使当前目录的模型catalog失效。提交状态为draft→validating→dispatching→accepted；校验失败进入rejected且保留草稿；结果丢失进入uncertain，查询原回执，不自动创建第二次。只有明确未创建的请求可解除；cancelled墓碑阻挡迟到POST。目录创建由用户明确操作，父目录与授权根必须有效。

历史读取绑定thread ID和页游标，迟到页不能覆盖新选中聊天。读记录和远程原始输入框是两个入口；两端同时使用同一开发机聊天不要求先关闭电脑聊天。发送和停止需要明确回执；正在执行时支持继续追加的具体语义以Codex实际能力为准。

## 远程桌面状态机与媒体

连接先协商服务版本、桌面权限、显示器、媒体能力，再申请控制租约。lease绑定controller ID、thread ID、显示版本和递增序号。WebRTC作为候选主通道，Android硬件解码、Surface呈现；RFB作为独立文本/兼容回退。通道切换保持同一租约，切换期间输入暂停并释放按键。媒体失败不得重新导航到旧聊天。

网络自适应根据吞吐、RTT、丢包、解码和呈现队列调节码率、帧率与分辨率，采用滞回与冷却时间；静止桌面不算低帧率故障。手动画质优先，提供自动/省流/均衡/清晰。分辨率修改用事务与20秒确认倒计时，失联、进程重启、未确认自动回退。实际能力来自驱动，不能显示不可应用的假模式。

重连有限退避且可取消；手机网络不可达、主服务异常、Codex未运行和租约失效分别处理。独立恢复入口只有确认主服务异常才尝试重启，避免手机断网重启健康电脑。开机拉起、进程崩溃恢复、日志和限频属于主/恢复/媒体三个托管单元。

## 手机Agent状态机与工具

官方provider adapter独立：DeepSeek `https://api.deepseek.com`，GLM `https://open.bigmodel.cn/api/paas/v4`。手机保存各自Bearer Key和模型名；列表/日志不暴露Key，禁用自动填充和备份。支持流式content/reasoning_content、分片tool_calls与完整工具消息组。认证、额度、限流、超时和断流不自动重发有副作用工具。

会话由持久仓库保存；idle→queued→running→approval→completed/failed/stopped。App退出后前台服务继续已授权任务；系统杀进程后标interrupted，不能把正在执行的工具自动重放。停止同时断开API、释放审批等待并终止子进程树。请求ID去重；保存失败不得显示“已发送”。

初始工具范围为手机App工作目录的列出/读取/写入/搜索、SAF导入导出及App UID下Android sh。写入使用原子文件；大小、时间、输出和轮数有界。只读禁止写和命令，逐次审批展示实际参数，完全访问仍受Android权限限制。Android sh不是完整Linux开发环境，系统沙箱也不等于额外chroot；Git/运行时扩展必须经过单独可行性验证才能对外宣称支持。

## 发布与可观测性

开发阶段先完成选型和关键PoC，再逐模块实现。最终APK必须由新`:client`构建；检查DEX中没有旧启动Activity/原生旧UI。APK≥50MiB，资源来自真实离线字体、媒体库及有效运行时，禁止填充。每次发布绑定源码commit、签名、功能矩阵、布局图库、帧统计、异常记录和下载hash；Linux/Windows CI与本机实测分别标注。

测试不能操控用户真实桌面。所有窗口和桌面输入使用隔离显示；手机外网模拟使用独立网络命名空间并阻断局域网直连。失败门槛阻止发布；不要求用户安装中间APK协助测试。

详见[选型记录](adr/0001-native-client.md)、[可行性分析](new-client-feasibility.md)、[验收矩阵](new-client-acceptance.md)。


## 三端内嵌组网与电脑应用（新增需求）

Android、Windows、Ubuntu均由产品集成Tailscale核心。手机首次使用由应用引导VPN授权与账号登录；电脑安装器随包管理核心服务、工作台与媒体组件，不要求用户再安装Tailscale或手工配置Serve。三个执行域独立，不因网络登录失败禁止手机本地Agent。

network-core使用固定上游源码和许可证，通过Android JNI/VpnService、Windows服务和Ubuntu服务适配。优先官方VPN路径以支持标准WebRTC UDP；tsnet应用专用TCP模式不能冒称已经解决媒体网络。桌面推荐Electron壳与受限IPC，复用原Node adapter保持Codex语义；捕获/输入在用户会话进程，系统网络服务单独托管。

新增PoC验证必须在没有外部Tailscale的Android和电脑环境中进行。已有本机守护进程的HTTP200不能算内嵌组网通过。详见[内嵌组网ADR](adr/0002-embedded-network-and-desktop.md)与[电脑应用ADR](adr/0003-desktop-application.md)。


## 多电脑管理（新增需求）

支持设备列表管理多台已授权电脑，并选择目标进入任务和远程桌面。每台电脑独立WorkstationSession、固定HostGateway、凭据/历史/模型/草稿/pending和恢复状态；切换目标释放原桌面输入与控制租约，拒绝迟到旧帧与请求。不取消已被原电脑接受的后台Agent任务。手机本地Agent不随电脑切换。详见[多电脑ADR](adr/0004-multiple-workstations.md)。
