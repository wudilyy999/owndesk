# OwnDesk 当前状态

更新：2026-12-04。核对基线：[main / 820d741](https://github.com/wudilyy999/owndesk/commit/820d7411d170fb0648652b26e0a839a7b7726585)，包含功能 PR #52 与文档 PR #53。

[文档入口](README.md) · [下一步](ROADMAP.md) · [历史记录](archive/README.md)

下面分别记录源码交付和已有验证，部署实例的版本与健康状态需要在该实例上读取。

## 版本与发布

| 项目             | 核对结果                                 | 依据                                                |
| ---------------- | ---------------------------------------- | --------------------------------------------------- |
| 应用 / DBOS 协议 | `0.17.0-dev`                             | `lib/durable.ts`                                    |
| npm 包版本       | `0.1.0`                                  | `package.json`；执行协议另列                        |
| 业务迁移         | `0000`—`0039`，40 条                     | `db/migrations/`；最新为 `0039_optional_limits.sql` |
| 工作站           | `owndesk-workstation:0.7.0` / protocol 6 | `lib/env.ts`、`lib/workstation.ts`                  |
| 发布             | Alpha，公开源码；正式 Release 待发布     | 当前安装支持从源码构建                              |
| 适用范围         | 单主人、自托管、网页与消息渠道           | 多用户团队功能未交付                                |

## 已交付能力

| 能力               | 当前行为                                                             | 合并与说明                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 对话与任务         | 共享 Agent 轮次原语；后台任务保存进度、动作和文件                    | [#40](https://github.com/wudilyy999/owndesk/pull/40) · [执行内核](AGENT-RUNTIME.md)                                                                              |
| 上下文             | 工具回执先限长、折叠重复正文；仍超窗才摘要，近期交互追加原文         | [#29](https://github.com/wudilyy999/owndesk/pull/29)—[#31](https://github.com/wudilyy999/owndesk/pull/31) · [上下文](CONTEXT.md)                                 |
| 跨会话记忆         | 事实与主题、模型增改删、主人编辑/撤销；更正与删除使相关旧摘要失效    | [#6](https://github.com/wudilyy999/owndesk/pull/6)、[#7](https://github.com/wudilyy999/owndesk/pull/7)、[#31](https://github.com/wudilyy999/owndesk/pull/31)     |
| 电脑与成果         | 浏览器、DOM、截图、原生控件、终端、文件、接管与交还；成果可下载      | [工作站](workstation.md) · [控制协议](control-protocol.md)                                                                                                       |
| 中断续办           | 已保存模型响应和动作回执可复用；重启继续原任务；通知按回执去重       | [#33](https://github.com/wudilyy999/owndesk/pull/33)、[#34](https://github.com/wudilyy999/owndesk/pull/34)                                                       |
| 长期目标与定时任务 | 连续或按计划开轮次，时区、漏跑、暂停/继续及跨轮文件交接              | [#23](https://github.com/wudilyy999/owndesk/pull/23)、[#35](https://github.com/wudilyy999/owndesk/pull/35)                                                       |
| 自我改进           | 隔离改源码、开发自测/预览、独立评测、候选试用、采用和自动回退        | [#25](https://github.com/wudilyy999/owndesk/pull/25)、[#32](https://github.com/wudilyy999/owndesk/pull/32)、[#36](https://github.com/wudilyy999/owndesk/pull/36) |
| 自动上线与谱系     | 一次改进可授权通过后上线；官方升级合并补丁，保留父版本、需求和结果   | [#37](https://github.com/wudilyy999/owndesk/pull/37)、[#38](https://github.com/wudilyy999/owndesk/pull/38)                                                       |
| 子代理             | 分析、指导/分叉/取消；授权接手工作站；实验室隔离编辑与整合           | [#40](https://github.com/wudilyy999/owndesk/pull/40)—[#42](https://github.com/wudilyy999/owndesk/pull/42)                                                        |
| Full Access        | 所有代理可设置默认值、每任务覆盖；本轮固定授权后范围内操作直接执行   | [#43](https://github.com/wudilyy999/owndesk/pull/43)、[#44](https://github.com/wudilyy999/owndesk/pull/44)                                                       |
| 资料库与连接器     | 正文搜索、项目时间线、来源引用、Google 导入预览与 Gmail 跟进         | [#38](https://github.com/wudilyy999/owndesk/pull/38)、[#39](https://github.com/wudilyy999/owndesk/pull/39)                                                       |
| 经验复用           | 示范、可编辑手册、参数化电脑流程与流程包导入/导出                    | [操作手册](MANUALS.md) · [流程包](WORKFLOW-PACKAGES.md)                                                                                                          |
| 渠道与界面         | Telegram / QQ / 微信、中英文界面、PWA 和浏览器听写草稿               | [渠道](channels.md) · [#47](https://github.com/wudilyy999/owndesk/pull/47)                                                                                       |
| 可选限额           | 步数、每日活动和月预算只有配置后才生效；空值不设上限                 | [#46](https://github.com/wudilyy999/owndesk/pull/46)                                                                                                             |
| 社区插件           | 固定版本安装、原 Python 工具、宿主接口、Alpine 面板、JSON API 与后台 | [#50](https://github.com/wudilyy999/owndesk/pull/50)—[#52](https://github.com/wudilyy999/owndesk/pull/52) · [兼容范围](AGENT-ZERO-COMPATIBILITY.md)              |

## 自进化阶段

| 阶段                            | 源码状态                               | 对应 PR                                                                                                                                                         |
| ------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 长期目标                     | 已合并                                 | [#23](https://github.com/wudilyy999/owndesk/pull/23)                                                                                                            |
| B0 版本底座与健康回退           | 已合并                                 | [#24](https://github.com/wudilyy999/owndesk/pull/24)                                                                                                            |
| B1 隔离改进与开发反馈           | 已合并，后续补齐预览、续办与冷启动恢复 | [#25](https://github.com/wudilyy999/owndesk/pull/25)、[#32](https://github.com/wudilyy999/owndesk/pull/32)—[#34](https://github.com/wudilyy999/owndesk/pull/34) |
| A2 计划推进与渠道目标卡         | 已合并                                 | [#35](https://github.com/wudilyy999/owndesk/pull/35)                                                                                                            |
| B2 试用、受限工作站、迁移与快照 | 已合并                                 | [#36](https://github.com/wudilyy999/owndesk/pull/36)                                                                                                            |
| B3 官方升级合并与谱系           | 已合并                                 | [#37](https://github.com/wudilyy999/owndesk/pull/37)                                                                                                            |
| B4 自进化改进包分享             | 未实现，可选                           | 已有电脑流程包；版本改进包见[路线图](ROADMAP.md#后续能力)                                                                                                       |

## 已有验证记录

| 记录                                                    | 实际覆盖                                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| [PR #25](https://github.com/wudilyy999/owndesk/pull/25) | 真实提议、候选生成、采用、延迟崩溃回退、修复与再采用；回退后任务与文件保持                                                        |
| [PR #32](https://github.com/wudilyy999/owndesk/pull/32) | Docker + Chromium 的合成日记筛选；先失败、修改后通过；预览复用与回收；独立候选构建                                                |
| [Worker 续办证据](evidence/worker-resume.json)          | 任务 `f33f3c72-b877-49ff-b330-71c4fbaef86d`；`fixture-materialize` 后 SIGKILL，原任务完成；85 字节文件、成果记录与模拟通知各 1 份 |
| [PR #36](https://github.com/wudilyy999/owndesk/pull/36) | 候选试用、受限工作站、迁移与回退数据保留，具体案例见 PR                                                                           |
| [PR #37](https://github.com/wudilyy999/owndesk/pull/37) | 官方提交合并、冲突与 rerere、谱系和旧候选继续改进                                                                                 |
| [插件运行层](evidence/agent-zero-runtime.json)          | 5 个固定原插件、9 次操作、并发依赖准备和离线复用                                                                                  |
| [插件宿主服务](evidence/agent-zero-host-services.json)  | 原模型摘要、记忆、子代理、Todo 面板、后台恢复、依赖与备份；云模型调用和真实外部账号为 0                                           |

最近一次功能门槛为 PR #52：Linux 单元 **235 通过 / 0 失败**，类型检查通过，lint **0 错误 / 88 警告**，格式与构建通过。数字引用该次证据；后续改动按影响运行检查，文档更新不重跑全部运行时套件。

## 验证尚未覆盖的环境

- 真实 QQ、微信账号和 iPhone 推送；Telegram 已有真实机器人检查。
- 真实 Gmail 账号及其业务邮件；现有 Google / Gmail 验证使用合成数据或协议服务。
- 正式 Release / 公共镜像交付、实际公网服务器与域名，以及 4C8G 的持续使用和构建资源验证。
- 插件的完整 AG-UI / SSE、multipart、WebSocket、语义 embedding、更多事件与特殊依赖，逐项见[兼容说明](AGENT-ZERO-COMPATIBILITY.md#兼容范围与运行要求)。

代码下一步统一排在 [ROADMAP](ROADMAP.md)，十月的版本和实验日志完整移至[历史记录](archive/HISTORY-2026-10.md)。
