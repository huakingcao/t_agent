# ADR 0002：内嵌Tailscale与电脑应用

状态：方案选择与PoC阶段，不能称为已集成。用户于2026-12-24新增要求：Android、Windows、Ubuntu均由Tars Agent应用集成Tailscale能力，不再要求额外安装/手工配置Tailscale。

## 核查结果

Tailscale核心源码为BSD 3-Clause；tailscale-android采用允许修改与再分发的BSD形式许可证。需保留版权、许可证和第三方依赖说明，使用自己的应用名称，不宣称Tailscale官方产品。官方tsnet提供进程内用户态组网，支持Dial/Listen、私有DNS、独立State Dir、交互登录URL和LocalClient。libtailscale提供C库接口。源码、许可证和API可获得，不代表完整跨平台产品已经可用。

Android原生WebRTC通过系统UDP套接字通信。tsnet进程内的虚拟IP不会自动成为Android或Windows系统网卡，TCP/SOCKS桥能连接HTTP/WSS，却不能直接证明WebRTC媒体可用。这是方案选择的关键限制。

## 三条路线比较

| 路线 | TCP/API/RFB | WebRTC/UDP | 系统权限与代价 | 判断 |
| --- | --- | --- | --- | --- |
| 嵌入官方VPN核心，桌面自带托管核心服务 | 路由、DNS和服务成熟 | 使用系统私有网卡，可沿用标准媒体实现 | Android首次VpnService确认；桌面安装服务/网络设备需系统授权；Android同一时间一个VPN | 推荐主路线，先做全链路PoC |
| tsnet + 应用内TCP/SOCKS桥 | 全用户态，不需要系统VPN；不会改变其他应用网络 | 原生WebRTC UDP不能直接使用，需要额外TURN桥或自定义PacketSocketFactory | TCP部分简单，媒体桥复杂，需要性能和生命周期证据 | 作为可选应用专用模式，不能仅完成TCP便宣称完整集成 |
| Android本地TURN + tsnet PacketConn + 桌面自定义ICE UDP mux | 可做到只影响本应用 | 理论上可桥接标准WebRTC与用户态WireGuard | Pion/原生WebRTC/移动网络变化交界复杂，故障面和维护成本高 | 仅PoC候选，未通过前不选为默认 |

在当前目标下，优先官方成熟VPN数据路径，复用源码和底层核心，不复用原Tailscale界面。桌面应用自己随包携带并托管相应核心组件；用户无需另装一套Tailscale客户端。后台核心作为产品组件存在，不等于要求用户安装另一个产品。

## 产品结构

```mermaid
flowchart LR
  A[Android客户端] --> AV[内嵌VpnService与Go核心]
  AV --> M[Tailscale控制面 / WireGuard / DERP]
  M --> WV[Windows内嵌核心服务]
  M --> LV[Ubuntu内嵌核心服务]
  WV --> WA[Windows电脑应用 / Agent桥 / 媒体]
  LV --> LA[Ubuntu电脑应用 / Agent桥 / 媒体]
```

共享network-core定义稳定RPC：启动/停止、登录URL、身份/节点/连接状态、私有DNS、DERP/直连、过期/退出、诊断和重连。分别实现Android JNI/VpnService、Windows服务、Linux服务适配，不让UI直接调用平台命令。核心固定源码commit、Go工具链、平台依赖和许可证，CI重建并验证产物哈希。

电脑应用推荐Electron桌面壳+Go后台核心（详见ADR 0003）；UI管理任务、工作机身份、组网、媒体能力、托管与日志。Node工作台适配和Codex原任务数据仍保持兼容。登录、Codex检测、图形权限、服务安装、密钥配对与连接地址以应用向导完成，不要求用户自己运行Tailscale Serve或复制多套配置。

Windows/Ubuntu电脑应用的UI与网络核心和用户会话捕获进程分离。网络服务可开机启动，桌面捕获只能在有效用户图形会话中工作。Windows服务账户不能直接替代用户桌面进程；Ubuntu Wayland需评估XDG Portal/PipeWire/RemoteDesktop权限和恢复，X11作为当前可验证基线。

## 首次使用与已有环境

1. 安装一个Tars Agent应用，启动时检测内嵌核心和系统依赖。
2. 在应用内引导登录现有Tailscale账号；账号认证与手机本地DeepSeek/GLM Key独立。
3. 首次VPN/服务/图形授权由操作系统显示，应用解释并管理结果；不能绕过或伪造用户同意。
4. 电脑自动创建私有服务入口并显示身份和配对状态，手机发现已授权工作机或扫码配对。
5. 后续连接、私有DNS、服务拉起、自愈与网络切换由应用管理。

已安装Tailscale时，须检测冲突并明确选择复用现有核心或切到内嵌模式；不能静默删除原安装、复制认证状态或启用第二套冲突的系统VPN。Android只路由私有网络，默认不启用exit node、不代理全部互联网。

“无需额外安装和配置”指产品自动完成组件与配置管理，不意味着免账号、免管理员/系统权限，或能在整机断电时靠应用唤醒电脑。私有网络HTTPS的组织级开关与设备授权取决于账户权限，向导需要对缺失权限给出可完成的步骤。

## 必须验证

- Android ARM64和x86_64核心构建、JNI启动/关闭、VpnService授权拒绝与撤销、进程死亡、Wi-Fi/流量切换、其他VPN冲突。
- Windows全新安装、服务账户/用户会话隔离、开机与登录、卸载后网卡/路由清理；Ubuntu全新安装、systemd/权限、X11与Wayland能力说明。
- 不安装独立Tailscale时，三端完成登录、私有DNS、HTTP/WSS、媒体与输入；不能借开发机现有Tailscale守护程序通过验收。
- NAT/UDP被封时经DERP工作；离线/身份过期/节点删除/ACL拒绝分别可恢复或给出明确原因。
- app专用tsnet模式若保留，必须单独验收UDP桥，不与系统VPN成绩混算。

参考： https://github.com/tailscale/tailscale ，https://github.com/tailscale/tailscale-android ，https://github.com/tailscale/libtailscale ，https://github.com/tailscale/tailscale/blob/main/tsnet/tsnet.go ，https://developer.android.com/develop/connectivity/vpn 。
