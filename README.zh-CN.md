<div align="center">

<img src="public/icons/icon-192.png" alt="OwnDesk" width="88" height="88">

# OwnDesk

### 会自己改进自己的私人助手。

大多数助手要等开发者发布新版本才会变好。OwnDesk 可以照你的一句话修改自己的代码：先在隔离的副本里改好，自己试用，所有检查都通过后才上线。上线后出问题，它会自己退回上一个版本，你的任务和文件都还在。它还有一台自己的电脑，平时的事也能替你办完。

[![MIT License](https://img.shields.io/badge/License-MIT-AF5128?style=flat-square)](LICENSE)
[![Stage: Alpha](https://img.shields.io/badge/阶段-Alpha-D49A50?style=flat-square)](#项目进展)
[![Self-hosted](https://img.shields.io/badge/运行在-你自己的服务器-536B59?style=flat-square)](#开始使用)
[![Self-improving](https://img.shields.io/badge/自我改进-出问题自动退回-3D7A50?style=flat-square)](#它怎么改自己)

[English](README.md) · **简体中文**

[它怎么改自己](#它怎么改自己) · [和自己 fork 的区别](#和自己-fork-有什么不同) · [测试记录](#这些都实际测过) · [开始使用](#开始使用) · [能做什么](#能做什么) · [文档](#文档)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/self-improvement-hero.zh-CN.dark.webp">
  <img alt="一次自我改进的示例时间线：你在对话里提出给日记页加日期筛选并确认；它在隔离副本里改代码、自己试用、通过独立检查；更新器保存快照后上线；新版本连续三次健康检查失败后自动退回，任务和文件都在；它再回到副本里修复" src="docs/images/self-improvement-hero.zh-CN.light.webp" width="100%">
</picture>
<p align="center"><sub>示例时间线，每一步都对应产品里已经可用的功能。<a href="docs/media/owndesk-demo.mp4">看 22 秒演示视频</a>。</sub></p>

## 什么是 OwnDesk

OwnDesk 是运行在你自己机器上的私人助手。它最大的不同是：你可以让它改进自己，改坏了也能退回去。

- **说一句话，它就改自己。** 想加功能或者改用法，直接在对话里说。它先写清楚要改什么、怎样算做好，你确认后，它在副本里改自己的代码，改完先亲手试一遍。
- **只认检查结果。** 它说“做好了”不算数。原有功能、能否启动、实际操作和你列的验收项，都由独立的检查程序逐项跑过；有一项没过，就不会出现上线按钮。检查规则来自当前正在运行的版本，它改不了。
- **每次上线都能退回。** 上线前先保存数据库快照，旧版本也留着。新版本连续 3 次没通过健康检查，它会自己换回旧版本。任务记录、上传和生成的文件都会保留，包括上线以后新增的。
- **改坏了它自己修。** 自动退回以后，它带着故障信息回到副本里，复现问题、修好、重新检查，再交给你决定要不要上线。
- **官方更新不会冲掉你的改动。** 官方出新版时，你的本地改进会叠到新版上重新检查。遇到冲突，它在副本里解决，同样的冲突第二次直接沿用上次的解法。
- **它还有自己的电脑。** 浏览器、文件夹和办公软件都在里面。查资料、填表、整理文件，最后交给你能直接下载的结果。你随时能看它的屏幕、接管登录；它记住的事，你也都能查看和修改。

## 和自己 fork 有什么不同

你也可以 fork 一份，让编程助手改。只是改完以后，测试、部署、回滚和合并官方更新都要你自己来。OwnDesk 把这些事做进了产品里：

|                | 自己 fork + 编程助手           | OwnDesk                                          |
| -------------- | ------------------------------ | ------------------------------------------------ |
| **提需求**     | 写 issue 或提示词              | 在对话里说一句，确认卡片                         |
| **在哪改**     | 你的电脑或代码仓库             | 不能上网、拿不到你密钥的隔离副本                 |
| **怎么算改好** | 你自己读代码、跑测试           | 独立检查逐项跑完：原有功能、实际操作、你的验收项 |
| **上线前试用** | 自己再部署一套测试环境         | 在网页里直接试用，里面只有示例数据               |
| **上线**       | 自己构建镜像、迁移数据库、重启 | 点「上线」，也可以设成检查通过后自动上线         |
| **出了问题**   | 自己排查、手动回滚             | 连续 3 次健康检查失败就自动退回，然后回副本里修  |
| **你的数据**   | 回滚时要自己确认不丢           | 任务、文件和记录都保留                           |
| **官方更新**   | 手动 rebase、解冲突            | 自动叠到新版上重新检查，同样的冲突只需要解决一次 |

## 它怎么改自己

<table>
  <tr>
    <td width="25%" valign="top"><strong>1. 说出想法</strong><br>在对话里说想改什么，确认卡片上的验收清单。可以选择全部检查通过后自动上线，也可以自己决定。</td>
    <td width="25%" valign="top"><strong>2. 自己动手</strong><br>它在单独的副本里改自己的代码，打开预览亲手试用新功能，哪里不对就接着改。</td>
    <td width="25%" valign="top"><strong>3. 检查通过</strong><br>新版本用示例数据启动并逐项检查：原有功能、新功能，以及你们约定的验收要求。</td>
    <td width="25%" valign="top"><strong>4. 上线可退</strong><br>一键上线。新版本没有响应时，它会自己换回旧版本，任务和文件都在。</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>查看测试通过的改动</strong><br>
      每项检查都列出来。可以先试用、直接上线、让它再改一轮，或者放弃。<br><br>
      <a href="docs/images/improvement-report.webp"><img src="docs/images/improvement-report.webp" alt="自我改进页：四个步骤，以及一个全部检查通过的日记日期筛选，带试用和上线按钮" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong>随时切回旧版本</strong><br>
      旧版本会保留下来，切换记录里能看到每次上线和自动退回。<br><br>
      <a href="docs/images/versions.webp"><img src="docs/images/versions.webp" alt="版本页：当前版本、带切换按钮的保留版本，以及一次自动退回记录" width="100%"></a>
    </td>
  </tr>
</table>

可以这样让它改自己：

- “日记页加一个按日期筛选。”
- “长期目标页显示这周推进了多少。”
- “任务里的截图自动放进当天的日记。”
- “晚上 11 点以后的通知先攒着，早上 8 点一起发给我。”

不需要改代码的要求，比如“说话别那么正式”或“每周一提醒我交周报”，它会直接改设置、记进记忆或建定时任务，不会动代码。

### 它为什么不会把自己改坏

- **隔离。** 副本不能上网，也没有你的密码、密钥、真实聊天和记忆，只有人设、设置和合成的测试数据。它调用模型要走一条受限通道，花费记在这次改进上；你设了月预算的话，同样生效。
- **有些地方碰不了。** 测试和检查流程、预算、登录、密码库和网络防护都不能改；新增第三方依赖会被拦下；数据库只能新增表和可空列；不能开特权容器，也不能挂载主机目录。
- **六道检查。** 改动范围 → 原有功能 → 能正常启动 → 试运行 → 实际操作 → 你的要求，按顺序跑，前一道没过，后面就不跑。
- **一直有人看着。** 切换后默认每 10 秒检查一次网页和后台，连续 3 次正常才算上线成功。之后还有一个看护程序一直盯着，过了一阵才出的问题也会触发自动退回。最近 3 个版本保留在版本页，随时一键切换。

自我改进默认关闭，在 **自我改进** 页打开后才会开始。完整说明见[自我改进使用手册](docs/design/self-evolution-manual.md)，设计细节见[自我改进设计](docs/design/goal-and-self-evolution-plan.md)。

## 这些都实际测过

下面每个场景都有可以重新运行的测试。大多数需要 Linux、Docker 和 PostgreSQL，用的是真实构建出来的镜像和真实数据库。

| 场景                                         | 结果                                     | 测试命令                             |
| -------------------------------------------- | ---------------------------------------- | ------------------------------------ |
| 新版本上线后网页直接报错                     | 自动退回上一版，数据完好                 | `npm run test:versions`              |
| 新版本先正常运行，过一阵卡死                 | 看护程序发现后自动退回                   | `npm run test:versions`              |
| 切换到一半，更新程序被强行结束               | 拒绝新的切换，恢复后回到稳定版本         | `npm run test:versions`              |
| 它声称“全部通过”，实际没通过                 | 只认检查结果，候选被退回                 | `npm run test:evolution`             |
| 候选改了测试、花费保护，或写进像密钥的字符串 | 第一道检查就拦下                         | `npm run test:evolution`             |
| 在副本里联网、找 Docker                      | 都失败                                   | `npm run test:evolution`             |
| 新版本给数据库加了表和列                     | 旧代码照常读写；中途失败的迁移整批撤销   | `npm run test:evolution:migrations`  |
| 候选请求特权容器或挂载 `/`                   | 创建前就被拒绝                           | `npm run test:evolution:workstation` |
| 官方新版和本地改动冲突                       | 第一次自动解决，第二次直接复用上次的解法 | `npm run test:evolution:rebase`      |

## 先试试这些

打开对话，直接说你要什么：

| 这样说                                                     | 会发生什么                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| “这周 AI 圈有什么值得看的？整理成一页简报。”               | 它在自己的电脑上看几个网站，交给你一份 `brief.md`。              |
| “把下载文件夹里的文件按文档、图片、压缩包分好。”           | 它整理好文件夹，告诉你每个文件放到了哪里。                       |
| “打开这个后台，到登录那步让我来。”                         | 它在登录页停下，你在它的屏幕上登录，然后它接着做。               |
| 在 **定时任务** 里写：“每天早上 8 点总结我的新邮件。”      | 每天按时执行，结果发到对话里。                                   |
| “把三个月的报销单整理好，每次做一个月，三个月都做完为止。” | 变成一个长期目标，一轮一轮推进，每轮汇报进度。                   |
| “给日记页加一个按日期筛选。”                               | 开始一次自我改进，你会收到一个测试通过、可以试用和上线的新版本。 |

## 能做什么

每个功能在左侧栏里都有入口。

<p align="center"><a href="docs/media/owndesk-demo.mp4"><img src="docs/media/owndesk-demo.webp" alt="OwnDesk 演示：对话交代任务、完成的任务和文件、动态、记忆、定时任务、长期目标、可以上线的自我改进，以及包含自动退回的版本记录" width="100%"></a></p>
<p align="center"><sub>22 秒加速演示。<a href="docs/media/owndesk-demo.mp4">打开高清视频</a>。</sub></p>

| 功能                   | 在哪里                         | 你能得到什么                                                                                                         |
| ---------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **对话**               | **对话**                       | 聊天、发图片和文件、语音输入。需要动手的事，它会主动提出去做。                                                       |
| **在它的电脑上办事**   | **任务**                       | 一台能看、能接管的真实桌面，每个任务的文件都能直接下载。                                                             |
| **动态**               | **动态**                       | 空闲时它读了什么、写的日记和收藏，也能看它现在的屏幕。                                                               |
| **记忆**               | **记忆**                       | 它记住的关于你的事，随时修改或删除。                                                                                 |
| **定时任务**           | **定时任务**                   | 按时间或在某件事发生时自动执行。                                                                                     |
| **长期目标**           | **长期目标**                   | 需要好几天的事，一轮一轮做，上限由你定。                                                                             |
| **资料库**             | **资料库**                     | 搜索聊天、任务和文档，跟进邮件往来。                                                                                 |
| **操作手册和电脑流程** | **操作手册** · **电脑流程**    | 把做得好的一次任务保存下来，下次直接复用。                                                                           |
| **自我改进和版本**     | **自我改进** · **版本**        | 提出新功能，一键上线或切回。                                                                                         |
| **聊天软件和手机**     | **设置 → 聊天软件**            | 支持 Telegram、QQ 和微信，也能装到手机上收通知。                                                                     |
| **社区插件**           | **设置 → Agent Zero 社区插件** | 运行原版 Python 工具和面板，共享模型、记忆与子代理，升级保留插件数据。[兼容范围](docs/AGENT-ZERO-COMPATIBILITY.md)。 |
| **界面语言**           | 侧栏底部 · **设置 → 模型**     | 简体中文或英文，选择会被记住。                                                                                       |

<table>
  <tr>
    <td width="50%" valign="top"><strong>说一句话，事情就办完</strong><br><br><img src="docs/images/companion.webp" alt="对话页：已确认的任务卡片、已完成的任务和可下载的 brief.md" width="100%"></td>
    <td width="50%" valign="top"><strong>能看、能接管的电脑</strong><br><br><img src="docs/images/desktop.webp" alt="在浏览器里显示的助手 Linux 桌面，主人正在接管" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>看得见、改得了的记忆</strong><br><br><img src="docs/images/memory.webp" alt="记忆页：一个关于工作习惯的主题和三条可编辑的细节" width="100%"></td>
    <td width="50%" valign="top"><strong>需要好几天的目标</strong><br><br><img src="docs/images/objectives.webp" alt="长期目标页：两个进行中的目标和已完成的轮次" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>它空闲时做了什么</strong><br><br><img src="docs/images/room.webp" alt="动态页：时间线上的日记和读过的文章" width="100%"></td>
    <td width="50%" valign="top"><strong>手机上也能用</strong><br><br><p align="center"><img src="docs/images/mobile.webp" alt="手机屏幕上的 OwnDesk 对话页" width="58%"></p></td>
  </tr>
</table>

<sub>截图和演示视频使用示例数据，[制作说明](docs/README-SHOWCASE.md)。</sub>

## 开始使用

OwnDesk 可以运行在 Linux 服务器或你自己的电脑上（Windows 通过 WSL2）。最简单的方式是在装有 Docker 的 Linux 服务器上用一行命令安装：

```sh
git clone https://github.com/wudilyy999/owndesk.git
cd owndesk
bash scripts/install.sh https://desk.example.com you@example.com
```

然后：

1. 打开你的网址并登录。
2. 进入 **设置 → 模型**，填入模型服务。支持 OpenAI、Anthropic、Google、DeepSeek、OpenRouter、Ollama 以及任何 OpenAI 兼容服务。
3. 回到 **对话**，发出第一句话，可以从[先试试这些](#先试试这些)里挑一句。

4 核 8 GB 的机器就够用。没有公网 IP 时怎么开 HTTPS、从源码运行、升级和备份，见[自托管指南](docs/self-host.md)。

## 隐私

聊天、文件、记忆和密码都留在你自己的机器上。保存的密码会加密，它填写时看不到明文。你选择的模型服务只会收到当前这一步需要的内容，比如文字或截图。

## 项目进展

OwnDesk 处于 **Alpha** 阶段，面向一个人、一台机器使用。对话、电脑任务、记忆、定时任务、长期目标、自我改进和自动退回都已可用，并用真实模型测试过。Telegram 已用真实机器人测试；QQ 和微信还没用真实账号测试。目前还没有打包发布版本。后续计划见[路线图](docs/ROADMAP.md)。

## 文档

| 使用                                                     | 部署                                           | 开发                                                        |
| -------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| [第一个任务](docs/QUICKSTART.md)                         | [自托管](docs/self-host.md)                    | [整体设计](docs/design/详细设计.md)                         |
| [自我改进使用手册](docs/design/self-evolution-manual.md) | [Linux 部署](deploy/README.md)                 | [上下文与记忆](docs/CONTEXT.md)                             |
| [操作手册](docs/MANUALS.md)                              | [升级与回退](docs/upgrade.md)                  | [自我改进设计](docs/design/goal-and-self-evolution-plan.md) |
| [Telegram、QQ 和微信](docs/channels.md)                  | [备份与恢复](deploy/BACKUP.md)                 | [开发环境](docs/DEVELOPMENT-TRANSFER.md)                    |
| [手机通知](docs/push.md)                                 | [Cloudflare Tunnel](docs/cloudflare-tunnel.md) | [开发进度](docs/STATUS.md)                                  |

## 一起完善 OwnDesk

欢迎提想法、报问题和提交代码。提 [issue](https://github.com/wudilyy999/owndesk/issues) 时写清楚你期望的结果和实际发生了什么。改代码前请先读 [AGENTS.md](AGENTS.md)。

如果 OwnDesk 对你有用，点个 star 能帮更多人发现它。

## 许可

[MIT](LICENSE)。第三方来源和许可见 [THIRD_PARTY.md](THIRD_PARTY.md) 和 [provenance.json](provenance.json)。
