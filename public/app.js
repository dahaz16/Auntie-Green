import {
  filterAndSortResearchNotes,
  firstResearchImage,
  importantResearchAriaLabel,
  importantResearchLabel,
  renderResearchDetailMain,
  renderResearchDetailMedia,
  researchDetailUrl,
  researchImages,
  researchNoteId,
  researchNoteIdFromSearch,
  researchTranscriptText
} from "./research.js";

const DEFAULT_STATE = {
  tab: "image",
  search: "",
  favoriteFilter: "all",
  sortField: "publishDate",
  sortDirection: "desc",
  viralLevel: "all"
};

const DEFAULT_PROMPTS = {
  viralDefinition: "如何判断一篇笔记是否属于爆款，并说明需要重点关注哪些信号。",
  imageAnalysis: "如何从图片维度判断它对爆点是否有价值，并说明为什么。",
  contentAnalysis: "如何从内容维度判断它对爆点是否有价值，并说明为什么。",
  commentAnalysis: "如何从评论维度判断它对爆点是否有价值，并说明为什么。",
  viralAnalysis: "如何综合判断这篇笔记为什么是爆点，并说明值得借鉴的原因。"
};

const DATE_SORT_DIRECTIONS = [
  { value: "desc", label: "由近到远" },
  { value: "asc", label: "由远到近" }
];

const METRIC_SORT_DIRECTIONS = [
  { value: "desc", label: "由多到少" },
  { value: "asc", label: "由少到多" }
];

const DATE_SORT_FIELDS = new Set(["publishDate", "captureTime"]);

const CAPTURE_STATUS_DISMISSED_KEY = "daLvShen.captureStatusDismissedTaskId";

let notes = [];
let tasks = [];
let researchNotes = [];
let researchTasks = [];
let analysisConfig = {};
let appConfig = {};
let state = {
  ...DEFAULT_STATE,
  activeNav: "notes",
  view: "list",
  detailId: "",
  researchTab: "image",
  researchSearch: "",
  importantFilter: "all",
  researchSortField: "publishDate",
  researchSortDirection: "desc",
  researchDetailId: "",
  listScrollY: 0,
  researchListScrollY: 0,
  detailRemarkDraft: "",
  detailRemarkSaved: "",
  researchDetailRemarkDraft: "",
  researchDetailRemarkSaved: "",
  detailImageIndex: 0,
  researchDetailImageIndex: 0,
  detailTranscriptExpanded: false,
  commentDisplayCount: 10,
  commentsByNoteId: {},
  videoByNoteId: {},
  researchVideoByNoteId: {},
  mediaModal: {
    open: false,
    kind: "",
    noteId: "",
    index: 0,
    research: false
  },
  captureStatusCollapsed: false,
  captureStatusTaskId: "",
  captureStatusDismissedTaskId: readLocalStorage(CAPTURE_STATUS_DISMISSED_KEY)
};
let deletingId = "";

const NAV_LABELS = {
  notes: "找笔记",
  research: "工作调研",
  accounts: "对标账号",
  topics: "选题库",
  works: "我的作品",
  archive: "精华沉淀",
  settings: "设置"
};

export function firstImage(note) {
  return noteImages(note)[0] || "";
}

export function noteUrl(id) {
  return `/?note=${encodeURIComponent(id)}`;
}

export function noteIdFromSearch(search) {
  return new URLSearchParams(search || "").get("note") || "";
}

export function goodNoteLabel(note = {}) {
  return note.favorite ? "已标为好笔记" : "标为好笔记";
}

export function goodNoteAriaLabel(note = {}) {
  return note.favorite ? "取消标为好笔记" : "标为好笔记";
}

export function collapsedCommentDisplayCount() {
  return 10;
}

function commentCounts(note = {}, commentsState = {}) {
  const sourceCount = Number(commentsState.sourceCommentCount ?? note.comments ?? 0);
  const capturedCount = Number(commentsState.capturedCount ?? commentsState.count ?? commentsState.comments?.length ?? note.commentCapturedCount ?? 0);
  return { sourceCount, capturedCount };
}

export function commentStatusText(note = {}, commentsState = {}, { modal = false } = {}) {
  if (commentsState.status === "loading") return "评论加载中";
  const { sourceCount, capturedCount } = commentCounts(note, commentsState);
  if (capturedCount > 0 && (sourceCount <= capturedCount || sourceCount <= 0)) {
    return modal ? `共 ${formatNumber(capturedCount)} 条` : `共 ${formatNumber(capturedCount)} 条，查看全部评论`;
  }
  if (capturedCount > 0 && sourceCount > capturedCount) {
    return modal
      ? `原文共 ${formatNumber(sourceCount)} 条，已获取 ${formatNumber(capturedCount)} 条`
      : `原文共 ${formatNumber(sourceCount)} 条，已获取 ${formatNumber(capturedCount)} 条。查看已获取的全部评论`;
  }
  if (sourceCount > 0) return `原文共 ${formatNumber(sourceCount)} 条，暂未获取到评论。`;
  return "暂无评论。";
}

export function videoMissingMessage() {
  return "没有找到本地视频文件，可能素材下载未完成。你可以点击“打开小红书”查看原文视频。";
}

export function videoUnsupportedMessage(extension) {
  return `本地视频是 ${extension} 格式，当前浏览器可能不支持直接播放。你可以点击“打开小红书”查看原文视频。`;
}

export function wrappedMediaIndex(current, step, total) {
  if (!total) return 0;
  return (Number(current || 0) + Number(step || 0) + total) % total;
}

export function sortDirectionOptions(sortField) {
  return DATE_SORT_FIELDS.has(sortField) ? DATE_SORT_DIRECTIONS : METRIC_SORT_DIRECTIONS;
}

export function taskStatusLabel(status) {
  return {
    running: "婶子正在忙活",
    success: "成功",
    partial: "部分成功",
    failed: "失败",
    stopped: "已停止",
    rate_limited: "账号被限流，已停下",
    skipped: "已跳过"
  }[status] || "未知";
}

export function retryInstruction(task = {}) {
  const keywordText = Array.isArray(task.keywords) && task.keywords.length ? `（关键词：${task.keywords.join("、")}）` : "";
  return `婶子，重试任务 ${task.taskId || "未知任务"}${keywordText} 里失败的评论抓取、素材下载、AI 分析和文档生成步骤。`;
}

export function researchPageTitle() {
  return "工作调研";
}

export function researchRetryInstruction(task = {}) {
  const goal = task.researchGoal ? `（${task.researchGoal}）` : "";
  return `婶子，重试工作调研 ${task.taskId || "未知任务"}${goal}里失败的素材下载、图片文字提取、视频转写、AI 总结和文档生成步骤。`;
}

export function filterAndSortNotes(inputNotes, inputState = {}) {
  const localState = { ...DEFAULT_STATE, ...inputState };
  const sortState = normalizedSortState(localState);
  const noteType = localState.noteType || localState.tab || "image";
  const needle = String(localState.search || "").trim().toLowerCase();
  const filtered = inputNotes.filter((note) => {
    if ((note.type || "image") !== noteType) return false;
    if (localState.viralLevel !== "all" && note.viralLevel !== localState.viralLevel) return false;
    if (localState.favoriteFilter === "favorite" && !note.favorite) return false;
    if (!needle) return true;
    const haystack = [
      note.title,
      note.accountName,
      note.content,
      note.imageAnalysis,
      note.contentAnalysis,
      note.commentAnalysis,
      note.viralAnalysis,
      note.remark,
      note.captureTime,
      ...listValues(note.tags),
      ...listValues(note.captureKeyword)
    ].join(" ").toLowerCase();
    return haystack.includes(needle);
  });

  const sorted = [...filtered];
  if (DATE_SORT_FIELDS.has(sortState.field)) {
    const factor = sortState.direction === "asc" ? 1 : -1;
    sorted.sort((a, b) => factor * (noteDateValue(a, sortState.field) - noteDateValue(b, sortState.field)));
    return sorted;
  }

  const factor = sortState.direction === "asc" ? 1 : -1;
  sorted.sort((a, b) => factor * (numberValue(a[sortState.field]) - numberValue(b[sortState.field])));
  return sorted;
}

function normalizedSortState(localState) {
  if (localState.sortField) {
    return {
      field: localState.sortField,
      direction: localState.sortDirection === "asc" ? "asc" : "desc"
    };
  }
  if (localState.activeSort === "metric" && localState.metricSort && localState.metricSort !== "none") {
    return {
      field: localState.metricSort,
      direction: localState.metricDirection === "asc" ? "asc" : "desc"
    };
  }
  return {
    field: "publishDate",
    direction: localState.dateSort === "publish_asc" ? "asc" : "desc"
  };
}

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function noteDateValue(note, field) {
  if (field === "captureTime") {
    return dateValue(note.captureTime || note.firstCaptureTime);
  }
  return dateValue(note[field]);
}

