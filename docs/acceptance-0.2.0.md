# 0.2.0 原生 Android 验收

日期：2026-12-23。Android versionCode 8。发布门槛要求完整验收、签名新装以及精确源码提交的 Linux/Windows CI 通过。

## 交付结构

Android 主入口为原生 View/ListView、Activity 内弹窗、SurfaceView/Canvas 桌面和 PdfRenderer；不创建 WebView。LegacyActivity 只编译到 debug 测试包，release 不包含该类。PWA 保留独立入口，原有 67 份公开兼容资源仍随包提供。

任务、模型、工具和技能在工作机原 Codex 上执行。手机提供原生任务创建、原始聊天记录及分页、会话搜索、文件预览、浏览器预览、审批、连接和恢复。远程桌面提供全屏/退出全屏、横竖屏、缩放、操作模式和输入；返回键先退出全屏，连接租约不变，工作机分辨率不变。复杂会话输入通过原生 RFB 画面操作原桌面控件，保留原附件、模型、权限、发送和停止行为。

统一 AWR 灰蓝、48 dp 触控区域、260/200 ms 弹入弹出。嵌套弹窗位于同一个 Activity 窗口，实时桌面通过独立 SurfaceView Canvas producer 合成；背景阴影使用 8 MB 有界共享缓存；弹窗期间只缓存静止的手机主页，关闭后释放硬件层，实时桌面始终持续绘制。草稿写盘异步执行，待确认任务先持久化再发送。每个 endpoint 隔离状态，配对 Cookie 由 Android Keystore AES-GCM 加密。

原生 WSS 校验证书、主机名和握手，10 秒心跳保持空闲连接，桌面使用 RFB 3.8 的 Raw/CopyRect/Hextile/Zlib 编码。解码缓冲与已提交帧分离，原生 raster Canvas 只复制可见矩形，显式使用 RGBA_8888；专用 SurfaceView 绘制线程提交，按 vsync 合并通知，首个画面提交后才启用填入。按 dp 保持桌面文字大小，双指缩放和平移映射回原坐标。输入队列保留键/按钮边沿，仅合并连续移动，超载明确提示断开。

## 验收范围

完整脚本：`scripts/release-check.mjs`。所有桌面输入、截图、窗口操作只发生在自有 Xvfb :97/:98。GPU Android 模拟器为无窗口 host GPU、HWUI OpenGL；绝不在用户 DISPLAY=:1 放测试窗口或操作。

Node 回归、PWA 启动/认证故障、恢复入口、请求回执、真实 Tailscale HTTPS/WSS、2 Mbps/180 ms 蜂窝形状代理、真实模型任务、本机只读技能检查、运行中同会话追加、网页动画与 120 秒隔离桌面均进入原有门槛。

另验证原生 10 项：键盘显示时底部导航避让、关闭可编辑弹窗后键盘收起；导航/搜索/历史分页；模型选择与丢响应回执；待确认请求阻止重复；Activity 与加密状态恢复；文本/PDF 与损坏文件；浏览器/审批原生弹窗；慢下载取消；过期认证/错误 JSON/离线恢复；真实 RFB 像素/输入/旋转/31 秒空闲心跳/全屏/横屏/返回键保留会话/同租约断线重连/关闭释放。

独立目标进程 force-stop 分别检查配对和草稿、配对和未确认任务请求。请求身份保留，未确认任务保持禁用，重启不自动提交。联合动画和 120 秒 soak 使用实际 Canvas presented 计数，不能用解码计数或 idle 弹窗代替。截图像素核对真实 SurfaceFlinger 合成画面，120 秒期间定期截图确认像素持续变化。

## 实测与发布记录

完整 `release-check.mjs` 已通过（`final6`）。随后在签名实测中修正配对成功后的旧错误提示，以及键盘遮住底部导航/关闭弹窗后未收起的问题；增加真实 IME 回归，重新执行原生 10 项、联合流畅度、120 秒持续更新和独立进程恢复，均通过。签名代理测试发现旧 Android Proxy.getHost 无法按真实 HTTPS endpoint 正确选路；改用 ProxySelector.select(endpoint)，保留 CONNECT/TLS 校验。修正后原生 10 项、联合流畅度、120 秒持续更新及独立进程恢复再次通过；下表原生数值来自最后这一轮。

