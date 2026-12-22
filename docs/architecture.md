# 执行与连接

Android/PWA → Tailscale HTTPS Serve → loopback Node 服务 → 当前用户 Codex App Tools IPC → 原桌面聊天。

手机请求只是远程输入；工具、文件、浏览器和代码任务在电脑执行。模型推理通过电脑配置的服务提供商进行。桌面与手机共享 thread ID，桌面应用自身处理执行中追加消息；不执行冷 resume，也不启动第二套 agent 后端。

工作台配对密钥首次部署生成，浏览器使用 HttpOnly Cookie，服务检查同源与请求大小。桌面工具接口为固定允许列表，没有开放任意 IPC 调用。创建与发送记录请求 ID，连接中断后不盲目重试。

文件仅允许 roots 内的真实路径，拒绝私有配置与越界符号链接。Linux 桌面为 X11，Windows 使用 PowerShell/.NET/Win32。手机显式启用手动桌面控制；Agent 发起的工作台写操作仍需工作台确认，与 Codex 的命令审批配置分别管理。

Happy 1.2.9 的旧兼容代码与补丁保留，运行时不提交。Windows 快速部署使用原桌面路径，不依赖旧 Happy daemon。应用工具协议属于安装版本的接口，升级后必须复验。
