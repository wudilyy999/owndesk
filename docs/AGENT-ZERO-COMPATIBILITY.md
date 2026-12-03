# Agent Zero 插件兼容

更新：2026-12-02。OwnDesk 运行固定版本的原插件源码，并把模型、记忆、会话、子代理和插件 API 接到现有 Task / DBOS / 动作回执上。原实施顺序和当时验收记录见[归档](archive/design/agent-zero-host-services-plan.md)；当前兼容范围以本文件和[证据](evidence/agent-zero-host-services.json)为准。

## 使用

1. 打开「设置 → 社区插件」，选择使用插件的助手，再从官方目录或公开 GitHub 仓库安装固定版本。
2. 安装任务先准备依赖和数据副本，再执行原 `initialize.py` 和已声明的生命周期钩子；成功后切换安装注册表。新插件默认停用，检查配置后启用。
3. 在插件卡片中打开原面板、保存配置和凭据，也可以在聊天中要求助手使用原 Python 工具。密码、token 和 API key 字段保存为加密凭据，配置和任务快照只保留引用。
4. 安装另一提交会先停止对应助手的旧后台服务、执行 `pre_update`、保存插件数据、准备新环境，再执行新版本的 `post_update` 或 `install`。已受理普通任务保留原提交与配置。
5. 卸载会核对在途任务、停止插件服务、执行原卸载钩子并移除该插件的运行容器；固定源码包、工作站 home 和插件数据保留。

## 已接入的接口

| 能力            | 原接口                                                                                               | OwnDesk 行为                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 模型            | `call_utility_model`、`unified_call`、`ainvoke` / `invoke`                                           | 使用任务固定模型、现有费用账本、取消和未知费用复核；长历史超过窗口才使用同一压缩计划，保存摘要后追加近期消息                                 |
| 长期记忆        | `Memory`、读写/更新/删除、过滤检索                                                                   | 使用现有记忆和变更审计；保留 metadata 和操作去重；撤回规则同普通任务                                                                         |
| 会话            | `AgentContext`、`History`、`message_queue`、`persist_chat`                                           | 读取真实会话与任务历史，持久化名称和嵌套状态，写入聊天/任务事件                                                                              |
| 子代理          | 原 Context 创建、communicate、wait、kill                                                             | 创建真实 Agent 和普通持久任务；指导追加到同一任务，结果通过原完成事件回到父会话；继承父权限和模型，费用计入任务家族；父子取消同事务          |
| 配置与凭据      | `helpers.plugins`、`helpers.settings`、`helpers.secrets`                                             | 冻结工具配置，保存原面板修改，插件独立加密凭据；请求、日志、回执和模型输入遮罩凭据                                                           |
| UI / API        | 原 Alpine 面板、`ApiHandler`、Flask JSON Request / Response                                          | 提供认证后的资源和原 API 路由；插件 API 在持久 Python 进程中执行，跨请求保持原模块状态；每次操作进入现有任务队列，完成接口等待 DBOS 收尾成功 |
| 扩展事件        | `monologue_start`、`system_prompt`、`message_loop_result`、`tool_execute_after`、`process_chain_end` | 在普通执行内核对应位置运行原扩展，保存动作回执，传递真实用户消息、模型结果与完成结果                                                         |
| 生命周期 / 后台 | install / pre_update / post_update / uninstall，原 API / Python / Shell 服务                         | 原钩子按固定源码执行；后台 desired 状态持久化，Worker 重启后恢复；停止核对进程身份并清理子进程                                               |
| 依赖            | requirements、`pyproject.toml`、PEP 构建、原准备脚本                                                 | 每插件 venv、文件锁、版本约束和已安装版本记录；需要其他 Python 版本时用 uv 准备；原脚本可安装系统程序或下载资源                              |
| 数据升级        | 插件生成文件、修改后的数据配置、工作站 home                                                          | 切换前保存备份清单与逐文件字节摘要；成功后标记采用；固定旧源码、旧 home 和备份保留                                                           |

内部插件操作和子代理的成功完成使用原通知静默规则，普通主任务仍按现有通知链路发送结果。插件请求与错误继续显示。

工具结果继续经过 OwnDesk 的长输出裁剪、历史折叠和近期截图规则。成功动作恢复使用原回执；未确认的 Shell 副作用进入效果复核。新插件协议为 `runtime: 3`，旧任务的原协议、Shell 输入和超时保持可重放。

## 原插件实测

每项使用固定提交的原源码、真实 Linux 容器、PostgreSQL 或浏览器。模型服务使用本地 HTTP fixture，费用和取消走实际 SDK / 账本；没有连接真实外部账号。

