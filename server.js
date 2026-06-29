import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { access, mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { constants, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultAppConfigPath = path.join(__dirname, "app-config.json");
const defaultPublicDir = path.join(__dirname, "public");
const REQUIRED_SERVER_PORT = 3333;
const VIDEO_TRANSCRIPTION_SCRIPT = path.join(__dirname, "skills", "da-lv-shen", "scripts", "video_transcription.py");
const ANALYSIS_FIELDS = ["imageAnalysis", "contentAnalysis", "commentAnalysis", "viralAnalysis"];
const LEGACY_ANALYSIS_META = { agent: "Codex", analyzedAt: "2026-06-25" };
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov", ".m4v"];

const CONTENT_TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};


class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}


async function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(await readFile(filePath, "utf8"));
}


async function writeJson(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}


function defaultStopOpenCliDaemon(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 10_000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: stdout || "", stderr: stderr || error?.message || "" });
    });
  });
}


function execFilePromise(command, args, { cwd = __dirname, timeout = 1_800_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, timeout }, (error, stdout, stderr) => {
      if (error) {
        const message = [stderr, stdout, error.message].filter(Boolean).join("\n").trim();
        reject(new Error(message || `command failed: ${command}`));
        return;
      }
      resolve({ stdout: stdout || "", stderr: stderr || "" });
    });
  });
}


async function defaultRunVideoTranscription({ libraryRoot, noteId }) {
  return execFilePromise("python3", [
    VIDEO_TRANSCRIPTION_SCRIPT,
    "--library-root",
    libraryRoot,
    "--note-id",
    noteId
  ]);
}


async function defaultRunVideoAnalysis({ libraryRoot, noteId }) {
  const command = process.env.DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND;
  if (!command) {
    throw new HttpError(501, "还没接入真实 AI 分析器，不能生成分析结果。请先配置 DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND。");
  }
  return execFilePromise(command, ["--library-root", libraryRoot, "--note-id", noteId], {
    timeout: 1_800_000
  });
}


async function defaultRunNoteAnalysis({ libraryRoot, noteId }) {
  const command = process.env.DA_LV_SHEN_NOTE_ANALYSIS_COMMAND;
  if (!command) {
    throw new HttpError(501, "还没接入真实 AI 分析器，不能生成分析结果。请先配置 DA_LV_SHEN_NOTE_ANALYSIS_COMMAND。");
  }
  return execFilePromise(command, ["--library-root", libraryRoot, "--note-id", noteId], {
    timeout: 1_800_000
  });
}


async function defaultRunResearchSummary({ libraryRoot, noteId }) {
  const command = process.env.DA_LV_SHEN_RESEARCH_SUMMARY_COMMAND;
  if (!command) {
    throw new HttpError(501, "还没接入真实 AI 总结器，不能生成工作调研 AI 总结。请先配置 DA_LV_SHEN_RESEARCH_SUMMARY_COMMAND。");
  }
  return execFilePromise(command, ["--library-root", libraryRoot, "--note-id", noteId], {
    timeout: 1_800_000
  });
}


async function defaultRunResearchVideoTranscription({ libraryRoot, noteId }) {
  return execFilePromise("python3", [
    VIDEO_TRANSCRIPTION_SCRIPT,
    "--library-root",
    libraryRoot,
    "--note-id",
    noteId,
    "--notes-file",
    "research-notes.json"
  ]);
}


function defaultConfig(appConfigPath) {
  const root = path.dirname(appConfigPath);
  return {
    schemaVersion: "da-lv-shen.app-config.v1",
    libraryRoot: path.join(root, "data"),
    serverPort: REQUIRED_SERVER_PORT,
    obsidian: { enabled: false }
  };
}


async function sendJson(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(data));
}


function parseRangeHeader(rangeHeader, size) {
  const value = String(rangeHeader || "").trim();
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return { invalid: true };

  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) {
    return { invalid: true };
  }
  return { start, end: Math.min(end, size - 1) };
}


async function readFileRange(filePath, start, end) {
  const length = end - start + 1;
  const file = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(length);
    await file.read(buffer, 0, length, start);
    return buffer;
  } finally {
    await file.close();
  }
}


