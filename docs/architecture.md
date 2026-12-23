# 执行与连接

Android/PWA → Tailscale HTTPS Serve → loopback Node 服务 → 当前用户 Codex App Tools IPC → 原桌面聊天。

手机请求只是远程输入；工具、文件、浏览器和代码任务在电脑执行。模型推理通过电脑配置的服务提供商进行。桌面与手机共享 thread ID，桌面应用自身处理执行中追加消息；不执行冷 resume，也不启动第二套 agent 后端。

工作台配对密钥首次部署生成，浏览器使用 HttpOnly Cookie，服务检查同源与请求大小。桌面工具接口为固定允许列表，没有开放任意 IPC 调用。创建与发送记录请求 ID，连接中断后不盲目重试。

文件仅允许 roots 内的真实路径，拒绝私有配置与越界符号链接。Linux 桌面为 X11，Windows 使用 PowerShell/.NET/Win32。手机通过认证后的 WebSocket/RFB 操作当前物理桌面；Agent 发起的工作台写操作仍需工作台确认，与 Codex 的命令审批配置分别管理。

Happy 1.2.9 的旧兼容代码与补丁保留，运行时不提交。Windows 快速部署使用原桌面路径，不依赖旧 Happy daemon。应用工具协议属于安装版本的接口，升级后必须复验。


## 原始桌面与竞态约束

会话打开 → 单调序号预占 → 串行读取/导航 → 生成租约 → 同源认证 WebSocket → loopback VNC。新请求在到达时撤销旧租约，旧请求每次异步返回后检查代际。输入粘贴与导航共用串行队列，旧租约不能输入到新选择的聊天。退出、切换、过期和登出均关闭或拒绝连接；流量积压有上限。

Web UI 不重建 Codex 输入控件，也不借助第二套 CLI backend 接管会话。原始 Codex 按钮通过物理桌面操作，历史页只读。手机填入通道保留剪贴板并粘贴完整 Unicode 文本，避免中文 IME 改写标点和逐键换行导致提前发送。


原始桌面连接依赖 [noVNC](https://github.com/novnc/noVNC)（MPL-2.0）和 ws，均锁定在 package-lock.json；可选 H.264 检测通过 src/novnc-assets.mjs 兼容适配，注明修改和 MPL-2.0 来源；包内包含 noVNC 许可证。


## 有界渲染与任务恢复

`public/remote-viewport.js` 基于锁定的 noVNC 1.7.0。完整 backing framebuffer 保留在 noVNC Display 中；手机 canvas 只绘制当前视口，输入坐标映射回原桌面。缩放与滚动按 requestAnimationFrame 合并，真实像素帧完成后才启用填入按钮。工作站增量请求按 33 ms 调度并检查背压和当前租约；不生成用户输入。网络异常后保留有效租约，不自动导航到旧聊天。

`public/workflow-state.js` 将草稿与待确认请求存储在端点对应的本地存储中，每个聊天各自保存文字。服务记录请求 ID 与原始内容，拒绝同 ID 的内容冲突。客户端断响应后查询 `/api/tasks/receipt`，不盲目重新创建任务；迟到回执不能清除后续草稿或新请求。

旧 Android debug/PWA 兼容入口的 renderer 终止后重建 WebView，并保留同源 URL；有限次数失败后提供统一风格重试面板。原生 PDF 下载、渲染与取消有独立线程边界和有界缓存。Activity 生命周期与目标进程 force-stop 均进入发布验收。 systemd 工作服务和独立恢复服务各自重启，恢复入口不依赖主服务在线。


## 原生 Android 主路径（0.2.0）

`MainActivity` 负责导航和视图生命周期，`NativeTaskComposer` 负责持久任务请求和回执恢复，`NativeDocuments` 负责原生预览，`WorkspaceClient` 负责后台 HTTP 与有界取消。`NativeStore` 按 endpoint 隔离草稿及 Keystore 加密 Cookie。工作站仍使用原有 Codex App Tools，不启动第二个会话执行后端。

`NativeSocket` 实现有大小限制的二进制 WebSocket，验证 TLS 主机名与握手摘要，支持 HTTP CONNECT 代理。`RfbClient` 在专用线程解码 RFB 3.8、VNC challenge 和四种像素编码，限制帧缓冲和矩形边界。`NativeDesktopView` 按 dp 保持文字大小，只复制已提交完整帧的可见区域，SurfaceView 专用 raster Canvas 线程提交 RGBA_8888 画面，避免占用 UI renderer 的 GL context，按 vsync 合并接收通知；`NativeInputQueue` 保持键和鼠标边沿顺序，只合并相邻移动，超载时明确断开并提示重连。

`NativeSheet` 在 Activity 中显示 AWR 灰蓝遮罩及位置/缩放动画。嵌套弹窗管理可访问性与返回操作；所有弹窗共享同一 Activity 窗口；连续桌面由独立 SurfaceView producer 提交，避免像素上传阻塞 UI 动画。`NativeFullscreen` 在手机本 Activity 中扩展同一 viewport 和原有输入控件，退出/返回恢复原布局及系统栏，租约不变；弹窗只临时缓存静止的手机主页，实时桌面不缓存为永久硬件层。PWA 独立使用 noVNC，旧 Android WebView 入口只编译到 debug 包用于兼容性测试。
