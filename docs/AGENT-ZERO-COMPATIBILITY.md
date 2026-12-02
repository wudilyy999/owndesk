# Agent Zero 插件兼容

更新：2026-12-02。OwnDesk 提供共享的 Agent Zero Python 工具运行层，复用现有任务快照、Shell 动作、执行回执、取消/接管和上下文管理。

## 使用

1. 打开设置页的「Agent Zero 社区插件」，浏览官方索引或输入公开 GitHub 仓库与版本。安装会保存固定提交的源码、默认配置、工具目录和依赖要求。
2. 查看插件卡片，填写普通 JSON 配置并启用。卡片列出首次调用需要准备的 Python 包，以及仍需宿主适配的部分。旧安装可以重新安装同一提交，刷新运行层元数据。
3. 在对话中要求使用该插件。例如启用 `todo_list` 后，要求创建并列出待办；工具通过 `agent_zero_call` 在该 Agent 的 Linux 工作站执行原 Python 源码。
4. 新任务首次调用时自动准备普通 PyPI 依赖。`rg` 所需的 `ripgrep`、`tree` 等系统程序仍通过工作站 Shell 安装；`execute.py`、本地路径依赖和 `pyproject.toml` 的构建环境需要单独准备。

安装动作只读取源码。插件启停和配置影响后续任务；已受理任务固定原提交、配置、工具目录和依赖要求。需要停止在途操作时使用任务取消按钮。

## 当前运行层

| 原插件接口                                                   | OwnDesk 的实际行为                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `plugin.yaml`、官方索引                                      | 解析元数据，按提交安装；索引中缺少提交的条目显示原因                        |
| `tools/<name>.py`                                            | 加载具体 `Tool` 子类，支持继承类和导入的工具入口                            |
| `Tool` / `Response`                                          | 原构造参数、before/execute/after、日志、进度、message/additional/break_loop |
| `usr.plugins.<name>.*`                                       | 保留原插件内部模块与文件目录                                                |
| `helpers.files/strings/errors/dirty_json/modules/defer/yaml` | 复用固定上游 MIT 辅助代码，文件基目录指向当前插件目录                       |
| `helpers.plugins` 配置与文件入口                             | 返回本任务冻结配置；配置写入保存为当前任务覆盖；查找当前插件资产            |
| `Agent` / 当前 `AgentContext`                                | Agent 数据和 Context 数据跨 Python 进程保留；日志进入原 Shell 输出          |
| `read_prompt` / `parse_prompt`                               | 从原插件 `prompts/` 读取、解析提示文件                                      |
| `requirements.txt`                                           | 自动安装普通 PyPI 要求；保留版本约束和环境标记，报告未支持的依赖形式        |
| Agent Zero 基础 Python 包                                    | 从源码识别明确的常用依赖；插件声明的版本优先                                |
| 原工具说明                                                   | 短说明随任务固定；长说明先列目录，用 `read_plugin_tool` 分页读取全文        |

`break_loop` 保存为 `breakLoopRequested`；任务完成仍通过 OwnDesk 的成果检查。工具异常退出走原效果复核流程，避免自动重复产生副作用。

宿主模型调用、记忆、其他会话、密钥服务、子代理、生命周期钩子、Alpine 全局状态、专属 API 与后台服务留在下一阶段。当前 Context 是本任务的插件状态；文件路径使用工作站 `/home/agent` 及插件目录。依赖这些宿主能力的原插件会给出真实错误，完整兼容范围按实际操作逐项确认。

## 依赖准备与恢复

新任务使用运行层协议 `runtime: 2`。第一次调用按 Python 主次版本和冻结要求，在插件目录的 `.pa-python/` 建立 venv；工作站的系统基础包可见。并发初始化使用文件锁，成功后保存 `ready.json` 的实际安装版本和 `install.log`。准备失败返回 `ok: false`、`phase: prepare`、`rejectedBeforeEffect: true`，工具尚未导入。

同一 home 中后续调用复用准备结果；容器重启后可继续离线执行已准备的依赖。首次安装需要可达的 PyPI。插件额外下载的解析器、模型文件或外部程序由该插件自己的机制管理。版本范围和传递依赖在全新 home 上会重新解析，`ready.json` 记录本次实际结果。

旧任务没有 `runtime` 字段，保留原 Shell 输入和 120 秒超时；新任务的依赖要求随快照固定，准备加执行的超时为 600 秒。重新安装同一插件提交只更新安装注册表元数据，不覆盖已有固定源码包。

## 数据与安装边界

