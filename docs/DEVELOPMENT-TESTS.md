# 开发检查与实验

按改动影响选择检查，保留原测试中的实际用例、数量门槛和失败记录。

## 日常开发

| 改动           | 先运行                                                    | 需要追加的检查                                             |
| -------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| 文档           | 改动文件格式、相对链接/图片/锚点、diff 与提交范围密钥扫描 | AGENTS 改动核对实际读取的规则片段                          |
| 普通逻辑       | 对应单元、类型检查、lint、格式                            | 涉及数据库时用独立库检查事务与迁移                         |
| 前端交互       | 构建、相关浏览器用例                                      | 实际渲染、输入与移动宽度，使用合成数据                     |
| 上下文与记忆   | `tests/context.test.ts`、相关上下文/记忆用例              | 核对实际模型输入、摘要次数与边界、重启复用                 |
| 任务与通知     | 对应运行时分支                                            | 同任务 ID、文件字节、动作回执与通知查重；相关重启/取消窗口 |
| 自进化与更新器 | 对应候选、版本、试用或迁移检查                            | 镜像切换、健康回退与数据保留，独立实例                     |
| 插件           | 对应接口单元与原插件运行用例                              | 原 UI/API、生命周期或依赖变更的相关实测                    |

发布或影响多个执行路径时再运行完整门槛。固定端口的运行时套件一个一个串行运行，真实账号、模型与生产部署使用本次任务明确的配置和范围。

## 单元与源码检查

完整套件使用 Linux 文件系统、LF 源码、Node 24.20.0 或兼容版本、Python 3 和支持 `git merge-tree --write-tree --name-only --no-messages` 的 Git（已验 2.56.1）。Windows 上可在单个隔离 WSL 发行版内检出并执行 `npm ci`。直接从 Windows 挂载目录运行会受到换行、权限、链接和 Python 平台接口影响。

```sh
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
```

`npm test` 运行 `tests/*.test.ts`，使用 `tests/setup-env.mjs` 提供必要占位环境；其余 `test:*` 按各自脚本要求准备独立 PostgreSQL、Docker、浏览器及部分模型服务。源码检查与真实模型效果分别记录。

## 个人助手的定向复验

分别创建临时 PostgreSQL 数据库，执行迁移，创建合成主人 `reader@example.test`，将同一个测试密码提供给浏览器进程的 `LIBRARY_TEST_PASS`。使用回环地址 `127.0.0.1`，测试与 Web 共用该库、端口、安装身份和成果目录。按需准备 Playwright Chromium 和文档解析器。在无真实连接、无常驻 Worker 的空闲环境中串行运行；团队用例自行启动隔离 Worker。

| 隔离库          | 按需执行 `npm run` 后的脚本                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `library_probe` | `test:followup-routines` → `test:google-write-replay` → `test:project-tracking` → `test:activity` → `test:activity:ui`；`test:pages:ui`、`test:mailbox`、`test:artifact-corrections` |
| `team_probe`    | `test:project-team`、`test:capture:ui`、`test:voice-mobile`、`test:meetings`、`test:sms`、`test:wallet`、`test:health`、`test:device`                                                |

在空闲 `library_probe` 先跑到期跟进用例，要求没有待同步邮件和启用中的计划。接着用未绑定应用连接的库检查草稿与日历写入回放。Node 24 测试模块只替代工作站健康调用，Google 请求留在本机受控服务内；`test:connections` 的附件取文需要 Python 3 和 `pdftotext`。团队库先运行团队用例，再运行只验证任务入队的用例，以免消费先前的合成任务。联调环境、合成服务与设备缺口见[各阶段记录](STATUS.md#p0--活动中心与条件跟进)。

## 实验隔离

`tests/fixtures/recovery-lab.ts` 显式创建实验 Agent。用户页面排除 fixture 数据，开发脚本从原任务 API 读取状态、事件与成果。实验使用独立库、安装身份、端口和 Docker 资源；密钥与原始日志保存在仓库外。

已有 36 项真实验收脚本见[完整场景](COMPANION-LIVE-ACCEPTANCE.md)，它用于对应范围的集成与发布验证，文档修改不调用模型或重建部署。

每次记录源码提交、环境、输入、命令、实际结果和未覆盖条件；结构化脱敏证据在 `docs/evidence/`，原日志与私有数据另存。