| 插件                        | 已验证的原操作                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube Transcribe          | 原摘要生成与文件写入；提交模型结果后中断宿主处理进程，重启只返回原结果、无第二次请求；模型请求取消和参数身份检查                      |
| YouTube Transcribe + Memory | 原摘要保存长期记忆；跨任务检索、metadata、更新/删除和历史读取；重放只保留一条记忆                                                     |
| Superordinates              | 原 spawn / list / message / stop，真实子任务输出文件、运行中指导、等待结果和取消；原完成回复回到父任务                                |
| You.com Search              | 原工具读取加密插件凭据，实际请求本地服务；凭据删除和分块日志遮罩                                                                      |
| Todo List                   | 原 Alpine 面板创建、编辑、完成、删除；相同 API 请求只留一条待办；旧版/新版切换保留原待办 ID，备份逐文件可读                           |
| Caveman                     | 原安装/升级前/卸载钩子；聊天 `/caveman ultra` 触发真实状态与提示词注入，原观察扩展记录会话统计，卸载保留数据                          |
| AG-UI Provider              | 原 API 启动原 aiohttp 服务；同进程 API 状态可读；停止桌面后服务保持，真实 Worker 重启恢复启动，原凭据实际通过服务认证，停止后端口关闭 |
| Desearch / Neuro Core       | 原 pyproject 依赖实际安装；原 PEP 构建产生可读取的安装版本                                                                            |
| Sentrysearch                | 按原 Python 版本约束实际下载 Python 3.12.11、安装并构建原 pyproject，原 console CLI 输出 help                                         |
| Playwright CLI              | 下载并核对官方 208,987,836 字节 Chromium；原初始化脚本安装 CLI、发现浏览器、写配置和 wrapper，真实浏览器渲染页面                      |

最终证据见 [宿主服务验收](evidence/agent-zero-host-services.json)。原共享运行层的 `rg`、`tree_sitter`、`archify` 等操作和官方目录导入对照保留在 [PR #51 证据](evidence/agent-zero-runtime.json)。官方目录 249 项的历史导入统计用于定位缺失接口。

## 兼容范围与运行要求

- 上述五个扩展事件自动接入；其他框架事件、函数级装饰扩展和向原主界面 sidebar / topbar 注入仍需逐点适配。
- 当前记忆相似检索使用词向量余弦；外部 embedding 参数会明确报错，语义 embedding 接口尚未接入。
- 子代理使用 OwnDesk 的 Agent 配置和执行内核；原插件自带 Agent 配置模板、项目级配置和跨插件依赖没有完整映射。
- 普通初始化钩子在操作中执行。需要持续运行的线程/进程使用后台服务入口；原 API 自动保留其进程状态。AG-UI 的外部完整 RunAgent / SSE 工具事件流程仍需独立验收；multipart 上传、WebSocket 和其他流式 API 尚未映射。
- requirements 的普通 PyPI 要求和根目录 pyproject 已接入；相对路径/VCS requirements、GPU 软件栈及每个插件自己的外部账号仍按具体插件准备。安装脚本除 `initialize.py` 自动入口外可从卡片显式运行。
- 通用数据复制适用于相同或可兼容格式；格式有破坏性变化时，需要插件迁移脚本或恢复备份。Todo 的真实旧版已验读新数据，这个结果按该插件格式计。
- 每插件 sidecar 使用现有工作站镜像、同一个 home 卷，默认上限 1 CPU / 1 GiB；无后台的运行容器在任务结束后停止。后台按每个插件分别计资源，服务全部停止仍保留数据卷。
- 包下载限制沿用 500 普通文件 / 8 MiB，启用上限 12 个，任务插件说明合计上限 48,000 字符。首次准备需要对应包站点或资源站点可达。

## 自测

```sh
npm run test:agent-zero
npm run test:agent-zero:worker

# 固定官方 index.json、src/<plugin> 和 versions/todo_list/<prior-commit> 缓存
A0_PLUGIN_SOURCE_DIR=/path/to/a0-compat A0_EVIDENCE_DIR=/path/to/evidence \
  npm run test:agent-zero:host
A0_PLUGIN_SOURCE_DIR=/path/to/a0-compat A0_EVIDENCE_DIR=/path/to/evidence \
  npm run test:agent-zero:ui
A0_PLUGIN_SOURCE_DIR=/path/to/a0-compat A0_EVIDENCE_DIR=/path/to/evidence \
  npm run test:agent-zero:services
A0_PLUGIN_SOURCE_DIR=/path/to/a0-compat A0_EVIDENCE_DIR=/path/to/evidence \
  npm run test:agent-zero:preparation
```

运行时套件固定端口，需要逐个串行执行；使用一次性测试库、工作站和合成数据，并在结束后清理自己的资源。宿主套件可用 `A0_TEST_MEMORY=1`、`A0_TEST_SUBAGENT=1`、`A0_TEST_SECRETS=1`、`A0_TEST_COMPACTION=1` 选择对应验证；准备套件可选 `A0_PREPARATION_CASE=data|python|alternate|system`。

## 来源与许可

辅助合同、AlpineStore 和流式凭据遮罩参考 [Agent Zero MIT 源码](https://github.com/agent0ai/agent-zero/tree/a6e41ca5330af21371f15fc62798f09f0393eedb)。Alpine.js 使用 MIT；uv 使用 MIT/Apache-2.0。固定插件源码与其 LICENSE 随数据库源码包保存；依赖许可仍由对应插件提供。完整来源记录见 [helpers README](../scripts/agent-zero-compat/README.md)。
