import assert from "node:assert/strict";
import { createServer } from "node:http";
import { access, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

import { createRequestHandler, startServer } from "../server.js";


async function jsonFile(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}


async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "da-lv-shen-server-"));
  const libraryRoot = path.join(root, "data");
  const publicDir = path.join(root, "public");
  const appConfigPath = path.join(root, "app-config.json");
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, "index.html"), "<!doctype html><title>大绿婶</title>", "utf8");
  await jsonFile(appConfigPath, { schemaVersion: "da-lv-shen.app-config.v1", libraryRoot, serverPort: 3333 });
  await jsonFile(path.join(libraryRoot, "notes.json"), [{ id: "note-1", noteId: "note-1", favorite: false, remark: "", imageAnalysis: "只读" }]);
  await jsonFile(path.join(libraryRoot, "tasks.json"), []);
  await jsonFile(path.join(libraryRoot, "analysis-config.json"), { analysisRules: { image: "规则" } });
  const handler = createRequestHandler({ appConfigPath, publicDir });
  return { root, libraryRoot, handler };
}


async function isPort3333Available() {
  const probe = createServer((req, res) => res.end("probe"));
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject);
      probe.listen(3333, "127.0.0.1", resolve);
    });
    return true;
  } catch (error) {
    if (error.code === "EADDRINUSE") {
      return false;
    }
    throw error;
  } finally {
    if (probe.listening) {
      await new Promise((resolve) => probe.close(resolve));
    }
  }
}


async function invoke(handler, { method = "GET", url = "/", body, headers = {} } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  request.method = method;
  request.url = url;
  request.headers = headers;
  const response = {
    statusCode: 200,
    headers: {},
    chunks: [],
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
    end(chunk = "") {
      this.chunks.push(Buffer.from(chunk));
    }
  };
  await handler(request, response);
  const text = Buffer.concat(response.chunks).toString("utf8");
  return { status: response.statusCode, headers: response.headers, text, json: () => JSON.parse(text) };
}


test("notes API exposes data and only patches human-editable fields", async (t) => {
  const fx = await fixture();
  const before = (await invoke(fx.handler, { url: "/api/notes" })).json();
  assert.equal(before.length, 1);
  const response = await invoke(fx.handler, {
    url: "/api/notes/note-1",
    method: "PATCH",
    body: { favorite: true, remark: "人工判断", imageAnalysis: "篡改" }
  });
  assert.equal(response.status, 200);
  const saved = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.equal(saved[0].favorite, true);
  assert.equal(saved[0].remark, "人工判断");
  assert.equal(saved[0].imageAnalysis, "只读");
});


test("research notes API uses separate files and only patches human-editable fields", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "viral-1", noteId: "viral-1", favorite: false, remark: "" }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "research-notes.json"), [
    {
      id: "research-1",
      noteId: "research-1",
      important: false,
      remark: "",
      title: "英语老师起号",
      researchSummary: "原总结",
      imageAnalysis: "不应出现在工作调研"
    }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "research-tasks.json"), [
    { taskId: "research-task-1", status: "success", summary: { selectedCount: 1 } }
  ]);

  const list = await invoke(fx.handler, { url: "/api/research-notes" });
  assert.equal(list.status, 200);
  assert.equal(list.json().length, 1);
  assert.equal(list.json()[0].id, "research-1");

  const tasks = await invoke(fx.handler, { url: "/api/research-tasks" });
  assert.equal(tasks.status, 200);
  assert.equal(tasks.json()[0].taskId, "research-task-1");

  const patch = await invoke(fx.handler, {
    url: "/api/research-notes/research-1",
    method: "PATCH",
    body: { important: true, remark: "重点看", researchSummary: "篡改" }
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.json().important, true);
  assert.equal(patch.json().remark, "重点看");
  assert.equal(patch.json().researchSummary, "原总结");

  const savedResearch = JSON.parse(await readFile(path.join(fx.libraryRoot, "research-notes.json"), "utf8"));
  const savedViral = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.equal(savedResearch[0].important, true);
  assert.equal(savedResearch[0].researchSummary, "原总结");
  assert.equal(savedViral[0].id, "viral-1");
});


