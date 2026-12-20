<div align="center">

<img src="public/icons/icon-192.png" alt="OwnDesk" width="88" height="88">

# OwnDesk

### A personal assistant with its own evolution line.

Cloud assistants improve when their provider ships the next release. OwnDesk evolves around one owner. Ask for a feature in chat, and it rewrites its own code in an isolated lab, tests the result, goes live, and watches the new version. If the version fails, OwnDesk rolls back by itself, keeps your tasks and files, then repairs the problem in the lab.

[![MIT License](https://img.shields.io/badge/License-MIT-AF5128?style=flat-square)](LICENSE)
[![Stage: Alpha](https://img.shields.io/badge/Stage-Alpha-D49A50?style=flat-square)](#status)
[![Self-hosted](https://img.shields.io/badge/Runs_on-your_cloud_or_server-536B59?style=flat-square)](#get-started)
[![Self-evolving](https://img.shields.io/badge/Self--evolving-tested_and_reversible-3D7A50?style=flat-square)](#the-evolution-loop)

**English** · [简体中文](README.zh-CN.md)

[Evolution loop](#the-evolution-loop) · [Research inside](#research-inside-owndesk) · [Cloud assistant difference](#a-different-promise-from-cloud-assistants) · [Tested failures](#tested-on-purpose) · [Get started](#get-started) · [Features](#what-it-can-do)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/self-improvement-hero.en.dark.webp">
  <img alt="Sample timeline of one self-improvement: you ask for a date filter on the diary page and confirm; in an isolated copy it edits its own code, tries the change, and passes independent checks; the updater saves a snapshot and goes live; after three failed health checks it rolls back with tasks and files intact; then it fixes the problem in the copy" src="docs/images/self-improvement-hero.en.light.webp" width="100%">
</picture>
<p align="center"><sub>A sample timeline. Every step maps to a feature that works today. <a href="docs/media/owndesk-demo.mp4">Watch the 22-second demo</a>.</sub></p>

## Your assistant becomes your version

OwnDesk turns personal requests into tested software changes. Each accepted change becomes the parent of the next one, so your assistant grows its own version history around your habits, pages, routines, and work.

- **A sentence starts an evolution round.** Ask for a feature or a new behavior. OwnDesk writes the change plan and acceptance checks, then waits for your confirmation.
- **It edits its own source.** The lab changes OwnDesk's code, adds focused tests, opens a preview with synthetic data, and fixes what it sees. Subassistants can inspect code or edit in separate Git indexes.
- **A fixed evaluator decides.** Tests, safety rules, startup checks, and browser review come from the version running now. Candidate code cannot rewrite the judge or protected limits.
- **The live version protects itself.** OwnDesk saves a database snapshot before switching. After 3 failed health checks in a row, it rolls back to the kept version and keeps tasks, uploads, and generated files.
- **Failures become the next round.** A rejected candidate or automatic rollback sends its failure evidence back into the lab. OwnDesk reproduces the issue, repairs it, and runs the checks again.
- **Every attempt joins the lineage.** Passed, rejected, and abandoned candidates stay in the archive. You can continue from an older candidate or merge your local changes onto a new official release.

## The evolution loop

```mermaid
flowchart LR
    A["Owner asks in chat"] --> B{"Code change needed?"}
    B -- "No" --> S["Setting, memory,<br/>routine, or playbook"]
    B -- "Yes" --> C["Isolated lab<br/>edits OwnDesk"]
    C --> D["Self-test<br/>focused tests + preview"]
    D --> E["Fixed evaluator<br/>policy, tests, build,<br/>stack, browser review"]
    E -- "Fails" --> C
    E -- "Passes" --> F["Try it or go live"]
    F --> G["Health watch"]
    G -- "Healthy" --> H["New parent version"]
    G -- "3 failures" --> I["Automatic rollback<br/>tasks and files kept"]
    I --> J["Repair round<br/>in the lab"]
    J --> E
    H --> K["Lineage archive"]
    K --> A
```

<table>
  <tr>
    <td width="25%" valign="top"><strong>1. Ask</strong><br>Describe the change and confirm the acceptance list. Let it go live after all checks pass, or keep the final decision for yourself.</td>
    <td width="25%" valign="top"><strong>2. Build and self-test</strong><br>It changes its own code in a separate copy, runs the lightest useful check, and uses preview when the result is visible in the web app.</td>
    <td width="25%" valign="top"><strong>3. Prove</strong><br>The current version checks scope, existing tests, build, startup, real actions, and your list before showing "Go live".</td>
    <td width="25%" valign="top"><strong>4. Go live with a way back</strong><br>The updater keeps the previous version, watches health, and switches back on repeated failure.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Review a tested change</strong><br>
      See each check, try the new version, go live, ask for another round, or drop it.<br><br>
      <a href="docs/images/improvement-report-en.webp"><img src="docs/images/improvement-report-en.webp" alt="Self-improvement page: the four steps and a diary date filter that passed every check, with buttons to try it or go live" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong>Switch versions any time</strong><br>
      Kept versions and the switch history stay visible, including automatic rollbacks.<br><br>
      <a href="docs/images/versions.webp"><img src="docs/images/versions.webp" alt="Versions page: the current version, a kept version with a switch button, and an automatic rollback in the history" width="100%"></a>
    </td>
  </tr>
</table>

Things you can ask it to change about itself:

- “Add a date filter to the diary page.”
- “Show this week's progress on the long-term goals page.”
- “Put screenshots from my tasks into that day's diary.”
- “Hold notifications after 11 p.m. and send them together at 8 a.m.”

Requests that need no code, such as “be less formal” or “remind me about my weekly report every Monday”, become a setting, a memory, a scheduled task, or a playbook. The code stays the same.

## Each version earns its place

In a Full Access web chat, a clear execution request starts the existing task directly and returns its task ID. Repeated requests reuse that task; the chat keeps asking when required information is missing.

Enable personal task evaluation to give the baseline and candidate the same synthetic inputs and model: produce a comparison table from email quotes, turn meeting notes into calendar and follow-up files, and deliver a working webpage with a date filter. Development tasks guide the change; held-out tasks check that it still works. The trusted evaluator reads artifact bytes, tool receipts, and the rendered page. Reports retain quality, human interventions, cost from the host gateway ledger, and elapsed time measured by the host.

- **Choose by your priorities.** Compare output quality, cost, or speed. A candidate that fails required outputs cannot win; unpriced cost stays unknown.
- **Correct a file and see whether the fix sticks.** Missing freight in a quote? Correct one cell, check the inferred formula and save it for next time. OwnDesk keeps the original, tests the rule on two synthetic examples and tracks future deliveries of the same file by that assistant.
- **Find the next improvement in daily use.** Repeated task failures and owner corrections become signals with source references. Select one to reproduce it with synthetic inputs in the existing lab.
- **Improve a method as well as the software.** Ask to revise a saved operation manual. Independent text review and baseline/candidate tasks precede application. Restore a historical revision while already accepted tasks keep their frozen manual.
- **Try several directions when needed.** One candidate remains the default. Choose a count to start independent candidates from the same baseline, build and evaluate them serially, and select only after all candidates finish.
- **Check changing preferences.** Corrections reach subsequent replies, recall, and routine task input; related old summaries are invalidated while recent turns remain verbatim.

[PR #55](https://github.com/wudilyy999/owndesk/pull/55) delivers these E1–E6 capabilities. See [STATUS](docs/STATUS.md#个人任务与自进化增量) for release and validation scope and the [implementation guide](docs/design/personal-evolution-implementation.md). Budgets and step limits remain owner choices; synthetic evaluation is optional.

![Personal task comparison](docs/images/personal-comparison.webp)

A synthetic manual comparison in the Chinese UI: output checks, human intervention, metered cost, and host elapsed time.

## Research inside OwnDesk

Recent work on recursive self-improvement and self-evolving agents keeps returning to the same building blocks: keep an archive of variants, learn from failure traces, make bounded edits, validate with an evaluator, and turn experience into reusable procedures. OwnDesk brings those ideas into a personal assistant that runs every day for one owner.

| Research signal                                                                                                                                                                                                            | Method we use                                    | In OwnDesk now                                                                                                                    | Next step                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Darwin Gödel Machine](https://arxiv.org/abs/2505.22954) (2025), [Hyperagents](https://arxiv.org/abs/2603.19461) (2026)                                                                                                    | Self-modified variants, evaluation, and archives | Parent versions, requests, evaluations and archives; independent candidates are selected after every requested candidate finishes | More search strategies and real daily task distributions               |
| [SICA](https://arxiv.org/abs/2504.15228) (2025), [Live-SWE-agent](https://arxiv.org/abs/2511.13646) (2025)                                                                                                                 | An agent improves its own code                   | Isolated web/backend edits plus source-linked signals from recurring failures and owner corrections                               | Broader failure classification and cross-task issue linkage            |
| [Self-Harness](https://arxiv.org/abs/2606.09498) (2026)                                                                                                                                                                    | Weakness mining, small edits, regression checks  | Evaluation failures, rollback logs and daily issues feed observable follow-up changes                                             | Issue-specific synthetic reproductions                                 |
| [RRSI](https://arxiv.org/abs/2609.24972) (2026), [SkillOpt](https://arxiv.org/abs/2605.23904) (2026)                                                                                                                       | Bounded edits and held-out validation            | Frozen checks, protected paths, synthetic development/holdout tasks and independent file/browser checks                           | Real account business cases and broader holdouts                       |
| [AlphaEvolve](https://arxiv.org/abs/2506.13131) (2025), [GEPA](https://arxiv.org/abs/2507.19457) (2025)                                                                                                                    | Evaluator feedback and reflective evolution      | Comparable correctness, quality, interventions, cost and time, selected by owner priority                                         | Repeated measurements and longer-term quality records                  |
| [ACE](https://arxiv.org/abs/2510.04618) (2025), [Reflexion](https://arxiv.org/abs/2303.11366) (2023), [Voyager](https://arxiv.org/abs/2305.16291) (2023), [Agent Workflow Memory](https://arxiv.org/abs/2409.07429) (2024) | Experience becomes playbooks and skills          | Settings, memory and routines; reviewed and evaluated manual revisions with historical rollback                                   | Broader manual-specific tasks, applications and parameter combinations |
| [PAHF](https://arxiv.org/abs/2602.16173) (2026)                                                                                                                                                                            | Learning from personal feedback                  | Corrections invalidate stale topic/chat summaries; targeted checks cover replies, recall and routine inputs                       | More preference changes and long-term drift checks                     |

OwnDesk keeps the evaluator and safety rules outside candidate control, so each new version earns its place through the version already running.

## A different promise from cloud assistants

|                                     | Typical cloud personal assistant      | OwnDesk                                                                             |
| ----------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------- |
| **Who chooses the next feature**    | The provider roadmap                  | You, in chat                                                                        |
| **What changes**                    | A shared hosted service               | Your own instance and its version line                                              |
| **What you can inspect**            | Provider-managed release information  | Acceptance list, evaluator results, preview, changed files, and cost                |
| **When an update hurts your flow**  | Wait for the provider                 | Switch back from the Versions page; repeated health failures trigger rollback       |
| **Where memory and files are kept** | The provider's service                | Your server or cloud machine; the model provider receives only what a step requires |
| **How it gets better over time**    | Better models and shared new features | Shared upgrades plus changes made for one owner                                     |

### Why it does not break itself

- **Isolation.** The lab has no internet and none of your passwords, keys, real chats, or memories. It gets the persona, settings, and synthetic test data. Model calls use a restricted gateway, and costs count toward your monthly budget when you set one.
- **Protected areas.** Tests and checks, spending limits, sign-in, the password vault, network protection, and evaluator code cannot be changed by candidates. New third-party packages are rejected. Database changes are limited to new tables and nullable columns. Privileged containers and host mounts are refused.
- **Six core checks, with optional personal task comparison.** Scope of changes → existing features → successful startup → test run → actual actions → your requirements. A failed check stops the later ones.
- **Constant watch.** After a switch, the web app and worker are checked every 10 seconds by default; 3 passes in a row count as healthy. A watcher keeps checking afterward, so a later failure can also trigger rollback.

Self-improvement is off until you turn it on under **Self-improvement**. Read the [self-improvement guide](docs/design/self-evolution-manual.md) for the walkthrough and the [design](docs/design/goal-and-self-evolution-plan.md) for the details.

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

Open the chat and say what you need:

| Say this                                                                           | What happens                                                            |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| “Add a date filter to the diary page.”                                             | A self-improvement starts. You get a tested version to try and go live. |
| “What's worth reading in AI this week? Put it in a one-page brief.”                | It reads a few sites on its own computer and hands you `brief.md`.      |
| “Sort the files in my Downloads folder into documents, images, and archives.”      | It tidies the folder and tells you what moved where.                    |
| “Open this dashboard. When you hit the login, let me take over.”                   | It stops at the login, you sign in on its screen, and it carries on.    |
| On **Scheduled tasks**: “Every morning at 8, sum up my new emails.”                | It runs on schedule and the result shows up in chat.                    |
| “Fill in three months of expenses, one month at a time, until all three are done.” | A long-term goal runs in rounds and reports progress after each one.    |

## What it can do

Self-evolution is the headline. The daily assistant underneath is complete enough to give it real work to improve.

<p align="center"><a href="docs/media/owndesk-demo.mp4"><img src="docs/media/owndesk-demo.webp" alt="OwnDesk demo: a chat request, a finished task with a file, the Activity page, memory, routines, long-term goals, a self-improvement ready to go live, and a version history with an automatic rollback" width="100%"></a></p>
<p align="center"><sub>22 seconds, sped up. <a href="docs/media/owndesk-demo.mp4">Open the full-quality video</a>.</sub></p>

| Feature                         | Where to find it                                              | What you get                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Self-improvement & versions** | **Self-improvement** · **Versions**                           | Ask for features, review evidence, try candidates, go live, roll back, and continue from lineage.                                                                       |
| **Chat**                        | **Chat**                                                      | Talk, send images and files, dictate. When something needs doing, it offers to do it.                                                                                   |
| **Tasks on its own computer**   | **Tasks**                                                     | A real desktop you can watch and take over. Files from each task are ready to download.                                                                                 |
| **Device files**                | **Device files**                                              | Receive shares, pick files from a local folder, review them before assignment and save results to the device.                                                           |
| **Health records**              | **Health records**                                            | Preview Apple Health exports or daily CSVs locally, save encrypted measurements and share only selected dates and fields.                                               |
| **Payments and records**        | **Wallet**                                                    | Manage site-specific payment methods, compare receipts with charges and track reviewed totals by currency.                                                              |
| **Meeting prep and follow-up**  | **Library → Meeting prep and follow-up**                      | Trace agenda items to their sources, assign a follow-up and export an ICS file or add it to Google Calendar.                                                            |
| **Voice and mobile**            | **Chat** · **Activity center**                                | Speak in turns, interrupt playback and pick up the same task on a phone to add requests or reply.                                                                       |
| **Point to the work**           | **Clip and assign** · [Browser extension](browser-extension/) | Select a region, number the changes, and assign it. Compare each box with a new screenshot and keep earlier revisions.                                                  |
| **Project teams**               | **Assistant teams**                                           | Pick an assistant to discuss or do the work. Share a project note, ask another member to check the answer and see the lead’s summary alongside both reports.            |
| **What needs me?**              | **Activity center**                                           | See decisions, ongoing work and results. Subscribe to a daily brief. When tracking a quote, an acknowledgement stays on the timeline until a reply states the price.    |
| **Activity**                    | **Activity**                                                  | What it read, its diary, and what it saved in its free time; peek at its screen.                                                                                        |
| **Correct deliverables**        | **Personal rules**                                            | Revise a CSV or document, download the result, track recurrences and revoke a rule.                                                                                     |
| **Memory**                      | **Memory**                                                    | What it remembers about you. Edit or delete anything.                                                                                                                   |
| **Scheduled tasks**             | **Scheduled tasks**                                           | Jobs that run on a schedule or when something changes.                                                                                                                  |
| **Long-term goals**             | **Long-term goals**                                           | Work that takes days, done in rounds, with limits you set.                                                                                                              |
| **Live project pages**          | **Pages**                                                     | Pin library entries, compare quotes with their sources, keep notes while data updates, and launch a saved routine.                                                      |
| **Library**                     | **Library**                                                   | Search chats, tasks and documents. Preview Gmail attachments, follow up on quotes, or trigger a routine with mail forwarded to a dedicated Gmail account.               |
| **Playbooks and workflows**     | **Playbooks** · **Computer workflows**                        | Save a job that went well and reuse it next time.                                                                                                                       |
| **Chat apps & phone**           | **Settings → Messaging apps**                                 | Telegram, QQ, WeChat and an existing Twilio SMS number. Install it on your phone with notifications.                                                                    |
| **Community plugins**           | **Settings → Agent Zero community plugins**                   | Run original Python plugins and panels, with shared models, memory and subagents; keep plugin data through upgrades. [Compatibility](docs/AGENT-ZERO-COMPATIBILITY.md). |
| **Language**                    | Sidebar footer · **Settings → Model**                         | English or Simplified Chinese; your choice is remembered.                                                                                                               |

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

OwnDesk runs on a Linux server, a cloud machine, or your own computer (Windows through WSL2). The easiest way is the one-line installer on a Linux server with Docker:

```sh
git clone https://github.com/wudilyy999/owndesk.git
cd owndesk
bash scripts/install.sh https://desk.example.com you@example.com
```

Then:

1. Open your address and sign in.
2. Go to **Settings → Model** and add your model provider. OpenAI, Anthropic, Google, DeepSeek, OpenRouter, Ollama, and any OpenAI-compatible service work.
3. Turn on **Self-improvement** when you want OwnDesk to change its own code.
4. Back in **Chat**, send your first message. Try one from [Try these first](#try-these-first).

The default target is 4 CPU cores and 8 GB of memory; source builds need additional headroom, with resource measurements still on the roadmap. For HTTPS without a public IP, running from source, upgrades, and backups, see the [self-hosting guide](docs/self-host.md).

## Privacy

Your chats, files, memory, and passwords stay on your machine. Saved passwords are encrypted, and the assistant fills them in without seeing them. The model provider you choose receives what a task step needs, such as the text or screenshots for that step.

## Status

OwnDesk is in **alpha** and built for one person on one machine. Chat, desktop tasks, memory, routines, long-term goals, self-improvement, lineage, and automatic rollback are implemented. The evolution loop has real-model test records, and Telegram has been tested with a real bot. Gmail, QQ, and WeChat still need testing with real accounts; packaged releases are pending. See [current status](docs/STATUS.md) for the tested scope and the [roadmap](docs/ROADMAP.md) for the next steps.

## Documentation

[Documentation index](docs/README.md) · [Current status and tested scope](docs/STATUS.md) · [Roadmap](docs/ROADMAP.md)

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
