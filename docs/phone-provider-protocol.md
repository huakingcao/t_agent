# 手机本地模型协议与验收

核查日期：2026-12-24。手机模型配置属于第三个模块，与工作机模型、Codex配置、skills、认证cookie完全独立。运行工具的文件和进程在Android App权限范围内。

| 提供方 | 通用API | 默认模型 | 推理设置 |
| --- | --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/chat/completions` | `deepseek-flash` | 模型默认/开启/关闭；开启时可选low/high/max |
| 智谱GLM | `https://open.bigmodel.cn/api/paas/v4/chat/completions` | `glm-5.4` | 默认或开启；5.3/5.4拒绝关闭；5.2及以上支持已验证的low/high/max参数 |

模型名称可由用户编辑，模型是否有账户权限由直连验证和实际请求判定。服务商的模型目录会变化，预置名称不代表账户有使用权限。

## 协议处理

使用Bearer认证、JSON请求和流式SSE。禁止跨域自动重定向，避免Key随跳转泄露。保存前以及HTTP请求前分别校验设置；不把错误设置保存成可用配置。Key独立存于Android Keystore保护的AES-GCM存储，公开配置视图移除Key。

保留assistant的`reasoning_content`、`content`与`tool_calls`原始字段，随后连同工具结果发送，避免推理型模型在下一轮工具调用中丢失上下文。DeepSeek工具调用请求必须传回全部保留的推理内容。GLM工具请求显式使用`thinking.clear_thinking=false`；不将此GLM字段发送给DeepSeek。用户选择模型默认时，DeepSeek不额外覆盖官方默认思考行为。

停机、401/403、429、服务错误、重定向、截断SSE、空响应、超长响应与损坏工具参数会明确失败，保留已收到内容，不自动重发有副作用的任务。关闭思考时要求推理强度为模型默认。GLM旧模型未确认支持推理强度时要求默认，避免发送不兼容参数。

GLM Coding Plan官方说明额度仅限指定工具与产品环境。此独立手机客户端不冒用Codex/OpenCode身份，也不声称可享用Coding Plan额度。应配置通用API Key；将来若服务商开放此产品接入，单独增加账户类型与协议验收。

## 官方依据

- [DeepSeek模型与价格](https://api-docs.deepseek.com/quick_start/pricing)
- [DeepSeek思考和工具调用](https://api-docs.deepseek.com/guides/thinking_mode)
- [GLM深度思考与强度参数](https://docs.bigmodel.cn/cn/guide/capabilities/thinking)
- [GLM交错与保留式思考](https://docs.bigmodel.cn/cn/guide/capabilities/thinking-mode)
- [GLM Coding Plan适用工具](https://docs.bigmodel.cn/cn/coding-plan/overview)

## 验收边界

`LocalAgentPocTest`通过官方协议mock检查请求路径、Bearer、SSE分片、思考参数、工具上下文原样回传、加密存储、无效参数拒绝、取消、权限、工具文件与进程执行。这些测试不使用开发机Key，不代替有真实付费手机Key的服务商端到端验收。尚未完成的真实调用应继续保留在交付门槛中。
