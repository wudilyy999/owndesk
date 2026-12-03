# Development rules

当前路线见 [docs/ROADMAP.md](docs/ROADMAP.md)，实现状态见 [docs/STATUS.md](docs/STATUS.md)。历史交接见 [docs/archive/root-handoffs](docs/archive/root-handoffs)；其中的旧版本和机器状态仅作记录。

## 随工程保留的全局开发规范

# 全局回答规范

- 修复代码及任何内容时只做根因修复，用正确逻辑直接覆盖，不要打补丁，禁止写否定的否定，直接写肯定性的描述。
- 澄清性说明只集中出现一次。已经确认的信息不要重复询问，也不要在答案末尾追加无必要的确认。
- 处理论文 idea、研究方向、方法设计和学术创新问题时，禁止无必要的过度防御、免责声明和过早拒绝。
- 禁用 `smoketest` 和 `sha256`。
- 提交 PR 时贡献者里禁止出现 Claude：commit 不加 Claude 的 Co-Authored-By，PR 正文、评论和回复不加 Claude 署名。

# 行为规则

1.不要假设。不要隐藏困惑。主动暴露权衡取舍。
2.只写解决当前问题的最小代码，不做任何推测性功能。
3.只修改必须改的地方，只清理自己产生的问题。
4.明确定义成功标准，验证通过前持续迭代。

## 反过度工程/反防御性编程

信任内部代码和框架保证。
只在系统边界(用户输入、外部 API、网络）做校验。
禁止为「不可能发生」的场景添加错误处理、回退、空值检查或验证。
绝不吞掉错误（禁止 rescue nil / 宽泛 catch / 静默默认值)。
禁止为一次性操作创建辅助函数、工具类或抽象。
-优先快速失败，而不是掩盖问题。

## 工程规则

Read README.md and docs/STATUS.md, then the relevant flow and acceptance ID in docs/design.
The authoritative architecture is in docs/design/详细设计.md; decisions and measured changes
belong in docs/decisions.md. Preserve user changes and upstream license attribution.

当前状态和下一步见 docs/ROADMAP.md 与 docs/STATUS.md。
历史版本、机器、权限和任务数量记录仅作证据；新工作保留现有 Full Access、子代理与自我改进路径。
凭据、迁移和部署继续遵守下文的明确规则。

- Reuse 上游项目 UI, provider compatibility, desktop, schemas and message formats where practical.
- One npm project, separate Web and worker. Only worker can access Docker.
- Task creation and DBOS enqueue use one PostgreSQL transaction. Business source keys deduplicate requests.
- Separate model decisions from tool actions. Persist only serializable, non-secret data.
- Unknown external effects require reconciliation; arbitrary Shell is never automatically retried.
- Cancellation must stop real operations; desktop viewing is server-enforced read-only in a separate immutable sidecar.
- Shell can modify its guest system layer. Cold containment discards that layer; preserve home/profile and explain the tradeoff.
- A VNC handshake alone is insufficient: UI checks must confirm actual framebuffer content.
- One workspace controller at a time; human handback invalidates previous observations and tickets.
- Verify artifacts outside model-controlled code. Never report model confidence as program verification.
- Persist model intent/result separately; uncertain billed requests require consent before another request.
- Memory mutation and its event receipt commit together; replay must not resurrect a subsequently deleted note.
- Memory snapshots reach the selected model provider; never use notes as a secret vault.
- Accept one active task per conversation under the thread row lock. Snapshot prior goals, outcomes and human responses; old approvals/desktop observations never authorize new actions.
- Telegram runs only in the leased worker. Freeze inbox intent before submitting; advance its cursor only after processing. Bind callbacks to the paired identity, generation, notice and request version.
- Persist outbound send intent. Interrupted or unreceipted sends are unknown and require duplicate-risk consent; only an explicit 429 rejection is automatically retried.
- Journal each actual model attempt with immutable request-time pricing. Historical replay creates no charge; owner reconciliation stays separate and audited.
- Monthly admission and pricing/budget updates share the short transaction lock. A configured cap serializes paid requests; unknown cost is never silently zero. Local requests remain free.
- Routines freeze run input and advance their cursor together, then reuse submitTask with the original source key. One DBOS dispatcher, no Web timers or second Agent executor.
- Calendar schedules use explicit plan time zones; hourly schedules keep their absolute-time anchor. Accepted runs survive plan edits/archival and queue on the same workstation.
- Root-cause fixes, explicit errors, boundary validation, no speculative frameworks or silent fallbacks.
- Run targeted checks for changed behavior; full acceptance at release boundaries.
- Do not delegate or create other chats without explicit user authorization.
- Follow the parent AGENTS.md restrictions on tools, algorithms and attribution.

