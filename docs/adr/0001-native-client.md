# ADR 0001：新客户端选型

状态：UI与执行域选型已确定，媒体主通道为候选方案，须通过PoC后定案。日期：2026-12-24。

## 决策原则

优先功能可用、少操作、低延迟、可恢复和可维护；安装体积不是优化目标，但遵守用户50MiB下限。现有失败说明旧MainActivity与共享状态不能作为新架构基线。不可用“技术先进”代替实测，也不能将所有成熟产品完整功能作为无边界承诺。

## UI方案比较

| 方案 | 优势 | 主要代价 | 选择 |
| --- | --- | --- | --- |
| 继续Java单Activity与手工View | 已有代码、迁移少 | 状态与弹窗纠缠；需要大量手工适配和生命周期恢复 | 淘汰为新基线，只保留测试对照 |
| Android Compose + 类型化状态 | 原生、统一动效和布局、可测语义、懒列表；媒体Surface可独立 | 需控制重组、主线程工作和依赖版本，不能自动保证流畅 | 采用，独立client模块 |
| Flutter + 原生媒体桥 | 跨平台、统一UI、成熟工具 | 当前仅Android需求；多一层桥接与运行时、媒体生命周期复杂 | 本轮不采用 |
| WebView/PWA | 快速复用网页 | 页面生命周期、IME、渲染、弱网与原生功能限制已影响体验 | 不能作为新版本主界面 |

## 远程媒体方案比较

| 方案 | 动态桌面/文字 | 网络与输入 | 工程代价 | 判断 |
| --- | --- | --- | --- | --- |
| HTTP截图轮询 | 动画和视频不适合；全帧传输浪费 | 输入与帧版本易错位 | 简单但难达到目标 | 排除主通道 |
| 独立RFB流 | 静态文字、局部更新和低损耗适合；高变化桌面带宽/解码压力较大 | Tailscale WSS容易部署；需独立坐标与租约保护 | 适中，兼容可验证 | 保留回退/清晰文本通道，不能单凭8FPS门槛称超越TeamViewer |
| WebRTC + H264硬件解码 | 动态桌面候选更优；文本需足够码率/分辨率 | 自适应拥塞、DataChannel；VPN/ICE/DERP必须验证 | 编码、捕获、信令、生命周期均需新服务 | 候选主通道，PoC通过后采用 |
| RustDesk整体fork | 成熟远控能力、原生媒体 | 现成穿透和平台支持 | AGPLv3、庞大Rust/Flutter工程、改造与维护成本 | 用作功能参考，不直接嵌入代码 |
| TeamViewer商业SDK | 成熟体验 | 依赖商业服务和许可 | 不符合本机自部署与独立控制方向 | 本轮不采用 |

暂选WebRTC视频+RFB兼容回退。两通道不是两个桌面会话，必须共用同一控制租约、坐标模型和输入Actor。PoC若无法达到网络与延迟门槛，应调整媒体方案，不能把回退通道冒称最终最优。

## 工作机与手机harness

开发机沿用Codex原始执行和历史，由兼容adapter提供能力协商；替换执行引擎会损失原skills和任务语义，因此不重建另一套工作机聊天。手机侧单独模块、官方provider adapter、前台任务服务与持久仓库，手机直接HTTPS调用；不能把开发机的OpenAI-compatible代理、认证头或模型名硬套给DeepSeek/GLM。

手机工具从可验证的Android能力开始；完整Linux运行时、Git和编译工具的体积、执行限制、许可与维护成本需另做PoC。安装包用实际字体、媒体编解码库和必要运行时达到体积要求，不塞无效文件。

## 决策证据

已抓取Android Compose性能、MediaCodec与前台服务超时官方文档；已验证Compose/OkHttp依赖能解析。WebRTC SDK Maven发布150.7871.10存在（2026-12-08）；存在不等于本机媒体功能已通过。宿主FFmpeg编译含libx264、NVENC和VAAPI编码器，尚未证明设备硬件编码可用。宿主Python为3.8，现代媒体服务不能静默依赖它；需隔离受支持Python运行时及锁定依赖。RustDesk源码许可证为AGPLv3，不引入其实现。

官方参考：

- https://developer.android.com/develop/ui/compose/performance
- https://developer.android.com/reference/android/media/MediaCodec
- https://developer.android.com/develop/background-work/services/fgs/timeout
- https://github.com/webrtc-sdk/android
- https://repo.maven.apache.org/maven2/io/github/webrtc-sdk/android/maven-metadata.xml
- https://api-docs.deepseek.com/api/create-chat-completion
- https://docs.bigmodel.cn/cn/guide/develop/openai/introduction

本记录只说明目前约束下的推荐选择，不能称为已证明全局最优或已超越竞品。

## 局部媒体PoC结果

原生WebRTC+H264已通过隔离UDP视频/双向DataChannel/错误fingerprint拒绝/实际Surface变化像素实验。编码偏好在offer前设置，接收端RTC统计实际codec为H264，出站包上限1200字节。此结果支持继续验证候选主通道；内嵌VPN、DERP、持续性能与输入链路仍是选型闸门。

固定aiortc1.14/OpenSSL运行时需DTLS记录边界适配，当前采用经过验证的DTLS1.2互操作路径，保持证书fingerprint与SRTP校验。`media/dtls_compat.py`使用上游私有接口，必须随精确依赖版本回归；不能无测试升级。正式安装器尚未冻结媒体运行时，不能把此Python实验直接称为三平台产品媒体服务。
