# 人格、陪伴与日常活动

更新：2026-12-04。[当前状态](STATUS.md) · [上下文与记忆](CONTEXT.md) · [原阶段记录](archive/companion-stages.md)

## 使用入口

首页 **对话**使用助手的人设、长期记忆与当前聊天；**动态**页（`/room`）显示状态、日记、收藏和活动记录。设置页可以调整称呼、语气、人设、时区与作息。

对话里需要电脑执行的工作会生成任务提案卡，确认后进入持久 Worker。任务选择 Full Access 后，授权范围内操作直接执行；当前网页的任务创建仍保留提案确认入口。

## 现有能力

| 内容       | 行为                                                         | 主要实现                                                                 |
| ---------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| 人设与作息 | 语气、称呼、人设、时区、睡眠/离开状态进入回复说明            | `lib/companion/persona.ts`、`lib/companion/rules.ts`                     |
| 聊天连续性 | 长历史超窗才滚动摘要，近期消息继续追加                       | `lib/companion/chat.ts`、`lib/companion/context.ts`                      |
| 长期记忆   | 模型决定增改删，主题整理、候选确认、主人编辑与撤销           | `lib/companion/memory-update.ts`、`lib/companion/consolidate.ts`         |
| 图片       | 上传、调整尺寸、私有存储、识图；敏感内容沿现有候选规则处理   | `lib/companion/images.ts`                                                |
| 日常活动   | 无主人任务时，可在自己的电脑浏览、记日记、收藏资料并准备分享 | `lib/companion/life.ts`、`worker/life.ts`                                |
| 动态与观看 | 活动时间线、日记、收藏、截图和限时只读观看                   | `components/companion-room.tsx`、`lib/companion/peek.ts`                 |
| 链接共看   | 聊天链接进入现有共看队列，活动窗口内浏览并回到原聊天         | `lib/companion/coview.ts`                                                |
| 输入体验   | 打字节奏、重说/编辑、图片与浏览器听写；PWA                   | [输入节奏](companion-stage-b1.md) · [图片与记忆](companion-stage-b2a.md) |
| 渠道       | Web、Telegram、QQ、微信共用人设与记忆                        | [渠道说明](channels.md)                                                  |

## 空闲活动与花费

空闲活动指没有主人任务在执行时，助手进行的浏览、日记和资料整理。主人任务可以抢占活动。活动使用单独浏览器配置，普通任务继续使用原工作站配置。

每日活动费用和单次活动步数默认为空；设置了才限制。月预算也只有配置后才生效。模型未定价时费用保持未知，设置了费用上限时按既有准入规则处理。

分享队列仍遵循当前暂停、作息、间隔和发送配置；通道能力与真实账号验证范围见渠道文档。

## 检查与后续

人格与输入行为的定向检查见 `tests/companion.ts`、`tests/companion-b1.ts`、`tests/companion-b2a.ts`；记忆与长聊见 `tests/companion-memory.ts`、`tests/companion-context.ts`。

偏好变化验证、日常任务质量与 Full Access 网页入口的后续工作见[路线图](ROADMAP.md)。