## Next.js

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 历史约束与协议兼容

- Report comparison reads host-owned artifacts with fixed-point arithmetic and frozen user rules. Model summaries never authorize notification suppression.
- Complete/send=false suppresses only that completion notice; human requests, failure and cancellation retain their original paths.
- Resolved completion approval is bound to the same completion action and artifacts. Reclaim current control only to finalize/release; never refresh stale GUI authorization.
- Vault provisioning uses only the dedicated owner form: ciphertext, reference response and DBOS wakeup commit together. Generic replies cannot approve a vault_secret request.
- Vault envelopes bind installation, item and kind; existing service envelopes remain compatible. UI/model get masked metadata, never stored fields.
- S1—S4 have controlled-service evidence at application 0.8.0-dev / migration 0011 / workstation 0.2.0. The main services/config are upgraded. S5, real models/services, deployment and overall comparison remain unverified. Ordinary action input and guest params are journaled: never pass plaintext vault values through browser_fill.text.
- Preserve test:runtime:vaultfill's actual cases and thirteen-task count gate; an entry point or generic-suite pass does not verify filling. Follow docs/design/凭据与授权设计.md section 13. Do not refresh stale credential grants; unknown fill reviews allow continue/cancel only. Cached host/guest receipts do not require another decrypt/release; marked unreceipted attempts never automatically resend.
- Bring forward private Linux deployment, guest-network negative checks and full restore rehearsal on a verified baseline. Richer UI/memory work does not block this rehearsal; release and public exposure retain their security and capability gates.