async function sendAsset(req, res, filePath) {
  try {
    const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    const size = (await stat(filePath)).size;
    const range = parseRangeHeader(req.headers?.range || req.headers?.Range, size);
    if (range?.invalid) {
      res.writeHead(416, {
        "content-range": `bytes */${size}`,
        "accept-ranges": "bytes",
        "cache-control": "no-store"
      });
      res.end();
      return;
    }
    if (range) {
      const data = await readFileRange(filePath, range.start, range.end);
      res.writeHead(206, {
        "content-type": type,
        "cache-control": "no-store",
        "accept-ranges": "bytes",
        "content-range": `bytes ${range.start}-${range.end}/${size}`,
        "content-length": data.length
      });
      res.end(data);
      return;
    }
    const data = await readFile(filePath);
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-store",
      "accept-ranges": "bytes",
      "content-length": data.length
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}


function resolveLibraryAssetPath(requestedPath, libraryRoot) {
  const libraryPath = path.resolve(libraryRoot);
  const rawPath = String(requestedPath || "");
  const candidates = path.isAbsolute(rawPath)
    ? [path.resolve(rawPath)]
    : [
        path.resolve(libraryPath, rawPath),
        path.resolve(path.dirname(libraryPath), rawPath)
      ];
  const libraryPrefix = `${libraryPath}${path.sep}`;
  const guarded = candidates.filter((candidate) => candidate === libraryPath || candidate.startsWith(libraryPrefix));
  return guarded.find((candidate) => existsSync(candidate)) || guarded[0] || "";
}


function resolveLibraryManagedPath(requestedPath, libraryRoot) {
  const libraryPath = path.resolve(libraryRoot);
  const rawPath = String(requestedPath || "").trim();
  if (!rawPath) return "";
  const candidate = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(libraryPath, rawPath);
  const libraryPrefix = `${libraryPath}${path.sep}`;
  if (candidate === libraryPath || !candidate.startsWith(libraryPrefix)) return "";
  return candidate;
}


function normalizeAnalysisMeta(note) {
  let changed = false;
  const analysisMeta = { ...(note?.analysisMeta || {}) };
  for (const field of ANALYSIS_FIELDS) {
    if (String(note?.[field] || "").trim() && !analysisMeta[field]) {
      analysisMeta[field] = { ...LEGACY_ANALYSIS_META };
      changed = true;
    }
  }
  if (!changed) return { note, changed: false };
  return { note: { ...note, analysisMeta }, changed: true };
}


function normalizeNotes(notes) {
  let changed = false;
  const normalized = notes.map((note) => {
    const result = normalizeAnalysisMeta(note);
    if (result.changed) changed = true;
    return result.note;
  });
  return { notes: normalized, changed };
}


function splitCommentTimeLocation(rawComment = {}) {
  const explicitLocation = String(rawComment.location || rawComment.ip_location || rawComment.ipLocation || rawComment.region || rawComment.province || "").trim();
  const rawTime = String(rawComment.time || rawComment.createdAt || "").trim();
  if (explicitLocation || !rawTime) return { time: rawTime, location: explicitLocation };
  const compactDateMatch = rawTime.match(/^((?:\d{4}-)?\d{1,2}-\d{1,2})(\S+)$/);
  if (compactDateMatch) return { time: compactDateMatch[1], location: compactDateMatch[2] };
  const locationMatch = rawTime.match(/^(.+?)(北京|天津|上海|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆|香港|澳门|美国)$/);
  if (!locationMatch) return { time: rawTime, location: "" };
  return { time: locationMatch[1].trim(), location: locationMatch[2] };
}


function normalizeComment(raw = {}, note = {}) {
  const likes = Number(raw.likes);
  const author = String(raw.author || raw.nickname || raw.userName || "").trim();
  const userId = String(raw.userId || raw.user_id || raw.userID || "").trim();
  const noteAuthorId = String(note.authorId || note.author_id || "").trim();
  const noteAuthorName = String(note.accountName || note.author || "").trim();
  const { time, location } = splitCommentTimeLocation(raw);
  const isReply = Boolean(raw.is_reply || raw.isReply);
  const isAuthor = Boolean(
    (userId && noteAuthorId && userId === noteAuthorId)
    || (!noteAuthorId && author && noteAuthorName && author === noteAuthorName)
    || (author && noteAuthorName && author === noteAuthorName)
  );
  return {
    author,
    text: String(raw.text || raw.content || ""),
    likes: Number.isFinite(likes) ? likes : 0,
    time,
    location,
    isReply,
    replyTo: String(raw.reply_to || raw.replyTo || "").trim(),
    isAuthor,
    replyCount: 0
  };
}


function normalizeComments(source = [], note = {}) {
  const comments = source.map((raw) => normalizeComment(raw, note));
  const topLevelAuthors = new Set(comments.filter((comment) => !comment.isReply).map((comment) => comment.author).filter(Boolean));
  const replyCounts = new Map();
  for (const comment of comments) {
    if (!comment.isReply || !topLevelAuthors.has(comment.replyTo)) continue;
    replyCounts.set(comment.replyTo, (replyCounts.get(comment.replyTo) || 0) + 1);
  }
  for (const comment of comments) {
    if (!comment.isReply) comment.replyCount = replyCounts.get(comment.author) || 0;
  }
  return comments;
}


async function readCommentsSnapshot(note, libraryRoot) {
  const sourceCommentCount = Number(note?.comments || 0);
  const requestedPath = String(note?.commentFile || "").trim();
  const fallbackPath = String(note?.documentsDir || "").trim()
    ? path.join(String(note.documentsDir), "comments-snapshot.json")
    : "";
  const candidatePath = requestedPath || fallbackPath;
  if (!candidatePath) {
    return { status: "missing", sourceCommentCount, capturedCount: 0, count: 0, topLevelCount: 0, replyCount: 0, comments: [], message: "暂无评论快照" };
  }
  const filePath = resolveLibraryManagedPath(candidatePath, libraryRoot);
  if (!filePath) throw new HttpError(403, "comment file is outside library");
  try {
    const payload = JSON.parse(await readFile(filePath, "utf8"));
    const source = Array.isArray(payload) ? payload : payload.comments;
    const comments = Array.isArray(source) ? normalizeComments(source, note) : [];
    const topLevelCount = comments.filter((comment) => !comment.isReply).length;
    const replyCount = comments.length - topLevelCount;
    return {
      status: "success",
      sourceCommentCount,
      capturedCount: comments.length,
      count: comments.length,
      topLevelCount,
      replyCount,
      comments
    };
  } catch {
    return { status: "missing", sourceCommentCount, capturedCount: 0, count: 0, topLevelCount: 0, replyCount: 0, comments: [], message: "暂无评论快照" };
  }
}


async function findLocalVideo(note, libraryRoot) {
  const requestedPath = String(note?.filesDir || "").trim();
  if (!requestedPath) {
    return {
      status: "missing",
      message: "没有找到本地视频文件，可能素材下载未完成。你可以点击“打开小红书”查看原文视频。"
    };
  }
  const filesDir = resolveLibraryManagedPath(requestedPath, libraryRoot);
  if (!filesDir) throw new HttpError(403, "filesDir is outside library");
  let entries = [];
  try {
    entries = await readdir(filesDir, { withFileTypes: true });
  } catch {
    return {
      status: "missing",
      message: "没有找到本地视频文件，可能素材下载未完成。你可以点击“打开小红书”查看原文视频。"
    };
  }
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "zh-CN"));
  for (const extension of VIDEO_EXTENSIONS) {
    const name = files.find((file) => path.extname(file).toLowerCase() === extension);
    if (name) {
      const filePath = path.join(filesDir, name);
      return {
        status: "success",
        extension,
        src: `/api/assets?path=${encodeURIComponent(filePath)}`
      };
    }
  }
  return {
    status: "missing",
    message: "没有找到本地视频文件，可能素材下载未完成。你可以点击“打开小红书”查看原文视频。"
  };
}


