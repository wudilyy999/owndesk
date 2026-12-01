# README showcase notes / README 展示说明

Updated / 更新：2026-12-01

## Demo video / 演示视频

- **Files / 文件**: `docs/media/owndesk-demo.mp4` (full quality, about 22 seconds) and `docs/media/owndesk-demo.webp` (animated preview shown at the top of the README).
- **How it was made / 制作方式**: the running OwnDesk web app was opened in Chromium at 1280×800 and walked through chat → task → activity → memory → routines → long-term goals → self-improvement → versions. Frames were captured from the real interface and joined with ffmpeg; the video is sped up and has captions added below the frame. 用真实运行的 OwnDesk 网页逐页截取画面，用 ffmpeg 合成加速视频并在画面下方加字幕。
- **Languages / 语言**: the Chinese README uses screenshots of the Chinese interface; the English README uses `companion-en.webp` and `improvement-report-en.webp`, taken with the interface switched to English. Sample content stays in Chinese. 中文 README 用中文界面截图，英文 README 的两张主图用英文界面截取，示例内容保持中文。
- **Interface screenshots / 界面截图**: retaken on 2026-12-01 after the panel depth update, at the same 1280×800 framing (390×844 for the phone). The demo video was recorded before that update. 2026-12-01 面板质感更新后，按原来的 1280×800（手机 390×844）重新截取；演示视频录制于更新之前。
- **Desktop image / 桌面图**: `docs/images/desktop.webp` is a screenshot from a real desktop session recorded during an earlier test run. 桌面截图来自此前一次真实测试中的桌面画面。

## Self-improvement hero / 自我改进首图

- **Files / 文件**: docs/images/self-improvement-hero.{en,zh-CN}.{light,dark}.webp, rendered from docs/media/self-improvement-hero.html with Chromium at 1200 px wide and 2× scale, then converted to WebP with ffmpeg. 用 Chromium 按 1200 像素宽、2 倍缩放渲染 docs/media/self-improvement-hero.html，再用 ffmpeg 转成 WebP。
- **Content / 内容**: an illustrative timeline for one self-improvement. The steps, checks, three failed health checks, rollback, and repair round match the current product behavior; the times and counts are sample values. 这是一次自我改进的示意时间线。步骤、检查项、连续三次健康检查失败、自动退回和修复轮次与当前产品行为一致；时间和数字为示例值。

## Demo data / 示例数据

The screenshots and video use a dedicated demo account with sample content: an assistant named 小桌, a finished task with `brief.md`, a chat with a confirmed task card, memory notes, a routine, a long-term goal with two finished rounds, a self-improvement that passed every check, and a version history with an automatic rollback. This content was prepared for illustration and was not produced by a model run.

截图和视频使用专门的演示账号和示例内容，用于展示界面，并非模型实际运行的结果。

## References / 参考项目

The README structure follows patterns from these projects (GitHub star counts on 2026-12-01):

| Project / 项目                                                         |   Stars | Pattern used / 借鉴方式                                                     |
| ---------------------------------------------------------------------- | ------: | --------------------------------------------------------------------------- |
| [OpenClaw](https://github.com/openclaw/openclaw#readme)                | 395,488 | One-line promise and a short path to the first message.                     |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent#readme)    | 267,326 | A self-improving promise backed by a capability table.                      |
| [Browser Use](https://github.com/browser-use/browser-use#readme)       | 122,437 | Moving demo right under the title; concrete prompts.                        |
| [OpenHands](https://github.com/OpenHands/OpenHands#readme)             |  94,646 | Product visual first; technical detail moved to docs.                       |
| [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm#readme)    |  68,806 | Feature list framed as what the user gets.                                  |
| [UI-TARS Desktop](https://github.com/bytedance/UI-TARS-desktop#readme) |  39,591 | English/Chinese switch and a use-case gallery.                              |
| [Khoj](https://github.com/khoj-ai/khoj#readme)                         |  38,305 | Features with screenshots; privacy as a user outcome.                       |
| [Agent Zero](https://github.com/agent0ai/agent-zero#readme)            |  20,030 | Desktop abilities written as everyday uses.                                 |
| [Apache Maka](https://github.com/apache/maka#readme)                   |   6,026 | One differentiator, an event timeline image, and proof that can be checked. |

No screenshots, artwork, or claims from these projects were reused.