test("notes API backfills analysisMeta only for non-empty legacy analysis fields", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "legacy-1",
      noteId: "legacy-1",
      imageAnalysis: "图片分析",
      contentAnalysis: "",
      analysisMeta: { imageAnalysis: { agent: "Hermes", analyzedAt: "2026-06-24" } }
    },
    {
      id: "legacy-2",
      noteId: "legacy-2",
      viralAnalysis: "爆点分析"
    }
  ]);

  const response = await invoke(fx.handler, { url: "/api/notes" });

  assert.equal(response.status, 200);
  const body = response.json();
  assert.deepEqual(body[0].analysisMeta.imageAnalysis, { agent: "Hermes", analyzedAt: "2026-06-24" });
  assert.equal(body[0].analysisMeta.contentAnalysis, undefined);
  assert.deepEqual(body[1].analysisMeta.viralAnalysis, { agent: "Codex", analyzedAt: "2026-06-25" });

  const saved = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.deepEqual(saved[1].analysisMeta.viralAnalysis, { agent: "Codex", analyzedAt: "2026-06-25" });
});


test("comments endpoint reads guarded comments snapshots and tolerates missing files", async () => {
  const fx = await fixture();
  const commentFile = path.join(fx.libraryRoot, "documents", "xhs", "commented", "comments-snapshot.json");
  const fallbackFile = path.join(fx.libraryRoot, "documents", "xhs", "fallback", "comments-snapshot.json");
  await jsonFile(commentFile, [
    { author: "甲", text: "一级评论", likes: 3, time: "06-11", location: "吉林", is_reply: false, reply_to: "" },
    { author: "乙", text: "二级回复", likes: 0, time: "06-12", is_reply: true, reply_to: "甲" }
  ]);
  await jsonFile(fallbackFile, [
    { author: "丙", text: "兜底评论", likes: 1, time: "06-13", is_reply: false, reply_to: "" }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "commented", noteId: "commented", commentFile, commentCapturedCount: 2 },
    { id: "fallback", noteId: "fallback", documentsDir: path.dirname(fallbackFile), commentStatus: "failed", commentFile: "" },
    { id: "missing", noteId: "missing", commentFile: "documents/xhs/missing/comments-snapshot.json" }
  ]);

  const ok = await invoke(fx.handler, { url: "/api/notes/commented/comments" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json().count, 2);
  assert.deepEqual(ok.json().comments.map((item) => item.isReply), [false, true]);
  assert.equal(ok.json().comments[0].location, "吉林");

  const fallback = await invoke(fx.handler, { url: "/api/notes/fallback/comments" });
  assert.equal(fallback.status, 200);
  assert.equal(fallback.json().status, "success");
  assert.equal(fallback.json().count, 1);
  assert.equal(fallback.json().comments[0].text, "兜底评论");

  const missing = await invoke(fx.handler, { url: "/api/notes/missing/comments" });
  assert.equal(missing.status, 200);
  assert.equal(missing.json().status, "missing");
});


test("comments endpoint normalizes counts, authors, and safe fields", async () => {
  const fx = await fixture();
  const commentFile = path.join(fx.libraryRoot, "documents", "xhs", "commented", "comments-snapshot.json");
  await jsonFile(commentFile, [
    { author: "作者本人", userId: "author-1", profileUrl: "https://xhs/user/author-1", text: "一级评论", likes: 5, time: "2025-06-11上海", is_reply: false, reply_to: "", rank: 1 },
    { author: "路人", userId: "user-2", profileUrl: "https://xhs/user/user-2", text: "二级回复", likes: 0, time: "06-12北京", is_reply: true, reply_to: "作者本人", rank: 2 },
    { author: "作者本人", userId: "author-1", profileUrl: "https://xhs/user/author-1", text: "作者追评", likes: 1, time: "06-13上海", is_reply: true, reply_to: "路人", rank: 3 }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "commented", noteId: "commented", comments: 347, accountName: "作者本人", authorId: "author-1", commentFile, commentCapturedCount: 3 }
  ]);

  const ok = await invoke(fx.handler, { url: "/api/notes/commented/comments" });
  assert.equal(ok.status, 200);
  const body = ok.json();
  assert.equal(body.status, "success");
  assert.equal(body.sourceCommentCount, 347);
  assert.equal(body.capturedCount, 3);
  assert.equal(body.count, 3);
  assert.equal(body.topLevelCount, 1);
  assert.equal(body.replyCount, 2);
  assert.deepEqual(body.comments.map((item) => item.isAuthor), [true, false, true]);
  assert.equal(body.comments[0].replyCount, 1);
  assert.equal(body.comments[0].location, "上海");
  assert.equal(body.comments[1].location, "北京");
  assert.equal(body.comments[0].userId, undefined);
  assert.equal(body.comments[0].profileUrl, undefined);
  assert.equal(body.comments[0].rank, undefined);
});


