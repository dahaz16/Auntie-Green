function safeText(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function listValues(value) {
  if (Array.isArray(value)) return value.filter((item) => String(item || "").trim());
  if (value === undefined || value === null || value === "") return [];
  return [value];
}

function text(value, fallback = "—") {
  const values = listValues(value);
  if (!values.length) return fallback;
  return values.join(" · ");
}

function dateValue(value) {
  const time = Date.parse(String(value || "").replace(" ", "T"));
  return Number.isNaN(time) ? 0 : time;
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function researchNoteId(note = {}) {
  return String(note.noteId || note.id || "");
}

export function researchDetailUrl(id) {
  return `/?research=${encodeURIComponent(id)}`;
}

export function researchNoteIdFromSearch(search) {
  return new URLSearchParams(search || "").get("research") || "";
}

export function importantResearchLabel(note = {}) {
  return note.important ? "已标为重点资料" : "标为重点资料";
}

export function importantResearchAriaLabel(note = {}) {
  return note.important ? "取消标为重点资料" : "标为重点资料";
}

export function researchTranscriptText(note = {}) {
  const transcript = String(note.transcriptText || "").trim();
  if (transcript) return transcript;
  if (note.transcriptStatus === "running") return "正在转写";
  if (note.transcriptStatus === "failed") return `转写失败：${note.transcriptError || "未获取到视频逐字稿"}`;
  return "";
}

export function researchImages(note = {}) {
  return [
    ...listValues(note.images),
    ...listValues(note.remoteImages),
    note.coverImage
  ].filter(Boolean).map((image) => (
    image.startsWith("/api/assets") || image.startsWith("http")
      ? image
      : `/api/assets?path=${encodeURIComponent(image)}`
  ));
}

export function firstResearchImage(note = {}) {
  return researchImages(note)[0] || "";
}

export function filterAndSortResearchNotes(inputNotes = [], state = {}) {
  const query = String(state.search || "").trim().toLowerCase();
  const rows = inputNotes.filter((note) => {
    if ((state.tab || "image") !== (note.type || "image")) return false;
    if (state.importantFilter === "important" && !note.important) return false;
    if (!query) return true;
    const haystack = [
      note.title,
      note.accountName,
      note.content,
      note.researchSummary,
      note.remark,
      note.transcriptText,
      note.imageText,
      ...listValues(note.tags),
      ...listValues(note.captureKeyword)
    ].join(" ").toLowerCase();
    return haystack.includes(query);
  });
  const sortField = state.sortField || "publishDate";
  const direction = state.sortDirection === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = ["publishDate", "captureTime"].includes(sortField) ? dateValue(a[sortField]) : numberValue(a[sortField]);
    const right = ["publishDate", "captureTime"].includes(sortField) ? dateValue(b[sortField]) : numberValue(b[sortField]);
    if (left === right) return researchNoteId(a).localeCompare(researchNoteId(b), "zh-CN");
    return (left - right) * direction;
  });
}

function sectionTitle(title) {
  return `<h3><span aria-hidden="true"></span>${safeText(title)}</h3>`;
}

function paragraph(value, emptyText = "暂无内容") {
  const body = String(value || "").trim() || emptyText;
  return `<p>${safeText(body)}</p>`;
}

function tagsHtml(value) {
  const labels = listValues(value);
  if (!labels.length) return `<span class="tag-placeholder">此资料无标签</span>`;
  return `<div class="tags">${labels.map((label) => `<span class="tag">${safeText(String(label).startsWith("#") ? label : `#${label}`)}</span>`).join("")}</div>`;
}

export function renderResearchDetailMain(note = {}) {
  const sourceTitle = note.type === "video" ? "视频逐字稿" : "图片文字";
  const sourceText = note.type === "video"
    ? researchTranscriptText(note) || "未获取到视频逐字稿"
    : String(note.imageText || "").trim() || "暂未提取到图片文字";
  return `
    <section class="detail-section research-summary-section">${sectionTitle("AI 总结")}${paragraph(note.researchSummary, "未生成 AI 总结")}</section>
    <div class="detail-divider"></div>
    <section class="detail-section">${sectionTitle("笔记内容")}${paragraph(note.content, "暂无笔记正文")}</section>
    <section class="detail-section">${sectionTitle(sourceTitle)}${paragraph(sourceText)}</section>
    <section class="detail-section">${sectionTitle("标签")}${tagsHtml(note.tags)}</section>
    <section class="detail-section detail-remark-section">${sectionTitle("备注")}<textarea id="researchDetailRemark" class="detail-remark-input" rows="5" aria-label="备注"></textarea></section>
  `;
}

export function renderResearchDetailMedia(note = {}, currentIndex = 0) {
  const id = researchNoteId(note);
  const images = researchImages(note);
  const index = Math.min(Number(currentIndex || 0), Math.max(images.length - 1, 0));
  const image = images[index] || "";
  if (note.type === "video") {
    const cover = image || firstResearchImage(note);
    return `<div class="detail-media-stack">
      <button class="media-preview-frame video-preview" type="button" data-action="openResearchMedia" data-kind="video" data-id="${safeText(id)}">
        ${cover ? `<img src="${safeText(cover)}" alt="${safeText(text(note.title, "视频封面"))}" />` : ""}
        <span class="video-overlay" aria-hidden="true"><img src="./icons/icon-play.png" alt="" /></span>
      </button>
    </div>`;
  }
  return `<div class="detail-media-stack">
    <div class="media-preview-frame image-preview"${image ? ` data-action="openResearchMedia" data-kind="image" data-id="${safeText(id)}"` : ""}>
      ${image ? `<button class="media-preview-button" type="button" data-action="openResearchMedia" data-kind="image" data-id="${safeText(id)}"><img src="${safeText(image)}" alt="${safeText(text(note.title, "资料图片"))}" /></button>` : `<span>暂无图片</span>`}
      <span class="media-page">${images.length ? `${index + 1}/${images.length}` : "0/0"}</span>
    </div>
  </div>`;
}