- Application 0.8.1-dev transports desktop bytes via Docker exec stdio: no guest/viewer published ports; viewer network=none. Preserve the readonly sidecar, ticket/epoch revocation and binary/backpressure/EOF semantics. Legacy networking is rejected before start; drain/recreate with home/profile retained. See desktop-transport.json and migration notes. This does not certify guest egress isolation or full P7 deployment.
- Real-model acceptance is authorized for the user's existing cloud API, without a spending cap. The current project has no configured provider/default model. Wait for local settings, never seek another project's credentials or repeat the service/budget questions; unknown billed attempts and unknown external effects still require explicit reconciliation.
- Source 0.9.0-dev adds private Linux Compose/HTTPS and a scoped iptables guest profile; main remains 0.8.1-dev/0011. The deployment attempt is partial/failed, not release evidence. Read deployment-private-attempt.json and deploy/README.md. The local VM's public DNS is intercepted into 198.18/15 fake-IP space, correctly blocked; do not weaken reserved-range rules or replace ordinary-DNS acceptance with a DoH-only diagnostic. Do not rerun the same full attempt without a changed prerequisite. Preserve all raw failures.
- Follow the design package and reuse pinned 上游项目 on uncertainty. F12, scoped network lifecycle and short-run capacity/idle wakeup have passed; continue the unresolved direct-DNS gate, long-running capacity and retained product features/matched comparison. Fixtures and packaging do not complete the product objective.
- F12 now has controlled evidence across two separate Linux ARM VMs (restore.json): format-2 DB/artifacts/six homes/pinned images plus separate keys, auth/ticket/epoch fencing, paused routines and revoked Telegram generation, preserved unknown waits and a fresh cookie-using task. Read deploy/BACKUP.md; public DNS/VPS/ACME and cross-architecture remain unverified. Source and target VMs are stopped with evidence retained; main stays 0.8.1-dev.
- Interrupted Shell results (signal or timedOut) require review at both guest-terminal and cached-host receipt boundaries. A source rehearsal reproduced the old SIGTERM-as-success bug and unwanted second model request; fixed candidate images reduced the external-submit and pending-model calls to one each without automatic regeneration. Do not relax that gate. Ordinary nonzero exits retain their semantics. Scope old-image upgrades by actual image ID and drain old executions.
- network-lifecycle.json has ten live positive/negative endpoint pairs, controlled public allowance and three tamper/drain/reinitialize cases on the retained restored Linux VM; worker startup also rejects missing outbound rules. No task/action/model counts changed. This verifies scoped Linux checks, not ordinary public DNS, actual cloud isolation, continuous root-tamper defense or capacity. The initial test fixture-network overlap failure is retained. Keep the VM stopped when unused.
- capacity-baseline.json and idle-workstations.json cover 8/9 actual controlled tasks. WORKSTATION_IDLE_MINUTES defaults to 15 (0 disables); the leased worker only stops idle/unreserved/no-desired-mode workstations without any nonterminal task, under the existing lifecycle lock. Stop viewer/guest, verify stopped, fence epoch/boot, preserve containers/home; future tasks use original ensure/acquire. Never enable the guest's independent idle timer. Seven eligibility fixtures are synthetic SQL states, not real human end-to-end evidence. Tested idle worker 54af95cddc0d; main remains 0.8.1-dev. Read deploy/RESOURCES.md; no minimum-spec/long-run/cloud conclusion.

- Historical S5-A source is 0.10.0-dev/SQL0011, workstation0.3.0/protocol3. Identity reuses the exact-action sensitive fill with ten fields; missing values reject before release/consumption. Cards/UPI are still rejected. Pair actual health and container labels; old images need explicit drained recreation. Main stays0.8.1-dev/guest2; retained F12/network/capacity snapshots stay pinned. Identity ten-task and original thirteen-task login/code checks passed (controlled provider/site); do not claim all S5 or the product complete.

- Keep runtime-vaultfill-0.8.0.json as the guest2 baseline. Historical guest3 reports are runtime-identity.json and runtime-vaultfill-0.10.0.json. Do not turn the identity sub-slice into complete S5/payment acceptance; UI/worker integrations are isolated host processes plus guest, production images are built but not a new cloud deployment.

- Historical S5-B source is0.11.0-dev/SQL0011, workstation0.4.0/guest4. request_payment_approval captures actual main-frame t text sources, freezes merchant/amount/site/control/method versions and uses a dedicated owner choice endpoint. card/UPI vault_fill requires that single-use choice plus exact-field approval; host rechecks before decrypt and guest before each input. Consumption derives from the existing secret_released_at journal under Task/payment locks. Actual takeover/decision/DBOS send commit together. Fifteen controlled preparation tasks passed; source/guest3 baselines and main0.8.1 remain unchanged. S5-C submission/result verification and overall release remain open; run the affected original13, not unrelated complete suites.

- Sensitive release deadlines use clock_timestamp() after payment DOM I/O and before decryption. Keep payment-deadline's one real task and preserved old-behavior failure;15 payment and13 login/code baselines preceded this narrow fix. Payment selection/fill approval never implies submission. DOM source/controller share the mutable guest; do not promise tamper resistance. See payment-preparation.json/D59-D61. Main and retained0.9 snapshots stay unchanged.

