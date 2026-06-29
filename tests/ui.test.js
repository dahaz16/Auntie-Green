import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  activeTranscriptionToast,
  apiErrorMessage,
  analysisMetaText,
  collapsedCommentDisplayCount,
  commentStatusText,
  filterAndSortNotes,
  firstImage,
  formatCommentDate,
  goodNoteAriaLabel,
  goodNoteLabel,
  isPlaceholderCommentAnalysis,
  noteIdFromSearch,
  noteUrl,
  renderDetailHeader,
  renderDetailMain,
  renderDetailMedia,
  renderCommentsModalContent,
  renderTags,
  researchPageTitle,
  researchRetryInstruction,
  retryInstruction,
  sortDirectionOptions,
  startMediaPlayback,
  stopMediaPlayback,
  taskStatusLabel,
  transcriptText,
  videoMissingMessage,
  videoUnsupportedMessage,
  wrappedMediaIndex
} from "../public/app.js";

import {
  filterAndSortResearchNotes,
  importantResearchAriaLabel,
  importantResearchLabel,
  researchDetailUrl,
  researchNoteIdFromSearch,
  renderResearchDetailMain,
  renderResearchDetailMedia,
  researchTranscriptText
} from "../public/research.js";


const notes = [
  { id: "a", type: "image", favorite: true, title: "标题甲", likes: 10, collects: 40, comments: 9, publishDate: "2026-01-01", captureTime: "2026-06-23 15:05:13", tags: ["#效率"], imageAnalysis: "封面抓眼", captureKeyword: "产品经理 skills", remoteImages: ["cover-a.jpg"] },
  { id: "b", type: "image", favorite: false, title: "标题乙", likes: 20, collects: 5, comments: 3, publishDate: "2026-02-01", captureTime: "2026-06-25 10:27:43", tags: ["#内容"], imageAnalysis: "", captureKeyword: ["#内容选题"], images: ["cover-b.jpg"] },
  { id: "video-a", type: "video", favorite: false, title: "视频标题", likes: 30, publishDate: "2026-03-01", captureTime: "2026-06-24 09:00:00", tags: ["#露营"], captureKeyword: ["露营"], coverImage: "video-cover.jpg", transcriptText: "完整逐字稿内容" }
];

const researchNotes = [
  {
    id: "r1",
    type: "image",
    important: true,
    title: "英语老师起号",
    accountName: "英语老师A",
    likes: 10,
    collects: 5,
    comments: 1,
    publishDate: "2026-01-01",
    captureTime: "2026-06-29 10:00:00",
    content: "起号经验",
    tags: ["#英语老师"],
    researchSummary: "先讲定位，再讲选题",
    captureKeyword: ["英语老师起号"],
    imageText: "图片里的课程定位"
  },
  {
    id: "r2",
    type: "video",
    important: false,
    title: "个人 IP",
    accountName: "英语老师B",
    likes: 30,
    collects: 50,
    comments: 9,
    publishDate: "2026-02-01",
    captureTime: "2026-06-30 10:00:00",
    content: "视频正文",
    tags: ["#个人IP"],
    transcriptStatus: "success",
    transcriptText: "视频逐字稿",
    researchSummary: "视频总结",
    coverImage: "cover.jpg"
  }
];


test("research helpers filter, label, and route without viral wording", () => {
  assert.deepEqual(
    filterAndSortResearchNotes(researchNotes, {
      tab: "image",
      search: "课程定位",
      importantFilter: "important",
      sortField: "publishDate",
      sortDirection: "desc"
    }).map((note) => note.id),
    ["r1"]
  );
  assert.deepEqual(
    filterAndSortResearchNotes(researchNotes, {
      tab: "video",
      search: "",
      importantFilter: "all",
      sortField: "collects",
      sortDirection: "desc"
    }).map((note) => note.id),
    ["r2"]
  );
  assert.equal(importantResearchLabel({ important: false }), "标为重点资料");
  assert.equal(importantResearchLabel({ important: true }), "已标为重点资料");
  assert.equal(importantResearchAriaLabel({ important: true }), "取消标为重点资料");
  assert.equal(researchDetailUrl("r 1"), "/?research=r%201");
  assert.equal(researchNoteIdFromSearch("?research=r%201"), "r 1");
});