test("comments endpoint reports source count when snapshot is missing", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "missing", noteId: "missing", comments: 173, commentFile: "documents/xhs/missing/comments-snapshot.json" }
  ]);

  const missing = await invoke(fx.handler, { url: "/api/notes/missing/comments" });

  assert.equal(missing.status, 200);
  assert.equal(missing.json().status, "missing");
  assert.equal(missing.json().sourceCommentCount, 173);
  assert.equal(missing.json().capturedCount, 0);
});


test("video endpoint scans filesDir by playable priority and blocks outside paths", async () => {
  const fx = await fixture();
  const filesDir = path.join(fx.libraryRoot, "files", "xhs", "video-1");
  await mkdir(filesDir, { recursive: true });
  await writeFile(path.join(filesDir, "clip.mov"), "mov");
  await writeFile(path.join(filesDir, "clip.mp4"), "mp4");
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "video-1", noteId: "video-1", type: "video", filesDir },
    { id: "outside", noteId: "outside", type: "video", filesDir: "/etc" }
  ]);

  const ok = await invoke(fx.handler, { url: "/api/notes/video-1/video" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json().extension, ".mp4");
  assert.match(ok.json().src, /\/api\/assets\?path=/);

  const blocked = await invoke(fx.handler, { url: "/api/notes/outside/video" });
  assert.equal(blocked.status, 403);
});


test("research routes expose local video and run configured summary command", async () => {
  const fx = await fixture();
  const filesDir = path.join(fx.libraryRoot, "files", "xhs", "research-video");
  await mkdir(filesDir, { recursive: true });
  await writeFile(path.join(filesDir, "clip.mp4"), "video");
  await jsonFile(path.join(fx.libraryRoot, "research-notes.json"), [
    {
      id: "research-video",
      noteId: "research-video",
      type: "video",
      filesDir,
      researchSummary: "旧总结",
      transcriptStatus: "success",
      transcriptText: "已有逐字稿"
    }
  ]);

  const calls = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runResearchSummary: async ({ libraryRoot, noteId }) => {
      calls.push({ libraryRoot, noteId });
      const notesPath = path.join(libraryRoot, "research-notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].researchSummary = "新 AI 总结";
      notes[0].researchSummaryStatus = "success";
      await jsonFile(notesPath, notes);
    }
  });

  const video = await invoke(handler, { url: "/api/research-notes/research-video/video" });
  assert.equal(video.status, 200);
  assert.equal(video.json().extension, ".mp4");

  const summarized = await invoke(handler, {
    url: "/api/research-notes/research-video/summarize",
    method: "POST"
  });
  assert.equal(summarized.status, 200);
  assert.equal(summarized.json().note.researchSummary, "新 AI 总结");
  assert.deepEqual(calls, [{ libraryRoot: fx.libraryRoot, noteId: "research-video" }]);
});


test("research video route transcribes before summary when transcript is missing", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "research-notes.json"), [
    { id: "video-missing", noteId: "video-missing", type: "video", transcriptStatus: "pending", transcriptText: "" }
  ]);
  const calls = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runResearchVideoTranscription: async ({ libraryRoot, noteId }) => {
      calls.push(`transcribe:${noteId}`);
      const notesPath = path.join(libraryRoot, "research-notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].transcriptStatus = "success";
      notes[0].transcriptText = "视频逐字稿";
      await jsonFile(notesPath, notes);
    },
    runResearchSummary: async ({ libraryRoot, noteId }) => {
      calls.push(`summary:${noteId}`);
      const notesPath = path.join(libraryRoot, "research-notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].researchSummary = "基于逐字稿总结";
      notes[0].researchSummaryStatus = "success";
      await jsonFile(notesPath, notes);
    }
  });

  const response = await invoke(handler, {
    url: "/api/research-notes/video-missing/transcribe-summarize",
    method: "POST"
  });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["transcribe:video-missing", "summary:video-missing"]);
  assert.equal(response.json().note.transcriptText, "视频逐字稿");
  assert.equal(response.json().note.researchSummary, "基于逐字稿总结");
});