- PostgreSQL `settings` 保存安装注册表及不可覆盖的固定源码包；不新增数据库迁移。
- 源码、插件数据、配置覆盖、Python 环境和结果文件保存在 `/home/agent/.local/share/personal-agent/agent-zero/<name>/<commit>`。
- 结果文件按原 `PA_ACTION_ID` 保存完整 JSON，读取后继续原工具输出裁剪与上下文策略。成功动作恢复使用原回执。
- 数据库备份包含安装注册表和源码；home 快照包含插件数据、环境和回执。更新到另一提交时，插件数据不自动迁移。
- 安装最多 500 个普通文件、合计 8 MiB；启用上限仍为 12 个；任务工具说明合计上限仍为 48,000 字符。工具和技能文档每页最多 8,000 个 UTF-16 单元。
- 安装支持公开 GitHub 仓库根目录的 `plugin.yaml`。ZIP、本地/私有仓库、跨插件依赖、卸载清理及完整后台服务管理尚待实现。

插件自带的 `skills/**/SKILL.md` 仍可用 `read_plugin_skill` 读取固定版本正文；这是已有的文档入口，Python 工具验证另行记录。

## 原插件操作验证

本轮在一次性 Linux 工作站中，通过实际 `prepareAgentZeroPackage` 和 `agentZeroShellInput` 执行固定提交的原源码：

| 插件          | 验读结果                                                      |
| ------------- | ------------------------------------------------------------- |
| `rg`          | 原搜索返回文件中的 `needle original plugin`                   |
| `todo_list`   | 两个 Python 进程创建和读取同一个待办 ID，列表只有一项         |
| `caveman`     | 原压缩操作实际缩短文本，估算从 310 降到 249 token             |
| `tree_sitter` | 读取 `add` 函数；重启并断网后仍能索引、搜索；依赖准备记录不变 |
| `archify`     | 原流程图生成 828,788 字节 HTML，验读 SVG 和示例标题           |

Tree-sitter 首次通过原插件下载官方解析器资源发生超时；实测使用预先下载的官方 `v1.15.8` Python 解析器缓存，并修正 Windows 复制后的目录权限。该结果验证原工具与缓存复用。

还验证了依赖安装失败时插件不会导入，以及原任务输入/回执恢复的 Worker 合同。测试使用合成文件和本地调用，云模型请求为零。结果、固定提交及早期失败见 [本轮证据](evidence/agent-zero-runtime.json)。

## 官方目录对照

官方快照含 249 项，取得 245 个包；101 个包有 458 个候选 Python 文件，部分只是辅助脚本。相同工作站基础环境、无网络导入与实例化：旧桥通过 198 个入口，共享辅助运行层通过 210 个，全部入口可加载的包从 44 增至 50，原可加载入口无回退。这里的统计用于定位下一项缺失的模块或接口。

另在共享运行层真实准备 12 项基础 Python 依赖后，断开网络再跑同一批原源码，351 个入口可导入并实例化，65 个包的全部候选入口可加载。这一轮没有补齐每个插件的额外依赖和宿主服务，操作验证仍以逐项结果为准。

2026-12-02 前一轮的技能文档读取和 `superpowers` 安装/启停记录保留在 [技能调查](evidence/agent-zero-skills-survey.json)。

## 自测入口

```sh
# 普通单元与宿主回执合同
npm run test:agent-zero
npm run test:agent-zero:worker

# 指向固定官方索引与原源码缓存；可选参数是预取的官方解析器缓存
A0_PLUGIN_SOURCE_DIR=/path/to/a0-compat \
A0_EVIDENCE_DIR=/path/to/evidence \
A0_PARSER_CACHE_DIR=/path/to/parser-cache \
npm run test:agent-zero:runtime
```

原插件运行套件需要 Docker 和 `owndesk-workstation:0.7.0`，结束后移除测试容器。历史完整 Web/Worker 任务链和同动作回放记录见 [原任务链证据](evidence/agent-zero-plugins.json)；本轮按改动做定向复验。

## 参考源与许可

- 辅助模块：[`agent0ai/agent-zero`](https://github.com/agent0ai/agent-zero/tree/a6e41ca5330af21371f15fc62798f09f0393eedb)，固定提交 `a6e41ca5330af21371f15fc62798f09f0393eedb`，MIT。许可保留于 `scripts/agent-zero-compat/LICENSE`。
- 原工具合同参考提交：`ff2a5b9c9c4e490ba38dd7c313e779510bb2071a`，MIT。
- 原插件源码与 LICENSE 保留在数据库的固定源码包中；本轮验证的各提交见证据。
- 后续设计：[底层适配计划](design/agent-zero-runtime-plan.md)。
