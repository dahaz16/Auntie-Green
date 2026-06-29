# 大绿婶字段契约

## `app-config.json`

项目根目录的应用配置只保存 `schemaVersion`、`libraryRoot`、`serverPort` 和 `obsidian.enabled`。`serverPort` 必须固定为 `3333`；网页工作台只允许使用 `http://localhost:3333`，端口被占用时停止并提示用户关闭旧服务，不自动切换到 3334/3335 等后续端口。密钥不得写入该文件。

## 资料库结构

```text
<libraryRoot>/
  notes.json
  tasks.json
  analysis-config.json
  secrets.local.json
  raw/<taskId>/
  files/xhs/<noteId>/
  documents/xhs/<noteId>/
```

## `secrets.local.json`

本地密钥文件只放在资料库根目录，不进入任务配置快照、Obsidian 文档、安装包或公开示例。视频逐字稿默认使用豆包录音文件识别 2.0：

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

`apiKey` 是调用豆包录音识别的授权凭据。大绿婶只读取它来发送 ASR 请求，不得把真实值写入 `notes.json`、`tasks.json`、`analysis-config.json`、`app-config.json`、日志、安装包或最终回复。

## `notes.json`

根值是数组。每篇笔记至少包含：

```json
{
  "id": "xhs-note-id",
  "noteId": "xhs-note-id",
  "platform": "小红书",
  "type": "image",
  "favorite": false,
  "title": "笔记标题",
  "url": "https://www.xiaohongshu.com/explore/...",
  "publishDate": "2026-06-18",
  "accountName": "账号名称",
  "authorId": "author-id",
  "authorUrl": "",
  "likes": 0,
  "collects": 0,
  "comments": 0,
  "content": "",
  "tags": [],
  "captureKeyword": ["关键词"],
  "captureTime": "2026-06-18 10:00:00",
  "firstCaptureTime": "2026-06-18 10:00:00",
  "lastCaptureTime": "2026-06-18 10:00:00",
  "dataUpdatedAt": "2026-06-18 10:00:00",
  "viralLevel": "普通候选",
  "viralScore": 0,
  "imageAnalysis": "",
  "contentAnalysis": "",
  "commentAnalysis": "",
  "viralAnalysis": "",
  "remark": "",
  "remoteImages": [],
  "images": [],
  "coverImage": "",
  "filesDir": "",
  "documentsDir": "",
  "assetStatus": "pending",
  "assetError": "",
  "commentStatus": "pending",
  "commentFile": "",
  "commentCapturedAt": "",
  "commentCapturedCount": 0,
  "commentError": "",
  "transcriptStatus": "pending",
  "transcriptText": "",
  "transcriptFile": "",
  "transcriptCapturedAt": "",
  "transcriptError": "",
  "transcriptProgressIndex": 0,
  "transcriptProgressTotal": 0,
  "audioFile": "",
  "documentStatus": "pending",
  "documentError": "",
  "taskIds": []
}
```

仅 `favorite` 与 `remark` 是人工字段。重复抓取时保留这两项及 `firstCaptureTime`，其余系统字段更新为最新值。

## `tasks.json`

根值是数组。任务包含 `taskId`、`keywords`、`collectionMode`、`status`、开始/结束时间、`libraryRoot`、`configSnapshot`、`summary`、`failureSummary` 与 `notes`。任务内每篇笔记的 `steps` 只记录 `detail`、`comment`、`asset`、`transcript`、`analysis`、`document` 六个可重试节点，`retryActions` 仅列失败节点。

## `comments-snapshot.json`

保存一级评论及其二级回复关系，并保留可获得的昵称、正文、点赞数和时间。`notes.json` 只保存 `commentStatus`、`commentFile`、`commentCapturedAt`、`commentCapturedCount`、`commentError`。

评论命令失败时写 `commentStatus: "failed"` 与 `commentError`；命令成功但 0 条评论时仍写 `commentStatus: "success"`、`commentCapturedCount: 0` 和本地 `commentFile`，不要把“0 条”当失败。

网页端 `/api/notes/:id/comments` 会把原始快照归一化为 `sourceCommentCount`、`capturedCount`、`topLevelCount`、`replyCount` 和安全评论数组。安全评论数组不包含用户主页链接、平台内部用户 ID 或 rank。评论 AI 分析输入由 `scripts/comment_analysis_input.py` 即时生成，按评论线程组织。

## `video-transcript.txt`