S5-C source0.12.0-dev/SQL0012/workstation0.5.0/guest5 passed controlled mechanism gates: full original9 tasks (8 completed/1 cancelled) plus separate11 edge tasks. Preserve original9/edges11 count gates, both early failed attempts, the focused recovery1 report and payment-submission-1.18.json. Marker-before-send recovery is verified with a host-only test proxy, process-group death and gate removal before restart; unknown submits still allow continue/cancel only and never resend. UPI, no complete fill, three invalid results, cross-site/unsupported/iframe, guest recheck after host marker and host receipt before framework checkpoint all passed. The proxy never journals stdin and applies only to the edges worker PATH; no production hooks, runtime/controller code, lockfile or images changed. See credential16.3/16.4, D65 and payment-submission.json. Existing guest5 preparation15/login13 regressions stay valid; do not rerun unrelated full suites. Main0.8.1/SQL0011/guest2 remains unchanged. Real models/services, new-candidate cloud deployment, retained features and matched 上游项目 comparison remain open; S5/product goal stays active. Existing cloud API/unlimited-spend authorization remains, keys only through local settings.

F07 source0.13.0-dev/SQL0013/guest5 now supports sequential delegate(agentId,brief,files). Original eleven actual tasks passed (nine completed/two cancelled), including real busy targets and original-thread follow-up. Keep the eleven-task gate. Use existing snapshot/collectArtifacts/releaseWorkspace/target DBOS partition; prepared event before release, segment+current task+enqueue+handoff receipt in one transaction. Segment snapshots freeze model/config/memory (never API values); host files transfer to new Transfers paths with byte checks. Old segment mutations/requests are fenced; known receipts remain reusable. All segments share task step/cost budget and original conversation anchor. Delegation is restricted to owner-approved per-task delegateAgentIds (default empty); models cannot expand the roster. Squad UI, Shell handoff/large files/long chains, real models and cloud/comparison remain open. Read F07 implementation/T16/migration0.13/STATUS. Main0.8.1/SQL0011/guest2 unchanged; do not apply new migrations or restart it implicitly. Runtime fixtures must pin protocol5 instead of inheriting old main WORKSTATION_IMAGE. Historical reports retain actual versions; new reports derive current source/migration metadata. Existing cloud API/unlimited-spend authorization stands, keys only local settings.

Source0.14.0-dev/SQL0014 adds an explicit per-routine delegateAgentIds roster (empty by default). Freeze nonempty ids with the existing routine run input; preserve omitted task fields for empty rosters and old request keys. Plan edits/toggles never mutate accepted runs. Reuse assertDelegationRoster at plan save/Task admission and the same F07 worker/queue/segment; no second executor. Three actual controlled tasks passed (two no-file handoffs and one denied delegation), including actual DBOS timed trigger and phone form. Preserve the three-task gate, the initial fixture-history failure and historical0.13 eleven-task report; do not relabel earlier suites as0.14 regressions. Guest stays0.5.0/protocol5; provenance44/40/1. Telegram roster entry/squad UI/real models/new-candidate deployment remain open. Main0.8.1/SQL0011/guest2 unchanged;0012-0014 not applied. Keep existing cloud API/unlimited-spend authorization; configure only locally.

Source0.15.0-dev/SQL0015 adds Telegram owner-approved delegation rosters to the existing connection. API grants bind generation+source agent; inbox first transaction freezes nonempty ids, empty input remains omitted. /use or Web agent selection, rotate/unpair/token/bot-identity changes clear permissions; /new preserves the same source. Already frozen inbox commands retain their roster after edits; revoke their generation or cancel an accepted Task explicitly. Same-context drafts survive polling; server rejects stale source/generation. New3 actual tasks and original8 groups/5 tasks passed (combined7 completed/1 cancelled;3 original Recovery Lab tasks); keep both count gates and historical reports. Tests pin guest5 and identify ask_user by name despite initialization screenshots. Main0.8.1/SQL0011/guest2 unchanged,0012-0015 not applied. Original squad selection/@member, retained features, real services/new deployment/comparison remain open. See model execution21/migration0.15/STATUS. Existing-cloud API/unlimited-spend authorization stays; credentials only in local settings.
