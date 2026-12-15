# OwnDesk 当前状态

更新：2026-12-15。当前开发增量见下文。上次合并：[文档整理 #54](https://github.com/wudilyy999/owndesk/pull/54) 与 [个人任务和自进化 #55](https://github.com/wudilyy999/owndesk/pull/55)。功能验证源码为 [d014d6b](https://github.com/wudilyy999/owndesk/commit/d014d6be7bb0dba37c104059c50a061a96cab375)，在 main / 820d741 基线上完成；后续文档更新单独检查。

[文档入口](README.md) · [下一步](ROADMAP.md) · [历史记录](archive/README.md)

下面分别记录源码交付和已有验证，部署实例的版本与健康状态需要在该实例上读取。

## 版本与发布

| 项目             | 核对结果                                 | 依据                                                |
| ---------------- | ---------------------------------------- | --------------------------------------------------- |
| 应用 / DBOS 协议 | `0.17.0-dev`                             | `lib/durable.ts`                                    |
| npm 包版本       | `0.1.0`                                  | `package.json`；执行协议另列                        |
| 业务迁移         | `0000`—`0045`，46 条                     | `db/migrations/`；最新为 `0045_meeting_actions.sql` |
| 工作站           | `owndesk-workstation:0.7.0` / protocol 6 | `lib/env.ts`、`lib/workstation.ts`                  |
| 发布             | Alpha，公开源码；正式 Release 待发布     | 当前安装支持从源码构建                              |
| 适用范围         | 单主人、自托管、网页与消息渠道           | 多用户团队功能未交付                                |

## P0 · 活动中心与条件跟进

开发分支，使用见[快速开始](QUICKSTART.md#活动中心与邮件跟进)。活动中心按主人汇总待决定、持续关注和过去 24 小时完成项，按状态给出首项建议。可选每日简报由资料维护流程投递到默认网页对话。邮件跟进可选新回信、明确金额或手动完成。条件修改只影响新邮件，报价变化保留来源。

- 本机 PostgreSQL 16：全新库 42 条迁移与重复执行通过；从 0039 带数据升级，4 条原邮件跟进保留 ID 和原完成条件。新库首次初始化时 Better Auth 提示待建表，迁移后复跑正常。
- `npm run test:project-tracking`：合成 Gmail 接口、真实数据库和文件。承诺与引用保留待办，明确报价只通知一次，同价改写静默，变价新增一次通知。PDF 正文与原件读取通过。
- `npm run test:activity`：隔离库按时区检查到期、并发、改时、跨日和停用。`npm run test:activity:ui`：先在同一 library_probe 测试库跑上述跟进测试，再启动隔离网页，使用合成主人登录，检查订阅、停用、键盘跳转、刷新保留和 390px 双语布局。
- 真实 Gmail 账号联调仍待完成。晨报与建议依据已有状态和明确的正文规则，未验证真实外部投递。

## P1 · 跟踪页

开发分支，使用见[跟踪页](QUICKSTART.md#跟踪页)。通过固定链接组合多个资料库项目，读取最新数据、近期来源与历史报价，独立保存批注，按版本保护编辑。操作按钮绑定既有例程。

- 0042 已在带 P0 数据的 PostgreSQL 16 和空库执行。`npm run test:pages:ui` 使用隔离 library_probe、合成主人和 Chromium：15 条普通消息之后仍保留报价来源；第二标签页旧写入被拒绝，更新后批注和链接不变，窄屏布局与原件保留通过。
- 已核对真实例程入队和相同请求重放仅一行；未启动真实外部业务操作。当前提供项目卡片布局，页面只向登录的主人开放。

## P2 · 专用收件箱和 Google 工具

开发分支，使用见[专用 Gmail、附件与日历](QUICKSTART.md#专用-gmail附件与日历)。绑定已有的专用 Gmail 账号，按历史游标接收来自指定地址的新邮件；附件清单和正文进入原例程的事件快照。Google 工具从 7 个增至 9 个，新增附件文字和 Gmail 原生草稿；支持全天和重复日程。已有线程可重新核对并恢复跟进。

- PostgreSQL 16、合成 Gmail 响应：`npm run test:mailbox` 覆盖首次基线、分页、重复投递、并发、发件过滤、断线补读与账号不匹配；`test:project-tracking` 核对恢复时原线程不变、漏掉的变价只提醒一次。收件验证至真实例程入队。
- 连接器、资料库、原自动化回归通过；本地 OAuth 和 MCP 服务、附件提取、真实网页登录与 390px 表单通过，Google 使用受控响应。实际草稿、日程写入及重放需真实账号联调。
- 镜像把文档解析依赖移到 Web 与 Worker 共享层。本机 Docker 引擎未启动，镜像构建与部署仍待验证。

## P3 · 成果更正与个人回归案例

开发分支，见[个人做法](QUICKSTART.md#从成果学习个人做法)。通过更正推断 CSV 算法或学习文本替换。原件、修订和后续观察分开保存。长期规则提供给该助手，加入个人评测的仅有合成输入。撤销保留历史。

- PostgreSQL 16 从 0042 带数据升级、空库 44 条迁移和重复执行通过。个人评测与纠正规则 11 项单元通过，原自进化数据库回归通过。
- `npm run test:artifact-corrections`：隔离 library_probe、合成主人、真实 Chromium 双语 390px、文件与 DBOS 入队。两笔总价从 200、20 改为 230、22，原件不变。一次性修改不进入新任务，长期做法进入新任务指令；模拟后续交付各一件符合、复发和待核验，并发复查未重复记录。撤销后新评测为 6 项，既有 8 项保留（4 项公开）。
- 即时比较验证算法与文字替换；实际云模型在候选镜像中的新增案例表现、长期跟踪效果待验证。

## P4 · 常驻项目团队

开发分支，见[助手团队](QUICKSTART.md#助手团队)与[执行内核](AGENT-RUNTIME.md#项目团队)。同一主人能按项目保留不同组合的助手和共享资料。每轮点名一位成员，可选另一位复核，再由主助手汇总。讨论走只读通道；交办沿用原电脑任务和权限。

- 0044 已在带数据的 PostgreSQL 16、空库和重复迁移验证。`npm run test:project-team`：隔离 team_probe、合成主人、真实 Next.js / Chromium、DBOS Worker 和本机模型协议服务。三角色使用不同模型，分别保留回执和用量，讨论未启动工作站。中英文 390px、键盘发送、详情往返、资料更新与旧版本保护、同成员不同项目隔离、非成员拒绝、重放去重均通过。
- 限制一步或复核接口返回 503 时，保留原答复并标记复核不完整。原子助手回归包括真实杀进程恢复、取消、指导、分叉和预算。测试中 pg 驱动报告同连接并发查询弃用提示，后续升级 pg 9 前需复核依赖。
- 电脑交办实测到网页受理和 DBOS 入队。交付后的核对用合成摘要、文件清单和检查等级测试，重放未重复计费。完整 Docker 工作站操作与真实云模型待验证。团队属于单主人，成员均为助手。

## P5 · 圈选交办与本地扩展

开发分支，见[安装与使用](QUICKSTART.md#圈选交办)。新增 [Manifest V3 扩展](../browser-extension/) 和网页编辑器。选区来源、框、文字和上一任务存入原任务请求，两张图走已有附件路径，无新迁移或依赖。

- `npm run test:capture:ui` 在空闲 team_probe 上用合成主人、临时 Chromium 和真实扩展按钮截图。回环网页从 1000×760 裁到 500×380；原图像素仅保留选中颜色，带编号图含标记。URL 查询和片段移除，来源篡改被拒。真实网页、PostgreSQL、文件验读及 DBOS 入队通过。
- 复用原图再次交办，回到原标注和英文 390px 布局通过。比对拒绝尺寸不符的图片，两个框分别报告 100%、0%，可切回原图。桌面系统共享选择器、实体移动设备、Edge、外部部署和模型执行仍待联调。

## P6 · 连续语音、手机续办和会议

开发分支，见[连续语音与手机续办](QUICKSTART.md#连续语音与手机续办)。语音对话复用原有网页聊天、任务授权和请求去重。活动中心可展开任务操作卡。

- `npm run test:voice-mobile` 使用隔离 team_probe、登录 Chromium、390px 触屏模拟、受控浏览器语音事件、协议模型和实际 SSE。两轮问答各产生一条主人消息和一条回复；中间识别、重复结束事件、过期朗读回调没有额外发送。打断后继续，手动结束释放识别。
- 手机补充要求写入原 DBOS 任务且仅一条记录。麦克风和扬声器的实机表现、浏览器在线识别和物理手机待联调。

[会议准备与跟进](QUICKSTART.md#会议准备与跟进)读取已选项目的材料和时间线，按显式关键词与问题句列出原文来源。确认行动项后写入原跟进列表。日程另选本地 ICS 或已授权的 Google 连接。

- PostgreSQL 16 从 0044 带数据升级、空库 46 条迁移和重复运行通过。`npm run test:meetings` 使用隔离 team_probe、真实网页和数据库，验证双语 390px、来源带入、并发重复跟进只建一项、ICS 闰日和中文折行。
- 受控 Google 接口：相同日程并发写入只有一次创建；另一次写入后响应丢失，仅发一次创建和一次按事件 ID 核对，后续读取复用回执。真实 Google 日历账户、不同日历客户端导入仍待实测。

## 已交付能力

| 能力               | 当前行为                                                                 | 合并与说明                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 对话与任务         | 共享 Agent 轮次原语；后台任务保存进度、动作和文件                        | [#40](https://github.com/wudilyy999/owndesk/pull/40) · [执行内核](AGENT-RUNTIME.md)                                                                              |
| 上下文             | 工具回执先限长、折叠重复正文；仍超窗才摘要，近期交互追加原文             | [#29](https://github.com/wudilyy999/owndesk/pull/29)—[#31](https://github.com/wudilyy999/owndesk/pull/31) · [上下文](CONTEXT.md)                                 |
| 跨会话记忆         | 事实与主题、模型增改删、主人编辑/撤销；更正与删除使相关旧摘要失效        | [#6](https://github.com/wudilyy999/owndesk/pull/6)、[#7](https://github.com/wudilyy999/owndesk/pull/7)、[#31](https://github.com/wudilyy999/owndesk/pull/31)     |
| 电脑与成果         | 浏览器、DOM、截图、原生控件、终端、文件、接管与交还；成果可下载          | [工作站](workstation.md) · [控制协议](control-protocol.md)                                                                                                       |
| 中断续办           | 已保存模型响应和动作回执可复用；重启继续原任务；通知按回执去重           | [#33](https://github.com/wudilyy999/owndesk/pull/33)、[#34](https://github.com/wudilyy999/owndesk/pull/34)                                                       |
| 长期目标与定时任务 | 连续或按计划开轮次，时区、漏跑、暂停/继续及跨轮文件交接                  | [#23](https://github.com/wudilyy999/owndesk/pull/23)、[#35](https://github.com/wudilyy999/owndesk/pull/35)                                                       |
| 自我改进           | 隔离改源码、开发自测/预览、独立评测、候选试用、采用和自动回退            | [#25](https://github.com/wudilyy999/owndesk/pull/25)、[#32](https://github.com/wudilyy999/owndesk/pull/32)、[#36](https://github.com/wudilyy999/owndesk/pull/36) |
| 自动上线与谱系     | 一次改进可授权通过后上线；官方升级合并补丁，保留父版本、需求和结果       | [#37](https://github.com/wudilyy999/owndesk/pull/37)、[#38](https://github.com/wudilyy999/owndesk/pull/38)                                                       |
| 子代理             | 分析、指导/分叉/取消；授权接手工作站；实验室隔离编辑与整合               | [#40](https://github.com/wudilyy999/owndesk/pull/40)—[#42](https://github.com/wudilyy999/owndesk/pull/42)                                                        |
| Full Access        | 所有代理可设置默认值、每任务覆盖；固定授权直接执行，网页明确交办直接入队 | [#43](https://github.com/wudilyy999/owndesk/pull/43)、[#44](https://github.com/wudilyy999/owndesk/pull/44)、[#55](https://github.com/wudilyy999/owndesk/pull/55) |
| 资料库与连接器     | 正文搜索、项目时间线、来源引用、Google 导入预览与 Gmail 跟进             | [#38](https://github.com/wudilyy999/owndesk/pull/38)、[#39](https://github.com/wudilyy999/owndesk/pull/39)                                                       |
| 经验复用           | 示范、可编辑手册、参数化电脑流程与流程包导入/导出                        | [操作手册](MANUALS.md) · [流程包](WORKFLOW-PACKAGES.md)                                                                                                          |
| 渠道与界面         | Telegram / QQ / 微信、中英文界面、PWA 和浏览器听写草稿                   | [渠道](channels.md) · [#47](https://github.com/wudilyy999/owndesk/pull/47)                                                                                       |
| 可选限额           | 步数、每日活动和月预算只有配置后才生效；空值不设上限                     | [#46](https://github.com/wudilyy999/owndesk/pull/46)                                                                                                             |
| 社区插件           | 固定版本安装、原 Python 工具、宿主接口、Alpine 面板、JSON API 与后台     | [#50](https://github.com/wudilyy999/owndesk/pull/50)—[#52](https://github.com/wudilyy999/owndesk/pull/52) · [兼容范围](AGENT-ZERO-COMPATIBILITY.md)              |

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

## 个人任务与自进化增量

[PR #55](https://github.com/wudilyy999/owndesk/pull/55) 交付网页直接开办与 E1—E6，功能、实测和源码来源如下。

| 阶段         | 当前实现                                                                      | 实际验证                                                                                  |
| ------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 网页直接开办 | Full Access 明确执行意图复用原任务入口；网页请求/来源去重，权限/聊天/附件快照 | PostgreSQL 与 DBOS 同任务身份检查                                                         |
| E1 个人任务  | 三类合成开发/留出任务，共 6 项；可信成果字节与独立网页筛选检查                | 文件、错误总价、缺失/重复成果、留出失败定向检查                                           |
| E2 候选比较  | 正确性先过，按质量/费用/速度比较；费用来自宿主网关账本，耗时由宿主计时        | 同输入、模型、未知费用与请求归属检查                                                      |
| E3 弱点提案  | 失败与主人更正合并、来源保留、网页发起/暂不处理、复发周期                     | 真实 DB 并发 8 条来源、提案去重与主人隔离                                                 |
| E4 手册修订  | 独立文本评审；通用 6 项与专属开发/留出 2 项；采用/恢复历史均追加修订          | 历史、自动采用、并发编辑与预算；新旧各 8 项真实 Worker 任务、独立浏览器和网页恢复按钮通过 |
| E5 多候选    | 默认单个，指定数量后同基线独立候选串行比较；最终选择统一控制试用/采用         | 方向隔离、中断回执、失败廉价候选拒绝与主人更正检查                                        |
| E6 偏好变化  | 复用记忆更正与摘要失效，回复/召回/例程输入一致                                | 真实 DB / DBOS 与本地模型协议检查                                                         |

运行入口、持久化和采用条件见[实现说明](design/personal-evolution-implementation.md)。本轮门槛和真实候选运行结果记录在[精选证据](evidence/personal-evolution.json)。

本轮检查：Linux 单元 **247 通过 / 0 失败**；类型检查、格式、构建与定向运行时回归通过，lint **0 错误 / 88 条既有警告**。真实手册比较共 16 个任务、24 个成果文件，读取 **5,064 字节**；原轮次回放新增模型调用为 0。独立 Chromium 检查比较页、历史恢复按钮和坏筛选拒绝，容器/卷/网络清理结果均为 0。开办、偏好、网关、受限工作站和最终候选自动采用的任务身份与覆盖见精选证据。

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

最近一次功能门槛为 [PR #55](https://github.com/wudilyy999/owndesk/pull/55)：Linux 单元 **247 通过 / 0 失败**，类型检查通过，lint **0 错误 / 88 条既有警告**，格式与构建通过。具体检查来源见[精选证据](evidence/personal-evolution.json)；后续改动按影响运行检查。

## 验证尚未覆盖的环境

- 真实 QQ、微信账号和 iPhone 推送；Telegram 已有真实机器人检查。
- 真实 Gmail 账号及其业务邮件；现有 Google / Gmail 验证使用合成数据或协议服务。
- 正式 Release / 公共镜像交付、实际公网服务器与域名，以及 4C8G 的持续使用和构建资源验证。
- 插件的完整 AG-UI / SSE、multipart、WebSocket、语义 embedding、更多事件与特殊依赖，逐项见[兼容说明](AGENT-ZERO-COMPATIBILITY.md#兼容范围与运行要求)。

代码下一步统一排在 [ROADMAP](ROADMAP.md)，十月的版本和实验日志完整移至[历史记录](archive/HISTORY-2026-10.md)。