test("research detail renders summary, source text, and media without comments or viral analysis", () => {
  const html = renderResearchDetailMain({
    type: "image",
    tags: ["#英语老师"],
    content: "正文",
    imageText: "图片文字",
    researchSummary: "一、这篇笔记讲了什么\n完整整理\n\n二、对我做账号有什么启发\n做定位",
    viralAnalysis: "不应展示",
    commentAnalysis: "不应展示"
  });
  assert.ok(html.indexOf("AI 总结") < html.indexOf("笔记内容"));
  assert.ok(html.indexOf("笔记内容") < html.indexOf("图片文字"));
  assert.match(html, /#英语老师/);
  assert.match(html, /图片文字/);
  assert.doesNotMatch(html, /爆点分析/);
  assert.doesNotMatch(html, /评论分析/);

  const videoHtml = renderResearchDetailMain({
    type: "video",
    content: "正文",
    transcriptStatus: "success",
    transcriptText: "视频逐字稿",
    researchSummary: "视频总结"
  });
  assert.match(videoHtml, /视频逐字稿/);
  assert.equal(researchTranscriptText({ transcriptStatus: "failed", transcriptError: "接口失败" }), "转写失败：接口失败");

  const mediaHtml = renderResearchDetailMedia({ type: "image", images: ["cover.jpg"], title: "标题" }, 0);
  assert.match(mediaHtml, /cover.jpg/);
  assert.doesNotMatch(mediaHtml, /图片分析/);
});


test("filtering searches analysis and capture keywords and applies favorite filter", () => {
  const result = filterAndSortNotes(notes, { search: "产品经理", favoriteFilter: "favorite", sortField: "publishDate", sortDirection: "desc" });
  assert.deepEqual(result.map((note) => note.id), ["a"]);
});


test("note sorting combines sort field and rule", () => {
  assert.deepEqual(
    filterAndSortNotes(notes, { search: "", viralLevel: "all", favoriteFilter: "all", sortField: "publishDate", sortDirection: "asc" }).map((note) => note.id),
    ["a", "b"]
  );
  assert.deepEqual(
    filterAndSortNotes(notes, { search: "", viralLevel: "all", favoriteFilter: "all", sortField: "likes", sortDirection: "desc" }).map((note) => note.id),
    ["b", "a"]
  );
  assert.deepEqual(
    filterAndSortNotes(notes, { search: "", viralLevel: "all", favoriteFilter: "all", sortField: "comments", sortDirection: "asc" }).map((note) => note.id),
    ["b", "a"]
  );
  assert.deepEqual(
    filterAndSortNotes(notes, { search: "", viralLevel: "all", favoriteFilter: "all", sortField: "captureTime", sortDirection: "desc" }).map((note) => note.id),
    ["b", "a"]
  );
  assert.equal(firstImage(notes[0]), "/api/assets?path=cover-a.jpg");
  assert.equal(firstImage(notes[1]), "/api/assets?path=cover-b.jpg");
});


test("sort direction options match the selected sort field", () => {
  assert.deepEqual(sortDirectionOptions("publishDate").map((option) => option.label), ["由近到远", "由远到近"]);
  assert.deepEqual(sortDirectionOptions("captureTime").map((option) => option.label), ["由近到远", "由远到近"]);
  assert.deepEqual(sortDirectionOptions("likes").map((option) => option.label), ["由多到少", "由少到多"]);
  assert.deepEqual(sortDirectionOptions("comments").map((option) => option.value), ["desc", "asc"]);
});


test("filtering separates image and video notes", () => {
  assert.deepEqual(filterAndSortNotes(notes, { noteType: "video" }).map((note) => note.id), ["video-a"]);
  assert.deepEqual(filterAndSortNotes(notes, { noteType: "image" }).map((note) => note.id), ["b", "a"]);
});


test("task copy and status labels use product language", () => {
  assert.equal(taskStatusLabel("running"), "婶子正在忙活");
  assert.equal(taskStatusLabel("stopped"), "已停止");
  assert.equal(taskStatusLabel("rate_limited"), "账号被限流，已停下");
  assert.match(retryInstruction({ taskId: "task-1" }), /task-1/);
});


test("research page labels and retry copy use work research wording", () => {
  assert.equal(researchPageTitle(), "工作调研");
  assert.equal(
    researchRetryInstruction({ taskId: "research-task-1", researchGoal: "英语老师起号", keywords: ["英语老师起号"] }),
    "婶子，重试工作调研 research-task-1（英语老师起号）里失败的素材下载、图片文字提取、视频转写、AI 总结和文档生成步骤。"
  );
});


test("video transcript text and running toast use product wording", () => {
  assert.equal(transcriptText(notes[2]), "完整逐字稿内容");
  assert.equal(transcriptText({ transcriptStatus: "failed", transcriptError: "接口失败" }), "转写失败：接口失败");
  assert.equal(transcriptText({ transcriptStatus: "running" }), "正在转写");
  assert.equal(activeTranscriptionToast([
    { title: "第一条", transcriptStatus: "pending" },
    { type: "video", title: "正在转的标题", transcriptStatus: "running", transcriptProgressIndex: 3, transcriptProgressTotal: 4 }
  ]), "正在将视频转成文字：正在转的标题（正在转第 3/4 个）");
});


test("API error messages stay concise for transcribe-and-analyze failures", () => {
  assert.equal(
    apiErrorMessage(JSON.stringify({
      error: "视频转写未成功，无法进入内容分析和爆点分析",
      transcriptError: "transcription API returned HTTP 400",
      note: { title: "很长的笔记数据不应该进入 toast", transcriptText: "..." }
    })),
    "视频转写未成功，无法进入内容分析和爆点分析：transcription API returned HTTP 400"
  );
  assert.equal(
    apiErrorMessage(JSON.stringify({
      error: "视频转写未成功，无法进入内容分析和爆点分析",
      note: { transcriptError: "volcengine AUC v2 failed with code None" }
    })),
    "视频转写未成功，无法进入内容分析和爆点分析：volcengine AUC v2 failed with code None"
  );
  assert.equal(apiErrorMessage("plain failure"), "plain failure");
});


test("note query helpers open and clear lightweight detail URLs", () => {
  assert.equal(noteUrl("abc 123"), "/?note=abc%20123");
  assert.equal(noteIdFromSearch("?note=abc%20123"), "abc 123");
  assert.equal(noteIdFromSearch("?tab=image"), "");
});


test("good note labels use favorite field without collect wording", () => {
  assert.equal(goodNoteLabel({ favorite: false }), "标为好笔记");
  assert.equal(goodNoteLabel({ favorite: true }), "已标为好笔记");
  assert.equal(goodNoteAriaLabel({ favorite: true }), "取消标为好笔记");
});


test("analysis meta subtitle is only rendered from real meta fields", () => {
  assert.equal(analysisMetaText({ agent: "Codex", analyzedAt: "2026-06-25" }), "Codex 分析于 2026-06-25");
  assert.equal(analysisMetaText({ agent: "Hermes" }), "Hermes 分析");
  assert.equal(analysisMetaText({ analyzedAt: "2026-06-25" }), "分析于 2026-06-25");
  assert.equal(analysisMetaText({}), "");
});


test("placeholder comment analysis is treated as not analyzed", () => {
  assert.equal(isPlaceholderCommentAnalysis("因评论数据未抓取，无法进行评论区真实反馈分析。"), true);
  assert.equal(isPlaceholderCommentAnalysis("评论区都在问怎么领取资料，作者多次用统一话术引导私信。"), false);

  const html = renderDetailMain({
    comments: 10,
    commentAnalysis: "因评论数据未抓取，无法进行评论区真实反馈分析。",
    analysisMeta: { commentAnalysis: { agent: "Codex", analyzedAt: "2026-06-25" } }
  }, { status: "success", sourceCommentCount: 10, capturedCount: 0, comments: [] });

  assert.match(html, /评论分析/);
  assert.match(html, /未进行 AI 分析/);
  assert.doesNotMatch(html, /因评论数据未抓取/);
  assert.doesNotMatch(html, /Codex 分析于 2026-06-25/);
});


test("detail note content orders viral content comments and remark sections", () => {
  const html = renderDetailMain({
    type: "video",
    tags: ["#高中英语"],
    content: "正文",
    transcriptStatus: "success",
    transcriptText: "逐字稿",
    viralAnalysis: "爆点",
    contentAnalysis: "内容",
    commentAnalysis: "评论",
    remark: "备注",
    analysisMeta: { viralAnalysis: { agent: "Codex", analyzedAt: "2026-06-25" } }
  }, { comments: [], commentStatus: "missing" });

  assert.ok(html.indexOf("爆点分析") < html.indexOf("笔记内容"));
  assert.ok(html.indexOf("笔记内容") < html.indexOf("内容分析"));
  assert.ok(html.indexOf("评论内容") < html.indexOf("评论分析"));
  assert.ok(html.indexOf("评论分析") < html.indexOf("备注"));
  assert.match(html, /#高中英语/);
  assert.match(html, /逐字稿/);
});


test("detail comments prefer loaded snapshots over failed status fields", () => {
  const html = renderDetailMain(
    { comments: 0, commentStatus: "failed", commentError: "command exited 1" },
    { status: "success", sourceCommentCount: 0, capturedCount: 1, comments: [{ author: "小红薯", text: "这条评论应该展示出来", time: "06-21" }] }
  );

  assert.match(html, /这条评论应该展示出来/);
  assert.doesNotMatch(html, /command exited 1/);
});


test("detail comments render compact Xiaohongshu text flow", () => {
  const html = renderDetailMain(
    {},
    {
      status: "success",
      sourceCommentCount: 3,
      capturedCount: 3,
      comments: [
        { author: "碎碎念年年", text: "没有小号，没有任何小助理", time: "5天前", location: "吉林", likes: 1, isAuthor: true, replyCount: 2 },
        { author: "Happy baby", text: "我是写作不好，单词写不出来。", time: "02-14美国", likes: 2 },
        { author: "COCO在硅谷", text: "（小声说）其实我感觉上班后拼写倒不是最重要的", time: "02-15美国", likes: 10, isReply: true, replyTo: "Happy baby" }
      ]
    }
  );

  assert.match(html, /碎碎念年年/);
  assert.match(html, /<span class="author-tag">作者<\/span>/);
  assert.match(html, /comment-stat-icon like/);
  assert.match(html, /comment-stat-icon reply/);
  assert.match(html, /<p class="comment-body">没有小号，没有任何小助理<\/p>/);
  assert.match(html, /<div class="comment-item reply">/);
  assert.match(html, /COCO在硅谷 回复 Happy baby/);
  assert.doesNotMatch(html, /comment-reply-meta"><strong>/);
  assert.match(html, /<p class="comment-body">（小声说）其实我感觉上班后拼写倒不是最重要的<\/p>/);
});


test("detail comments distinguish source and captured counts", () => {
  const partial = renderDetailMain(
    { comments: 347, commentAnalysis: "" },
    { status: "success", sourceCommentCount: 347, capturedCount: 50, count: 50, comments: Array.from({ length: 12 }, (_, index) => ({ author: `用户${index}`, text: `评论${index}`, time: "06-21" })) }
  );
  assert.match(partial, /<h3 class="section-title">评论内容<\/h3>/);
  assert.match(partial, /原文共 347 条，已获取 50 条/);
  assert.match(partial, /查看已获取的全部评论/);
  assert.match(partial, /\.\.\. 还有 2 条评论，查看已获取的全部评论/);
  assert.doesNotMatch(partial, /评论内容（/);
  assert.doesNotMatch(partial, /data-action="expandComments"|data-action="collapseComments"/);

  const empty = renderDetailMain({ comments: 347 }, { status: "missing", sourceCommentCount: 347, capturedCount: 0, comments: [] });
  assert.match(empty, /原文共 347 条，暂未获取到评论。/);
  assert.doesNotMatch(empty, /查看已获取的全部评论/);

  const none = renderDetailMain({ comments: 0 }, { status: "success", sourceCommentCount: 0, capturedCount: 0, comments: [] });
  assert.match(none, /暂无评论。/);
  assert.doesNotMatch(none, /opencli|command exited/);
});


test("detail header places source and good-note actions below metrics with icons", () => {
  const html = renderDetailHeader({
    title: "标题",
    url: "https://example.com",
    favorite: false,
    likes: 10,
    collects: 20,
    comments: 3
  });

  assert.ok(html.indexOf("detail-metrics") < html.indexOf("detail-header-actions"));
  assert.match(html, /detail-metric-icon like/);
  assert.match(html, /detail-metric-icon collect/);
  assert.match(html, /detail-metric-icon comment/);
  assert.match(html, /good-note-icon/);
  assert.match(html, /标为好笔记/);
});


test("empty note tags render a muted placeholder", () => {
  const html = renderTags([]);

  assert.match(html, /tag-placeholder/);
  assert.match(html, /此笔记无标签/);
});


test("image detail media opens the preview from the frame and exposes modal navigation state", () => {
  const html = renderDetailMedia({
    id: "image-a",
    type: "image",
    title: "图文标题",
    images: ["one.jpg", "two.jpg"]
  });

  assert.match(html, /media-preview-frame image-preview/);
  assert.match(html, /data-action="openMedia"/);
  assert.match(html, /data-kind="image"/);
  assert.match(html, /data-id="image-a"/);
  assert.match(html, /media-nav-visible/);
});


test("image helpers dedupe cover image across list and detail media", () => {
  const note = {
    id: "dedupe",
    type: "image",
    title: "图片重复",
    coverImage: "/tmp/cover.jpg",
    images: ["/tmp/cover.jpg", "/tmp/second.jpg"],
    remoteImages: ["/tmp/second.jpg", "https://example.com/third.jpg"]
  };
  assert.equal(firstImage(note), "/api/assets?path=%2Ftmp%2Fcover.jpg");
  const html = renderDetailMedia(note);
  assert.match(html, /1\/3/);
  assert.doesNotMatch(html, /1\/5/);
});


test("detail note content strips duplicate trailing hashtags only", () => {
  const html = renderDetailMain({
    tags: ["#高中英语"],
    content: "正文第一段\n#高中英语 #学习方法",
    commentAnalysis: ""
  }, { comments: [] });
  assert.match(html, /#高中英语/);
  assert.match(html, /正文第一段/);
  assert.doesNotMatch(html, /正文第一段[\s\S]*#学习方法/);

  const inline = renderDetailMain({ content: "这里的 # 符号不是话题" }, { comments: [] });
  assert.match(inline, /这里的 # 符号不是话题/);
});


test("complete comments modal renders all captured comments", () => {
  const html = renderCommentsModalContent(
    { comments: 347 },
    { status: "success", sourceCommentCount: 347, capturedCount: 2, comments: [
      { author: "甲", text: "第一条", time: "06-21", replyCount: 1 },
      { author: "乙", text: "第二条", time: "06-22", isReply: true, replyTo: "甲" }
    ] }
  );
  assert.match(html, /原文共 347 条，已获取 2 条/);
  assert.match(html, /<div class="comment-flow">/);
  assert.match(html, /<p class="comment-status-button comments-modal-status">/);
  assert.match(html, /<div class="comment-list all-comments">/);
  assert.doesNotMatch(html, /comments-modal-subtitle/);
  assert.match(html, /第一条/);
  assert.match(html, /第二条/);
});


test("comment date formatting hides current year only", () => {
  assert.equal(collapsedCommentDisplayCount(), 10);
  assert.equal(commentStatusText({ comments: 45 }, { status: "success", sourceCommentCount: 45, capturedCount: 45, comments: [{}] }), "共 45 条，查看全部评论");
  assert.equal(formatCommentDate("2026-06-21", new Date("2026-06-29T00:00:00+08:00")), "06-21");
  assert.equal(formatCommentDate("2025-06-13", new Date("2026-06-29T00:00:00+08:00")), "06-13 2025");
  assert.equal(formatCommentDate("5天前", new Date("2026-06-29T00:00:00+08:00")), "5天前");
});


test("video warning copy names unsupported extensions", () => {
  assert.equal(videoMissingMessage(), "没有找到本地视频文件，可能素材下载未完成。你可以点击“打开小红书”查看原文视频。");
  assert.equal(videoUnsupportedMessage(".mov"), "本地视频是 .mov 格式，当前浏览器可能不支持直接播放。你可以点击“打开小红书”查看原文视频。");
});


test("media modal image index wraps", () => {
  assert.equal(wrappedMediaIndex(0, -1, 6), 5);
  assert.equal(wrappedMediaIndex(5, 1, 6), 0);
});


test("media modal playback is stopped and unloaded on close", () => {
  const calls = [];
  const fakeVideo = {
    pause: () => calls.push("pause"),
    removeAttribute: (name) => calls.push(`remove:${name}`),
    load: () => calls.push("load")
  };

  stopMediaPlayback({
    querySelectorAll: (selector) => {
      assert.equal(selector, "#mediaStage video");
      return [fakeVideo];
    }
  });

  assert.deepEqual(calls, ["pause", "remove:src", "load"]);
});


test("media modal playback is started after video render", () => {
  const calls = [];
  const fakeVideo = {
    play: () => {
      calls.push("play");
      return { catch: (handler) => calls.push(typeof handler) };
    }
  };

  startMediaPlayback({
    querySelectorAll: (selector) => {
      assert.equal(selector, "#mediaStage video");
      return [fakeVideo];
    }
  });

  assert.deepEqual(calls, ["play", "function"]);
});


test("static shell preserves the Demo/Pine contract and formal controls", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const text of [
    "找笔记",
    "调用 skill 后，AI 抓取到的爆款帖子及分析将展示在这里",
    "停止抓取",
    "笔记排序",
    "规则",
    "按抓取时间",
    "由近到远",
    "由远到近",
    "抓取与分析配置",
    "任务记录",
    "noteTableBody",
    "deleteConfirmModal",
    "要删除这篇笔记吗？删除后，本地保存的此条笔记数据也将被删除",
    "taskModal",
    "detailView",
    "mediaModal",
    "视频逐字稿",
    "封面分析",
    "内容分析",
    "评论分析",
    "爆点分析",
    "data-tab=\"video\"",
    "noteTableBody",
    "toastLayer"
  ]) assert.match(html, new RegExp(text));
  assert.doesNotMatch(html, /紧急停止/);
  assert.match(
    html,
    /data-filter="sortField"[\s\S]*data-value="collects">收藏数<\/button>\s*<button class="select-option" type="button" data-value="captureTime">按抓取时间<\/button>\s*<\/div>/
  );
  assert.doesNotMatch(app, /笔记分析/);
  assert.doesNotMatch(html, /id="detailModal"/);
  assert.doesNotMatch(html, /id="detailSourceLink"/);
  assert.doesNotMatch(html, /data-filter="sortDirection"[\s\S]*由少到多[\s\S]*<\/div>/);
  assert.match(app, /由少到多/);
  assert.match(app, /由多到少/);
  assert.doesNotMatch(html, /发布日期排序|互动指标|互动排序|不按互动排序|发布日期倒序|发布日期正序/);
  assert.doesNotMatch(html, /视频笔记稍后接入/);
  for (const text of [
    "grid-template-columns: 248px minmax(0, 1fr)",
    "background: linear-gradient(180deg, #DCEAED 0%, #E9EEED 52%, #F3EFED 100%)",
    ".field.long { width: 348px; }",
    "table {",
    "min-width: 2408px",
    "th:nth-child(19), td:nth-child(19)",
    "min-width: 136px",
    "width: 136px",
    "max-width: 136px",
    "table.video-mode th:nth-child(19), table.video-mode td:nth-child(19)",
    "min-width: 196px",
    "width: 196px",
    "max-width: 196px",
    ".toast-layer",
    "top: 22px",
    ".detail-section h3::before",
    ".transcript-detail.collapsed",
    ".favorite-btn::before",
    "--danger: #A94843",
    ".sticky-action",
    "padding-left: 10px",
    "padding-right: 10px",
    ".floating-tooltip",
    "@media (max-width: 767px)"
  ]) assert.match(css, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(html, /分析与抓取偏好|taskIndicator|brand-card|sidebar-toast/);
  assert.doesNotMatch(css, /bottom:\s*28px|\.sidebar-toast|#FF4242/);
});


test("static shell exposes list detail empty views and Pine navigation", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  for (const text of [
    "找笔记",
    "对标账号",
    "选题库",
    "我的作品",
    "精华沉淀",
    "设置",
    "id=\"listView\"",
    "id=\"detailView\"",
    "id=\"emptyView\"",
    "id=\"detailRemark\"",
    "id=\"mediaModal\""
  ]) assert.match(html, new RegExp(text));
  assert.match(html, /找笔记[\s\S]*&gt;[\s\S]*笔记详情/);
  assert.doesNotMatch(html, /id="detailModal"/);
});


test("detail CSS follows Pine page contract", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /styles\.css\?v=20260629-icons-png1/);
  for (const text of [
    ".view-detail",
    ".detail-scroll",
    ".detail-layout",
    "grid-template-columns: minmax(0, 1fr) 340px",
    ".detail-media",
    "position: sticky",
    ".detail-actions",
    ".analysis-card",
    "rgba(93, 159, 182, 0.07)",
    "icon-antie-green.png",
    ".section-title::before",
    "width: 3px",
    "height: 14px",
    ".media-preview-frame",
    "aspect-ratio: 3 / 4",
    ".feature-empty img",
    "width: 220px",
    "@media (max-width: 767px)"
  ]) assert.match(css, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(html, /<div class="detail-layout">[\s\S]*<div class="detail-content"[\s\S]*<aside class="detail-media"/);
  assert.match(html, /<div class="detail-actions-right">[\s\S]*id="detailDeleteBtn"[\s\S]*id="detailCancelBtn"[\s\S]*id="detailSaveRemarkBtn"/);
  assert.match(css, /\.video-preview:hover \.video-overlay/);
  assert.match(css, /\.media-video-layout/);
  assert.match(css, /\.media-transcript-panel/);
  assert.match(css, /\.media-stage[\s\S]*grid-column: 2/);
  assert.match(css, /\.feature-empty img[\s\S]*background: #fff/);
  assert.match(css, /\.detail-main[\s\S]*font-size: 14px[\s\S]*line-height: 22px/);
  assert.match(css, /\.detail-main p[\s\S]*margin: 3px 0/);
  assert.match(css, /\.comment-body[\s\S]*color: var\(--text\)/);
  assert.match(css, /\.comment-reply-meta[\s\S]*color: #C3C3C3/);
  assert.match(css, /\.comment-reply-meta[\s\S]*font-weight: 400/);
  assert.match(css, /\.comment-list\s*\{[^}]*gap: 3px/);
  assert.match(css, /\.comment-item\s*\{[^}]*gap: 0/);
  assert.match(css, /\.comment-item\s*\{[^}]*line-height: 22px/);
  assert.match(css, /\.comments-modal-status\s*\{[^}]*margin: 0/);
  assert.match(css, /\.comment-item\.reply\s*\{[^}]*margin-left: 24px/);
  assert.match(css, /\.comment-item\.reply\s*\{[^}]*padding-left: 14px/);
  assert.match(css, /\.comment-item\.reply\s*\{[^}]*position: relative/);
  assert.doesNotMatch(css, /\.comment-item\.reply\s*\{[^}]*border-left/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*top: 50%/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*width: 3px/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*height: calc\(100% - 12px\)/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*border-radius: 999px/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*background: var\(--border\)/);
  assert.match(css, /\.comment-item\.reply::before\s*\{[^}]*transform: translateY\(-50%\)/);
  assert.match(css, /\.clickable-row:hover \.sticky-action[\s\S]*background: #fff/);
  assert.match(html, /icon-notes\.png/);
  assert.match(html, /icon-close\.png/);
  assert.match(html, /icon-arrow-left\.png/);
  assert.match(html, /icon-arrow-right\.png/);
  assert.match(app, /icon-like\.png/);
  assert.match(app, /icon-arrow-left\.png/);
  assert.match(app, /icon-arrow-right\.png/);
  assert.match(css, /background-image: url\("\.\/icons\/icon-good-note\.png"\)/);
  assert.match(css, /background-image: url\("\.\/icons\/icon-good-note-active\.png"\)/);
  assert.match(css, /background-image: url\("\.\/icons\/icon-collect\.png"\)/);
  assert.match(css, /background-image: url\("\.\/icons\/icon-comment\.png"\)/);
  assert.match(css, /background-image: url\("\.\/icons\/icon-external-link\.png"\)/);
  assert.match(css, /background: url\("\.\/icons\/icon-antie-green\.png"\)/);
  assert.match(css, /\.comment-stat-icon\.like[\s\S]*background-image: url\("\.\/icons\/icon-like\.png"\)/);
  assert.match(css, /\.comment-stat-icon\.reply[\s\S]*background-image: url\("\.\/icons\/icon-comment\.png"\)/);
  assert.match(css, /\.favorite-btn::before[\s\S]*width: 20px[\s\S]*height: 20px/);
  assert.match(css, /\.btn\.icon img[\s\S]*width: 16px[\s\S]*height: 16px/);
  assert.match(css, /\.media-rail-nav img[\s\S]*width: 16px[\s\S]*height: 16px/);
  assert.match(css, /\.good-note-icon[\s\S]*width: 20px[\s\S]*height: 20px/);
  assert.doesNotMatch(`${html}\n${app}\n${css}`, /icons\/[^"')\s]+\.svg/);
  assert.doesNotMatch(css, /mask-image/);
  assert.doesNotMatch(css, /content: "♡"|content: "☆"/);
  assert.doesNotMatch(`${html}\n${app}`, /aria-label="关闭">×|aria-label="上一张">‹|aria-label="下一张">›/);
  assert.doesNotMatch(css, /comment-stat-icon[\s\S]{0,180}mask/);
  for (const icon of ["icon-good-note.png", "icon-good-note-active.png", "icon-like.png", "icon-collect.png", "icon-comment.png", "icon-close.png", "icon-arrow-left.png", "icon-arrow-right.png"]) {
    const source = await readFile(new URL(`../public/icons/${icon}`, import.meta.url));
    assert.deepEqual(source.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
  }
  assert.match(app, /autoplay playsinline/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*\.detail-content[\s\S]*border-right: 0/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*\.media-video-layout[\s\S]*grid-template-columns: 1fr/);
  assert.doesNotMatch(css, /drawer|side-sheet/);
});


test("local collected assets are routed through the guarded asset API", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(app, /function assetUrl\(value\)/);
  assert.match(app, /\/api\/assets\?path=/);
  assert.doesNotMatch(app, /configuredPort/);
  assert.doesNotMatch(app, /browserPort/);
  assert.match(app, /setInterval\(refreshRuntimeState/);
});


test("app startup does not call removed sort-control helpers", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /updateMetricDirectionState/);
});


test("emergency stop is exposed as a plain-language web action", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /停止抓取/);
  assert.match(app, /\/api\/emergency-stop/);
  assert.match(app, /已经让大绿婶停下来了/);
});


test("note rows expose delete actions without list remark editing", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /data-action="analyzeNote"/);
  assert.match(app, /data-action="transcribeAnalyze"/);
  assert.match(app, /\/api\/notes\/.*\/transcribe-analyze/);
  assert.doesNotMatch(app, /data-action="edit"/);
  assert.doesNotMatch(app, /function openEditor|function saveEditor/);
  assert.doesNotMatch(html, /id="editModal"/);
  assert.match(app, /data-action="deleteNote"/);
  assert.match(app, /\/api\/notes\/[\s\S]*method: "DELETE"/);
  assert.match(app, /openDeleteConfirm/);
  assert.match(app, /confirmDeleteNote/);
  assert.match(app, /event\.key === "Enter"[\s\S]*confirmDeleteNote/);
  assert.match(html, /id="deleteConfirmModal"[\s\S]*id="confirmDeleteBtn"/);
  assert.match(app, /card-actions[\s\S]*renderRowActions\(note, id\)/);
});


test("detail footer copy uses return and delete note", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="detailDeleteBtn">删除笔记/);
  assert.match(html, /id="detailCancelBtn">返回/);
  assert.doesNotMatch(html, /取消返回/);
});


test("toast notifications are persistent and share the top-center layer", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="toastLayer"[\s\S]*id="transcriptionToast"[\s\S]*id="toast"/);
  assert.match(app, /#transcriptionToast/);
  assert.match(app, /#toast/);
  assert.doesNotMatch(app, /setTimeout\(\(\) => toast\.classList\.remove\("show"\)/);
});
