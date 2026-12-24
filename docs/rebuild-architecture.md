# Tars Agent 0.3 重构架构与验收契约

目标是手机上的本机 Agent 工作台与低遮挡远程桌面。模块1/2的手机只渲染、输入和管理连接，任务在工作机执行；模块3直接从手机调用模型API，harness与工具在手机执行。原有 Codex 桌面聊天作为独立原始会话保留，不复制成另一套会话。

## 边界与模块

- Workstation Codex adapter：现有历史、原模型、skills、原始桌面输入框和后台任务继续由 Codex 桌面负责。
- Provider vault：DeepSeek与GLM官方 Chat Completions API；手机独立配置，Android Keystore AES-GCM加密存储，界面列表不返回密钥，不写入Git或日志。可手动验证手机直连；API认证失败保留可修正的模型配置。
- Local agent harness：手机本地持久会话、流式回复、有限工具循环、只读/审批/完全访问模式、明确停止与重启中断。文件工具只允许手机App私有工作目录，Android shell在App权限下执行；有风险的工具以结构化审批处理。旧请求不确定时不自动重发。
- Native agent screen：独立会话列表、完整聊天输入区、模型/权限/附件/发送/停止；原生列表增量更新，保留键盘和草稿，断网保存部分回复且不自动重发，允许用户修正后继续。
- Remote desktop：原生SurfaceView/RFB；直接点击/拖拽、画面平移、双指缩放、实际/适应尺寸；默认折叠、可拖动的小菜单入口，浏览/超时收起；键盘、右键、滚动、画质和分辨率可用。
- Task request journal：验证、已接收、未创建、结果未知、已取消五类状态；取消墓碑阻挡迟到POST；失败时保留当前草稿，不能偷偷重发旧目录。

## 发布证据

按功能建立独立正常/错误/取消/重试/跨会话/进程退出测试，再运行整体回归、真实点击与文字布局、多字体横竖屏、持续桌面性能、公网TLS、签名新装、跨平台CI和下载校验。只给出实测范围，不能用测试数量推导“零bug”或“TeamViewer性能完全等价”。TeamViewer的专有编解码、网络穿透、多人会议、企业管理不是仅靠UI可以宣称追平的能力。

官方交互参考： https://developers.openai.com/codex/app/features/ 。第三方模型使用手机本地API Key，与工作机外部认证独立；模拟服务只能验证协议和异常处理，不能冒充真实DeepSeek/GLM账号端到端结果。


## 三个执行域的连接与凭据

| 模块 | 执行位置 | 连接 | 模型配置 | 文件与工具 |
| --- | --- | --- | --- | --- |
| 开发机任务 | 当前开发机 Codex | Tailscale HTTPS与配对 Cookie | 开发机现有 Codex 配置 | 开发机 skills、工程与登录身份 |
| 远程桌面 | 当前开发机桌面 | 认证 WSS/RFB | 不配置模型 | 桌面输入、剪贴板、分辨率与画质 |
| 手机本地 Agent | Android App进程/前台服务 | 手机直接访问官方HTTPS API | 手机 Keystore加密的独立 DeepSeek/GLM Key | App私有目录、SAF文件导入导出、App UID下的Android sh |

第三个模块在工作机离线或从未配对时也可以创建本地会话。手机本地工具不能自动继承开发机飞书、Jenkins与Git身份。Android App沙箱不是完整Linux开发环境，shell的cwd也不是额外chroot；只读权限禁止写入与命令，逐次审批和完全访问均受Android App系统权限限制。

官方 API 依据：DeepSeek https://api-docs.deepseek.com/api/create-chat-completion ，GLM https://docs.bigmodel.cn/cn/guide/develop/openai/introduction 。两家的 Bearer、model、messages、stream、tool_calls与reasoning_content分别由手机客户端实现。默认模型取官方示例deepseek-flash、glm-5.4；用户可按自己API账号权限修改。模型名称不从开发机读取。
