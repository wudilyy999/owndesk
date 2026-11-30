# README showcase notes / README 展示说明

Updated / 更新：2026-11-30

## Demo video / 演示视频

- **Files / 文件**: `docs/media/owndesk-demo.mp4` (full quality, about 22 seconds) and `docs/media/owndesk-demo.webp` (animated preview shown at the top of the README).
- **How it was made / 制作方式**: the running OwnDesk web app was opened in Chromium at 1280×800 and walked through chat → task → activity → memory → routines → long-term goals → self-improvement → versions. Frames were captured from the real interface and joined with ffmpeg; the video is sped up and has captions added below the frame. 用真实运行的 OwnDesk 网页逐页截取画面，用 ffmpeg 合成加速视频并在画面下方加字幕。
- **Languages / 语言**: the Chinese README uses screenshots of the Chinese interface; the English README uses `companion-en.webp` and `improvement-report-en.webp`, taken with the interface switched to English. Sample content stays in Chinese. 中文 README 用中文界面截图，英文 README 的两张主图用英文界面截取，示例内容保持中文。
- **Desktop image / 桌面图**: `docs/images/desktop.webp` is a screenshot from a real desktop session recorded during an earlier test run. 桌面截图来自此前一次真实测试中的桌面画面。

## Demo data / 示例数据

The screenshots and video use a dedicated demo account with sample content: an assistant named 小桌, a finished task with `brief.md`, a chat with a confirmed task card, memory notes, a routine, a long-term goal with two finished rounds, a self-improvement that passed every check, and a version history with an automatic rollback. This content was prepared for illustration and was not produced by a model run.

截图和视频使用专门的演示账号和示例内容，用于展示界面，并非模型实际运行的结果。

## References / 参考项目

The README structure follows patterns from these projects (GitHub star counts on 2026-11-30):

| Project / 项目                                                         |   Stars | Pattern used / 借鉴方式                                 |
| ---------------------------------------------------------------------- | ------: | ------------------------------------------------------- |
| [OpenClaw](https://github.com/openclaw/openclaw#readme)                | 395,431 | One-line promise and a short path to the first message. |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent#readme)    | 266,968 | Install first, then getting started and docs.           |
| [Browser Use](https://github.com/browser-use/browser-use#readme)       | 122,342 | Moving demo right under the title; concrete prompts.    |
| [OpenHands](https://github.com/OpenHands/OpenHands#readme)             |  94,554 | Product visual first; technical detail moved to docs.   |
| [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm#readme)    |  68,757 | Feature list framed as what the user gets.              |
| [UI-TARS Desktop](https://github.com/bytedance/UI-TARS-desktop#readme) |  39,597 | English/Chinese switch and a use-case gallery.          |
| [Khoj](https://github.com/khoj-ai/khoj#readme)                         |  38,284 | Features with screenshots; privacy as a user outcome.   |
| [Agent Zero](https://github.com/agent0ai/agent-zero#readme)            |  20,028 | Desktop abilities written as everyday uses.             |

No screenshots, artwork, or claims from these projects were reused.
