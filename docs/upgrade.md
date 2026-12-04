# 升级与回退

升级既有实例使用 `scripts/upgrade.sh` 和 `scripts/updater.mjs`。全新安装见[自托管安装](self-host.md)，运行数据恢复见[备份说明](../deploy/BACKUP.md)。

## 升级前

1. 核对当前 Web / Worker 镜像、保留标签、版本表和部署状态，等待正在执行的任务到达可安全切换的状态。
2. 保存数据库、成果与工作站 home 的完整快照，密钥另存；数据库备份用 `pg_restore --list` 等实际读取检查。
3. 保留 `MASTER_KEY`、`INSTALL_ID`、`VAPID_*` 与数据库密码，核对磁盘和构建资源余量。
4. 固定目标源码提交和镜像。当前有本地改进时，从版本页选择合并官方升级，或明确放弃本地补丁。

## 正式切换

在原部署目录对应的源码工作树中运行：

```sh
./scripts/upgrade.sh --build
```

已准备好新镜像时使用现有镜像引用：

```sh
./scripts/upgrade.sh --local "$NEW_WEB_IMAGE" "$NEW_WORKER_IMAGE"
```

脚本从当前 Worker 镜像启动独立更新器，保留新旧镜像固定标签，保存数据库快照，运行目标迁移并切换 Web / Worker。Web `/login` 和 Worker `/health` 连续通过后建立健康看护，旧版本仍可从版本页切回。

存在本地改进时，网页的“合并升级并评测”保留补丁；“只用官方版（保留需求）”保留需求记录。命令行明确放弃补丁时可用 `--discard-local`。公开镜像正式发布后，脚本也支持已发布的 tag；当前源码安装优先使用上述构建或本地镜像路径。

## 健康失败与中断收尾

默认每 10 秒检查一次；连续 3 次通过确认切换，连续 3 次失败触发回退。看护持续运行，下一次正式切换替换看护。更新器退出码 `2` 表示已经回退，`3` 表示另一次切换仍在进行。

切换被中断时，通过原状态恢复：

```sh
./scripts/upgrade.sh --resume
```

`--resume` 收尾未结束的部署记录。恢复后核对 `agent_versions` 唯一 active 版本、`deployments` 状态和真实服务健康。

```sh
docker compose --file deploy/compose.yaml --env-file deploy/.env ps
docker compose --file deploy/compose.yaml --env-file deploy/.env logs --tail 100 web worker
```

## 数据保持

镜像回退继续使用当前数据库、成果目录和工作站 home，保留采用后新增的任务、文件和数据。候选迁移只允许新增表或可空列；官方升级也需要核对旧版本兼容性。需要恢复到备份时刻时，在独立环境按备份说明恢复完整数据。

镜像包含 `/app/source.tar` 和源码提交标签。Worker 把源码同步到 evolution 卷的 Git 仓库，版本页与谱系保存候选、父版本、需求和评测结果。

## 宿主冷重启

Worker 持有安装租约后，按 `worker/network.ts` 核对网络策略；满足自动恢复条件时重建缺失链，随后接任务。部分规则损坏、仍有 guest 或宿主后端不兼容时，按部署文档排空并使用官方 `network.mjs init` / `check` 处理，保留 home 卷。

新版看护会给 PostgreSQL 冷启动留出 `PA_HEALTH_START_SECONDS`（默认 300 秒）。首次从旧版本升级时，看护仍使用切换前镜像的逻辑；新 Worker 的恢复能力和这一次旧看护的等待规则需要分别核对。

已有 `.env` 不重新运行配置生成器；迁移、镜像替换与回退均通过正式更新器。部署异常保留日志和状态，先恢复已知健康版本再修复候选。