视频笔记下载到本地素材后，先从素材目录中的 `.mp4/.mov/.m4v/.webm` 提取单声道 16k wav 音频，再请求豆包录音文件识别 2.0。脚本使用 submit + query 两步：submit 把 wav 以 base64 放进 JSON 的 `audio.data`，query 用同一个 `X-Api-Request-Id` 轮询；状态码可能出现在响应体 `code/status_code/statusCode`，也可能出现在响应头 `X-Api-Status-Code`。`20000001` 表示处理中，`20000000` 且 `result.text` 有内容表示成功。转写成功时：

- `transcriptStatus: "success"`。
- `transcriptText` 写入清洗后的转写正文，供内容分析读取。
- `transcriptFile` 指向 `documents/xhs/<noteId>/video-transcript.txt`。
- `audioFile` 指向 `documents/xhs/<noteId>/video-audio.wav`。
- 原始 API 响应保存为 `documents/xhs/<noteId>/video-transcript.raw.json`。

开始转写某条视频前，先写 `transcriptStatus: "running"`、`transcriptProgressIndex` 和 `transcriptProgressTotal`，网页端据此展示“正在将视频转成文字：标题（正在转第 3/4 个）”。没有配置语音转写 API、没有视频文件、ffmpeg 提音频失败或 API 调用失败时，写 `transcriptStatus: "failed"` 与 `transcriptError`。不要把语音转写 API key 写入 `notes.json`、`app-config.json`、任务记录或安装包。

网页端图文笔记列表操作列有「笔记分析」按钮。点击后只处理当前图文笔记，并且只有配置了真实分析命令时才允许重写 `imageAnalysis`、`contentAnalysis`、`commentAnalysis` 和最后生成的 `viralAnalysis`。`DA_LV_SHEN_NOTE_ANALYSIS_COMMAND` 必须支持 `--library-root <path>` 和 `--note-id <noteId>`。未配置时，网页必须提示“还没接入真实 AI 分析器”，不得写入模板、启发式或占位分析。

网页端视频笔记列表操作列有「转写并分析」按钮。点击后只处理当前视频笔记：如果当前笔记已有逐字稿（`transcriptStatus: "success"` 且 `transcriptText` 非空），不得重复转写；如果没有逐字稿，先调用 `scripts/video_transcription.py --note-id <noteId>` 完成单条转写。进入内容分析和爆点分析前必须配置真实分析命令，`DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND` 必须支持 `--library-root <path>` 和 `--note-id <noteId>`。未配置时，网页必须提示“还没接入真实 AI 分析器”，不得写入模板、启发式或占位分析。

## `analysis-config.json`

包含 `viralDefinition`、`collection`、`comments`、`transcription`、`archive` 与四类 `analysisRules`。任务开始时把当前配置写入 `configSnapshot`，本轮临时覆盖不改全局配置。

`comments.totalLimit` 是每篇笔记一级评论和二级回复合并计数的默认抓取上限，默认 50。旧字段 `comments.topLevelLimit` 仅作为兼容读取；同时存在时以 `totalLimit` 为准。

语音转写 API 的密钥、submitEndpoint、queryEndpoint、resourceId、language 等敏感配置由网页端写入 `<libraryRoot>/secrets.local.json` 的 `asr` 对象；`analysis-config.json` 只保存是否启用、provider、音频格式和流程偏好。

旧版通用 ASR 配置如果只留下 `asr.endpoint`，且该地址属于 `openspeech.bytedance.com`，脚本会用本地 `asr.apiKey` 自动归一化为 `volcengine_auc_v2` 并使用默认 submit/query 地址；这是迁移兼容，不改变推荐字段契约。

## Status enums

- task status: `running`, `success`, `partial`, `failed`, `stopped`, `rate_limited`
- step status: `pending`, `running`, `success`, `partial`, `failed`, `skipped`
- asset status: `pending`, `success`, `partial`, `failed`, `skipped`
- comment status: `pending`, `success`, `partial`, `failed`, `skipped`
- transcript status: `pending`, `running`, `success`, `failed`, `skipped`
- document status: `pending`, `success`, `failed`
- note type: `image`, `video`
- viral level: `强爆款`, `高潜力`, `普通候选`

## 归档路径与文件命名

素材保存到 `files/xhs/<noteId>/`，文档保存到 `documents/xhs/<noteId>/`。素材名格式为 `<platform>_<noteId>_<authorId>_<publishDate>_<index>_<role>.<ext>`，只允许字母、数字、短横线和下划线；缺失标识使用稳定 fallback。

下载后必须重新扫描真实素材目录再回写 `filesDir`、`images`、`coverImage`、`assetStatus`、`assetError`。`images` 只放网页可展示图片（`.jpg/.jpeg/.png/.webp/.gif/.avif`）；`coverImage` 必须存在且是图片。目录里有 `.mp4/.mov/.m4v/.webm` 时，笔记类型按 `video` 处理，视频文件留在素材目录，不混入 `images`。
