---
name: da-lv-shen
description: Use when the user wants 大绿婶 to collect, analyze, organize, or review Xiaohongshu viral image or video notes; find 爆款笔记 from 1-10 keywords; decide content topics; run Agent Reach/OpenCLI Xiaohongshu workflows safely; generate AI analysis for collected notes; write local notes/tasks/config/Obsidian documents; or prepare data for the Da Lv Shen web workbench. Also use when the user asks to retry failed Da Lv Shen collection steps, configure analysis rules, or sync the Da Lv Shen skill into Codex/Hermes.
---

# 大绿婶

大绿婶 is an Agent Reach-backed Xiaohongshu viral-note workflow. Keep normal runs short, automatic, and user-facing: collect notes, analyze them, and write them into the local web workbench without asking the user to hand-pick intermediate candidates. Use it as the top-level coordinator; do not scrape Xiaohongshu directly or describe it as a self-built crawler.

## Required Sub-Skill

Use `agent-reach` for Xiaohongshu data collection. The stable local route is Agent Reach doctor plus `opencli xiaohongshu ... -f json`.

## Start Checklist

1. Read `references/workflow.md` before shaping the conversation or starting a task.
2. Read `references/first-use.md` when the user asks what 大绿婶 can do, how to start, or whether setup is ready.
3. Read `references/agent-reach-xhs.md` before running any Agent Reach/OpenCLI Xiaohongshu command.
4. Read `references/field-contract.md` before writing or validating library data.
5. Read `references/analysis-rules.md` before generating AI analysis.
6. Only read `references/web-demo.md` when the user explicitly asks to rebuild, compare, or restore the old Demo UI. Do not read it for normal collection, data repair, analysis, or user-facing status.
7. Read `references/persona.md` only when writing final user-facing copy, and keep it light.
8. Read `references/install-sync.md` when the user asks to install, sync, or verify Codex/Hermes skill availability.

## Hard Boundaries

- Do not run parallel Xiaohongshu commands.
- Do not use YAML for automated OpenCLI parsing; use JSON.
- Do not run `agent-reach check-update` in the collection path.
- Do not create a task record until environment checks pass.
- Do not treat search summaries as enough for final analysis; selected notes must be read with `opencli xiaohongshu note` when possible.
- Pace OpenCLI Xiaohongshu reads with short randomized waits: 3-9 seconds before each `opencli xiaohongshu ...` action, 8-15 seconds after finishing one note, 10-18 seconds after finishing one keyword, and 8-15 seconds before the single allowed retry for non-rate-limit failures.
- Do not edit AI analysis manually in the web workbench; only `favorite` and `remark` are human-editable.
- Respect the 网页端「紧急停止」 signal. If it appears, stop the task and stop OpenCLI daemon.
- If Xiaohongshu returns `too many requests`, captcha, or rate-limit wording, stop immediately; do not retry.
- The local web workbench must use `http://localhost:3333` only. Do not auto-switch to 3334/3335/etc.; if port 3333 is occupied, ask the user to stop the old Da Lv Shen server first.
- Never print, quote, package, or write ASR API keys outside `<libraryRoot>/secrets.local.json`.
- 不要向用户展示内部排障过程、Demo 代码、字段名堆砌或工具链思考。用大白话说明“正在抓 / 已停下 / 账号被限流 / 需要登录”。

## Primary Command Pattern

```bash
python3 skills/da-lv-shen/scripts/xhs_collect.py \
  --keyword "关键词1" \
  --keyword "关键词2" \
  --library-root "<libraryRoot>" \
  --mode quality_first
```

After collection, transcribe video notes when a web-configured ASR API is available:

```bash
python3 skills/da-lv-shen/scripts/video_transcription.py \
  --library-root "<libraryRoot>"
```

For complete video spoken-content analysis, the user must configure Doubao recording ASR 2.0 in `<libraryRoot>/secrets.local.json`: `asr.provider=volcengine_auc_v2`, `asr.apiKey`, `asr.resourceId=volc.seedasr.auc`, `asr.submitEndpoint`, `asr.queryEndpoint`, and optional `asr.language`. Explain that the API key is needed because the ASR provider must authorize local audio transcription requests; keep the key local and never echo it back.

Use the current agent's LLM or a real configured analysis command to fill AI analysis fields according to `references/analysis-rules.md`. Do not write template, heuristic, or placeholder analysis into `notes.json`. Generate image/cover, content, and comment analysis first; generate `viralAnalysis` last so it can reference the earlier AI conclusions. For video notes, use `transcriptText` in content analysis when `transcriptStatus` is `success`; if transcription is unavailable, say the video spoken content could not be analyzed and do not invent it. Then run:

```bash
python3 skills/da-lv-shen/scripts/validate_da_lv_shen_output.py \
  --notes "<libraryRoot>/notes.json" \
  --tasks "<libraryRoot>/tasks.json"
```
