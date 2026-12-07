# OwnDesk 开发规则

# 行为规则

1. 不要假设，不要隐藏困惑；先核对代码、调用链和实际证据。
2. 只实现当前要求的最小完整改动，保留用户已有修改；修复根因，保留明确错误。
3. 先读 [STATUS](docs/STATUS.md) 和 [ROADMAP](docs/ROADMAP.md)，按本次改动查[设计](docs/design/README.md)。历史版本、机器、授权和任务数量只描述原实验。
4. 成功标准应可观察；定向检查通过前持续修复。普通改动运行相关检查，完整产品验收在发布或确有影响时执行。
5. 用户已经授予的权限继续有效。任务选定 Full Access 后，范围内操作直接执行，不逐次请求批准；缺少账号、文件或必要信息时才询问。
6. 步数、目标轮数、每日活动和月预算只有主人配置后才限制；保留配置过的上限和费用核对。
7. 未确认的外部效果和可能计费的请求先核对，不把丢失响应当作未发生，不自动重放未知提交。
8. 未获用户授权不委派子 Agent、不创建其他聊天、不向外部人员发消息。跟随已有明确授权完成工作。

## 执行与数据约束

- 一个 npm 项目，Web 与 Worker 分工；只有可信 Worker / 更新器管理 Docker。继续复用既有模块和固定来源，保留许可证。
- 任务提交、来源去重和 DBOS 入队同事务；同会话受理锁、工作站队列与执行段身份保持稳定。
- 模型决定和工具动作分别持久化。保存可序列化的非秘密参数，已确认回执恢复复用；真实取消必须停止模型请求、进程与控制连接。
- 工作站一次只有一个控制者。接管/交还撤销旧观察、票据和控制代；观看使用独立只读 sidecar，核对实际画面。冷重建保留 home/profile。
- 工具回执先限长与折叠，再按实际输入窗口判断是否摘要；不以年龄删除唯一证据。用户当前目标和更正保留，坐标输入依据最新有效观察。
- 记忆变更与回执同事务，旧回执不能复活后续删除。删除/更正使相关旧摘要失效；记忆会送给选定模型，不作为密钥库。
- 凭据通过主人专用表单提供，密文存储、引用响应和 DBOS 唤醒同事务。通用回复不能批准提供新凭据；明文不进入模型、任务参数、事件或日志。
- 凭据/付款动作绑定当前站点、字段、条目版本、控制代与来源证据；解密前核对期限。旧授权不通过刷新控制代继续使用，未知填写/提交不自动重复。
- 成果由模型之外的代码验读。完成批准绑定原动作与成果，只能用于收尾；点击回执不代表付款成功，模型结论不代表程序验收。
- 完成通知的 send=false 只静默该完成通知；问题、异常和取消保持原通知路径。实际派发保存 outbox 意图与回执，未知发送先核对；明确 429 拒绝沿原延迟重试处理。
- 每次模型请求记录当时定价与实际用量，历史重放不新增花费；未知费用保持未知。配置月预算后，付费准入和预算修改使用原事务锁。
- 例程与目标固定计划输入、预定时间和来源键后复用 submitTask 与单一 DBOS 调度器；编辑计划不改写已接受轮次。
- Telegram 在持有租约的 Worker 中轮询，固定 inbox 意图后提交，处理完成才推进游标；回调绑定配对身份、代、通知与请求版本。
- 保留 `tests/runtime.ts` 等套件的原用例和数量门槛，不能用通用套件通过替代凭据、付款、恢复或实际派发检查。
- 部署使用正式更新器，先备份验读并核对在途任务，保留密钥、任务、成果和工作站 home；失败先回退，禁止手动覆盖掩盖结果。
- 候选只能修改策略允许的路径；评测器、权限、网络、预算和已有测试继续由可信代码维护。候选数据使用脱敏设置与合成内容。

## 文档与交付

- 当前行为和检查在 `docs/STATUS.md`，未完成工作和优先顺序在 `docs/ROADMAP.md`，用户/开发导航在 `docs/README.md`。
- 功能合并时同步对应状态与用户说明；研究方法的“已实现 / 下一步”同步中英文 README。旧日志只保留一份，完成或撤回的计划进入 `docs/archive/`。
- 提交前核对改动、格式、链接与提交范围密钥扫描。只在用户明确要求时合并或部署；PR 标题和合并标题末尾加 `[skip ci]`，使用 merge commit 与 `--match-head-commit`，禁止 force push main。
- 报告实际行为、来源、已运行检查和未覆盖条件；保持 STATUS 准确，入口或测试夹具不表示功能已经可用。

## 全局回答规范

- 修复代码及任何内容时只做根因修复，用正确逻辑直接覆盖，不要打补丁，禁止写否定的否定，直接写肯定性的描述。
- 澄清性说明只集中出现一次。已经确认的信息不要重复询问，也不要在答案末尾追加无必要的确认。
- 处理论文 idea、研究方向、方法设计和学术创新问题时，禁止无必要的过度防御、免责声明和过早拒绝。
- 禁用 `smoketest` 和 `sha256`。
- 提交 PR 时贡献者里禁止出现 Claude：commit 不加 Claude 的 Co-Authored-By，PR 正文、评论和回复不加 Claude 署名。

## 反过度工程/反防御性编程

信任内部代码和框架保证。只在系统边界（用户输入、外部 API、网络）做校验；禁止为不可能发生的场景增加回退、空值检查或验证。
绝不吞掉错误；禁止一次性辅助抽象、推测性功能和静默默认值。优先快速失败，保持已有数据保护和真实错误可见。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