function noteDeleteTargets(note, libraryRoot) {
  const id = String(note?.noteId || note?.id || "").trim();
  const targets = new Set();
  for (const value of [note?.filesDir, note?.documentsDir]) {
    const target = resolveLibraryManagedPath(value, libraryRoot);
    if (target) targets.add(target);
  }
  if (id) {
    targets.add(path.join(path.resolve(libraryRoot), "files", "xhs", id));
    targets.add(path.join(path.resolve(libraryRoot), "documents", "xhs", id));
  }
  for (const value of [note?.commentFile, note?.transcriptFile, note?.audioFile]) {
    const target = resolveLibraryManagedPath(value, libraryRoot);
    if (target) targets.add(target);
  }
  return [...targets];
}


async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw new Error("request body too large");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}


export function createRequestHandler({
  appConfigPath = defaultAppConfigPath,
  publicDir = defaultPublicDir,
  stopOpenCliDaemon = defaultStopOpenCliDaemon,
  runVideoTranscription = defaultRunVideoTranscription,
  runVideoAnalysis = defaultRunVideoAnalysis,
  runNoteAnalysis = defaultRunNoteAnalysis,
  runResearchSummary = defaultRunResearchSummary,
  runResearchVideoTranscription = defaultRunResearchVideoTranscription
} = {}) {
  async function getAppConfig() {
    return readJson(appConfigPath, defaultConfig(appConfigPath));
  }

  async function libraryFile(name) {
    const config = await getAppConfig();
    return path.join(config.libraryRoot, name);
  }

  async function getLibraryRoot() {
    return (await getAppConfig()).libraryRoot;
  }

  async function readNotes({ normalize = true } = {}) {
    const notesPath = await libraryFile("notes.json");
    const notes = await readJson(notesPath, []);
    if (!normalize) return notes;
    const result = normalizeNotes(notes);
    if (result.changed) await writeJson(notesPath, result.notes);
    return result.notes;
  }

  async function writeNotes(notes) {
    await writeJson(await libraryFile("notes.json"), notes);
  }

  async function readResearchNotes() {
    return readJson(await libraryFile("research-notes.json"), []);
  }

  async function writeResearchNotes(researchNotes) {
    await writeJson(await libraryFile("research-notes.json"), researchNotes);
  }

  async function readResearchTasks() {
    return readJson(await libraryFile("research-tasks.json"), []);
  }

  async function writeResearchTasks(researchTasks) {
    await writeJson(await libraryFile("research-tasks.json"), researchTasks);
  }

  function findNote(notes, noteId) {
    return notes.find((item) => item?.noteId === noteId || item?.id === noteId);
  }

  function findResearchNote(researchNotes, noteId) {
    return researchNotes.find((item) => item?.noteId === noteId || item?.id === noteId);
  }

  function hasSuccessfulTranscript(note) {
    return note?.transcriptStatus === "success" && String(note?.transcriptText || "").trim();
  }

  async function deleteNoteFiles(note, libraryRoot) {
    const targets = noteDeleteTargets(note, libraryRoot);
    for (const target of targets) {
      await rm(target, { recursive: true, force: true });
    }
    return targets;
  }

  async function writeEmergencyStop(reason) {
    const stopPath = await libraryFile(path.join("runtime", "emergency-stop.json"));
    const signal = {
      requestedAt: new Date().toISOString(),
      reason: reason || "用户点击网页端紧急停止",
      source: "web"
    };
    await writeJson(stopPath, signal);
    return signal;
  }

  async function markRunningTasksStopped(reason) {
    const stoppedAt = new Date().toISOString();
    let changed = false;

    function stopTasks(inputTasks) {
      return inputTasks.map((task) => {
        if (task?.status !== "running") return task;
        changed = true;
        return {
          ...task,
          status: "stopped",
          endedAt: task.endedAt || stoppedAt,
          failureSummary: [task.failureSummary, reason || "用户点击网页端紧急停止"].filter(Boolean).join("; ")
        };
      });
    }

    const tasksPath = await libraryFile("tasks.json");
    const researchTasksPath = await libraryFile("research-tasks.json");
    const tasks = stopTasks(await readJson(tasksPath, []));
    const researchTasks = stopTasks(await readJson(researchTasksPath, []));
    await writeJson(tasksPath, tasks);
    await writeJson(researchTasksPath, researchTasks);
    return { changed, tasks, researchTasks };
  }

  async function handleApi(req, res) {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/assets") {
      const requestedPath = url.searchParams.get("path");
      if (!requestedPath) return sendJson(res, 400, { error: "asset path is required" });
      const filePath = resolveLibraryAssetPath(requestedPath, (await getAppConfig()).libraryRoot);
      if (!filePath) {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }
      return sendAsset(req, res, filePath);
    }
    if (req.method === "GET" && url.pathname === "/api/app-config") {
      return sendJson(res, 200, await getAppConfig());
    }
    if (req.method === "POST" && url.pathname === "/api/app-config") {
      const body = await readBody(req);
      if (!body.libraryRoot || typeof body.libraryRoot !== "string") {
        return sendJson(res, 400, { error: "libraryRoot is required" });
      }
      const libraryRoot = path.resolve(body.libraryRoot);
      await mkdir(libraryRoot, { recursive: true });
      await access(libraryRoot, constants.R_OK | constants.W_OK);
      const next = { ...(await getAppConfig()), libraryRoot };
      await writeJson(appConfigPath, next);
      return sendJson(res, 200, next);
    }
    if (req.method === "GET" && url.pathname === "/api/notes") {
      return sendJson(res, 200, await readNotes());
    }
    if (req.method === "GET" && url.pathname === "/api/tasks") {
      return sendJson(res, 200, await readJson(await libraryFile("tasks.json"), []));
    }
    if (req.method === "GET" && url.pathname === "/api/research-notes") {
      return sendJson(res, 200, await readResearchNotes());
    }
    if (req.method === "GET" && url.pathname === "/api/research-tasks") {
      return sendJson(res, 200, await readResearchTasks());
    }
    if (req.method === "GET" && url.pathname === "/api/config") {
      return sendJson(res, 200, await readJson(await libraryFile("analysis-config.json"), {}));
    }
    if (req.method === "POST" && url.pathname === "/api/config") {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return sendJson(res, 400, { error: "config must be an object" });
      }
      await writeJson(await libraryFile("analysis-config.json"), body);
      return sendJson(res, 200, body);
    }
    if (req.method === "POST" && url.pathname === "/api/emergency-stop") {
      const body = await readBody(req);
      const reason = typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : "用户点击网页端紧急停止";
      const signal = await writeEmergencyStop(reason);
      await markRunningTasksStopped(reason);
      const daemon = await stopOpenCliDaemon("opencli", ["daemon", "stop"]);
      return sendJson(res, 200, {
        ok: true,
        message: "已经让大绿婶停下来了；如果小红书正在提示频繁访问，先别继续抓。",
        signal,
        daemon
      });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/notes/") && url.pathname.endsWith("/analyze")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/notes/".length, -"/analyze".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const libraryRoot = await getLibraryRoot();
      let notes = await readNotes();
      let note = findNote(notes, noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      if (note.type === "video") return sendJson(res, 400, { error: "视频笔记请使用转写并分析" });

      await runNoteAnalysis({ libraryRoot, noteId });
      notes = await readNotes();
      note = findNote(notes, noteId);
      return sendJson(res, 200, {
        ok: true,
        note
      });
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/research-notes/")) {
      const noteId = decodeURIComponent(url.pathname.slice("/api/research-notes/".length));
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid research note id" });
      const libraryRoot = await getLibraryRoot();
      const researchNotes = await readResearchNotes();
      const note = findResearchNote(researchNotes, noteId);
      if (!note) return sendJson(res, 404, { error: "research note not found" });
      const next = researchNotes.filter((item) => !findResearchNote([item], noteId));
      const deletedPaths = await deleteNoteFiles(note, libraryRoot);
      await writeResearchNotes(next);
      return sendJson(res, 200, {
        ok: true,
        deletedNoteId: noteId,
        deletedPaths,
        researchNotes: next
      });
    }
    if (req.method === "PATCH" && url.pathname.startsWith("/api/research-notes/")) {
      const noteId = decodeURIComponent(url.pathname.slice("/api/research-notes/".length));
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid research note id" });
      const body = await readBody(req);
      const researchNotes = await readResearchNotes();
      const note = findResearchNote(researchNotes, noteId);
      if (!note) return sendJson(res, 404, { error: "research note not found" });
      if ("important" in body) note.important = Boolean(body.important);
      if ("remark" in body) note.remark = String(body.remark || "");
      await writeResearchNotes(researchNotes);
      return sendJson(res, 200, note);
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/research-notes/") && url.pathname.endsWith("/video")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/research-notes/".length, -"/video".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid research note id" });
      const libraryRoot = await getLibraryRoot();
      const researchNotes = await readResearchNotes();
      const note = findResearchNote(researchNotes, noteId);
      if (!note) return sendJson(res, 404, { error: "research note not found" });
      return sendJson(res, 200, await findLocalVideo(note, libraryRoot));
    }
    if (
      req.method === "POST"
      && url.pathname.startsWith("/api/research-notes/")
      && url.pathname.endsWith("/summarize")
      && !url.pathname.endsWith("/transcribe-summarize")
    ) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/research-notes/".length, -"/summarize".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid research note id" });
      const libraryRoot = await getLibraryRoot();
      let researchNotes = await readResearchNotes();
      let note = findResearchNote(researchNotes, noteId);
      if (!note) return sendJson(res, 404, { error: "research note not found" });
      await runResearchSummary({ libraryRoot, noteId });
      researchNotes = await readResearchNotes();
      note = findResearchNote(researchNotes, noteId);
      return sendJson(res, 200, { ok: true, note });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/research-notes/") && url.pathname.endsWith("/transcribe-summarize")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/research-notes/".length, -"/transcribe-summarize".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid research note id" });
      const libraryRoot = await getLibraryRoot();
      let researchNotes = await readResearchNotes();
      let note = findResearchNote(researchNotes, noteId);
      if (!note) return sendJson(res, 404, { error: "research note not found" });
      if (note.type !== "video") return sendJson(res, 400, { error: "只有视频调研资料可以转写并总结" });

      const transcriptionSkipped = Boolean(hasSuccessfulTranscript(note));
      if (!transcriptionSkipped) {
        await runResearchVideoTranscription({ libraryRoot, noteId });
        researchNotes = await readResearchNotes();
        note = findResearchNote(researchNotes, noteId);
        if (!hasSuccessfulTranscript(note)) {
          return sendJson(res, 409, {
            error: "视频转写未成功，无法进入工作调研 AI 总结",
            transcriptStatus: note?.transcriptStatus || "failed",
            transcriptError: note?.transcriptError || ""
          });
        }
      }

      await runResearchSummary({ libraryRoot, noteId });
      researchNotes = await readResearchNotes();
      note = findResearchNote(researchNotes, noteId);
      return sendJson(res, 200, { ok: true, transcriptionSkipped, note });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/notes/") && url.pathname.endsWith("/transcribe-analyze")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/notes/".length, -"/transcribe-analyze".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const libraryRoot = await getLibraryRoot();
      let notes = await readNotes();
      let note = findNote(notes, noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      if (note.type !== "video") return sendJson(res, 400, { error: "只有视频笔记可以转写并分析" });

      const transcriptionSkipped = Boolean(hasSuccessfulTranscript(note));
      if (!transcriptionSkipped) {
        await runVideoTranscription({ libraryRoot, noteId });
        notes = await readNotes();
        note = findNote(notes, noteId);
        if (!hasSuccessfulTranscript(note)) {
          return sendJson(res, 409, {
            error: "视频转写未成功，无法进入内容分析和爆点分析",
            transcriptStatus: note?.transcriptStatus || "failed",
            transcriptError: note?.transcriptError || ""
          });
        }
      }

      await runVideoAnalysis({ libraryRoot, noteId });
      notes = await readNotes();
      note = findNote(notes, noteId);
      return sendJson(res, 200, {
        ok: true,
        transcriptionSkipped,
        note
      });
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/notes/") && url.pathname.endsWith("/comments")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/notes/".length, -"/comments".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const libraryRoot = await getLibraryRoot();
      const notes = await readNotes();
      const note = findNote(notes, noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      return sendJson(res, 200, await readCommentsSnapshot(note, libraryRoot));
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/notes/") && url.pathname.endsWith("/video")) {
      const noteId = decodeURIComponent(
        url.pathname.slice("/api/notes/".length, -"/video".length)
      );
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const libraryRoot = await getLibraryRoot();
      const notes = await readNotes();
      const note = findNote(notes, noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      return sendJson(res, 200, await findLocalVideo(note, libraryRoot));
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/notes/")) {
      const noteId = decodeURIComponent(url.pathname.slice("/api/notes/".length));
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const libraryRoot = await getLibraryRoot();
      const notes = await readNotes();
      const note = findNote(notes, noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      const next = notes.filter((item) => !findNote([item], noteId));
      const deletedPaths = await deleteNoteFiles(note, libraryRoot);
      await writeNotes(next);
      return sendJson(res, 200, {
        ok: true,
        deletedNoteId: noteId,
        deletedPaths,
        notes: next
      });
    }
    if (req.method === "PATCH" && url.pathname.startsWith("/api/notes/")) {
      const noteId = decodeURIComponent(url.pathname.slice("/api/notes/".length));
      if (!noteId || noteId.includes("/")) return sendJson(res, 400, { error: "invalid note id" });
      const body = await readBody(req);
      const notes = await readNotes();
      const note = notes.find((item) => item.noteId === noteId || item.id === noteId);
      if (!note) return sendJson(res, 404, { error: "note not found" });
      if ("favorite" in body) note.favorite = Boolean(body.favorite);
      if ("remark" in body) note.remark = String(body.remark || "");
      await writeNotes(notes);
      return sendJson(res, 200, note);
    }
    return sendJson(res, 404, { error: "not found" });
  }

  async function serveStatic(req, res) {
    const url = new URL(req.url, "http://localhost");
    const decoded = decodeURIComponent(url.pathname);
    const relativePath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
    const filePath = path.resolve(publicDir, relativePath);
    const publicRoot = `${path.resolve(publicDir)}${path.sep}`;
    if (filePath !== path.resolve(publicDir) && !filePath.startsWith(publicRoot)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }
    try {
      const data = await readFile(filePath);
      const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
      res.writeHead(200, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
      res.end(data);
    } catch {
      if (path.extname(relativePath)) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      const data = await readFile(path.join(publicDir, "index.html"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(data);
    }
  }

  return async function requestHandler(req, res) {
    if (req.url.startsWith("/api/")) {
      try {
        await handleApi(req, res);
      } catch (error) {
        const status = error instanceof SyntaxError ? 400 : error.statusCode || 500;
        await sendJson(res, status, { error: error.message });
      }
      return;
    }
    try {
      await serveStatic(req, res);
    } catch (error) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end(error.message);
    }
  };
}


export async function startServer({ appConfigPath = defaultAppConfigPath, publicDir = defaultPublicDir } = {}) {
  const config = await readJson(appConfigPath, defaultConfig(appConfigPath));
  const server = createServer(createRequestHandler({ appConfigPath, publicDir }));
  await new Promise((resolve, reject) => {
    server.once("error", (error) => {
      reject(new Error(`大绿婶固定使用 http://localhost:${REQUIRED_SERVER_PORT}，但该端口已被占用。请先停止旧的大绿婶服务后再启动。原始错误：${error.message}`));
    });
    server.listen(REQUIRED_SERVER_PORT, "127.0.0.1", resolve);
  });
  if (config.serverPort !== REQUIRED_SERVER_PORT) {
    await writeJson(appConfigPath, { ...config, serverPort: REQUIRED_SERVER_PORT });
  }
  console.log(`大绿婶 running at http://localhost:${REQUIRED_SERVER_PORT}`);
  return server;
}


const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  startServer().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
