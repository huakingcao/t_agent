# 0.2.1 原生 Android 验收

日期：2026-12-23，versionCode 9。完整功能、联合性能和进程恢复 gate 已通过；签名包、公网中继和精确提交的 Linux/Windows CI 均为发布前置条件。下载仅在全部通过后开放。

## 本次修复

真实已有大聊天的单个 turn 可超过桌面 App Tools 响应限制。移动端首先通过官方接口读取无原始 outputs 的有界投影，超限时从 3 turns 重试 1 turn；单条仍超限或移动投影过大时，仅在本机只读打开原 rollout，以换行偏移索引分页。每页最多 32 条、每条 1800 字符、单条读取 256 KiB；超长、坏 JSON、坏内容结构和 analysis 记录不会导致整页崩溃。索引只保存偏移，最多缓存两个文件，路径限制在 Codex home。官方 ordinal 和本地游标均绑定聊天，不跳回最新页；最后一页省略 null 游标。

网络故障不触发历史 fallback 或任务重发，错误目标聊天响应直接拒绝。Android 第一次失败保留重试、会话列表和原始输入框；刷新失败保留当前内容。原生历史状态和角色使用可读文案。全屏文字输入区避让真实 IME，关闭编辑弹窗收起键盘。既有聊天、模型、权限、附件、发送和停止仍由电脑原 Codex 控件提供。

## 真实离线资源与 UI

APK 至少 50 MiB。四档 Noto Sans CJK TTC（Light/Regular/Medium/Bold）合计 76,050,248 字节，分别用于辅助文字、正文、按钮和标题；SC index 2，有界 Typeface 缓存及系统 fallback。TTC 保持未压缩，可由 Android 直接映射，不在首次启动时解压整套字体。上游 revision、各文件 SHA256 和 OFL 许可证 hash 固定在 `config/native-fonts.json`；staging 严格校验，离线缓存缺失明确失败。资源实际用于界面，不添加填充文件。

原生入口保持 AWR 灰蓝、圆角、柔和阴影和 260/200 ms 弹入弹出；所有弹窗在同一个 Activity 内，实时桌面由独立 SurfaceView/Canvas producer 提交。原生视觉图库检查主页、会话、历史、新任务、文件、工具、浏览器、审批、PDF、设置、配对和历史错误恢复共 12 个界面；截图保留在私人 `.state`，不上传公开仓库。

## 验收矩阵

完整入口 `scripts/release-check.mjs`，真实 Tailscale HTTPS/WSS、180 ms 握手和 2 Mbps CONNECT 形状代理，自有 Xvfb :98；GPU 无窗口 Android 模拟器，1080×2220、440 dpi、60 Hz、HWUI OpenGL。所有桌面输入和截图均针对隔离显示器，不在用户真实桌面放窗口或操作。

覆盖认证/启动失败、坏 JSON、过期配对、断网重连、目录/预览迟到和取消、丢任务响应、待确认回执、防重复、同聊天执行中追加、模型与技能文件检查、实际已有聊天完整分页及错误目标保护、文字/PDF/坏文件、真实浏览器截图、审批、真实 RFB 像素和输入、全屏/横竖屏/键盘/返回/心跳/租约恢复、进程 force-stop 和加密草稿/未确认请求恢复。网页及原生持续更新各 120 秒，弹窗联合测试必须在实时桌面保持绘制时通过；原 P50/P95/P99、deadline-missed、FPS、最大间隔和内存阈值不降低。

独立服务恢复脚本已验证：经手机 HTTPS 控制重启；主进程 SIGKILL 后 PID 改变并恢复；恢复控制器 SIGKILL 后恢复；停止主服务后独立认证入口可达，watchdog 自动拉起。两个系统服务均 enabled。没有重启整台开发机。

## 验收结果

完整 gate 日志：私人 `.state/release-check-021-native-bridge-final.log`，末尾 `Release checks passed`。最终单元测试共 56 项，Linux 54 项通过，Windows 专属 2 项由 Windows CI 执行。

