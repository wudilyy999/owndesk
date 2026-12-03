# 归档文档

更新：2026-12-03。

这里保存已经完成的计划、撤回方案和旧交接。它们用于追溯当时的决定，**不表示当前路线或运行状态**。当前信息看 [ROADMAP](../ROADMAP.md)、[STATUS](../STATUS.md)、[设计文档索引](../design/README.md) 和根目录 [AGENTS.md](../../AGENTS.md)。

## 已完成的计划与旧审计

| 原位置                                                                                                           | 归档原因                                                          | 当前对应                                               |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------ |
| `docs/BASE-DELIVERY.md` → [基础交付单](BASE-DELIVERY.md)                                                         | 2026-10-25 单 Agent 基础交付计划；“多 Agent 暂缓”已被后续实现取代 | #23—#25、#40—#44；[路线](../ROADMAP.md)                |
| `docs/DELIVERY-ROADMAP.md` → [七项能力交付](DELIVERY-ROADMAP.md)                                                 | 2026-11-08 七项能力已全部合入                                     | #13—#17、#19、#20                                      |
| `docs/GROK-BOT-GAP-ANALYSIS.md` → [实现前缺口审计](GROK-BOT-GAP-ANALYSIS.md)                                     | 实现前源码审计；不能用来判断现在的能力                            | [七项交付](DELIVERY-ROADMAP.md)、[路线](../ROADMAP.md) |
| `docs/design/self-evolution-dev-feedback.zh-CN.md` → [开发自测计划](design/self-evolution-dev-feedback.zh-CN.md) | 阶段 1、2 随 #32 完成，Worker 中断续办随 #33 完成                 | [自进化手册](../design/self-evolution-manual.md)       |
| `docs/design/agent-zero-runtime-plan.md` → [共享运行层计划](design/agent-zero-runtime-plan.md)                   | PR #51 已合入                                                     | [兼容范围](../AGENT-ZERO-COMPATIBILITY.md)             |
| `docs/design/agent-zero-host-services-plan.md` → [宿主服务计划](design/agent-zero-host-services-plan.md)         | PR #52 已合入；原工作树路径仅是开发记录                           | [兼容范围](../AGENT-ZERO-COMPATIBILITY.md)             |
| `docs/design/主会话指导-流程编译.md` → [流程编译交接](design/主会话指导-流程编译.md)                             | 2026-10 的一次性主会话指导，已有分项实现                          | [流程编译设计](../design/CUA流程编译与自动化复用.md)   |
| `docs/UI-ACCURACY.md`、`docs/UI-ELEMENTS.md` → [准确度实测](UI-ACCURACY.md)、[控件编号](UI-ELEMENTS.md)          | 用户已撤回控件编号方案；历史实验保留                              | 当前桌面观察见 [CONTEXT](../CONTEXT.md) 与 AT-SPI 文档 |

## 旧交接与状态摘录

| 文件                                                           | 范围                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------- |
| [根目录 AGENTS 2026-10](root-handoffs/AGENTS-2026-10.md)       | 原根目录开发文件前部的历史交接，原有规则已从历史段分离  |
| [根目录 AGENTS 尾部历史](root-handoffs/AGENTS-2026-10-tail.md) | 旧版本与历史协议的原始约束；具体实现仍需结合现行代码    |
| [根目录 agent 2026-10](root-handoffs/agent-2026-10.md)         | 原始 Agent 接手记录、实验边界和旧机器信息               |
| [设计目录 AGENTS](design/AGENTS.md)                            | 旧设计包阅读顺序与实现约束                              |
| [设计目录 agent](design/agent.md)                              | 旧设计目录的接手模板和阶段记录                          |
| [2026-10 状态摘录](STATUS-2026-10-excerpt.md)                  | STATUS 中“仍需完成”“当前环境”等被后续实现取代的原始段落 |

## 使用约定

- 文件保留原路径迁移记录；引用已经改到归档位置。
- 归档中的“当前”“下一步”“待实现”描述各自日期的状态。
- 新工作先查当前路线与源码；引用旧证据时同时核对提交、镜像、迁移和测试范围。
- 继续有效的产品设计留在 `docs/design/`，并在页首标明实现状态。
