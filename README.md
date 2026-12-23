# Tars Agent

原生 Android 客户端与 PWA 远程使用开发机上的 Codex。手机与电脑共享同一聊天，任务与工具在电脑执行；支持任务创建、实时消息、文件预览和桌面操作。保留 AWR 浅灰蓝风格及弹入弹出动效。Android 主入口使用原生 View、ListView、Canvas 和 PdfRenderer；PWA 继续独立提供，配对有效期 30 天。

[部署与配置](docs/deployment.md) · [Windows 指南](docs/windows.md) · [架构](docs/architecture.md) · [0.2.2 界面验收](docs/acceptance-0.2.2.md) · [下载 APK](https://github.com/huakingcao/t_agent/releases/latest)

## 快速部署

新电脑需安装并登录 Codex 桌面应用，安装 Node.js 24、Python 3、Chrome、Tailscale 和 Codex CLI。桌面应用须提供兼容的 App Tools 本地接口，CLI 单独运行不能共享桌面聊天。

```bash
git clone https://github.com/huakingcao/t_agent.git
cd t_agent
npm ci
# 在新电脑 Codex 中创建配置用聊天，复制它的 ID；工作目录先加入桌面项目
node scripts/setup.mjs --context YOUR_DESKTOP_THREAD_ID --root /absolute/workspace
npm start
```

Linux 可用 `scripts/deploy-linux.sh` 与 `scripts/start.sh`，Windows 可用 `scripts/deploy-windows.ps1` 与 `scripts/start.ps1`。安装登录启动服务详见指南。新电脑加入手机所在 Tailscale 网络并启用 HTTPS Serve 后，在**同一 Android App 的连接设置中换成新电脑地址**，用新电脑 `.state/access-token` 配对；不用重编 APK。

## 包含的配置

- `config.example.json`：无密钥的工作台模板；setup 根据当前系统生成实际 `config.json`。
- `config/codex.example.toml`：模型服务与完全访问权限模板；密钥从环境变量读取，需与原 Codex 配置手工合并。
- Linux systemd / Windows 当前用户交互计划任务、Tailscale Serve 与 Android 构建脚本。
- 私人技能迁移：`node scripts/portable-profile.mjs export` 和 `import /private/path`，只通过私人通道传输，导出目录不提交 Git。
- GitHub Actions Linux/Windows 验证，包括 Windows PowerShell、命名管道与 Win32 截图。

原账号、认证、工作台 Cookie、配对密钥、APK 签名私钥和聊天数据库均不随源码上传。新电脑需重新登录模型、飞书、Git/SSH 与 Jenkins。复制代码不会自动迁移旧聊天历史；旧电脑的工作仍保留，可在 App 中切回旧地址。

## 能力与验证边界

Linux 桌面控制当前支持 X11；Windows 使用 PowerShell/.NET/Win32，需当前用户登录。支持虚拟屏幕、窗口切换、鼠标、拖动、Unicode 输入、按键和滚动；锁屏/UAC 与更高权限窗口无法由普通输入接口控制。

模型列表读取新电脑的 Codex 配置；列表可见不等于提供商授权可用。技能知识可迁移，工具登录需重新核验。Android 会话通过原生 RFB/Canvas 操作桌面真实输入区、附件、模型、权限和发送/停止按钮；PWA 使用 noVNC，历史页只读。Linux 需 x11vnc，Windows 需另配仅监听本机的兼容 VNC 服务。App Tools 为安装版本的本地接口，桌面升级后需复验。

本机已验证 Linux + Android 同一聊天收发、执行中追加消息、桌面控制和原生 PDF。Windows Runner 检查不等于真实 Windows Codex + 手机全链路验收，部署时需按指南逐机核验。

```bash
npm test
npm run doctor
node scripts/build-android.mjs
```

构建 APK 需要 JDK 17、Android SDK 37、build-tools 36.1.0；支持 Windows/Linux，签名资料保存在忽略目录 `.state/android-signing`。保留原签名才能给现有 App 覆盖升级。Happy 旧兼容补丁保留，运行时不包含，Windows 默认桌面模式不依赖 Happy。


## 原生 Android 架构（0.2.1）

主入口不创建 WebView：工作台、会话搜索、任务/模型选择、连接恢复与文件预览均使用原生组件。ListView 复用会话和文件行，弹窗共享 Activity 的 compositor surface，不创建浮动系统窗口。桌面协议使用经过证书验证的 WSS 与 RFB 3.8，支持 Raw、CopyRect、Hextile 和 Zlib；完整 backing framebuffer 留在原生内存，只复制当前可见矩形到 SurfaceView 的原生 Canvas，并由专用绘制线程提交；工作台弹窗仍共享一个 Activity 窗口。实际大小按 dp 映射，14 px 桌面文字显示为 14 dp；双指缩放、拖动和操作坐标映射回工作机。支持手机端全屏、横竖屏、缩放、操作模式及文字输入；返回键先退出全屏，不重建连接或更改工作机分辨率。

手机不运行模型或本地 agent。配对 Cookie 使用 Android Keystore AES-GCM 保存；每个工作机地址的草稿和待确认请求独立存储。提交断响应后核查相同请求回执，禁止盲重发。文件下载随所属预览关闭取消，PDF 有独立生命周期和 24 MB 页面缓存。系统没有可用 WebView 时仍可原生配对；只有迁移已有混合客户端 Cookie 时尝试读取旧系统 Cookie。

`LegacyActivity` 只位于 debug source set，用于保留 PWA 的回归验收，不在签名 release 客户端中。旧混合客户端将过密画面绘制合并到约 10 FPS，完整保留变化区域及输入；原生客户端不受此兼容限制。完整门槛包括原生进程 force-stop、实际 Canvas 持续更新、原生弹窗和桌面联合负载；原性能门槛保留。详见验收记录。

0.2.1 将超长已有聊天改为有界只读分页，官方接口单条超限时使用原机 rollout 的只读索引；分页游标绑定聊天，损坏和超大记录不会把整段内部工具参数送到手机。网络故障仍保留重试入口，不会重发任务。

发布 APK 至少 50 MiB。四档离线 Noto Sans CJK 字体实际用于正文、辅助说明、按钮和标题，资源固定到上游提交及 SHA256，保留 OFL 许可证；TTC 不压缩，Android 直接映射使用。首次构建会下载并核验约 76 MB 的字体；缓存后可用 `TARS_ANDROID_OFFLINE=1 node scripts/build-android.mjs` 离线构建。字体、签名与生成 APK 都不提交 Git，源码的 manifest 和 staging 脚本可复现资源。包体要求之外仍须通过功能、异常恢复和性能门槛。

0.2.2 修复原生工具栏文字裁切：同组按钮保持等宽、等高，按最长标签调整列数，末行不拉伸。历史页/会话页在大字体下可整体滚动，桌面画面使用安全区域的剩余空间；全屏输入独立滚动，避免键盘遮挡工具栏。新增实际文字边界、相同尺寸、重叠、触控和多屏幕/字体配置的交付门槛；0.2.1 的原视觉检查不足以证明工程级界面验收。

远程桌面默认直接点击/拖拽，支持双指缩放、全屏与原生输入、右键/滚动/快捷键；画质支持自动、清晰、均衡、省流并保存工作机偏好。可选择工作机实际支持的分辨率，20秒未确认自动回退，服务重启恢复未确认设置。真实桌面和布局的验收方法及边界见0.2.2报告。
