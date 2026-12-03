<!-- archived: historical record; not current project instructions -->

# Agent Zero 插件按接口顺序适配

> **已归档（2026-12-03）**：对应实施已合入；当前状态和剩余范围见 [ROADMAP](../../ROADMAP.md) 与 [Agent Zero 兼容说明](../../AGENT-ZERO-COMPATIBILITY.md)。

2026-12-02；基线 main / PR #51，提交 1ac4a12d614e8db85fdc178935e74ecfa5a1bdda。工作分支 feat/agent-zero-host-services，独立工作树 D:/OwnDesk/data/agent-zero-host-services。

顺序按主人确定的清单推进，每项先接实际接口，再跑原插件操作：

1. 模型调用：原 call_utility_model / model.unified_call 转入 OwnDesk 模型请求账本，固定请求身份、费用、取消与恢复。使用 youtube_transcribe 的原 YouTube Summary + 合成转录文本验证摘要文件。
2. 记忆与会话：原 Memory 接口复用长期记忆表、变更历史与撤回规则；当前/其他会话读取复用聊天与任务记录。验证摘要写入、跨任务检索、删除及回执去重。
3. 子代理：原插件启动、指导、等待、取消子代理复用现有任务子代理内核，保留父任务授权和账本。
4. 配置与凭据：原 settings/secrets API 适配工作区配置与加密插件凭据；网页提供配置入口，固定版本和任务授权继续生效。
5. 界面与 API：给原插件面板提供可访问入口、Alpine 所需状态/事件及 API handler 路由；实际验证一个原插件界面及操作。
6. 生命周期与后台服务：安装/升级/卸载和扩展事件按固定源码运行，后台服务可启动、停止、恢复并核对清理。
7. 复杂依赖与数据升级：准备 pyproject/安装脚本/系统依赖与额外资源，升级前保存插件数据并验证迁移与回退。

共享传输采用工作站 home 内的请求/响应文件，服务请求进入当前原 Shell 操作的持续处理循环；不要求新增网络端口。请求编号与完整参数固定，使用 task_events 的唯一事件编号分配模型请求身份，复用现有模型账本和控制/预算门禁。Worker 重启后继续读取同一请求，已存结果直接复用。第三方 Python 仍在工作站运行。

相关单元、Linux 类型/lint/格式/构建、原插件实测与提交范围密钥扫描完成后按仓库约定交付。各阶段证据在 D:/OwnDesk/evidence/agent-zero-host-services-20261202/；本轮不部署生产。需要真实账号的外部插件先验证接口和合成数据链路，实测报告列明具体范围。每个阶段更新进度文件。

## 验证进度

模型、记忆/会话、子代理、配置/凭据、原 UI/API 和生命周期/后台均已运行原插件代表操作。后台验证包含真实 Worker 中断和重启、原服务认证及资源清理；子代理包含运行中指导、完成回复和取消。依赖准备已通过原 Desearch 和 Neuro Core，以及 Playwright CLI 原初始化脚本、官方浏览器资源下载和实际渲染。原 Todo 的固定旧版/新版切换和备份验读已通过。

原 Sentrysearch 所需 Python 3.12 的下载与原 CLI 启动、内部完成通知的真实 outbox 检查，以及父子取消的事务故障验收均已通过。七项代表能力和最终 Linux 单元、类型、lint、格式与生产构建检查完成。验收细节、失败保留和最终源码门槛以 [证据记录](../../evidence/agent-zero-host-services.json) 为准。其他框架事件、嵌入检索、原界面全局注入和依赖外部账号的业务操作列在 [兼容范围](../../AGENT-ZERO-COMPATIBILITY.md)。