| 测项 | 实测结果 |
| --- | --- |
| 真实已有主聊天 | 32 页完整读取，另检查 11 条既有聊天；有界响应及聊天 ID/游标核验通过 |
| 网页动效 | 360 帧；P50/P95/P99 = 16.7/16.7/16.8 ms；超过 33 ms 为 0 |
| 网页持续桌面 | 120.001 s，1490 次可见更新，12.417 FPS，最大间隔 233.3 ms，heap 增长 309874 bytes |
| 旧兼容 Android | 9 项通过；真实 renderer death 与进程死亡恢复通过 |
| 旧兼容空闲弹窗 | P50/P95/P99 = 16/18/26 ms，janky 7% |
| 旧兼容实时桌面 + 弹窗 | 16/21/31 ms，janky 7.33%，输入桌面 10.035 FPS；实际 Canvas post ≥8 FPS、compositor 像素持续变化 |
| 原生 Android 功能 | 14 项通过；12 页 AWR 视觉图库通过 |
| 原生实时桌面 + 弹窗 | 16/17/26 ms，janky 7.33%，12.395 FPS |
| 原生持续桌面 | 120.239 s，12.442 FPS，最大间隔 158 ms，heap 增长 -28672 bytes |
| 原生独立 force-stop | 加密配对、草稿与未确认请求保留；无自动重发 |
| 服务托管 | 手机 HTTPS 重启、主进程/控制器 SIGKILL、主服务停止与独立恢复入口、watchdog 自动恢复均通过；两个系统服务 enabled/active |

测试未降低原性能阈值，也未冻结桌面背景。旧 PWA 的最终方案为 debug-only `LegacyFrameBridge`：原有 WebView RFB 解码/输入保持，可见像素本机复制到独立 raster SurfaceView，避免与原生弹窗争用 GL。队列、字节、像素、页面/origin、取消和销毁均有界。正式原生客户端直接解码 RFB，release DEX 不含 LegacyActivity、LegacyFrameBridge 或 WebView 类型。

最终签名 APK：76,963,361 bytes（73.40 MiB），SHA256 `62a4aafa02c5991a64b6a122f4c0878456abf164ffae74ce665326842cb5d34d`。67 个 workbench 文件与 5 个字体/许可证文件逐文件匹配 staging；TTC 为 ZIP_STORED。签名 v2/v3 校验通过，证书 SHA256 `49316b357c0559dddd9c48fba8f1826f5d473626898109c35affd40deccc3710`。

公网专项使用自有网络 namespace 的第二个 Tailscale peer，禁止 UDP 直连及 RFC1918 新连接，实测 `via DERP(sin)`，再通过 SOCKS/CONNECT 加 180 ms 握手、每方向 2 Mbps 限速，TLS 校验保持开启。真实 HTTPS 返回 200；签名 Android 新装验收在此路径执行，WebView provider 禁用，读取原有主聊天及至少四页更早记录、实际模型任务和隔离桌面 WSS/RFB 全屏/输入均须通过。

Linux/Windows CI 对 v0.2.1 的精确源码提交运行单元测试、fresh portable checkout 与 PowerShell 语法检查；具体运行链接见同版本 GitHub Release。发布 APK、源码归档与 SHA256SUMS 对应同一提交，下载后再核验 hash。本轮 17 个测试聊天已通过官方接口逐条核对身份后删除，原有主聊天保留。临时网络节点、隔离 desktop、emulator、代理和 8443 测试 Serve 在验收后清理，保留正式 443 与两个托管服务。

早期失败已修复并撤回无效方案：历史投影丢 compact 工具记录、签名冲突、分页 loading race、旧兼容联合绘制超限；硬件层、重复 scrim、rAF、opaque canvas、模拟器 Vulkan 未提供可靠改善，均未进入交付。与构建重叠的原生性能采样不作为合格证据。

## 边界

模拟器不是 Xiaomi 17 Max 实机，Windows CI 不是 Windows Codex 与手机的物理完整链路。独立 peer 的公网 DERP + 限速 + TLS 仍不是实体手机流量实测。小块桌面持续更新不代表全屏视频 60 FPS。技能存在性检查不等于验证飞书个人登录或执行真实 Jenkins/机器人发布。服务开机启用和崩溃恢复不等于已重启整台工作机。新电脑须重新登录 Codex、Tailscale 和外部工具；私有认证和原始聊天不进入公开源码。
