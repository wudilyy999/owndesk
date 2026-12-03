<!-- archived: historical record; not current project instructions -->

# Agent Zero 插件底层适配计划

> **已归档（2026-12-03）**：对应实施已合入；当前状态和剩余范围见 [ROADMAP](../../ROADMAP.md) 与 [Agent Zero 兼容说明](../../AGENT-ZERO-COMPATIBILITY.md)。

2026-12-02；基线为 main / PR #50（49b0f1d）。

目标是让原插件的操作在 OwnDesk 内执行并产生可以验读的结果。导入统计只用于定位依赖，不作为插件功能通过率。

1. **共享 Python 运行层（本轮）**：复用上游 MIT 的 files、strings、errors、dirty_json、modules 等辅助模块；补全 Tool 的日志/进度、当前任务 Context、提示文件和冻结插件配置。保持原源码位置、任务状态和回执路径。按固定任务快照在工作站 home 准备独立 Python 环境，自动安装 requirements.txt 的普通 PyPI 依赖及明确识别的基础依赖；准备失败给出可见结果。新增原插件操作验收、跨进程状态/依赖复用/动作回执恢复回归。已有任务使用原动作输入，新任务固定运行层协议。
2. **宿主服务和事件（下一阶段）**：把插件的模型调用、记忆、子代理、当前任务信息和生命周期事件逐项映射到 OwnDesk 现有执行账本；模型请求保留原预算和恢复键。需要服务的接口必须实际执行或明确报错，不能用占位返回把插件记为通过。
3. **界面和 API 扩展**：为原 Alpine 界面提供独立插件面板和兼容 API，注册插件路由、前端状态和事件；界面动作继续进入原任务/操作账本。依赖 Agent Zero 全局 UI 状态、长驻后台进程及内建系统插件的包需要逐个补充协议。安装/卸载钩子和后台进程需要配套清理验证。

本轮验收：至少 5 个原社区插件的代表操作，包含之前因 helpers 或依赖缺失失败的插件；核对原操作结果或成果字节。再做一次覆盖官方缓存目录的导入对照，公开未通过原因。跑相关 Linux/Windows 定向单元、类型、lint、格式和提交范围密钥扫描；使用隔离测试数据，结束后停止测试环境。

变更只在 D:\OwnDesk\data\agent-zero-runtime；主部署和 C 盘既有工作区保持原状态。采用 ponytail 技能：复用现有 shell 动作/回执机制和成熟辅助模块，避免新执行架构。

进度：第 1 阶段的共享运行层已实现，5 个原插件的 9 次操作、并发依赖准备、离线重启复用和准备失败阻止导入已通过。原任务 Shell 输入及恢复回执合同已验证。Linux 全部 233 个单元已核验，类型、lint、格式、生产构建与提交范围密钥扫描通过。原插件固定提交及剩余宿主接口见[兼容说明](../../AGENT-ZERO-COMPATIBILITY.md)和[本轮证据](../../evidence/agent-zero-runtime.json)。

后续宿主适配记录：模型、记忆/会话、子代理、原 UI/API、生命周期/后台和依赖/数据升级按 [七项实施计划](agent-zero-host-services-plan.md) 完成代表插件实测。最终范围和源码门槛见 [宿主服务证据](../../evidence/agent-zero-host-services.json)。本文件保留 PR #51 的共享运行层验收范围。
