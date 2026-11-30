<div align="center">

<img src="public/icons/icon-192.png" alt="OwnDesk" width="88" height="88">

# OwnDesk

### 有自己电脑的私人助手，还会自己改进自己。

在对话里说出你要什么，它就在自己的电脑上把事办完，把文件交给你，记住对你重要的事。你想要一个新功能，它会自己写、自己测，上线后随时可以一键退回。

[![MIT License](https://img.shields.io/badge/License-MIT-AF5128?style=flat-square)](LICENSE)
[![Stage: Alpha](https://img.shields.io/badge/阶段-Alpha-D49A50?style=flat-square)](#项目进展)
[![Self-hosted](https://img.shields.io/badge/运行在-你自己的服务器-536B59?style=flat-square)](#开始使用)

[English](README.md) · **简体中文**

[看演示](docs/media/owndesk-demo.mp4) · [开始使用](#开始使用) · [自我改进](#它会自己改进自己) · [能做什么](#能做什么) · [文档](#文档)

</div>

<p align="center">
  <a href="docs/media/owndesk-demo.mp4"><img src="docs/media/owndesk-demo.webp" alt="OwnDesk 演示：对话交代任务、完成的任务和文件、动态、记忆、定时任务、长期目标、可以上线的自我改进，以及包含自动退回的版本记录" width="100%"></a>
</p>
<p align="center"><sub>22 秒加速演示。<a href="docs/media/owndesk-demo.mp4">打开高清视频</a>。</sub></p>

## 为什么用 OwnDesk

- **真的把事办完。** 它有自己的电脑，里面有浏览器、文件夹和办公软件。它会打开网页、填表、整理文件，最后交给你一个能下载的文件。
- **你随时能接手。** 随时看它的屏幕，遇到登录可以接管，弄好再交还给它。需要的话可以设一个月度预算，到了就停。
- **越用越懂你。** 它会记住你的习惯和偏好，记了什么你都能看到、修改或删除。
- **会自己改进自己。** 在对话里说想加什么功能，它会在副本里改自己的代码并测试，你同意后上线。新版本出问题，它会自己退回上一个版本。
- **完全属于你。** 运行在你自己的机器上，模型服务由你选择。界面支持简体中文和英文，在侧栏底部随时切换。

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

## 它会自己改进自己

大多数助手发布时是什么样就一直是什么样。OwnDesk 可以按你的要求改变自己，而且改得安全。

<table>
  <tr>
    <td width="25%" valign="top"><strong>1. 说出想法</strong><br>在对话里说想改什么，确认卡片。可以选择全部检查通过后自动上线，也可以由你来决定。</td>
    <td width="25%" valign="top"><strong>2. 自己动手</strong><br>它在单独的副本里改自己的代码，并亲手试用新功能，哪里不对就接着改。</td>
    <td width="25%" valign="top"><strong>3. 检查通过</strong><br>新版本用示例数据启动并逐项检查：原有功能、新功能，以及你们约定的验收要求。</td>
    <td width="25%" valign="top"><strong>4. 上线可退</strong><br>一键上线。新版本没有响应时，它会自己换回旧版本，任务和文件都还在。</td>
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

自我改进默认关闭，在 **自我改进** 页打开后才会开始。测试时只用示例数据，不会用到你的真实聊天和账号。完整说明见[自我改进使用手册](docs/design/self-evolution-manual.md)。

## 能做什么

每个功能在左侧栏里都有入口。

| 功能                   | 在哪里                      | 你能得到什么                                                   |
| ---------------------- | --------------------------- | -------------------------------------------------------------- |
| **对话**               | **对话**                    | 聊天、发图片和文件、语音输入。需要动手的事，它会主动提出去做。 |
| **在它的电脑上办事**   | **任务**                    | 一台能看、能接管的真实桌面，每个任务的文件都能直接下载。       |
| **动态**               | **动态**                    | 空闲时它读了什么、写的日记和收藏，也能看它现在的屏幕。         |
| **记忆**               | **记忆**                    | 它记住的关于你的事，随时修改或删除。                           |
| **定时任务**           | **定时任务**                | 按时间或在某件事发生时自动执行。                               |
| **长期目标**           | **长期目标**                | 需要好几天的事，一轮一轮做，上限由你定。                       |
| **资料库**             | **资料库**                  | 搜索聊天、任务和文档，跟进邮件往来。                           |
| **操作手册和电脑流程** | **操作手册** · **电脑流程** | 把做得好的一次任务保存下来，下次直接复用。                     |
| **自我改进和版本**     | **自我改进** · **版本**     | 提出新功能，一键上线或切回。                                   |
| **聊天软件和手机**     | **设置 → 聊天软件**         | 支持 Telegram、QQ 和微信，也能装到手机上收通知。               |
| **界面语言**           | 侧栏底部 · **设置 → 模型**  | 简体中文或英文，选择会被记住。                                 |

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