function dateValue(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function listValues(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  return value ? [String(value)] : [];
}

function text(value, fallback = "—") {
  if (Array.isArray(value)) return value.length ? value.join("、") : fallback;
  if (value === 0) return "0";
  return value ? String(value) : fallback;
}

function readLocalStorage(key) {
  try {
    return globalThis.localStorage?.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeLocalStorage(key, value) {
  try {
    if (value) globalThis.localStorage?.setItem(key, value);
    else globalThis.localStorage?.removeItem(key);
  } catch {
    // Local storage can be unavailable in tests or restricted browser contexts.
  }
}

export function transcriptText(note = {}) {
  const transcript = String(note.transcriptText || "").trim();
  if (transcript) return transcript;
  if (note.transcriptStatus === "running") return "正在转写";
  if (note.transcriptStatus === "failed") return `转写失败：${text(note.transcriptError, "未知原因")}`;
  if (note.transcriptStatus === "skipped") return "已跳过转写";
  return "暂无逐字稿";
}

export function activeTranscriptionToast(inputNotes = []) {
  const running = inputNotes.find((note) => note?.type === "video" && note?.transcriptStatus === "running");
  if (!running) return "";
  const index = Number(running.transcriptProgressIndex || 0);
  const total = Number(running.transcriptProgressTotal || 0);
  const progress = index > 0 && total > 0 ? `（正在转第 ${index}/${total} 个）` : "";
  return `正在将视频转成文字：${text(running.title, "未命名视频")}${progress}`;
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[char]));
}

function tooltipAttr(value) {
  const content = text(value, "").trim();
  return content ? ` data-tooltip="${safeText(content)}"` : "";
}

function noteId(note) {
  return String(note.noteId || note.id || "");
}

function sameNote(a, b) {
  const aId = typeof a === "string" ? a : noteId(a);
  const bId = typeof b === "string" ? b : noteId(b);
  return aId && bId && aId === bId;
}

function normalizedAssetKey(value) {
  const source = text(value, "").trim();
  if (!source) return "";
  try {
    const url = new URL(source, "http://local.invalid");
    if (url.origin === "http://local.invalid") return decodeURIComponent(url.pathname);
    return url.href;
  } catch {
    return source;
  }
}

function noteImages(note) {
  const seen = new Set();
  return [
    note?.coverImage,
    ...listValues(note?.images),
    ...listValues(note?.remoteImages)
  ].filter(Boolean).filter((value) => {
    const key = normalizedAssetKey(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(assetUrl);
}

function assetUrl(value) {
  const source = text(value, "");
  if (!source || /^(https?:|data:|blob:)/i.test(source)) return source;
  return `/api/assets?path=${encodeURIComponent(source)}`;
}

export function apiErrorMessage(raw) {
  const bodyText = String(raw ?? "").trim();
  if (!bodyText) return "请求失败";
  try {
    const payload = JSON.parse(bodyText);
    const base = String(payload?.error || payload?.message || "").trim();
    const detail = String(payload?.transcriptError || payload?.note?.transcriptError || "").trim();
    if (base && detail && !base.includes(detail)) return `${base}：${detail}`;
    return base || detail || "请求失败";
  } catch {
    return bodyText.length > 160 ? `${bodyText.slice(0, 157)}...` : bodyText;
  }
}

function api(path, options = {}) {
  return fetch(path, {
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
    body: options.body && typeof options.body !== "string" ? JSON.stringify(options.body) : options.body
  }).then(async (response) => {
    const responseText = await response.text();
    if (!response.ok) throw new Error(apiErrorMessage(responseText));
    return responseText.trim() ? JSON.parse(responseText) : {};
  });
}

function formatNumber(value) {
  return numberValue(value).toLocaleString("zh-CN");
}

function isAnalyzed(note) {
  return Boolean(note.imageAnalysis || note.contentAnalysis || note.commentAnalysis || note.viralAnalysis);
}

function keywordLabels(value) {
  return listValues(value)
    .flatMap((item) => item.split(/[,，、;；]/))
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (item.startsWith("#") ? item : `#${item}`));
}

export function analysisMetaText(meta = {}) {
  const agent = String(meta.agent || "").trim();
  const analyzedAt = String(meta.analyzedAt || "").trim();
  if (agent && analyzedAt) return `${agent} 分析于 ${analyzedAt}`;
  if (agent) return `${agent} 分析`;
  if (analyzedAt) return `分析于 ${analyzedAt}`;
  return "";
}

function renderSectionTitle(title) {
  return `<h3 class="section-title">${safeText(title)}</h3>`;
}

function renderAnalysisCard(title, body, meta = {}, options = {}) {
  const subtitle = options.emptySubtitle || analysisMetaText(meta);
  const hasBody = String(body || "").trim();
  return `<section class="analysis-card">
    <div class="analysis-card-head">
      <span class="analysis-avatar" aria-hidden="true"></span>
      <div>
        <h3>${safeText(title)}</h3>
        ${subtitle ? `<p>${safeText(subtitle)}</p>` : ""}
      </div>
    </div>
    ${hasBody ? `<div class="analysis-card-body">${safeText(body)}</div>` : ""}
  </section>`;
}

export function isPlaceholderCommentAnalysis(value) {
  const body = String(value || "").trim();
  if (!body) return false;
  return /因评论数据未抓取|无法进行评论区真实反馈分析|无法进行评论分析/.test(body);
}

function renderCommentAnalysisCard(note = {}) {
  if (!String(note.commentAnalysis || "").trim() || isPlaceholderCommentAnalysis(note.commentAnalysis)) {
    return renderAnalysisCard("评论分析", "", {}, { emptySubtitle: "未进行 AI 分析" });
  }
  return renderAnalysisCard("评论分析", note.commentAnalysis, note.analysisMeta?.commentAnalysis);
}

function renderMetric(icon, label, value) {
  const kind = {
    "icon-like.png": "like",
    "icon-collect.png": "collect",
    "icon-comment.png": "comment"
  }[icon] || "";
  return `<span class="detail-metric"><span class="detail-metric-icon ${safeText(kind)}" aria-hidden="true"></span><span>${safeText(label)} ${formatNumber(value)}</span></span>`;
}

function renderPlainTags(value) {
  const labels = listValues(value);
  if (!labels.length) return "";
  return `<p class="detail-tags">${labels.map((label) => safeText(label.startsWith("#") ? label : `#${label}`)).join(" ")}</p>`;
}

function splitCommentTimeLocation(comment = {}) {
  const explicitLocation = String(comment.location || comment.ipLocation || comment.ip_location || comment.region || comment.province || "").trim();
  const rawTime = String(comment.time || "").trim();
  if (explicitLocation || !rawTime) return { time: rawTime, location: explicitLocation };
  const compactDateMatch = rawTime.match(/^((?:\d{4}-)?\d{1,2}-\d{1,2})(\S+)$/);
  if (compactDateMatch) return { time: compactDateMatch[1], location: compactDateMatch[2] };
  const match = rawTime.match(/^(.+?)(北京|天津|上海|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆|香港|澳门|美国)$/);
  if (!match) return { time: rawTime, location: "" };
  return { time: match[1].trim(), location: match[2] };
}

export function formatCommentDate(value, now = new Date()) {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return raw;
  const [, year, month, day] = match;
  const normalized = `${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return Number(year) === now.getFullYear() ? normalized : `${normalized} ${year}`;
}

function commentMetaParts(comment = {}) {
  const { time, location } = splitCommentTimeLocation(comment);
  const parts = [];
  const date = formatCommentDate(time);
  if (date) parts.push(date);
  if (location && !comment.hideLocation) parts.push(location);
  return parts;
}

function renderCommentStat(kind, value) {
  const count = Number(value || 0);
  if (!count) return "";
  return `<span class="comment-stat"><span class="comment-stat-icon ${safeText(kind)}" aria-hidden="true"></span>${formatNumber(count)}</span>`;
}

function renderAuthorTag(comment = {}) {
  return comment.isAuthor ? `<span class="author-tag">作者</span>` : "";
}

function renderCommentItem(comment = {}) {
  const author = text(comment.author, "匿名");
  const body = safeText(comment.text || "");
  const metaParts = commentMetaParts(comment).map(safeText);
  const stats = [renderCommentStat("like", comment.likes), !comment.isReply ? renderCommentStat("reply", comment.replyCount) : ""].filter(Boolean).join("");
  if (comment.isReply) {
    const replyTarget = comment.replyTo ? ` 回复 ${safeText(comment.replyTo)}` : "";
    const suffix = metaParts.length ? ` · ${metaParts.join(" · ")}` : "";
    return `<div class="comment-item reply">
      <p class="comment-reply-meta"><span>${safeText(author)}${replyTarget}</span>${renderAuthorTag(comment)}${suffix}${stats ? ` · ${stats}` : ""}</p>
      <p class="comment-body">${body}</p>
    </div>`;
  }
  const suffix = metaParts.length ? ` · ${metaParts.join(" · ")}` : "";
  return `<div class="comment-item">
    <p class="comment-author"><span>${safeText(author)}</span>${renderAuthorTag(comment)}<span class="comment-meta">${suffix}${stats ? ` · ${stats}` : ""}</span></p>
    <p class="comment-body">${body}</p>
  </div>`;
}

function stripDuplicateTrailingHashtags(value) {
  const lines = String(value || "").split(/\r?\n/);
  while (lines.length && /^(\s*#\s*[\p{L}\p{N}_-]+[\s　]*)+$/u.test(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n").replace(/(?:\s+#[\p{L}\p{N}_-]+)+\s*$/u, "").trim();
}

function renderNoteContent(note = {}) {
  const parts = [];
  const tags = renderPlainTags(note.tags);
  if (tags) parts.push(tags);
  const cleanedContent = stripDuplicateTrailingHashtags(note.content);
  if (cleanedContent) parts.push(`<p>${safeText(cleanedContent)}</p>`);
  if (note.type === "video") {
    if (String(note.transcriptText || "").trim()) {
      const expanded = state.detailTranscriptExpanded;
      parts.push(`<div class="transcript-detail ${expanded ? "" : "collapsed"}">${safeText(note.transcriptText)}</div><button class="btn text transcript-toggle" type="button" data-action="toggleTranscript">${expanded ? "收起" : "展开"}</button>`);
    } else if (note.transcriptStatus === "failed") {
      parts.push(`<p>转写失败：${safeText(text(note.transcriptError, "未知原因"))}</p>`);
    }
  }
  return parts.length ? parts.join("") : "<p>暂无内容</p>";
}

function renderCommentsSection(note = {}, commentsState = {}) {
  const comments = Array.isArray(commentsState.comments) ? commentsState.comments : [];
  const { sourceCount, capturedCount } = commentCounts(note, commentsState);
  const status = commentStatusText(note, commentsState);
  const hasComments = capturedCount > 0 && comments.length > 0;
  const buttonLabel = sourceCount > capturedCount ? "查看已获取的全部评论" : "查看全部评论";
  const statusHtml = hasComments
    ? `<button class="comment-status-button" type="button" data-action="openCommentsModal">${safeText(status)}</button>`
    : `<p class="comment-empty">${safeText(status)}</p>`;
  if (!hasComments) return `<div class="comment-flow">${statusHtml}</div>`;

  const visibleCount = Math.min(collapsedCommentDisplayCount(), comments.length);
  const items = comments.slice(0, visibleCount).map(renderCommentItem).join("");
  const remaining = comments.length - visibleCount;
  const footer = remaining > 0
    ? `<button class="comment-more-button" type="button" data-action="openCommentsModal">... 还有 ${formatNumber(remaining)} 条评论，${safeText(buttonLabel)}</button>`
    : "";
  return `<div class="comment-flow">${statusHtml}<div class="comment-list">${items}</div>${footer}</div>`;
}

export function renderCommentsModalContent(note = {}, commentsState = {}) {
  const comments = Array.isArray(commentsState.comments) ? commentsState.comments : [];
  return `<div class="comment-flow">
    <p class="comment-status-button comments-modal-status">${safeText(commentStatusText(note, commentsState, { modal: true }))}</p>
    <div class="comment-list all-comments">${comments.map(renderCommentItem).join("")}</div>
  </div>`;
}

export function renderDetailMain(note = {}, commentsState = {}) {
  return `
    ${renderAnalysisCard("爆点分析", note.viralAnalysis, note.analysisMeta?.viralAnalysis)}
    <div class="detail-divider"></div>
    <section class="detail-section">${renderSectionTitle("笔记内容")}${renderNoteContent(note)}</section>
    ${renderAnalysisCard("内容分析", note.contentAnalysis, note.analysisMeta?.contentAnalysis)}
    <div class="detail-divider"></div>
    <section class="detail-section">${renderSectionTitle("评论内容")}${renderCommentsSection(note, commentsState)}</section>
    ${renderCommentAnalysisCard(note)}
    <section class="detail-section detail-remark-section">${renderSectionTitle("备注")}<textarea id="detailRemark" class="detail-remark-input" rows="5" aria-label="备注"></textarea></section>
  `;
}

export function renderDetailHeader(note = {}) {
  const keywords = text(note.captureKeyword, "—");
  const captureTime = text(note.captureTime || note.firstCaptureTime, "—");
  return `
    <div class="detail-title-row">
      <div>
        <h1>${safeText(text(note.title, "笔记详情"))}</h1>
        <p class="detail-meta">${safeText(text(note.accountName))} · ${safeText(text(note.publishDate))}</p>
      </div>
    </div>
    <div class="detail-metrics">
      ${renderMetric("icon-like.png", "点赞", note.likes)}
      ${renderMetric("icon-collect.png", "收藏", note.collects)}
      ${renderMetric("icon-comment.png", "评论", note.comments)}
    </div>
    <div class="detail-header-actions">
      ${note.url ? `<a class="btn primary" href="${safeText(note.url)}" target="_blank" rel="noreferrer" data-action="openSource"><span class="external-icon" aria-hidden="true"></span>打开小红书</a>` : ""}
      <button class="btn" type="button" data-action="detailFavorite"><span class="good-note-icon ${note.favorite ? "active" : ""}" aria-hidden="true"></span>${safeText(goodNoteLabel(note))}</button>
    </div>
    <p class="detail-capture">抓取关键词：${safeText(keywords)} · 抓取时间：${safeText(captureTime)} · 爆款等级：${safeText(text(note.viralLevel))} · 爆款分：${safeText(text(note.viralScore))}</p>
  `;
}

function detailImages(note = {}) {
  return noteImages(note);
}

function renderMediaAnalysis(note = {}) {
  const title = note.type === "video" ? "封面分析" : "图片分析";
  return renderAnalysisCard(title, note.imageAnalysis, note.analysisMeta?.imageAnalysis);
}

export function renderDetailMedia(note = {}) {
  const id = noteId(note);
  const images = detailImages(note);
  const currentIndex = Math.min(state.detailImageIndex || 0, Math.max(images.length - 1, 0));
  const currentImage = images[currentIndex] || "";
  if (note.type === "video") {
    const cover = currentImage || firstImage(note);
    return `<div class="detail-media-stack">
      <button class="media-preview-frame video-preview" type="button" data-action="openMedia" data-kind="video" data-id="${safeText(id)}">
        ${cover ? `<img src="${safeText(cover)}" alt="${safeText(text(note.title, "视频封面"))}" />` : ""}
        <span class="video-overlay" aria-hidden="true"><img src="./icons/icon-play.png" alt="" /></span>
      </button>
      ${renderMediaAnalysis(note)}
    </div>`;
  }
  const navClass = images.length > 1 ? " media-nav-visible" : "";
  return `<div class="detail-media-stack">
    <div class="media-preview-frame image-preview${navClass}"${currentImage ? ` data-action="openMedia" data-kind="image" data-id="${safeText(id)}"` : ""}>
      ${currentImage ? `<button class="media-preview-button" type="button" data-action="openMedia" data-kind="image" data-id="${safeText(id)}"><img src="${safeText(currentImage)}" alt="${safeText(text(note.title, "笔记图片"))}" /></button>` : `<span>暂无图片</span>`}
      ${images.length > 1 ? `<button class="media-rail-nav prev" type="button" data-action="detailImagePrev" aria-label="上一张"><img src="./icons/icon-arrow-left.png" alt="" /></button><button class="media-rail-nav next" type="button" data-action="detailImageNext" aria-label="下一张"><img src="./icons/icon-arrow-right.png" alt="" /></button>` : ""}
      <span class="media-page">${images.length ? `${currentIndex + 1}/${images.length}` : "0/0"}</span>
    </div>
    ${renderMediaAnalysis(note)}
  </div>`;
}

function renderKeywordTags(value) {
  const labels = keywordLabels(value);
  if (!labels.length) return "";
  return `<div class="tags"${tooltipAttr(labels.join(" "))}>${labels.map((label) => `<span class="tag">${safeText(label)}</span>`).join("")}</div>`;
}

export function renderTags(value) {
  const labels = listValues(value);
  if (!labels.length) return `<span class="tag-placeholder">此笔记无标签</span>`;
  return `<div class="tags"${tooltipAttr(labels.join(" "))}>${labels.map((label) => `<span class="tag">${safeText(label)}</span>`).join("")}</div>`;
}

function renderThumb(note) {
  const images = noteImages(note);
  const image = images[0];
  if (!image) {
    return `<div class="thumbs" data-action="gallery" data-id="${safeText(noteId(note))}"><span class="thumb-count">0 张</span></div>`;
  }
  return `<div class="thumbs" data-action="gallery" data-id="${safeText(noteId(note))}">
    <img class="thumb" src="${safeText(image)}" alt="${safeText(text(note.title, "笔记图片"))}" loading="lazy" />
    <span class="thumb-count">${images.length || 1} 张</span>
  </div>`;
}

function renderRowActions(note, id) {
  const transcribeAnalyze = note.type === "video"
    ? `<button class="btn text" type="button" data-action="transcribeAnalyze" data-id="${safeText(id)}">转写并分析</button>`
    : "";
  return `${transcribeAnalyze}<button class="btn text danger-link" type="button" data-action="deleteNote" data-id="${safeText(id)}">删除</button>`;
}

function render() {
  const rows = filterAndSortNotes(notes, state);
  document.querySelector("#totalText").textContent = `共 ${rows.length} 条`;
  document.querySelector("#noteTable")?.classList.toggle("video-mode", state.tab === "video");
  renderTable(rows);
  renderMobile(rows);
  renderTranscriptionToast();
}

function renderTable(rows) {
  const tbody = document.querySelector("#noteTableBody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="${state.tab === "video" ? 19 : 18}"><div class="empty-video" style="display:flex"><div><strong>暂时没有匹配笔记</strong><span>换个关键词或筛选条件试试。</span></div></div></td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map((note) => {
    const id = noteId(note);
    return `
      <tr class="clickable-row" data-action="detail" data-id="${safeText(id)}">
        <td>
          <button class="favorite-btn ${note.favorite ? "active" : ""}" type="button" data-action="favorite" data-id="${safeText(id)}" aria-label="${safeText(goodNoteAriaLabel(note))}"></button>
        </td>
        <td>${renderThumb(note)}</td>
        <td><a class="title-link" href="${safeText(noteUrl(id))}" data-action="detail" data-id="${safeText(id)}"${tooltipAttr(note.title)}>${safeText(text(note.title, "未命名笔记"))}</a></td>
        <td${tooltipAttr(note.publishDate)}>${safeText(text(note.publishDate))}</td>
        <td${tooltipAttr(note.accountName)}>${safeText(text(note.accountName))}</td>
        <td class="metric">${formatNumber(note.likes)}</td>
        <td class="metric">${formatNumber(note.collects)}</td>
        <td class="metric">${formatNumber(note.comments)}</td>
        <td><div class="clamp"${tooltipAttr(note.content)}>${safeText(text(note.content, ""))}</div></td>
        <td class="video-transcript-col"><div class="clamp"${tooltipAttr(transcriptText(note))}>${safeText(transcriptText(note))}</div></td>
        <td>${renderTags(note.tags)}</td>
        <td><div class="clamp"${tooltipAttr(note.imageAnalysis)}>${safeText(text(note.imageAnalysis, ""))}</div></td>
        <td><div class="clamp"${tooltipAttr(note.contentAnalysis)}>${safeText(text(note.contentAnalysis, ""))}</div></td>
        <td><div class="clamp"${tooltipAttr(note.commentAnalysis)}>${safeText(text(note.commentAnalysis, ""))}</div></td>
        <td><div class="clamp"${tooltipAttr(note.viralAnalysis)}>${safeText(text(note.viralAnalysis, ""))}</div></td>
        <td><div class="clamp"${tooltipAttr(note.remark)}>${safeText(text(note.remark, ""))}</div></td>
        <td>${renderKeywordTags(note.captureKeyword)}</td>
        <td${tooltipAttr(note.captureTime || note.firstCaptureTime)}>${safeText(text(note.captureTime || note.firstCaptureTime))}</td>
        <td class="sticky-action action-cell">${renderRowActions(note, id)}</td>
      </tr>
    `;
  }).join("");
}

function renderMobile(rows) {
  const list = document.querySelector("#mobileList");
  if (!rows.length) {
    list.innerHTML = `<div class="empty-video" style="display:flex"><div><strong>暂时没有匹配笔记</strong><span>换个关键词或筛选条件试试。</span></div></div>`;
    return;
  }
  list.innerHTML = rows.map((note) => {
    const id = noteId(note);
    return `
      <article class="note-card clickable-card" data-action="detail" data-id="${safeText(id)}">
        ${renderThumb(note)}
        <div>
          <h3><a href="${safeText(noteUrl(id))}" data-action="detail" data-id="${safeText(id)}"${tooltipAttr(note.title)}>${safeText(text(note.title, "未命名笔记"))}</a></h3>
          <div class="card-meta">${safeText(text(note.accountName))} · ${safeText(text(note.publishDate))}</div>
          <div class="card-meta">赞 ${formatNumber(note.likes)} · 藏 ${formatNumber(note.collects)} · 评 ${formatNumber(note.comments)}</div>
          ${renderTags(listValues(note.tags).slice(0, 3))}
          <div class="card-actions">
            <button class="favorite-btn ${note.favorite ? "active" : ""}" type="button" data-action="favorite" data-id="${safeText(id)}" aria-label="${safeText(goodNoteAriaLabel(note))}"></button>
            <span class="status ${isAnalyzed(note) ? "" : "empty"}">${isAnalyzed(note) ? "已分析" : "待分析"}</span>
            ${renderRowActions(note, id)}
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function findResearchNote(id) {
  return researchNotes.find((item) => researchNoteId(item) === id || item.id === id);
}

function renderResearchThumb(note) {
  const image = firstResearchImage(note);
  if (!image) return `<div class="thumbs"><span class="thumb-count">0 张</span></div>`;
  return `<div class="thumbs" data-action="researchGallery" data-id="${safeText(researchNoteId(note))}">
    <img class="thumb" src="${safeText(image)}" alt="${safeText(text(note.title, "调研资料图片"))}" loading="lazy" />
    <span class="thumb-count">${researchImages(note).length || 1} 张</span>
  </div>`;
}

function renderResearchRowActions(note, id) {
  const primary = note.type === "video"
    ? `<button class="btn text" type="button" data-action="researchTranscribeSummarize" data-id="${safeText(id)}">${note.researchSummary ? "重新总结" : "转写并总结"}</button>`
    : `<button class="btn text" type="button" data-action="researchSummarize" data-id="${safeText(id)}">${note.researchSummary ? "重新总结" : "生成 AI 总结"}</button>`;
  return `${primary}<button class="btn text danger-link" type="button" data-action="deleteResearchNote" data-id="${safeText(id)}">删除</button>`;
}

function renderResearch() {
  const rows = filterAndSortResearchNotes(researchNotes, {
    tab: state.researchTab,
    search: state.researchSearch,
    importantFilter: state.importantFilter,
    sortField: state.researchSortField,
    sortDirection: state.researchSortDirection
  });
  document.querySelector("#researchTotalText").textContent = `共 ${rows.length} 条`;
  const tbody = document.querySelector("#researchTableBody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="16"><div class="empty-video" style="display:flex"><div><strong>暂时没有调研资料</strong><span>让婶子先做一轮工作调研后，这里会显示结果。</span></div></div></td></tr>`;
    document.querySelector("#researchMobileList").innerHTML = "";
    return;
  }
  tbody.innerHTML = rows.map((note) => {
    const id = researchNoteId(note);
    return `<tr class="clickable-row" data-action="researchDetail" data-id="${safeText(id)}">
      <td><button class="favorite-btn ${note.important ? "active" : ""}" type="button" data-action="researchImportant" data-id="${safeText(id)}" aria-label="${safeText(importantResearchAriaLabel(note))}"></button></td>
      <td>${renderResearchThumb(note)}</td>
      <td><a class="title-link" href="${safeText(researchDetailUrl(id))}" data-action="researchDetail" data-id="${safeText(id)}"${tooltipAttr(note.title)}>${safeText(text(note.title, "未命名资料"))}</a></td>
      <td${tooltipAttr(note.publishDate)}>${safeText(text(note.publishDate))}</td>
      <td${tooltipAttr(note.accountName)}>${safeText(text(note.accountName))}</td>
      <td class="metric">${formatNumber(note.likes)}</td>
      <td class="metric">${formatNumber(note.collects)}</td>
      <td class="metric">${formatNumber(note.comments)}</td>
      <td><div class="clamp"${tooltipAttr(note.content)}>${safeText(text(note.content, ""))}</div></td>
      <td class="video-transcript-col"><div class="clamp"${tooltipAttr(researchTranscriptText(note))}>${safeText(researchTranscriptText(note))}</div></td>
      <td>${renderTags(note.tags)}</td>
      <td><div class="clamp"${tooltipAttr(note.researchSummary)}>${safeText(text(note.researchSummary, ""))}</div></td>
      <td><div class="clamp"${tooltipAttr(note.remark)}>${safeText(text(note.remark, ""))}</div></td>
      <td>${renderKeywordTags(note.captureKeyword)}</td>
      <td${tooltipAttr(note.captureTime || note.firstCaptureTime)}>${safeText(text(note.captureTime || note.firstCaptureTime))}</td>
      <td class="sticky-action action-cell">${renderResearchRowActions(note, id)}</td>
    </tr>`;
  }).join("");
  document.querySelector("#researchMobileList").innerHTML = rows.map((note) => {
    const id = researchNoteId(note);
    return `<article class="note-card clickable-card" data-action="researchDetail" data-id="${safeText(id)}">
      ${renderResearchThumb(note)}
      <div>
        <h3><a href="${safeText(researchDetailUrl(id))}" data-action="researchDetail" data-id="${safeText(id)}"${tooltipAttr(note.title)}>${safeText(text(note.title, "未命名资料"))}</a></h3>
        <div class="card-meta">${safeText(text(note.accountName))} · ${safeText(text(note.publishDate))}</div>
        <div class="card-meta">赞 ${formatNumber(note.likes)} · 藏 ${formatNumber(note.collects)} · 评 ${formatNumber(note.comments)}</div>
        ${renderTags(listValues(note.tags).slice(0, 3))}
        <div class="card-actions">
          <button class="favorite-btn ${note.important ? "active" : ""}" type="button" data-action="researchImportant" data-id="${safeText(id)}" aria-label="${safeText(importantResearchAriaLabel(note))}"></button>
          <span class="status ${note.researchSummary ? "" : "empty"}">${note.researchSummary ? "已总结" : "待总结"}</span>
          ${renderResearchRowActions(note, id)}
        </div>
      </div>
    </article>`;
  }).join("");
}

function openModal(id) {
  document.querySelector(`#${id}`)?.classList.add("open");
}

function closeModal(id) {
  document.querySelector(`#${id}`)?.classList.remove("open");
}

function findNote(id) {
  return notes.find((item) => sameNote(item, id));
}

function replaceNote(updated) {
  notes = notes.map((note) => (sameNote(note, updated) ? updated : note));
}

async function patchNote(note, body) {
  const updated = await api(`/api/notes/${encodeURIComponent(noteId(note))}`, {
    method: "PATCH",
    body
  });
  replaceNote(updated);
  if (state.view === "detail" && sameNote(updated, state.detailId)) {
    renderDetailShell(updated);
  } else {
    render();
  }
  return updated;
}

async function toggleFavorite(id) {
  const note = findNote(id);
  if (!note) return;
  try {
    await patchNote(note, { favorite: !note.favorite });
  } catch (error) {
    showToast(`好笔记更新失败：${error.message}`);
  }
}

async function toggleDetailFavorite() {
  const note = findNote(state.detailId);
  if (!note) return;
  const previous = { ...note };
  note.favorite = !note.favorite;
  replaceNote(note);
  renderDetailShell(note);
  try {
    await patchNote(previous, { favorite: note.favorite });
  } catch (error) {
    replaceNote(previous);
    renderDetailShell(previous);
    showToast(`好笔记更新失败：${error.message}`);
  }
}

async function saveDetailRemark() {
  const note = findNote(state.detailId);
  if (!note) return;
  try {
    const updated = await patchNote(note, { remark: state.detailRemarkDraft.trim() });
    state.detailRemarkSaved = updated.remark || "";
    state.detailRemarkDraft = updated.remark || "";
    renderDetailShell(updated);
    showToast("已保存备注");
  } catch (error) {
    showToast(`保存失败：${error.message}`);
  }
}

async function transcribeAnalyze(id) {
  const note = findNote(id);
  if (!note) return;
  const hasTranscript = note.transcriptStatus === "success" && String(note.transcriptText || "").trim();
  showToast(hasTranscript ? "已有逐字稿，正在重新分析" : `正在转写并分析：${text(note.title, "未命名视频")}`);
  try {
    const result = await api(`/api/notes/${encodeURIComponent(id)}/transcribe-analyze`, {
      method: "POST"
    });
    replaceNote(result.note);
    render();
    showToast(result.transcriptionSkipped ? "已用现有逐字稿重新分析" : "已完成转写并分析");
  } catch (error) {
    showToast(`转写并分析失败：${error.message}`);
  }
}

function openDeleteConfirm(id) {
  const note = findNote(id);
  if (!note) return;
  deletingId = id;
  openModal("deleteConfirmModal");
  setTimeout(() => document.querySelector("#confirmDeleteBtn")?.focus(), 0);
}

async function confirmDeleteNote() {
  const note = findNote(deletingId);
  if (!note) return;
  try {
    await api(`/api/notes/${encodeURIComponent(noteId(note))}`, {
      method: "DELETE"
    });
    notes = notes.filter((item) => !sameNote(item, note));
    deletingId = "";
    closeModal("deleteConfirmModal");
    if (state.view === "detail" && sameNote(note, state.detailId)) {
      state.detailRemarkDraft = "";
      state.detailRemarkSaved = "";
      showListView({ restoreScroll: true });
    } else {
      render();
    }
    showToast("已删除笔记");
  } catch (error) {
    showToast(`删除失败：${error.message}`);
  }
}

function replaceResearchNote(updated) {
  researchNotes = researchNotes.map((note) => (researchNoteId(note) === researchNoteId(updated) ? updated : note));
}

async function patchResearchNote(note, body) {
  const updated = await api(`/api/research-notes/${encodeURIComponent(researchNoteId(note))}`, {
    method: "PATCH",
    body
  });
  replaceResearchNote(updated);
  if (state.view === "researchDetail" && researchNoteId(updated) === state.researchDetailId) {
    renderResearchDetailShell(updated);
  } else {
    renderResearch();
  }
  return updated;
}

async function toggleResearchImportant(id) {
  const note = findResearchNote(id);
  if (!note) return;
  try {
    await patchResearchNote(note, { important: !note.important });
  } catch (error) {
    showToast(`重点资料更新失败：${error.message}`);
  }
}

async function toggleResearchDetailImportant() {
  const note = findResearchNote(state.researchDetailId);
  if (!note) return;
  try {
    await patchResearchNote(note, { important: !note.important });
  } catch (error) {
    showToast(`重点资料更新失败：${error.message}`);
  }
}

async function saveResearchDetailRemark() {
  const note = findResearchNote(state.researchDetailId);
  if (!note) return;
  try {
    const updated = await patchResearchNote(note, { remark: state.researchDetailRemarkDraft.trim() });
    state.researchDetailRemarkSaved = updated.remark || "";
    state.researchDetailRemarkDraft = updated.remark || "";
    renderResearchDetailShell(updated);
    showToast("已保存备注");
  } catch (error) {
    showToast(`保存失败：${error.message}`);
  }
}

async function summarizeResearch(id, transcribe = false) {
  const note = findResearchNote(id);
  if (!note) return;
  const path = transcribe ? "transcribe-summarize" : "summarize";
  showToast(transcribe ? `正在转写并总结：${text(note.title, "未命名资料")}` : `正在生成 AI 总结：${text(note.title, "未命名资料")}`);
  try {
    const result = await api(`/api/research-notes/${encodeURIComponent(id)}/${path}`, { method: "POST" });
    replaceResearchNote(result.note);
    if (state.view === "researchDetail" && state.researchDetailId === id) renderResearchDetailShell(result.note);
    else renderResearch();
    showToast("AI 总结已更新");
  } catch (error) {
    showToast(`AI 总结失败：${error.message}`);
  }
}

async function deleteResearchNote(id) {
  const note = findResearchNote(id);
  if (!note) return;
  if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm("确定删除这条调研资料吗？")) return;
  try {
    await api(`/api/research-notes/${encodeURIComponent(researchNoteId(note))}`, { method: "DELETE" });
    researchNotes = researchNotes.filter((item) => researchNoteId(item) !== researchNoteId(note));
    if (state.view === "researchDetail" && state.researchDetailId === researchNoteId(note)) {
      state.researchDetailId = "";
      showResearchListView({ restoreScroll: true });
    } else {
      renderResearch();
    }
    showToast("已删除资料");
  } catch (error) {
    showToast(`删除失败：${error.message}`);
  }
}

function hasUnsavedDetailRemark() {
  return (
    (state.view === "detail" && state.detailRemarkDraft !== state.detailRemarkSaved)
    || (state.view === "researchDetail" && state.researchDetailRemarkDraft !== state.researchDetailRemarkSaved)
  );
}

function confirmLeaveDetailIfDirty() {
  if (!hasUnsavedDetailRemark()) return true;
  if (typeof window === "undefined" || typeof window.confirm !== "function") return true;
  return window.confirm("备注还没保存，确定离开吗？");
}

function syncUrlForDetail(id) {
  if (typeof window === "undefined" || !window.history?.pushState) return;
  window.history.pushState(null, "", noteUrl(id));
}

function syncUrlForResearchDetail(id) {
  if (typeof window === "undefined" || !window.history?.pushState) return;
  window.history.pushState(null, "", researchDetailUrl(id));
}

function clearDetailUrl() {
  if (typeof window === "undefined" || !window.history?.pushState) return;
  window.history.pushState(null, "", "/");
}

function syncNav(activeId) {
  state.activeNav = activeId;
  document.querySelectorAll("[data-nav]").forEach((item) => {
    item.classList.toggle("active", item.dataset.nav === activeId);
  });
}

function setView(view) {
  state.view = view;
  document.querySelector("#listView").hidden = view !== "list";
  document.querySelector("#researchView").hidden = view !== "research";
  document.querySelector("#detailView").hidden = view !== "detail";
  document.querySelector("#researchDetailView").hidden = view !== "researchDetail";
  document.querySelector("#emptyView").hidden = view !== "empty";
}

function renderDetailShell(note) {
  document.querySelector("#detailHeader").innerHTML = renderDetailHeader(note);
  const commentsState = state.commentsByNoteId?.[noteId(note)] || { status: "missing", comments: [], count: 0, message: "暂无评论快照" };
  document.querySelector("#detailMain").innerHTML = renderDetailMain(note, commentsState);
  const remark = document.querySelector("#detailRemark");
  if (remark) {
    remark.value = state.detailRemarkDraft;
    remark.addEventListener("input", (event) => {
      state.detailRemarkDraft = event.currentTarget.value;
    });
  }
  document.querySelector("#detailMedia").innerHTML = renderDetailMedia(note);
}

function renderResearchDetailHeader(note = {}) {
  const keywords = text(note.captureKeyword, "—");
  const captureTime = text(note.captureTime || note.firstCaptureTime, "—");
  return `<div class="detail-title-row">
    <div>
      <h1>${safeText(text(note.title, "资料详情"))}</h1>
      <p class="detail-meta">${safeText(text(note.accountName))} · ${safeText(text(note.publishDate))}</p>
    </div>
  </div>
  <div class="detail-metrics">
    ${renderMetric("icon-like.png", "点赞", note.likes)}
    ${renderMetric("icon-collect.png", "收藏", note.collects)}
    ${renderMetric("icon-comment.png", "评论", note.comments)}
  </div>
  <div class="detail-header-actions">
    ${note.url ? `<a class="btn primary" href="${safeText(note.url)}" target="_blank" rel="noreferrer" data-action="openSource"><span class="external-icon" aria-hidden="true"></span>打开小红书</a>` : ""}
    <button class="btn" type="button" data-action="researchDetailImportant"><span class="good-note-icon ${note.important ? "active" : ""}" aria-hidden="true"></span>${safeText(importantResearchLabel(note))}</button>
  </div>
  <p class="detail-capture">抓取关键词：${safeText(keywords)} · 抓取时间：${safeText(captureTime)}</p>`;
}

function renderResearchDetailShell(note) {
  document.querySelector("#researchDetailHeader").innerHTML = renderResearchDetailHeader(note);
  document.querySelector("#researchDetailMain").innerHTML = renderResearchDetailMain(note);
  document.querySelector("#researchDetailMedia").innerHTML = renderResearchDetailMedia(note, state.researchDetailImageIndex);
  const remark = document.querySelector("#researchDetailRemark");
  if (remark) {
    remark.value = state.researchDetailRemarkDraft;
    remark.addEventListener("input", (event) => {
      state.researchDetailRemarkDraft = event.currentTarget.value;
    });
  }
}

async function loadCommentsForDetail(id) {
  if (!id) return;
  if (state.commentsByNoteId[id]) {
    const note = findNote(id);
    if (note && state.view === "detail" && state.detailId === id) renderDetailShell(note);
    return;
  }
  state.commentsByNoteId[id] = { status: "loading", count: 0, comments: [] };
  const loadingNote = findNote(id);
  if (loadingNote && state.view === "detail" && state.detailId === id) renderDetailShell(loadingNote);
  try {
    state.commentsByNoteId[id] = await api(`/api/notes/${encodeURIComponent(id)}/comments`);
  } catch (error) {
    state.commentsByNoteId[id] = { status: "failed", count: 0, comments: [], message: error.message };
  }
  const note = findNote(id);
  if (note && state.view === "detail" && state.detailId === id) renderDetailShell(note);
}

async function loadVideoForDetail(id) {
  const note = findNote(id);
  if (!note || note.type !== "video" || state.videoByNoteId[id]) return;
  state.videoByNoteId[id] = { status: "loading" };
  try {
    state.videoByNoteId[id] = await api(`/api/notes/${encodeURIComponent(id)}/video`);
  } catch (error) {
    state.videoByNoteId[id] = { status: "failed", message: error.message };
  }
  if (state.mediaModal.open && state.mediaModal.noteId === id) renderMediaModal();
}

async function loadResearchVideoForDetail(id) {
  const note = findResearchNote(id);
  if (!note || note.type !== "video" || state.researchVideoByNoteId[id]) return;
  state.researchVideoByNoteId[id] = { status: "loading" };
  try {
    state.researchVideoByNoteId[id] = await api(`/api/research-notes/${encodeURIComponent(id)}/video`);
  } catch (error) {
    state.researchVideoByNoteId[id] = { status: "failed", message: error.message };
  }
  if (state.mediaModal.open && state.mediaModal.noteId === id && state.mediaModal.research) renderMediaModal();
}

function openCommentsModal() {
  const note = findNote(state.detailId);
  if (!note) return;
  const commentsState = state.commentsByNoteId?.[noteId(note)] || { status: "missing", comments: [], count: 0 };
  const subtitle = document.querySelector("#commentsModalSubtitle");
  const body = document.querySelector("#commentsModalBody");
  if (!subtitle || !body) return;
  subtitle.textContent = "";
  subtitle.hidden = true;
  body.innerHTML = renderCommentsModalContent(note, commentsState);
  openModal("commentsModal");
}

export function startMediaPlayback(root = document) {
  root.querySelectorAll("#mediaStage video").forEach((video) => {
    const playback = video.play?.();
    if (playback?.catch) playback.catch(() => {});
  });
}

function openMediaModal(kind, id, index = state.detailImageIndex || 0) {
  state.mediaModal = { open: true, kind, noteId: id, index, research: false };
  openModal("mediaModal");
  renderMediaModal();
  if (kind === "video") loadVideoForDetail(id);
}

function openResearchMediaModal(kind, id, index = state.researchDetailImageIndex || 0) {
  state.mediaModal = { open: true, kind, noteId: id, index, research: true };
  openModal("mediaModal");
  renderMediaModal();
  if (kind === "video") loadResearchVideoForDetail(id);
}

export function stopMediaPlayback(root = document) {
  root.querySelectorAll("#mediaStage video").forEach((video) => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  });
}

function closeMediaModal() {
  stopMediaPlayback();
  state.mediaModal.open = false;
  closeModal("mediaModal");
}

function renderMediaModal() {
  const note = state.mediaModal.research ? findResearchNote(state.mediaModal.noteId) : findNote(state.mediaModal.noteId);
  const stage = document.querySelector("#mediaStage");
  const index = document.querySelector("#mediaIndex");
  const title = document.querySelector("#mediaTitle");
  const navButtons = document.querySelectorAll("#mediaModal .media-nav");
  if (!note || !stage || !index) return;
  if (title) title.textContent = text(note.title, "查看素材");
  if (state.mediaModal.kind === "video") {
    navButtons.forEach((button) => { button.hidden = true; });
    const currentId = state.mediaModal.research ? researchNoteId(note) : noteId(note);
    const video = state.mediaModal.research
      ? state.researchVideoByNoteId[currentId] || { status: "loading" }
      : state.videoByNoteId[currentId] || { status: "loading" };
    const transcript = String(note.transcriptText || "").trim();
    const transcriptPanel = `<aside class="media-transcript-panel"><h3>视频逐字稿</h3><div>${safeText(transcript || (state.mediaModal.research ? researchTranscriptText(note) : transcriptText(note)))}</div></aside>`;
    if (video.status === "success") {
      const warning = [".mov", ".m4v"].includes(video.extension) ? `<p class="media-warning">${safeText(videoUnsupportedMessage(video.extension))}</p>` : "";
      stage.innerHTML = `<div class="media-video-layout"><div class="media-video-pane">${warning}<video class="media-modal-object" controls autoplay playsinline src="${safeText(video.src)}"></video></div>${transcriptPanel}</div>`;
      index.textContent = "";
      startMediaPlayback();
      return;
    }
    const message = video.status === "missing" ? videoMissingMessage() : text(video.message, "正在查找本地视频文件");
    stage.innerHTML = `<div class="media-video-layout"><div class="media-message"><p>${safeText(message)}</p>${note.url ? `<a class="btn primary" href="${safeText(note.url)}" target="_blank" rel="noreferrer">打开小红书</a>` : ""}</div>${transcriptPanel}</div>`;
    index.textContent = "";
    return;
  }
  const images = state.mediaModal.research ? researchImages(note) : detailImages(note);
  const imageIndex = Math.min(state.mediaModal.index || 0, Math.max(images.length - 1, 0));
  const image = images[imageIndex] || "";
  navButtons.forEach((button) => { button.hidden = images.length <= 1; });
  stage.innerHTML = image ? `<img class="media-modal-object" src="${safeText(image)}" alt="${safeText(text(note.title, "笔记图片"))}" />` : `<div class="media-message"><p>暂无图片</p></div>`;
  index.textContent = images.length ? `${imageIndex + 1} / ${images.length}` : "0 / 0";
}

function moveMedia(step) {
  const note = state.mediaModal.research ? findResearchNote(state.mediaModal.noteId) : findNote(state.mediaModal.noteId);
  if (!note || state.mediaModal.kind !== "image") return;
  const images = state.mediaModal.research ? researchImages(note) : detailImages(note);
  state.mediaModal.index = wrappedMediaIndex(state.mediaModal.index, step, images.length);
  renderMediaModal();
}

function showDetailView(id, { pushUrl = true } = {}) {
  const note = findNote(id);
  if (!note) return;
  state.listScrollY = window.scrollY || 0;
  state.detailId = id;
  state.detailRemarkDraft = note.remark || "";
  state.detailRemarkSaved = note.remark || "";
  state.detailImageIndex = 0;
  state.detailTranscriptExpanded = false;
  state.commentDisplayCount = collapsedCommentDisplayCount();
  syncNav("notes");
  setView("detail");
  renderDetailShell(note);
  loadCommentsForDetail(id);
  loadVideoForDetail(id);
  if (pushUrl) syncUrlForDetail(id);
}

function showResearchDetailView(id, { pushUrl = true } = {}) {
  const note = findResearchNote(id);
  if (!note) return;
  state.researchListScrollY = window.scrollY || 0;
  state.researchDetailId = id;
  state.researchDetailRemarkDraft = note.remark || "";
  state.researchDetailRemarkSaved = note.remark || "";
  state.researchDetailImageIndex = 0;
  syncNav("research");
  setView("researchDetail");
  renderResearchDetailShell(note);
  loadResearchVideoForDetail(id);
  if (pushUrl) syncUrlForResearchDetail(id);
}

function openDetail(id) {
  showDetailView(id);
}

function openResearchDetail(id) {
  showResearchDetailView(id);
}

function showListView({ restoreScroll = true, clearUrl = true } = {}) {
  if (!confirmLeaveDetailIfDirty()) return;
  state.detailId = "";
  syncNav("notes");
  setView("list");
  if (clearUrl) clearDetailUrl();
  render();
  if (restoreScroll && typeof window !== "undefined") {
    requestAnimationFrame(() => window.scrollTo(0, state.listScrollY || 0));
  }
}

function showResearchListView({ restoreScroll = true, clearUrl = true } = {}) {
  if (!confirmLeaveDetailIfDirty()) return;
  state.researchDetailId = "";
  syncNav("research");
  setView("research");
  if (clearUrl) clearDetailUrl();
  renderResearch();
  if (restoreScroll && typeof window !== "undefined") {
    requestAnimationFrame(() => window.scrollTo(0, state.researchListScrollY || 0));
  }
}

function showEmptyView(navId) {
  if (!confirmLeaveDetailIfDirty()) return;
  syncNav(navId);
  setView("empty");
  document.querySelector("#emptyTitle").textContent = NAV_LABELS[navId] || "";
  clearDetailUrl();
}

function switchNav(navId) {
  if (navId === "notes") {
    showListView({ restoreScroll: true });
    return;
  }
  if (navId === "research") {
    showResearchListView({ restoreScroll: true });
    return;
  }
  showEmptyView(navId);
}

function detailSection(title, body, bodyClass = "") {
  const isTranscript = bodyClass.includes("transcript-detail");
  const button = isTranscript ? `<button class="btn text transcript-toggle" type="button" data-action="toggleTranscript">展开</button>` : "";
  return `<div class="detail-section"><h3>${safeText(title)}</h3><p class="${safeText(bodyClass)}">${safeText(body)}</p>${button}</div>`;
}

function promptFromConfig(key) {
  if (key === "viralDefinition") {
    return analysisConfig?.viralDefinition?.customDefinition || DEFAULT_PROMPTS.viralDefinition;
  }
  const ruleKey = {
    imageAnalysis: "image",
    contentAnalysis: "content",
    commentAnalysis: "comment",
    viralAnalysis: "viral"
  }[key];
  return analysisConfig?.analysisRules?.[ruleKey] || DEFAULT_PROMPTS[key];
}

function syncConfigForm() {
  document.querySelector("#viralDefinitionPrompt").value = promptFromConfig("viralDefinition");
  document.querySelector("#imagePrompt").value = promptFromConfig("imageAnalysis");
  document.querySelector("#contentPrompt").value = promptFromConfig("contentAnalysis");
  document.querySelector("#commentPrompt").value = promptFromConfig("commentAnalysis");
  document.querySelector("#viralPrompt").value = promptFromConfig("viralAnalysis");
}

async function saveConfigRules() {
  const next = JSON.parse(JSON.stringify(analysisConfig || {}));
  next.viralDefinition = {
    ...(next.viralDefinition || {}),
    customDefinition: document.querySelector("#viralDefinitionPrompt").value.trim()
  };
  next.analysisRules = {
    ...(next.analysisRules || {}),
    image: document.querySelector("#imagePrompt").value.trim(),
    content: document.querySelector("#contentPrompt").value.trim(),
    comment: document.querySelector("#commentPrompt").value.trim(),
    viral: document.querySelector("#viralPrompt").value.trim()
  };
  try {
    analysisConfig = await api("/api/config", { method: "POST", body: next });
    closeModal("configModal");
    showToast("已保存抓取规则");
  } catch (error) {
    showToast(`配置保存失败：${error.message}`);
  }
}

async function requestEmergencyStop() {
  const button = document.querySelector("#emergencyStopBtn");
  if (button) button.disabled = true;
  try {
    await api("/api/emergency-stop", {
      method: "POST",
      body: { reason: "用户点击网页端紧急停止" }
    });
    tasks = await api("/api/tasks");
    renderTaskList();
    showToast("已经让大绿婶停下来了，先别继续刷小红书。");
  } catch (error) {
    showToast(`停止失败：${error.message}`);
  } finally {
    if (button) button.disabled = false;
  }
}

function switchConfigTab(tabName) {
  document.querySelectorAll(".config-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.configTab === tabName);
  });
  document.querySelector("#captureConfigPanel").classList.toggle("active", tabName === "capture");
  document.querySelector("#analysisConfigPanel").classList.toggle("active", tabName === "analysis");
}

function openGallery(id) {
  const note = findNote(id);
  if (!note) return;
  openMediaModal(note.type === "video" ? "video" : "image", id, 0);
}

function updateGallery() {
  const image = state.galleryImages?.[state.galleryIndex] || "";
  const preview = document.querySelector("#previewImage");
  const index = document.querySelector("#imageIndex");
  if (preview) preview.src = image;
  if (index) index.textContent = state.galleryImages?.length ? `${state.galleryIndex + 1} / ${state.galleryImages.length}` : "0 / 0";
}

function moveGallery(step) {
  if (!state.galleryImages?.length) return;
  state.galleryIndex = (state.galleryIndex + step + state.galleryImages.length) % state.galleryImages.length;
  updateGallery();
}

function renderTaskList() {
  const root = document.querySelector("#taskList");
  if (!root) return;
  const allTasks = [...tasks, ...researchTasks];
  if (!allTasks.length) {
    root.innerHTML = `<div class="empty-video" style="display:flex"><div><strong>暂无任务</strong><span>让婶子先抓一轮后，这里会显示任务记录。</span></div></div>`;
    return;
  }
  const sorted = allTasks.sort((a, b) => dateValue(b.startedAt) - dateValue(a.startedAt));
  root.innerHTML = sorted.map((task) => {
    const summary = task.summary || {};
    const isResearch = task.type === "work_research";
    return `<article class="task-card">
      <header><span>${safeText(text(task.taskId, "未知任务"))}</span><span>${safeText(taskStatusLabel(task.status))}</span></header>
      <p>${isResearch ? "调研目标" : "关键词"}：${safeText(text(isResearch ? task.researchGoal : task.keywords))}</p>
      <p>时间：${safeText(text(task.startedAt))} → ${safeText(text(task.endedAt, "进行中"))}</p>
      <p>${isResearch
        ? `候选 ${summary.candidateCount ?? 0} · 入库 ${summary.selectedCount ?? 0} · OCR ${summary.imageTextSuccessCount ?? 0} · 转写 ${summary.transcriptSuccessCount ?? 0} · 总结 ${summary.summarySuccessCount ?? 0}`
        : `候选 ${summary.candidateCount ?? 0} · 入库 ${summary.selectedCount ?? 0} · 评论 ${summary.commentSuccessCount ?? 0} · 文档 ${summary.documentSuccessCount ?? 0}`}</p>
      ${task.failureSummary ? `<p>失败摘要：${safeText(task.failureSummary)}</p>` : ""}
      <p><button class="btn text" type="button" data-action="copyRetry" data-id="${safeText(task.taskId)}">复制重试口令</button></p>
    </article>`;
  }).join("");
}

function latestTask(inputTasks = [...tasks, ...researchTasks]) {
  return [...inputTasks].sort((a, b) => dateValue(b.startedAt) - dateValue(a.startedAt))[0] || null;
}

function taskIdentity(task = {}) {
  return String(task.taskId || task.startedAt || "");
}

function taskIsRunning(task = {}) {
  return task.status === "running";
}

function taskStatusKind(task = {}) {
  if (task.status === "running") return "running";
  if (task.status === "success") return "success";
  return "failed";
}

function taskStatusTitle(task = {}) {
  if (task.status === "running") return "婶子正在找笔记";
  if (task.status === "success") return "婶子找完了";
  if (task.status === "rate_limited") return "婶子遇到安全限制，已停下";
  return "婶子已停下";
}

function taskCollapsedTitle(task = {}) {
  if (task.status === "running") return "婶子正在找笔记..";
  if (task.status === "success") return "婶子已找完笔记..";
  return "婶子已停下..";
}

function taskPillLabel(task = {}) {
  if (task.status === "running") return "正在抓取";
  if (task.status === "success") return "已成功";
  if (task.status === "rate_limited") return "安全限制";
  if (task.status === "stopped") return "已停止";
  return taskStatusLabel(task.status);
}

function taskStepStatus(taskNote = {}, stepName) {
  return taskNote.steps?.[stepName]?.status || "";
}

function taskNoteHasFailedStep(taskNote = {}) {
  return Object.values(taskNote.steps || {}).some((step) => step?.status === "failed");
}

function taskNoteIsComplete(taskNote = {}) {
  const steps = taskNote.steps || {};
  const required = "comment" in steps ? ["detail", "comment", "asset"] : ["detail", "asset"];
  return required.every((stepName) => taskStepStatus(taskNote, stepName) === "success");
}

function captureNoteState(taskNote = {}, task = {}) {
  if (["failed", "partial"].includes(taskNote.status) || taskNoteHasFailedStep(taskNote)) return "failed";
  if (taskNoteIsComplete(taskNote) || taskNote.status === "success") return "success";
  return task.status === "running" ? "running" : "failed";
}

function captureIconHtml(kind) {
  const content = kind === "success" ? "✓" : kind === "running" ? "→" : "!";
  return `<span class="capture-progress-icon ${kind}">${content}</span>`;
}

function noteSnapshotById(id) {
  return notes.find((note) => sameNote(note, id)) || researchNotes.find((note) => researchNoteId(note) === id || note.id === id) || {};
}

function captureNoteTitle(taskNote = {}) {
  const id = taskNote.noteId || taskNote.id || "";
  const note = noteSnapshotById(id);
  if (note.title) return note.title;
  return id ? `笔记 ${String(id).slice(0, 8)}` : "未命名笔记";
}

function captureNoteTypeLabel(taskNote = {}) {
  const id = taskNote.noteId || taskNote.id || "";
  const note = noteSnapshotById(id);
  if (note.type === "video") return "视频笔记";
  if (note.type === "image") return "图文笔记";
  return "笔记";
}

function captureNoteStatusLabel(kind, task = {}) {
  if (kind === "success") return "已成功";
  if (kind === "running") return "正在抓";
  if (task.status === "rate_limited") return "失败，安全限制已停下";
  return "失败，已记录线索";
}

function renderCaptureStatusPanel() {
  const panel = document.querySelector("#captureStatusPanel");
  if (!panel) return;
  const task = latestTask();
  if (!task) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  const currentTaskId = taskIdentity(task);
  const isRunning = taskIsRunning(task);
  if (state.captureStatusTaskId !== currentTaskId) {
    state.captureStatusTaskId = currentTaskId;
    state.captureStatusCollapsed = false;
  }

  if (isRunning && state.captureStatusDismissedTaskId === currentTaskId) {
    state.captureStatusDismissedTaskId = "";
    writeLocalStorage(CAPTURE_STATUS_DISMISSED_KEY, "");
  }

  if (!isRunning && state.captureStatusDismissedTaskId === currentTaskId) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  if (!isRunning && state.captureStatusCollapsed) {
    state.captureStatusCollapsed = false;
  }

  panel.hidden = false;
  if (state.captureStatusCollapsed) {
    panel.innerHTML = `<div class="capture-status-card collapsed">
      <h2 class="capture-collapsed-title">${safeText(taskCollapsedTitle(task))}</h2>
      <button class="capture-expand-button" type="button" data-action="expandCaptureStatus">展开查看婶子工作详情</button>
    </div>`;
    return;
  }

  const taskNotes = Array.isArray(task.notes) ? task.notes : [];
  const completeCount = taskNotes.filter(taskNoteIsComplete).length;
  const failedCount = taskNotes.filter((taskNote) => captureNoteState(taskNote, task) === "failed").length;
  const keywordCount = Array.isArray(task.keywords) ? task.keywords.length : 0;
  const previewNotes = taskNotes.slice(0, 8);
  const moreCount = Math.max(0, taskNotes.length - previewNotes.length);
  const summaryParts = [
    keywordCount ? `${keywordCount} 个关键词` : "本轮任务",
    `已完整收录 ${completeCount} 篇`
  ];
  if (failedCount) summaryParts.push(`另有 ${failedCount} 篇失败候选`);

  const noteRows = previewNotes.map((taskNote) => {
    const kind = captureNoteState(taskNote, task);
    const title = captureNoteTitle(taskNote);
    const typeLabel = captureNoteTypeLabel(taskNote);
    const statusLabel = captureNoteStatusLabel(kind, task);
    return `<div class="capture-progress-row note-row">
      ${captureIconHtml(kind)}
      <div class="capture-progress-label">${safeText(title)}｜${safeText(typeLabel)}｜${safeText(statusLabel)}</div>
    </div>`;
  }).join("");

  const moreRow = moreCount ? `<div class="capture-progress-row note-row">
    ${captureIconHtml(task.status === "running" ? "running" : "success")}
    <div class="capture-progress-label capture-progress-muted">还有 ${moreCount} 篇笔记，已收进任务记录</div>
  </div>` : "";

  const taskKind = taskStatusKind(task);
  const footerAction = isRunning ? "collapseCaptureStatus" : "closeCaptureStatus";
  const footerLabel = isRunning ? "收起" : "关闭";
  panel.innerHTML = `<div class="capture-status-card">
    <header class="capture-status-head">
      <h2 class="capture-status-title">${safeText(taskStatusTitle(task))}</h2>
      <div class="capture-status-pill">${safeText(taskPillLabel(task))}</div>
    </header>
    <section class="capture-progress-list" aria-label="抓取进度">
      <div class="capture-progress-group">
        <div class="capture-progress-row">
          ${captureIconHtml(taskKind)}
          <div class="capture-progress-label"><strong>最近任务</strong> <span class="capture-progress-muted">${safeText(summaryParts.join("，"))}</span></div>
        </div>
        ${noteRows}
        ${moreRow}
      </div>
    </section>
    <footer class="capture-status-foot">
      <button class="btn" type="button" data-action="${footerAction}">${footerLabel}</button>
    </footer>
  </div>`;
}

function renderTranscriptionToast() {
  const toast = document.querySelector("#transcriptionToast");
  if (!toast) return;
  const message = activeTranscriptionToast(notes);
  toast.textContent = message;
  toast.classList.toggle("show", Boolean(message));
}

async function refreshRuntimeState() {
  try {
    const [nextNotes, nextTasks] = await Promise.all([
      api("/api/notes"),
      api("/api/tasks")
    ]);
    notes = nextNotes;
    tasks = nextTasks;
    renderTaskList();
    renderCaptureStatusPanel();
    if (state.view === "detail") {
      const note = findNote(state.detailId);
      if (!note) {
        state.detailId = "";
        state.detailRemarkDraft = "";
        state.detailRemarkSaved = "";
        clearDetailUrl();
        setView("list");
        render();
        showToast("这篇笔记已经不在本地资料库里了");
        return;
      }
      if (!hasUnsavedDetailRemark()) {
        state.detailRemarkDraft = note.remark || "";
        state.detailRemarkSaved = note.remark || "";
      }
      renderDetailShell(note);
      renderTranscriptionToast();
      return;
    }
    render();
  } catch {
    // Keep the current UI visible if a background refresh misses once.
  }
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle("show", Boolean(String(message || "").trim()));
}

function positionTooltip(event) {
  const tooltip = document.querySelector("#floatingTooltip");
  const gap = 14;
  const maxLeft = window.innerWidth - tooltip.offsetWidth - gap;
  const maxTop = window.innerHeight - tooltip.offsetHeight - gap;
  tooltip.style.left = `${Math.max(gap, Math.min(event.clientX + gap, maxLeft))}px`;
  tooltip.style.top = `${Math.max(gap, Math.min(event.clientY + gap, maxTop))}px`;
}

function showTooltip(target, event) {
  const tooltip = document.querySelector("#floatingTooltip");
  tooltip.textContent = target.dataset.tooltip;
  tooltip.classList.add("show");
  positionTooltip(event);
}

function hideTooltip() {
  document.querySelector("#floatingTooltip").classList.remove("show");
}

function getOptionLabel(option) {
  return option.firstChild.textContent.trim();
}

function triggerHtml(label) {
  return `${label} <span class="select-arrow" aria-hidden="true"></span>`;
}

function setSelectToFirst(filterName) {
  const select = document.querySelector(`[data-filter="${filterName}"]`);
  if (!select) return;
  const first = select.querySelector(".select-option");
  select.querySelector(".select-trigger").innerHTML = triggerHtml(getOptionLabel(first));
  select.querySelectorAll(".select-option").forEach((item) => {
    item.classList.toggle("active", item === first);
    item.querySelector("span")?.remove();
  });
  first.insertAdjacentHTML("beforeend", " <span>✓</span>");
}

function renderSelectOptions(filterName, options, selectedValue) {
  const select = document.querySelector(`[data-filter="${filterName}"]`);
  if (!select) return;
  const selected = options.find((option) => option.value === selectedValue) || options[0];
  select.querySelector(".select-trigger").innerHTML = triggerHtml(selected.label);
  select.querySelector(".select-menu").innerHTML = options.map((option) => {
    const active = option.value === selected.value;
    return `<button class="select-option ${active ? "active" : ""}" type="button" data-value="${safeText(option.value)}">${safeText(option.label)}${active ? " <span>✓</span>" : ""}</button>`;
  }).join("");
}

function syncSortDirectionOptions() {
  const options = sortDirectionOptions(state.sortField);
  if (!options.some((option) => option.value === state.sortDirection)) {
    state.sortDirection = options[0].value;
  }
  renderSelectOptions("sortDirection", options, state.sortDirection);
}

async function copyText(value) {
  if (navigator.clipboard) await navigator.clipboard.writeText(value || "");
  showToast("已复制");
}

function bindShell() {
  document.addEventListener("click", (event) => {
    const actionTarget = event.target.closest("[data-action]");
    const navTarget = event.target.closest("[data-nav]");
    if (navTarget) switchNav(navTarget.dataset.nav);
    if (actionTarget?.dataset.action === "favorite") toggleFavorite(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "deleteNote") openDeleteConfirm(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "transcribeAnalyze") transcribeAnalyze(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "gallery") openGallery(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "researchGallery") openResearchMediaModal(findResearchNote(actionTarget.dataset.id)?.type === "video" ? "video" : "image", actionTarget.dataset.id, 0);
    if (actionTarget?.dataset.action === "researchImportant") toggleResearchImportant(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "deleteResearchNote") deleteResearchNote(actionTarget.dataset.id);
    if (actionTarget?.dataset.action === "researchSummarize") summarizeResearch(actionTarget.dataset.id, false);
    if (actionTarget?.dataset.action === "researchTranscribeSummarize") summarizeResearch(actionTarget.dataset.id, true);
    if (actionTarget?.dataset.action === "detailFavorite") toggleDetailFavorite();
    if (actionTarget?.dataset.action === "researchDetailImportant") toggleResearchDetailImportant();
    if (actionTarget?.dataset.action === "openCommentsModal") openCommentsModal();
    if (actionTarget?.dataset.action === "detailImagePrev") {
      const note = findNote(state.detailId);
      const images = detailImages(note);
      state.detailImageIndex = wrappedMediaIndex(state.detailImageIndex, -1, images.length);
      if (note) renderDetailShell(note);
    }
    if (actionTarget?.dataset.action === "detailImageNext") {
      const note = findNote(state.detailId);
      const images = detailImages(note);
      state.detailImageIndex = wrappedMediaIndex(state.detailImageIndex, 1, images.length);
      if (note) renderDetailShell(note);
    }
    if (actionTarget?.dataset.action === "openMedia") {
      openMediaModal(actionTarget.dataset.kind || "image", actionTarget.dataset.id || state.detailId, state.detailImageIndex || 0);
    }
    if (actionTarget?.dataset.action === "openResearchMedia") {
      openResearchMediaModal(actionTarget.dataset.kind || "image", actionTarget.dataset.id || state.researchDetailId, state.researchDetailImageIndex || 0);
    }
    if (actionTarget?.dataset.action === "mediaPrev") moveMedia(-1);
    if (actionTarget?.dataset.action === "mediaNext") moveMedia(1);
    if (actionTarget?.dataset.action === "closeMedia") closeMediaModal();
    if (actionTarget?.dataset.action === "detail") {
      event.preventDefault();
      openDetail(actionTarget.dataset.id);
    }
    if (actionTarget?.dataset.action === "researchDetail") {
      event.preventDefault();
      openResearchDetail(actionTarget.dataset.id);
    }
    if (actionTarget?.dataset.action === "copyRetry") {
      const task = [...tasks, ...researchTasks].find((item) => item.taskId === actionTarget.dataset.id);
      copyText(task?.type === "work_research" ? researchRetryInstruction(task) : retryInstruction(task));
    }
    if (actionTarget?.dataset.action === "collapseCaptureStatus") {
      state.captureStatusCollapsed = true;
      renderCaptureStatusPanel();
    }
    if (actionTarget?.dataset.action === "closeCaptureStatus") {
      const taskId = taskIdentity(latestTask() || {});
      state.captureStatusDismissedTaskId = taskId;
      writeLocalStorage(CAPTURE_STATUS_DISMISSED_KEY, taskId);
      renderCaptureStatusPanel();
    }
    if (actionTarget?.dataset.action === "expandCaptureStatus") {
      state.captureStatusCollapsed = false;
      renderCaptureStatusPanel();
    }
    if (actionTarget?.dataset.action === "toggleTranscript") {
      const body = actionTarget.closest(".detail-section")?.querySelector(".transcript-detail");
      if (body) {
        const collapsed = body.classList.toggle("collapsed");
        state.detailTranscriptExpanded = !collapsed;
        actionTarget.textContent = collapsed ? "展开" : "收起";
      }
    }

    const closeTarget = event.target.closest("[data-close]");
    if (closeTarget) {
      if (closeTarget.dataset.close === "mediaModal") closeMediaModal();
      else closeModal(closeTarget.dataset.close);
    }

    const selectTrigger = event.target.closest(".select-trigger");
    document.querySelectorAll(".select.open").forEach((select) => {
      if (!select.contains(event.target)) select.classList.remove("open");
    });
    if (selectTrigger) {
      const select = selectTrigger.closest(".select");
      if (!select.classList.contains("disabled")) select.classList.toggle("open");
    }

    const option = event.target.closest(".select-option");
    if (option) {
      const select = option.closest(".select");
      if (select.classList.contains("disabled")) return;
      const value = option.dataset.value;
      const filter = select.dataset.filter;
      state[filter] = value;
      select.querySelector(".select-trigger").innerHTML = triggerHtml(getOptionLabel(option));
      select.querySelectorAll(".select-option").forEach((item) => {
        item.classList.toggle("active", item === option);
        item.querySelector("span")?.remove();
      });
      option.insertAdjacentHTML("beforeend", " <span>✓</span>");
      select.classList.remove("open");
      if (filter === "sortField") syncSortDirectionOptions();
      render();
    }
  });

  document.querySelectorAll("[data-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.tab = tab.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      render();
    });
  });

  document.querySelectorAll("[data-research-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.researchTab = tab.dataset.researchTab;
      document.querySelectorAll("[data-research-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      renderResearch();
    });
  });

  document.querySelector("#searchBtn").addEventListener("click", () => {
    state.search = document.querySelector("#keywordInput").value.trim();
    render();
  });

  document.querySelector("#keywordInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      state.search = event.currentTarget.value.trim();
      render();
    }
  });

  document.querySelector("#researchSearchBtn")?.addEventListener("click", () => {
    state.researchSearch = document.querySelector("#researchKeywordInput").value.trim();
    renderResearch();
  });

  document.querySelector("#researchKeywordInput")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      state.researchSearch = event.currentTarget.value.trim();
      renderResearch();
    }
  });

  document.querySelector("#confirmDeleteBtn")?.addEventListener("click", confirmDeleteNote);
  document.querySelector("#saveConfigBtn")?.addEventListener("click", saveConfigRules);
  document.querySelector("#emergencyStopBtn")?.addEventListener("click", requestEmergencyStop);
  document.querySelector("#prevImageBtn")?.addEventListener("click", () => moveGallery(-1));
  document.querySelector("#nextImageBtn")?.addEventListener("click", () => moveGallery(1));
  document.querySelector("#detailBackBtn")?.addEventListener("click", () => showListView({ restoreScroll: true }));
  document.querySelector("#detailCancelBtn")?.addEventListener("click", () => showListView({ restoreScroll: true }));
  document.querySelector("#detailSaveRemarkBtn")?.addEventListener("click", saveDetailRemark);
  document.querySelector("#detailDeleteBtn")?.addEventListener("click", () => openDeleteConfirm(state.detailId));
  document.querySelector("#researchDetailBackBtn")?.addEventListener("click", () => showResearchListView({ restoreScroll: true }));
  document.querySelector("#researchDetailCancelBtn")?.addEventListener("click", () => showResearchListView({ restoreScroll: true }));
  document.querySelector("#researchDetailSaveRemarkBtn")?.addEventListener("click", saveResearchDetailRemark);
  document.querySelector("#researchDetailDeleteBtn")?.addEventListener("click", () => deleteResearchNote(state.researchDetailId));
  document.querySelector("#configRuleBtn")?.addEventListener("click", () => openModal("configModal"));
  document.querySelector("#researchConfigRuleBtn")?.addEventListener("click", () => openModal("configModal"));
  document.querySelector("#taskRecordBtn")?.addEventListener("click", () => {
    renderTaskList();
    openModal("taskModal");
  });
  document.querySelector("#researchTaskRecordBtn")?.addEventListener("click", () => {
    renderTaskList();
    openModal("taskModal");
  });
  document.querySelector("#researchEmergencyStopBtn")?.addEventListener("click", requestEmergencyStop);

  document.querySelectorAll(".config-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchConfigTab(tab.dataset.configTab));
  });

  document.addEventListener("mouseover", (event) => {
    const target = event.target.closest("[data-tooltip]");
    if (target) showTooltip(target, event);
  });

  document.addEventListener("mousemove", (event) => {
    if (event.target.closest("[data-tooltip]")) positionTooltip(event);
  });

  document.addEventListener("mouseout", (event) => {
    if (event.target.closest("[data-tooltip]")) hideTooltip();
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        if (backdrop.id === "mediaModal") closeMediaModal();
        else backdrop.classList.remove("open");
      }
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && document.querySelector("#deleteConfirmModal")?.classList.contains("open")) {
      event.preventDefault();
      confirmDeleteNote();
      return;
    }
    if (event.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach((modal) => {
        if (modal.id === "mediaModal") closeMediaModal();
        else modal.classList.remove("open");
      });
    }
    if (document.querySelector("#imageModal")?.classList.contains("open") && event.key === "ArrowLeft") moveGallery(-1);
    if (document.querySelector("#imageModal")?.classList.contains("open") && event.key === "ArrowRight") moveGallery(1);
    if (document.querySelector("#mediaModal")?.classList.contains("open") && event.key === "ArrowLeft") moveMedia(-1);
    if (document.querySelector("#mediaModal")?.classList.contains("open") && event.key === "ArrowRight") moveMedia(1);
  });

  window.addEventListener("popstate", () => {
    const researchId = researchNoteIdFromSearch(window.location.search);
    const id = noteIdFromSearch(window.location.search);
    if (researchId) showResearchDetailView(researchId, { pushUrl: false });
    else if (id) showDetailView(id, { pushUrl: false });
    else showListView({ restoreScroll: true, clearUrl: false });
  });
}

async function init() {
  [notes, tasks, analysisConfig, appConfig] = await Promise.all([
    api("/api/notes"),
    api("/api/tasks"),
    api("/api/config"),
    api("/api/app-config")
  ]);
  void appConfig;
  syncConfigForm();
  bindShell();
  renderTaskList();
  renderCaptureStatusPanel();
  syncSortDirectionOptions();
  const initialNoteId = noteIdFromSearch(window.location.search);
  if (initialNoteId && findNote(initialNoteId)) showDetailView(initialNoteId, { pushUrl: false });
  else render();
  setInterval(refreshRuntimeState, 3000);
}

if (typeof document !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    init().catch((error) => {
      showToast(`大绿婶启动失败：${error.message}`);
    });
  });
}