test("delete note removes the library record and local note files", async () => {
  const fx = await fixture();
  const filesDir = path.join(fx.libraryRoot, "files", "xhs", "delete-me");
  const documentsDir = path.join(fx.libraryRoot, "documents", "xhs", "delete-me");
  const siblingDir = path.join(fx.libraryRoot, "files", "xhs", "keep-me");
  await mkdir(filesDir, { recursive: true });
  await mkdir(documentsDir, { recursive: true });
  await mkdir(siblingDir, { recursive: true });
  await writeFile(path.join(filesDir, "cover.jpg"), "cover");
  await writeFile(path.join(documentsDir, "comments-snapshot.json"), "[]");
  await writeFile(path.join(siblingDir, "cover.jpg"), "keep");
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "delete-me",
      noteId: "delete-me",
      type: "image",
      title: "要删除的笔记",
      filesDir,
      documentsDir
    },
    {
      id: "keep-me",
      noteId: "keep-me",
      type: "image",
      title: "保留的笔记",
      filesDir: siblingDir
    }
  ]);

  const response = await invoke(fx.handler, {
    url: "/api/notes/delete-me",
    method: "DELETE"
  });

  assert.equal(response.status, 200);
  assert.equal(response.json().deletedNoteId, "delete-me");
  const saved = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.deepEqual(saved.map((note) => note.noteId), ["keep-me"]);
  await assert.rejects(access(filesDir));
  await assert.rejects(access(documentsDir));
  await access(path.join(siblingDir, "cover.jpg"));
});


test("research delete removes only research records and marks research tasks stopped", async () => {
  const fx = await fixture();
  const filesDir = path.join(fx.libraryRoot, "files", "xhs", "research-delete");
  const documentsDir = path.join(fx.libraryRoot, "documents", "xhs", "research-delete");
  await mkdir(filesDir, { recursive: true });
  await mkdir(documentsDir, { recursive: true });
  await writeFile(path.join(filesDir, "cover.jpg"), "cover");
  await writeFile(path.join(documentsDir, "image-text.txt"), "文字");
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    { id: "viral-keep", noteId: "viral-keep", title: "爆款资料" }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "research-notes.json"), [
    { id: "research-delete", noteId: "research-delete", filesDir, documentsDir },
    { id: "research-keep", noteId: "research-keep", title: "保留资料" }
  ]);
  await jsonFile(path.join(fx.libraryRoot, "research-tasks.json"), [
    { taskId: "research-running", status: "running", failureSummary: "" }
  ]);

  const deleted = await invoke(fx.handler, {
    url: "/api/research-notes/research-delete",
    method: "DELETE"
  });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json().researchNotes.length, 1);

  const savedViral = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.equal(savedViral[0].id, "viral-keep");
  await assert.rejects(access(filesDir));
  await assert.rejects(access(documentsDir));

  const stop = await invoke(fx.handler, {
    url: "/api/emergency-stop",
    method: "POST",
    body: { reason: "测试停止" }
  });
  assert.equal(stop.status, 200);
  const researchTasks = JSON.parse(await readFile(path.join(fx.libraryRoot, "research-tasks.json"), "utf8"));
  assert.equal(researchTasks[0].status, "stopped");
  assert.match(researchTasks[0].failureSummary, /测试停止/);
});


test("config and static routes work without exposing secrets", async (t) => {
  const fx = await fixture();
  const page = (await invoke(fx.handler, { url: "/" })).text;
  assert.match(page, /大绿婶/);
  const config = (await invoke(fx.handler, { url: "/api/config" })).json();
  assert.equal(config.analysisRules.image, "规则");
  const missing = (await invoke(fx.handler, { url: "/api/secrets" })).status;
  assert.equal(missing, 404);
});


