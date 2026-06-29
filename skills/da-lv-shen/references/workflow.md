# 大绿婶工作流

## 对话入口

用于这些目标：

- 找小红书爆款图文或视频笔记。
- 基于关键词确定选题。
- 搜集对标笔记。
- 分析为什么爆。
- 整理到大绿婶资料库和网页工作台。
- 重试上一次任务里的失败项。

如果用户问“你能做什么”“怎么用”“第一次怎么开始”，先读 `first-use.md`，用简短口吻给出能力、前置条件和示例口令，不立即启动抓取。

## 需求确认

抓取前确认：

1. 关键词：1 到 10 个；没有关键词必须追问。
2. 笔记收集数量：按数量收集，或只收真正值得看的。
3. 爆款口径：综合互动、点赞优先、收藏优先、评论优先、自定义口径。
4. 是否沿用当前配置：默认读取 `<libraryRoot>/analysis-config.json`。
5. 本轮临时覆盖：只影响当前任务，并写入任务配置快照。
6. 如果要完整分析视频笔记，确认网页端已经配置豆包录音文件识别 2.0；未配置时仍可抓视频素材、详情和评论，但不能获得视频里讲了什么。
7. 如果用户还没有配置语音转写，说明需要 `x-api-key` 的原因：大绿婶会把本地视频提取成音频并提交给豆包做录音文件识别，豆包需要这个 key 授权请求；key 只放在本地 `data/secrets.local.json`，不要写进 `notes.json`、配置快照、安装包或聊天输出。

## 环境阶段

环境检测失败不创建任务记录。检测包括 Agent Reach、OpenCLI、Chrome、OpenCLI 扩展、小红书登录态。

## 执行阶段

1. 搜索候选。
2. 自动筛选最终入选的图文和视频笔记；不要让普通用户中途手选。
3. 视频与图文一样读取详情、评论并下载素材。
4. 读取详情。
5. 抓取评论和二级回复。
6. 下载素材。
7. 对视频笔记运行 `scripts/video_transcription.py`：从本地视频文件提取音频，再请求网页端配置的语音转写 API，回写转写文本。
8. 用当前 agent LLM 生成 AI 分析：先生成图片/内容/评论分析，再生成爆点分析；视频内容分析要参考转写文本。
9. 更新 `notes.json`。
10. 生成 Obsidian Markdown。
11. 更新 `tasks.json`。
12. 刷新或提示刷新网页端。

## 视频转写

大绿婶会抓到视频类型的笔记内容，包括详情、互动、评论、封面和本地视频素材。要拿到视频里口播/讲解的文字，用户必须先配置豆包录音文件识别 2.0；该配置写入 `<libraryRoot>/secrets.local.json` 的 `asr` 对象，不写入安装包或公开配置。

推荐配置：

```json
{
  "schemaVersion": "da-lv-shen.secrets.v1",
  "asr": {
    "provider": "volcengine_auc_v2",
    "apiKey": "这里填 x-api-key",
    "resourceId": "volc.seedasr.auc",
    "submitEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit",
    "queryEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query",
    "language": "zh-CN"
  }
}
```

自然语言对话里，如果用户问“还缺什么”，直接说：要分析视频里讲了什么，需要豆包录音识别 2.0 的 `x-api-key`。拿到后请把它填进本地 `data/secrets.local.json` 的 `asr.apiKey`；如果希望 Codex 代写文件，可以在本地对话里提供 key，但大绿婶不会回显或打包这个 key。

兼容旧配置：如果本地 `asr` 里还没有 `provider`，但已有 `apiKey` 且旧 `endpoint` 指向 `openspeech.bytedance.com`，转写脚本会按豆包录音识别 2.0 处理并使用默认 submit/query 地址；仍建议把 `provider`、`resourceId`、`submitEndpoint`、`queryEndpoint` 补全成上面的格式。

转写命令：

```bash
python3 skills/da-lv-shen/scripts/video_transcription.py \
  --library-root "<libraryRoot>"
```

如果语音转写 API 未配置或调用失败，视频笔记仍保留详情、评论和素材；内容分析必须说明“因视频转写未完成，无法分析视频口播内容”，不要编造视频里讲了什么。豆包录音识别 2.0 的 query 状态码可能在响应体，也可能在 `X-Api-Status-Code` 响应头；轮询逻辑必须同时兼容两种位置。

爆点分析必须在其他 AI 分析之后生成，因为它需要参考图片/封面分析、内容分析、评论分析的结论。某个维度缺失时，在爆点分析里说明局限性。

网页端「笔记分析」按钮只处理被点击的单条图文笔记。它只能调用真实配置的分析命令写回 `imageAnalysis`、`contentAnalysis`、`commentAnalysis` 和最后生成的 `viralAnalysis`；未配置 `DA_LV_SHEN_NOTE_ANALYSIS_COMMAND` 时，只提示未接入真实 AI 分析器，不得写入模板或占位内容。

网页端「转写并分析」按钮只处理被点击的单条视频笔记。已有逐字稿时跳过转写；没有逐字稿时先转写。分析阶段只能调用真实配置的 `DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND` 写回 `contentAnalysis` 与最后生成的 `viralAnalysis`；未配置时，只提示未接入真实 AI 分析器，不得写入模板或占位内容。分析命令必须支持 `--library-root` 和 `--note-id`。不要在网页后端硬编码任何 LLM API key。

## 安全停止

网页端有「紧急停止」。用户点击后，当前任务必须尽快停止，不再继续刷新小红书页面。对用户只说大白话：已经停下、如果小红书提示频繁访问就先别继续抓。

遇到小红书 `too many requests`、验证码、访问过于频繁或风控提示时，任务状态写成 `rate_limited`，并停止 OpenCLI daemon。

## 重试

用户说“重试刚才失败的任务”时，读取最近任务，只重试失败节点：详情、评论、素材、转写、分析、文档。不重新搜索关键词，除非用户明确要求。
