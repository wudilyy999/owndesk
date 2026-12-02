<div align="center">

<img src="public/icons/icon-192.png" alt="OwnDesk" width="88" height="88">

# OwnDesk

### The personal assistant that improves itself.

Most assistants only get better when their developers ship a release. Ask OwnDesk for a change and it rewrites its own code in an isolated copy, tries the result itself, and goes live only after every check passes. If the new version breaks, it switches back by itself, and your tasks and files are still there. It also has a computer of its own, so it can get your everyday work done too.

[![MIT License](https://img.shields.io/badge/License-MIT-AF5128?style=flat-square)](LICENSE)
[![Stage: Alpha](https://img.shields.io/badge/Stage-Alpha-D49A50?style=flat-square)](#status)
[![Self-hosted](https://img.shields.io/badge/Runs_on-your_server-536B59?style=flat-square)](#get-started)
[![Self-improving](https://img.shields.io/badge/Self--improving-rolls_back_on_failure-3D7A50?style=flat-square)](#how-it-changes-itself)

**English** · [简体中文](README.zh-CN.md)

[How it changes itself](#how-it-changes-itself) · [Why not a fork](#why-not-fork-it-and-use-a-coding-agent) · [Tested failures](#tested-on-purpose) · [Get started](#get-started) · [What it can do](#what-it-can-do) · [Docs](#documentation)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/self-improvement-hero.en.dark.webp">
  <img alt="Sample timeline of one self-improvement: you ask for a date filter on the diary page and confirm; in an isolated copy it edits its own code, tries the change, and passes independent checks; the updater saves a snapshot and goes live; after three failed health checks it rolls back with tasks and files intact; then it fixes the problem in the copy" src="docs/images/self-improvement-hero.en.light.webp" width="100%">
</picture>
<p align="center"><sub>A sample timeline. Every step maps to a feature that works today. <a href="docs/media/owndesk-demo.mp4">Watch the 22-second demo</a>.</sub></p>

## What OwnDesk is

OwnDesk is a personal assistant that runs on your own machine. What sets it apart: you can ask it to improve itself, and if a change goes wrong, it can undo it.

- **One sentence and it changes itself.** Ask for a feature or a different behavior in chat. It writes down what will change and how success will be checked. Once you confirm, it edits its own code in a copy and tries the result before anything else.
- **Checks decide.** "Done" from the assistant counts for nothing. A separate checker runs the existing features, startup, real actions, and your own acceptance list. If one fails, there is no "Go live" button. The rules come from the version that is running now, so a candidate cannot rewrite them.
- **Every release has a way back.** A database snapshot is saved before going live, and the previous version is kept. After 3 failed health checks in a row, OwnDesk switches back on its own. Tasks, uploads, and generated files are kept, including anything created after the switch.
- **It fixes its own mistakes.** After an automatic rollback, it takes the failure back into the copy, reproduces it, fixes it, runs every check again, and asks you before going live.
- **Official updates keep your changes.** When a new official version comes out, your local improvements are replayed on top of it and checked again. It resolves conflicts in the copy, and a conflict seen once is resolved the same way next time.
- **It has a computer of its own.** A browser, folders, and office apps. It researches, fills in forms, and tidies files, then hands you something you can download. You can watch its screen or take over for a login, and you can see and edit everything it remembers.

## Why not fork it and use a coding agent?

You can. After the code is written, though, testing, deploying, rolling back, and merging official updates are still your job. OwnDesk builds those steps into the product:

|                      | Your fork + a coding agent               | OwnDesk                                                              |
| -------------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| **Asking**           | Write an issue or a prompt               | Say it in chat and confirm a card                                    |
| **Where it changes** | Your laptop or repository                | An isolated copy with no internet and none of your secrets           |
| **What counts**      | You read the diff and run the tests      | A separate checker: existing features, real actions, your list       |
| **Trying it**        | Deploy another test environment yourself | Try it in the web app, with sample data only                         |
| **Going live**       | Build images, migrate, restart           | Click "Go live", or let it go live once every check passes           |
| **When it breaks**   | Debug and roll back by hand              | 3 failed health checks roll it back, then it fixes the copy          |
| **Your data**        | Check for yourself that nothing was lost | Tasks, files, and history are kept                                   |
| **Official updates** | Rebase and resolve conflicts by hand     | Replayed onto the new version and checked; each conflict solved once |

## How it changes itself

<table>
  <tr>
    <td width="25%" valign="top"><strong>1. Say what you want</strong><br>Describe the change in chat and confirm the acceptance list on the card. Let it go live on its own once every check passes, or decide yourself.</td>
    <td width="25%" valign="top"><strong>2. It builds it</strong><br>It changes its own code in a separate copy, opens a preview to try the new feature, and fixes what doesn't work.</td>
    <td width="25%" valign="top"><strong>3. It proves it</strong><br>The new version starts with sample data and is checked: existing features, the new feature, and the list you agreed on.</td>
    <td width="25%" valign="top"><strong>4. Live, with a way back</strong><br>Go live in one click. If the new version stops responding, OwnDesk switches back by itself, and your tasks and files stay.</td>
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

Things you can ask it to change about itself:

- “Add a date filter to the diary page.”
- “Show this week's progress on the long-term goals page.”
- “Put screenshots from my tasks into that day's diary.”
- “Hold notifications after 11 p.m. and send them together at 8 a.m.”

Requests that need no code, such as “be less formal” or “remind me about my weekly report every Monday”, are handled by changing a setting, saving a memory, or creating a scheduled task. Its code stays untouched.

### Why it does not break itself

- **Isolation.** The copy has no internet and none of your passwords, keys, real chats, or memories. It only has the persona, settings, and synthetic test data. Model calls go through a restricted gateway, and their cost is recorded against the improvement and counts toward your monthly budget if you set one.
- **Protected areas.** Tests and checks, spending limits, sign-in, the password vault, and network protection cannot be changed. New third-party packages are rejected. Database changes are limited to new tables and nullable columns. Privileged containers and host mounts are refused.
- **Six checks in order.** Scope of changes → existing features → starts successfully → test run → actual actions → your requirements. If one fails, the rest do not run.
- **Constant watch.** After a switch, the web app and worker are checked every 10 seconds by default; 3 passes in a row count as healthy. A watcher keeps checking afterward, so a version that fails later is rolled back too. The last 3 versions stay on the Versions page for one-click switching.

Self-improvement is off until you turn it on under **Self-improvement**. Read the [self-improvement guide](docs/design/self-evolution-manual.md) for the full walkthrough and the [design](docs/design/goal-and-self-evolution-plan.md) for the details.

## Tested on purpose

Each scenario below has a test you can run again. Most need Linux, Docker, and PostgreSQL, and use real images and real databases.

| Scenario                                                  | Result                                                                | Command                              |
| --------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------ |
| The new version's web app fails right after going live    | Rolls back to the previous version with data intact                   | `npm run test:versions`              |
| The new version works for a while, then freezes           | The watcher notices and rolls back                                    | `npm run test:versions`              |
| The updater is killed halfway through a switch            | New switches are refused; resume returns to a stable state            | `npm run test:versions`              |
| It claims “all passed” when checks failed                 | Only the checker's result counts; the candidate is rejected           | `npm run test:evolution`             |
| A candidate edits tests or spending limits, or adds a key | Stopped at the first check                                            | `npm run test:evolution`             |
| The copy tries to reach the internet or Docker            | Both fail                                                             | `npm run test:evolution`             |
| A new version adds a table and a column                   | Old code still reads and writes; a failed migration is undone in full | `npm run test:evolution:migrations`  |
| A candidate asks for a privileged container or mounts `/` | Refused before anything is created                                    | `npm run test:evolution:workstation` |
| An official update conflicts with a local change          | Resolved the first time, reused automatically the second              | `npm run test:evolution:rebase`      |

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

## What it can do

Every feature has a place in the sidebar.

<p align="center"><a href="docs/media/owndesk-demo.mp4"><img src="docs/media/owndesk-demo.webp" alt="OwnDesk demo: a chat request, a finished task with a file, the Activity page, memory, routines, long-term goals, a self-improvement ready to go live, and a version history with an automatic rollback" width="100%"></a></p>
<p align="center"><sub>22 seconds, sped up. <a href="docs/media/owndesk-demo.mp4">Open the full-quality video</a>.</sub></p>

| Feature                         | Where to find it                            | What you get                                                                                                                                                            |
| ------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chat**                        | **Chat**                                    | Talk, send images and files, dictate. When something needs doing, it offers to do it.                                                                                   |
| **Tasks on its own computer**   | **Tasks**                                   | A real desktop you can watch and take over. Files from each task are ready to download.                                                                                 |
| **Activity**                    | **Activity**                                | What it read, its diary, and what it saved in its free time; peek at its screen.                                                                                        |
| **Memory**                      | **Memory**                                  | What it remembers about you. Edit or delete anything.                                                                                                                   |
| **Scheduled tasks**             | **Scheduled tasks**                         | Jobs that run on a schedule or when something changes.                                                                                                                  |
| **Long-term goals**             | **Long-term goals**                         | Work that takes days, done in rounds, with limits you set.                                                                                                              |
| **Library**                     | **Library**                                 | Search chats, tasks, and documents; follow up on email threads.                                                                                                         |
| **Playbooks and workflows**     | **Playbooks** · **Computer workflows**      | Save a job that went well and reuse it next time.                                                                                                                       |
| **Self-improvement & versions** | **Self-improvement** · **Versions**         | Ask for features; go live or switch back in one click.                                                                                                                  |
| **Chat apps & phone**           | **Settings → Messaging apps**               | Telegram, QQ, and WeChat. Install it on your phone as an app with notifications.                                                                                        |
| **Community plugins**           | **Settings → Agent Zero community plugins** | Run original Python plugins and panels, with shared models, memory and subagents; keep plugin data through upgrades. [Compatibility](docs/AGENT-ZERO-COMPATIBILITY.md). |
| **Language**                    | Sidebar footer · **Settings → Model**       | English or Simplified Chinese; your choice is remembered.                                                                                                               |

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