test("assets API serves a collected image only from inside the library", async (t) => {
  const fx = await fixture();
  const assetPath = path.join(fx.libraryRoot, "files", "xhs", "note-1", "cover.jpg");
  await mkdir(path.dirname(assetPath), { recursive: true });
  await writeFile(assetPath, "image-bytes");

  const asset = await invoke(fx.handler, { url: `/api/assets?path=${encodeURIComponent(assetPath)}` });
  assert.equal(asset.status, 200);
  assert.match(asset.headers["content-type"], /image\/jpeg/);
  assert.equal(asset.text, "image-bytes");

  const relativeAsset = await invoke(fx.handler, { url: `/api/assets?path=${encodeURIComponent("files/xhs/note-1/cover.jpg")}` });
  assert.equal(relativeAsset.status, 200);
  assert.equal(relativeAsset.text, "image-bytes");

  const projectRelativeAsset = await invoke(fx.handler, { url: `/api/assets?path=${encodeURIComponent("data/files/xhs/note-1/cover.jpg")}` });
  assert.equal(projectRelativeAsset.status, 200);
  assert.equal(projectRelativeAsset.text, "image-bytes");

  const outside = await invoke(fx.handler, { url: `/api/assets?path=${encodeURIComponent("/etc/hosts")}` });
  assert.equal(outside.status, 403);
});


test("assets API supports range requests for local video playback", async () => {
  const fx = await fixture();
  const assetPath = path.join(fx.libraryRoot, "files", "xhs", "video-1", "clip.mp4");
  await mkdir(path.dirname(assetPath), { recursive: true });
  await writeFile(assetPath, "0123456789");

  const response = await invoke(fx.handler, {
    url: `/api/assets?path=${encodeURIComponent(assetPath)}`,
    headers: { range: "bytes=2-5" }
  });

  assert.equal(response.status, 206);
  assert.equal(response.headers["accept-ranges"], "bytes");
  assert.equal(response.headers["content-range"], "bytes 2-5/10");
  assert.equal(response.headers["content-length"], 4);
  assert.match(response.headers["content-type"], /video\/mp4/);
  assert.equal(response.text, "2345");
});


test("emergency stop writes a stop signal, stops OpenCLI daemon, and marks running tasks", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "tasks.json"), [
    { taskId: "running-task", status: "running", startedAt: "now", summary: {}, notes: [], failureSummary: "" },
    { taskId: "done-task", status: "success", startedAt: "before", summary: {}, notes: [] }
  ]);
  const daemonCommands = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    stopOpenCliDaemon: async (command, args) => {
      daemonCommands.push([command, ...args]);
      return { ok: true, stdout: "Daemon stopped", stderr: "" };
    }
  });

  const response = await invoke(handler, {
    url: "/api/emergency-stop",
    method: "POST",
    body: { reason: "用户点击网页端紧急停止" }
  });

  assert.equal(response.status, 200);
  assert.equal(response.json().ok, true);
  assert.deepEqual(daemonCommands, [["opencli", "daemon", "stop"]]);
  const signal = JSON.parse(await readFile(path.join(fx.libraryRoot, "runtime", "emergency-stop.json"), "utf8"));
  assert.equal(signal.reason, "用户点击网页端紧急停止");
  const tasks = JSON.parse(await readFile(path.join(fx.libraryRoot, "tasks.json"), "utf8"));
  assert.equal(tasks.find((task) => task.taskId === "running-task").status, "stopped");
  assert.equal(tasks.find((task) => task.taskId === "done-task").status, "success");
});


test("video transcribe-analyze endpoint transcribes missing transcript before analysis", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "video-1",
      noteId: "video-1",
      type: "video",
      title: "视频笔记",
      transcriptStatus: "pending",
      transcriptText: "",
      contentAnalysis: "",
      viralAnalysis: ""
    }
  ]);
  const calls = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runVideoTranscription: async ({ libraryRoot, noteId }) => {
      calls.push(`transcribe:${noteId}`);
      const notesPath = path.join(libraryRoot, "notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].transcriptStatus = "success";
      notes[0].transcriptText = "视频里讲了三个爆点。";
      await jsonFile(notesPath, notes);
    },
    runVideoAnalysis: async ({ libraryRoot, noteId }) => {
      calls.push(`analyze:${noteId}`);
      const notesPath = path.join(libraryRoot, "notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      assert.equal(notes[0].transcriptText, "视频里讲了三个爆点。");
      notes[0].contentAnalysis = "内容分析已基于逐字稿重跑。";
      notes[0].viralAnalysis = "爆点分析最后生成。";
      await jsonFile(notesPath, notes);
    }
  });

  const response = await invoke(handler, {
    url: "/api/notes/video-1/transcribe-analyze",
    method: "POST"
  });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["transcribe:video-1", "analyze:video-1"]);
  assert.equal(response.json().transcriptionSkipped, false);
  assert.equal(response.json().note.contentAnalysis, "内容分析已基于逐字稿重跑。");
  assert.equal(response.json().note.viralAnalysis, "爆点分析最后生成。");
});