| 检查 | 实测结果 |
| --- | --- |
| Node | 45 项；Linux 43 通过，2 个 Windows 原生检查由 Windows CI 执行 |
| 原生功能 | 10 项通过，包括真实键盘、全屏/横屏/返回、像素与输入、同租约重连 |
| 原生联合流畅度 | P50/P95/P99 = 16/17/32 ms，deadline missed 8.08%，实际更新 12.43 FPS |
| 原生持续更新 | 120.21 秒，12.47 FPS，最大更新间隔 134 ms，堆内存增长 -4,317,184 字节；实际截图像素持续变化 |
| 旧 Android 兼容路径 | 9 项、renderer 真正终止、进程恢复；联合 P50/P95/P99 = 16/16/16 ms，deadline missed 12.54%，实际绘制 9.99 FPS |
| 网页动画 | 360 帧，P95/P99 约 16.8 ms，超过 33 ms 为 0 |
| 网页弱网桌面 | 120 秒，12.44 FPS，最大更新间隔 149.9 ms，堆增长 533,853 字节 |
| 实际任务 | 真实 tailnet 配对和离线恢复、工作机模型回复、本机命令/四个技能文件存在性、运行中同聊天追加全部通过 |
| 服务恢复 | 手机控制重启、主进程崩溃、控制器崩溃、停止主服务后的独立认证及 watchdog 拉起通过；两个服务开机启用 |
| 签名与包结构 | release/lint、v2/v3、67 个资源与 staging 逐文件相同；DEX 无 LegacyActivity/WebView 类描述符 |

签名新装整轮验收通过：禁用系统 WebView provider，经真实 Tailscale HTTPS 与 2 Mbps/180 ms CONNECT 代理配对；手机创建任务后原工作机模型回复 NATIVE_SIGNED_OK；独立 :98 的真实 WSS/RFB 连接、沉浸全屏、实际指针像素变化、退出全屏及返回关闭通过。测试结束恢复代理与 WebView provider。脚本为 `scripts/test-signed-android.mjs`。

APK：908441 字节，SHA256 `d1e3eb0c04dd7f1e8c57e03b713712ee196662af6c5b3890276d1918efa00058`。签名证书与 0.1.6 相同，证书 SHA256 `49316b357c0559dddd9c48fba8f1826f5d473626898109c35affd40deccc3710`。

源码归档由 Release 对应 Git 提交生成；Linux/Windows CI 必须针对该提交成功后才发布。Actions 与 Release 提供可核对的提交及校验文件。

原始日志位于私人 `.state/release-check-0.2.0-final6.log`、`.state/native-keyboard-complete.log`、`.state/native-keyboard-process-death.log`、`.state/native-endpoint-proxy.log`、`.state/native-proxy-process-death.log`、`.state/service-recovery-0.2.0.log`、`.state/signed-proxy-final4.log` 和 `.state/candidate-results`。截图、状态、身份与签名资料不上传公开仓库。

## 失败历史与边界

浮动 Dialog 多表面、未复用阴影等尝试曾超过原 15% deadline-missed 门槛；失败日志保留。改为同 Activity overlay、临时动画层、vsync 合并、可见 bitmap 更新和共享阴影缓存后复验。同面 Canvas 方案在部分样本仍超过 15% 门槛，改为原生 SurfaceView 的独立 Canvas producer；所有弹窗仍在单个 Activity 窗口中。未降低门槛，未暂停桌面传输以掩盖卡顿。桥接与测试传输关闭额外 TCP 聚包延迟，保留原 2 Mbps/80 ms 形状网络；恢复实际更新帧率。进一步关闭 x11vnc 小变化休眠及忙碌退避，保留 20 ms 有界轮询和真正空闲的屏幕节流。SurfaceView 改用独立 raster Canvas，避免与 UI renderer 争用 GL context；真实像素测试发现并修复默认 RGB565 量化，显式使用 RGBA_8888。旧 PWA 兼容弹窗仅在动画期间缓存面板，不暂停实时桌面。旧 Android WebView 兼容入口将绘制合并到 100 ms 间隔，保留所有 dirty rectangles，并让 flush 等待真正绘制；仅识别旧客户端 User-Agent，不限制原生客户端或普通 PWA。noVNC 完整 backing canvas 与可见 canvas 使用 raster context，减少与 UI renderer 的 GL 争用。原生客户端不受该兼容刷新限制。

签名验收脚本先补齐 Android 首次沉浸提示和返回关闭步骤；一次模拟器宿主 XCB 断言退出、一次新旧 ADB 启动冲突均作废，重新启动专用模拟器后整轮验收成功。一次本机构建失败后的旧 APK 采样作废；一次进程测试找到 0 项，视为失败，不能作为通过结果。最终以重新构建和完整脚本记录为准。

模拟器不是 Xiaomi 17 Max 实机；Windows CI 不是 Windows Codex、VNC、手机物理完整链路。120 秒小块画面持续更新不代表全屏视频 60 FPS。弱网为限速加真实 tailnet TLS，不是实体手机流量实测。服务开机启用与自愈测试不等于重启整台工作机。换电脑须重新登录 Codex/Tailscale/外部工具，私有认证不会随公开源码迁移。

APK 无填充资源，不内置模型或桌面运行环境；安装包大小不作为质量验收标准。
