<div align="center">

<img src="public/icons/icon-192.png" alt="OwnDesk" width="88" height="88">

# OwnDesk

### A personal assistant with a computer of its own — and it can improve itself.

Tell it what you need in chat. It does the work on its own desktop, hands back the files, remembers what matters to you, and when you ask for a new feature, it builds one, tests it, and goes live with a one‑click way back.

[![MIT License](https://img.shields.io/badge/License-MIT-AF5128?style=flat-square)](LICENSE)
[![Stage: Alpha](https://img.shields.io/badge/Stage-Alpha-D49A50?style=flat-square)](#status)
[![Self-hosted](https://img.shields.io/badge/Runs_on-your_server-536B59?style=flat-square)](#get-started)

**English** · [简体中文](README.zh-CN.md)

[Watch the demo](docs/media/owndesk-demo.mp4) · [Get started](#get-started) · [Self-improvement](#it-improves-itself) · [What it can do](#what-it-can-do) · [Docs](#documentation)

</div>

<p align="center">
  <a href="docs/media/owndesk-demo.mp4"><img src="docs/media/owndesk-demo.webp" alt="OwnDesk demo: a chat request, a finished task with a file, the Activity page, memory, routines, long-term goals, a self-improvement ready to go live, and a version history with an automatic rollback" width="100%"></a>
</p>
<p align="center"><sub>22 seconds, sped up. <a href="docs/media/owndesk-demo.mp4">Open the full-quality video</a>.</sub></p>

## Why OwnDesk

- **It actually does the work.** OwnDesk has its own computer with a browser, files, and office apps. It opens pages, fills in forms, and gives you a file you can download — not just an answer.
- **You stay in control.** Watch its screen at any time, take over for a login, and hand control back. Set a monthly budget if you want one, and it stops there.
- **It gets to know you.** It remembers your preferences and habits, and you can see, edit, or delete everything it remembers.
- **It improves itself.** Ask for a feature in chat. It changes its own code in a copy, tests it, and goes live when you agree. If something breaks, it switches back to the previous version on its own.
- **It is yours.** It runs on your own machine with the model provider you choose. The interface is available in English and Simplified Chinese; switch at the bottom of the sidebar.

## Try these first

Open the chat and just say what you need:

| Say this                                                                           | What happens                                                            |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| “What's worth reading in AI this week? Put it in a one-page brief.”                | It reads a few sites on its own computer and hands you `brief.md`.      |
| “Sort the files in my Downloads folder into documents, images, and archives.”      | It tidies the folder and tells you what moved where.                    |
| “Open this dashboard. When you hit the login, let me take over.”                   | It stops at the login, you sign in on its screen, and it carries on.    |
| On **Scheduled tasks**: “Every morning at 8, sum up my new emails.”                | It runs on schedule and the result shows up in chat.                    |
| “Fill in three months of expenses, one month at a time, until all three are done.” | A long-term goal runs in rounds and reports progress after each one.    |
| “Add a date filter to the diary page.”                                             | A self-improvement starts. You get a tested version to try and go live. |

## It improves itself

Most assistants stay the way they shipped. OwnDesk can change itself when you ask, and it keeps that safe.

<table>
  <tr>
    <td width="25%" valign="top"><strong>1. Say what you want</strong><br>Describe the change in chat and confirm the card. You can let it go live on its own once every check passes, or decide yourself.</td>
    <td width="25%" valign="top"><strong>2. It builds it</strong><br>It changes its own code in a separate copy and tries the new feature itself, fixing what doesn't work.</td>
    <td width="25%" valign="top"><strong>3. It proves it</strong><br>The new version is started with sample data and checked: existing features, the new feature, and the list you agreed on.</td>
    <td width="25%" valign="top"><strong>4. Live, with a way back</strong><br>Go live in one click. If the new version stops responding, OwnDesk switches back by itself — your tasks and files stay.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Review a tested change</strong><br>
      Every check is listed. Try the new version, go live, ask for another round, or drop it.<br><br>
      <a href="docs/images/improvement-report-en.webp"><img src="docs/images/improvement-report-en.webp" alt="Self-improvement page: the four steps and a diary date filter that passed every check, with buttons to try it or go live" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong>Switch back any time</strong><br>
      Earlier versions are kept. The history shows each switch, including automatic rollbacks.<br><br>
      <a href="docs/images/versions.webp"><img src="docs/images/versions.webp" alt="Versions page: the current version, a kept version with a switch button, and an automatic rollback in the history" width="100%"></a>
    </td>
  </tr>
</table>

Self-improvement is off until you turn it on under **Self-improvement**. Your real chats and accounts are never used for testing. Read the [self-improvement guide](docs/design/self-evolution-manual.md) for the full walkthrough.

## What it can do

Every feature has a place in the sidebar.

| Feature                         | Where to find it                       | What you get                                                                            |
| ------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------- |
| **Chat**                        | **Chat**                               | Talk, send images and files, dictate. When something needs doing, it offers to do it.   |
| **Tasks on its own computer**   | **Tasks**                              | A real desktop you can watch and take over. Files from each task are ready to download. |
| **Activity**                    | **Activity**                           | What it read, its diary, and what it saved in its free time; peek at its screen.        |
| **Memory**                      | **Memory**                             | What it remembers about you. Edit or delete anything.                                   |
| **Scheduled tasks**             | **Scheduled tasks**                    | Jobs that run on a schedule or when something changes.                                  |
| **Long-term goals**             | **Long-term goals**                    | Work that takes days, done in rounds, with limits you set.                              |
| **Library**                     | **Library**                            | Search chats, tasks, and documents; follow up on email threads.                         |
| **Playbooks and workflows**     | **Playbooks** · **Computer workflows** | Save a job that went well and reuse it next time.                                       |
| **Self-improvement & versions** | **Self-improvement** · **Versions**    | Ask for features; go live or switch back in one click.                                  |
| **Chat apps & phone**           | **Settings → Messaging apps**          | Telegram, QQ, and WeChat. Install it on your phone as an app with notifications.        |
| **Language**                    | Sidebar footer · **Settings → Model**  | English or Simplified Chinese; your choice is remembered.                               |

<table>
  <tr>
    <td width="50%" valign="top"><strong>Chat that turns into finished work</strong><br><br><img src="docs/images/companion-en.webp" alt="Chat with a confirmed task card, a finished task, and brief.md ready to download" width="100%"></td>
    <td width="50%" valign="top"><strong>A desktop you can watch and take over</strong><br><br><img src="docs/images/desktop.webp" alt="The assistant's Linux desktop shown in the browser while the owner has control" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>Memory you can see and edit</strong><br><br><img src="docs/images/memory.webp" alt="Memory page with a topic about work habits and three editable details" width="100%"></td>
    <td width="50%" valign="top"><strong>Goals that take days</strong><br><br><img src="docs/images/objectives.webp" alt="Long-term goals page with two running goals and the rounds completed so far" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>What it did in its free time</strong><br><br><img src="docs/images/room.webp" alt="Activity page: a timeline with a diary entry and something it read" width="100%"></td>
    <td width="50%" valign="top"><strong>On your phone too</strong><br><br><p align="center"><img src="docs/images/mobile.webp" alt="OwnDesk chat on a phone-sized screen" width="58%"></p></td>
  </tr>
</table>

<sub>Screenshots and the demo use sample data. [How they were made](docs/README-SHOWCASE.md).</sub>

## Get started

OwnDesk runs on a Linux server or on your own computer (Windows through WSL2). The easiest way is the one-line installer on a Linux server with Docker:

```sh
git clone https://github.com/wudilyy999/owndesk.git
cd owndesk
bash scripts/install.sh https://desk.example.com you@example.com
```

Then:

1. Open your address and sign in.
2. Go to **Settings → Model** and add your model provider. OpenAI, Anthropic, Google, DeepSeek, OpenRouter, Ollama, and any OpenAI-compatible service work.
3. Back in **Chat**, send your first message. Try one from [Try these first](#try-these-first).

A machine with 4 CPU cores and 8 GB of memory is enough. For HTTPS without a public IP, running from source, upgrades, and backups, see the [self-hosting guide](docs/self-host.md).

## Privacy

Your chats, files, memory, and passwords stay on your machine. Saved passwords are encrypted, and the assistant fills them in without seeing them. The model provider you choose only receives what a task needs, such as the text or screenshots for that step.

## Status

OwnDesk is in **alpha** and built for one person on one machine. Chat, desktop tasks, memory, routines, long-term goals, self-improvement, and automatic rollback are all working and tested with real models. Telegram is tested with a real bot; QQ and WeChat have not yet been tested with real accounts. There are no packaged releases yet. See the [roadmap](docs/ROADMAP.md) for what's next.

## Documentation

| Use it                                                         | Run it                                         | Build on it                                                            |
| -------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| [Your first task](docs/QUICKSTART.md)                          | [Self-hosting](docs/self-host.md)              | [How it works](docs/design/详细设计.md)                                |
| [Self-improvement guide](docs/design/self-evolution-manual.md) | [Linux deployment](deploy/README.md)           | [Context and memory](docs/CONTEXT.md)                                  |
| [Operation manuals](docs/MANUALS.md)                           | [Upgrades and rollback](docs/upgrade.md)       | [Self-improvement design](docs/design/goal-and-self-evolution-plan.md) |
| [Telegram, QQ, and WeChat](docs/channels.md)                   | [Backup and recovery](deploy/BACKUP.md)        | [Development setup](docs/DEVELOPMENT-TRANSFER.md)                      |
| [Phone notifications](docs/push.md)                            | [Cloudflare Tunnel](docs/cloudflare-tunnel.md) | [Development status](docs/STATUS.md)                                   |

Most detailed guides are in Chinese.

## Contributing

Ideas, bug reports, and pull requests are welcome. Open an [issue](https://github.com/wudilyy999/owndesk/issues) with what you expected and what happened. For code changes, read [AGENTS.md](AGENTS.md) first.

If OwnDesk is useful to you, a star helps others find it.

## License

[MIT](LICENSE). Third-party sources and licenses are listed in [THIRD_PARTY.md](THIRD_PARTY.md) and [provenance.json](provenance.json).