test("image note analyze endpoint reruns the four analysis fields", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "image-1",
      noteId: "image-1",
      type: "image",
      title: "AI 产品经理如何做选题",
      imageAnalysis: "",
      contentAnalysis: "",
      commentAnalysis: "",
      viralAnalysis: ""
    }
  ]);
  const calls = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runNoteAnalysis: async ({ libraryRoot, noteId }) => {
      calls.push(`analyze:${noteId}`);
      const notesPath = path.join(libraryRoot, "notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].imageAnalysis = "封面分析已生成。";
      notes[0].contentAnalysis = "内容分析已生成。";
      notes[0].commentAnalysis = "评论分析已生成。";
      notes[0].viralAnalysis = "爆点分析最后生成。";
      await jsonFile(notesPath, notes);
    }
  });

  const response = await invoke(handler, {
    url: "/api/notes/image-1/analyze",
    method: "POST"
  });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["analyze:image-1"]);
  assert.equal(response.json().note.imageAnalysis, "封面分析已生成。");
  assert.equal(response.json().note.contentAnalysis, "内容分析已生成。");
  assert.equal(response.json().note.commentAnalysis, "评论分析已生成。");
  assert.equal(response.json().note.viralAnalysis, "爆点分析最后生成。");
});


test("image note analyze endpoint refuses to write fake analysis when no real analyzer is configured", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "image-no-analyzer",
      noteId: "image-no-analyzer",
      type: "image",
      title: "没有真实分析器",
      imageAnalysis: "旧封面分析",
      contentAnalysis: "旧内容分析",
      commentAnalysis: "旧评论分析",
      viralAnalysis: "旧爆点分析"
    }
  ]);

  const response = await invoke(fx.handler, {
    url: "/api/notes/image-no-analyzer/analyze",
    method: "POST"
  });

  assert.equal(response.status, 501);
  assert.match(response.json().error, /真实 AI 分析器/);
  const saved = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.equal(saved[0].imageAnalysis, "旧封面分析");
  assert.equal(saved[0].contentAnalysis, "旧内容分析");
  assert.equal(saved[0].commentAnalysis, "旧评论分析");
  assert.equal(saved[0].viralAnalysis, "旧爆点分析");
});


test("video transcribe-analyze endpoint skips transcription when transcript already exists", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "video-ready",
      noteId: "video-ready",
      type: "video",
      title: "已有逐字稿视频",
      transcriptStatus: "success",
      transcriptText: "已有逐字稿。",
      contentAnalysis: "旧内容分析",
      viralAnalysis: "旧爆点分析"
    }
  ]);
  const calls = [];
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runVideoTranscription: async ({ noteId }) => calls.push(`transcribe:${noteId}`),
    runVideoAnalysis: async ({ libraryRoot, noteId }) => {
      calls.push(`analyze:${noteId}`);
      const notesPath = path.join(libraryRoot, "notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].contentAnalysis = "根据现有逐字稿重新分析。";
      notes[0].viralAnalysis = "重新生成爆点分析。";
      await jsonFile(notesPath, notes);
    }
  });

  const response = await invoke(handler, {
    url: "/api/notes/video-ready/transcribe-analyze",
    method: "POST"
  });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["analyze:video-ready"]);
  assert.equal(response.json().transcriptionSkipped, true);
  assert.equal(response.json().note.contentAnalysis, "根据现有逐字稿重新分析。");
});


test("video transcribe-analyze endpoint refuses to write fake analysis when no real analyzer is configured", async (t) => {
  const oldCommand = process.env.DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND;
  delete process.env.DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND;
  t.after(() => {
    if (oldCommand === undefined) delete process.env.DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND;
    else process.env.DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND = oldCommand;
  });
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "video-built-in",
      noteId: "video-built-in",
      platform: "小红书",
      type: "video",
      favorite: false,
      title: "高考英语考前干货汇总，全是考场实战技巧",
      url: "https://www.xiaohongshu.com/explore/video-built-in",
      publishDate: "2026-06-05",
      accountName: "哈佛亮爸教育规划",
      likes: 2101,
      collects: 3166,
      comments: 68,
      content: "家里有考生赶紧留存，其他年级也可以参考。",
      tags: ["#2026高考", "#高考英语", "#中高考"],
      captureKeyword: ["英语提分"],
      viralLevel: "高潜力",
      viralScore: 5954,
      imageAnalysis: "封面用人物出镜和大字标题建立考前紧迫感。",
      commentAnalysis: "评论集中在求提分方法、考前复习节奏和资料保存。",
      transcriptStatus: "success",
      transcriptText: "视频里先讲高考英语考前不要盲目刷题，再讲作文模板、阅读定位和完形填空口诀，最后提醒把错题按题型复盘。",
      contentAnalysis: "旧内容分析",
      viralAnalysis: "旧爆点分析",
      remark: ""
    }
  ]);

  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runVideoTranscription: async () => {
      throw new Error("transcription should be skipped when transcript exists");
    }
  });

  const response = await invoke(handler, {
    url: "/api/notes/video-built-in/transcribe-analyze",
    method: "POST"
  });

  assert.equal(response.status, 501);
  assert.match(response.json().error, /真实 AI 分析器/);
  const saved = JSON.parse(await readFile(path.join(fx.libraryRoot, "notes.json"), "utf8"));
  assert.equal(saved[0].contentAnalysis, "旧内容分析");
  assert.equal(saved[0].viralAnalysis, "旧爆点分析");
});


test("video transcribe-analyze endpoint returns concise transcription failures", async () => {
  const fx = await fixture();
  await jsonFile(path.join(fx.libraryRoot, "notes.json"), [
    {
      id: "video-failed",
      noteId: "video-failed",
      type: "video",
      title: "失败视频",
      transcriptStatus: "pending",
      transcriptText: "",
      transcriptError: ""
    }
  ]);
  const handler = createRequestHandler({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public"),
    runVideoTranscription: async ({ libraryRoot }) => {
      const notesPath = path.join(libraryRoot, "notes.json");
      const notes = JSON.parse(await readFile(notesPath, "utf8"));
      notes[0].transcriptStatus = "failed";
      notes[0].transcriptError = "transcription API returned HTTP 400";
      await jsonFile(notesPath, notes);
    },
    runVideoAnalysis: async () => {
      throw new Error("analysis should not run after failed transcription");
    }
  });

  const response = await invoke(handler, {
    url: "/api/notes/video-failed/transcribe-analyze",
    method: "POST"
  });

  assert.equal(response.status, 409);
  const body = response.json();
  assert.equal(body.error, "视频转写未成功，无法进入内容分析和爆点分析");
  assert.equal(body.transcriptStatus, "failed");
  assert.equal(body.transcriptError, "transcription API returned HTTP 400");
  assert.equal(Object.hasOwn(body, "note"), false);
});


test("web server is pinned to port 3333 and does not auto-increment", async (t) => {
  if (!(await isPort3333Available())) {
    t.skip("port 3333 is already occupied by an external process");
    return;
  }

  const fx = await fixture();
  await jsonFile(path.join(fx.root, "app-config.json"), {
    schemaVersion: "da-lv-shen.app-config.v1",
    libraryRoot: fx.libraryRoot,
    serverPort: 3336
  });

  const server = await startServer({
    appConfigPath: path.join(fx.root, "app-config.json"),
    publicDir: path.join(fx.root, "public")
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  assert.equal(server.address().port, 3333);
  const saved = JSON.parse(await readFile(path.join(fx.root, "app-config.json"), "utf8"));
  assert.equal(saved.serverPort, 3333);
});


test("web server fails loudly when strict port 3333 is occupied", async (t) => {
  if (!(await isPort3333Available())) {
    t.skip("port 3333 is already occupied by an external process");
    return;
  }

  const fx = await fixture();
  const blocker = createServer((req, res) => res.end("occupied"));
  await new Promise((resolve, reject) => {
    blocker.once("error", reject);
    blocker.listen(3333, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => blocker.close(resolve)));

  await assert.rejects(
    startServer({
      appConfigPath: path.join(fx.root, "app-config.json"),
      publicDir: path.join(fx.root, "public")
    }),
    /3333/
  );
});
