from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

try:
    from .da_lv_shen_contract import build_asset_filename, default_note, merge_note, safe_slug
    from .init_library import initialize_library
except ImportError:
    from da_lv_shen_contract import build_asset_filename, default_note, merge_note, safe_slug
    from init_library import initialize_library


JsonRunner = Callable[[list[str], int], tuple[Any, str, str]]
Sleeper = Callable[[float], None]
RandomBetween = Callable[[float, float], float]
BROWSER_ERROR_MARKERS = ("browser", "chrome", "extension", "connection refused", "websocket", "target closed")
RATE_LIMIT_MARKERS = ("too many requests", "rate limit", "访问过于频繁", "操作过于频繁", "验证码", "风控")
ACTION_DELAY_RANGE = (3, 9)
NOTE_DONE_DELAY_RANGE = (8, 15)
KEYWORD_DONE_DELAY_RANGE = (10, 18)
RETRY_DELAY_RANGE = (8, 15)
IMAGE_EXTENSIONS = {".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"}
VIDEO_EXTENSIONS = {".m4v", ".mov", ".mp4", ".webm"}


class CommandFailure(RuntimeError):
    def __init__(self, message: str, stdout: str = "", stderr: str = "") -> None:
        super().__init__(message)
        self.stdout = stdout
        self.stderr = stderr


class SafetyStop(RuntimeError):
    pass


class RequestBudget:
    def __init__(self, max_requests: int) -> None:
        self.max_requests = max_requests
        self.used_requests = 0

    def consume(self, command: list[str]) -> None:
        if self.used_requests >= self.max_requests:
            raise SafetyStop(f"本轮请求次数已经到上限（{self.max_requests} 次），婶子先停下，避免继续刷小红书。")
        self.used_requests += 1


def stop_signal_path(root: Path) -> Path:
    return root / "runtime" / "emergency-stop.json"


def should_stop(root: Path) -> bool:
    return stop_signal_path(root).exists()


def clear_stop_signal(root: Path) -> None:
    path = stop_signal_path(root)
    if path.exists():
        path.unlink()


def is_rate_limit_error(error: Exception) -> bool:
    text = " ".join([str(error), getattr(error, "stdout", ""), getattr(error, "stderr", "")]).lower()
    return any(marker.lower() in text for marker in RATE_LIMIT_MARKERS)


def is_rate_limit_payload(payload: Any) -> bool:
    try:
        text = json.dumps(payload, ensure_ascii=False).lower()
    except TypeError:
        text = str(payload).lower()
    return any(marker.lower() in text for marker in RATE_LIMIT_MARKERS)


def stop_opencli_daemon(timeout: int = 20) -> None:
    try:
        run_text_command(["opencli", "daemon", "stop"], timeout)
    except Exception:
        pass


def is_xhs_opencli_command(command: list[str]) -> bool:
    return len(command) >= 3 and command[0] == "opencli" and command[1] == "xiaohongshu"


def sleep_for_range(
    delay_range: tuple[float, float],
    sleeper: Sleeper = time.sleep,
    random_between: RandomBetween = random.uniform,
) -> None:
    sleeper(random_between(*delay_range))


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Serial Agent Reach/OpenCLI collector for 大绿婶.")
    parser.add_argument("--keyword", action="append", required=True, help="Xiaohongshu keyword; repeat 1-10 times.")
    parser.add_argument("--library-root", required=True, help="Da Lv Shen library root.")
    parser.add_argument("--mode", choices=["fixed_count", "quality_first"], default="quality_first")
    parser.add_argument("--fixed-per-keyword", type=int, default=5)
    parser.add_argument("--candidate-limit", type=int, default=20)
    parser.add_argument("--max-selected-per-keyword", type=int, default=10)
    parser.add_argument("--image-per-keyword", type=int, default=0)
    parser.add_argument("--video-per-keyword", type=int, default=0)
    parser.add_argument("--publish-start", default="")
    parser.add_argument("--publish-end", default="")
    parser.add_argument("--comment-limit", type=int, default=None)
    parser.add_argument("--with-replies", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--download-assets", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--write-raw", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument("--timeout", type=int, choices=range(20, 31), default=30)
    parser.add_argument("--max-requests", type=int, default=80, help="Hard cap for external Xiaohongshu/OpenCLI requests.")
    args = parser.parse_args(argv)
    if not 1 <= len(args.keyword) <= 10:
        parser.error("--keyword must be provided 1 to 10 times")
    if not 1 <= args.max_requests <= 1000:
        parser.error("--max-requests must be between 1 and 1000")
    if args.image_per_keyword < 0 or args.video_per_keyword < 0:
        parser.error("--image-per-keyword and --video-per-keyword must be non-negative")
    return args


def resolve_comment_limit(cli_value: int | None, config: dict[str, Any]) -> int:
    comments_config = config.get("comments", {}) if isinstance(config, dict) else {}
    raw_value = cli_value
    if raw_value is None:
        raw_value = comments_config.get("totalLimit", comments_config.get("topLevelLimit", 50))
    try:
        limit = int(raw_value)
    except (TypeError, ValueError) as exc:
        raise ValueError("--comment-limit must be an integer between 1 and 200") from exc
    if not 1 <= limit <= 200:
        raise ValueError("--comment-limit must be between 1 and 200")
    return limit


def run_json_command(command: list[str], timeout: int) -> tuple[Any, str, str]:
    try:
        completed = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise CommandFailure(f"command timed out after {timeout}s", exc.stdout or "", exc.stderr or "") from exc
    if completed.returncode != 0:
        raise CommandFailure(
            f"command exited {completed.returncode}: {' '.join(command[:3])}", completed.stdout, completed.stderr
        )
    stdout = completed.stdout.strip()
    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError as exc:
        json_line = next((line for line in reversed(stdout.splitlines()) if line.lstrip().startswith(("{", "["))), "")
        try:
            payload = json.loads(json_line)
        except json.JSONDecodeError:
            raise CommandFailure("command did not return valid JSON", completed.stdout, completed.stderr) from exc
    return payload, completed.stdout, completed.stderr


def run_text_command(command: list[str], timeout: int) -> tuple[str, str]:
    try:
        completed = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise CommandFailure(f"command timed out after {timeout}s", exc.stdout or "", exc.stderr or "") from exc
    if completed.returncode != 0:
        raise CommandFailure(f"command exited {completed.returncode}: {' '.join(command)}", completed.stdout, completed.stderr)
    return completed.stdout, completed.stderr


def run_json_with_retry(
    command: list[str],
    timeout: int,
    runner: JsonRunner = run_json_command,
    budget: RequestBudget | None = None,
    root: Path | None = None,
    sleeper: Sleeper = time.sleep,
    random_between: RandomBetween = random.uniform,
) -> tuple[Any, str, str]:
    failures: list[Exception] = []
    should_throttle = is_xhs_opencli_command(command)
    for attempt in range(2):
        if root and should_stop(root):
            raise SafetyStop("用户已经在网页端点了紧急停止，婶子马上收手。")
        if budget:
            budget.consume(command)
        if should_throttle:
            sleep_for_range(ACTION_DELAY_RANGE, sleeper=sleeper, random_between=random_between)
        try:
            payload, stdout, stderr = runner(command, timeout)
            if is_rate_limit_payload(payload):
                raise CommandFailure("too many requests", stdout, stderr)
            return payload, stdout, stderr
        except Exception as exc:  # keep the wrapper usable with injected runners
            failures.append(exc)
            if is_rate_limit_error(exc):
                raise exc
            if should_throttle and attempt == 0:
                sleep_for_range(RETRY_DELAY_RANGE, sleeper=sleeper, random_between=random_between)
    last = failures[-1]
    if isinstance(last, CommandFailure):
        raise last
    raise CommandFailure(str(last)) from last


def write_tasks(library_root: Path, task: dict[str, Any]) -> None:
    path = library_root / "tasks.json"
    tasks = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    tasks = [item for item in tasks if item.get("taskId") != task.get("taskId")]
    tasks.append(task)
    path.write_text(json.dumps(tasks, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def save_raw(raw_dir: Path, name: str, stdout: str, stderr: str = "") -> None:
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / f"{name}.stdout.txt").write_text(stdout or "", encoding="utf-8")
    if stderr:
        (raw_dir / f"{name}.stderr.txt").write_text(stderr, encoding="utf-8")


def viral_score(note: dict[str, Any]) -> int:
    return (
        count_value(note.get("likes", 0))
        + count_value(note.get("collects", 0)) * 12 // 10
        + count_value(note.get("comments", 0)) * 8 // 10
    )


def date_key(value: Any) -> str:
    text = str(value or "")
    match = re.search(r"\d{4}-\d{1,2}-\d{1,2}", text)
    if not match:
        return ""
    parts = match.group(0).split("-")
    return f"{int(parts[0]):04d}-{int(parts[1]):02d}-{int(parts[2]):02d}"


def publish_date_in_range(note: dict[str, Any], publish_start: str = "", publish_end: str = "") -> bool:
    if not publish_start and not publish_end:
        return True
    published = date_key(first_value(note, "publishDate", "publish_date", "published_at", "date"))
    if not published:
        return False
    if publish_start and published < date_key(publish_start):
        return False
    if publish_end and published > date_key(publish_end):
        return False
    return True


def select_notes(
    notes: list[dict[str, Any]],
    mode: str,
    fixed_per_keyword: int,
    max_selected: int,
    image_per_keyword: int = 0,
    video_per_keyword: int = 0,
    publish_start: str = "",
    publish_end: str = "",
) -> list[dict[str, Any]]:
    filtered = [note for note in notes if publish_date_in_range(note, publish_start, publish_end)]
    ranked = sorted(filtered, key=viral_score, reverse=True)
    if image_per_keyword or video_per_keyword:
        if not all(has_type_hint(note) for note in ranked):
            return ranked[:max_selected]
        images = [note for note in ranked if candidate_type(note) == "image"][:image_per_keyword]
        videos = [note for note in ranked if candidate_type(note) == "video"][:video_per_keyword]
        return images + videos
    if mode == "fixed_count":
        return ranked[:fixed_per_keyword]
    return ranked[:max_selected]


def build_note_commands(
    note_url: str,
    note_files_dir: Path,
    comment_limit: int,
    with_replies: bool,
    download_assets: bool,
) -> list[list[str]]:
    commands = [
        ["opencli", "xiaohongshu", "note", note_url, "-f", "json"],
        [
            "opencli", "xiaohongshu", "comments", note_url, "--limit", str(comment_limit),
            "--with-replies", "true" if with_replies else "false", "-f", "json",
        ],
    ]
    if download_assets:
        commands.append(["opencli", "xiaohongshu", "download", note_url, "--output", str(note_files_dir), "-f", "json"])
    return commands


def is_browser_error(error: Exception) -> bool:
    text = " ".join([str(error), getattr(error, "stdout", ""), getattr(error, "stderr", "")]).lower()
    return any(marker in text for marker in BROWSER_ERROR_MARKERS)


def find_dict_list(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list) and all(isinstance(item, dict) for item in payload):
        return payload
    if isinstance(payload, dict):
        for key in ["items", "notes", "feeds", "results", "list", "data"]:
            if key in payload:
                result = find_dict_list(payload[key])
                if result:
                    return result
        for value in payload.values():
            result = find_dict_list(value)
            if result:
                return result
    return []


def unwrap_note(payload: Any) -> dict[str, Any]:
    if isinstance(payload, list):
        field_values: dict[str, Any] = {}
        for item in payload:
            if not isinstance(item, dict):
                continue
            field = item.get("field")
            if field not in (None, "") and "value" in item:
                field_values[str(field)] = item.get("value")
        return field_values
    if not isinstance(payload, dict):
        return {}
    for key in ["note", "noteDetail", "item", "data"]:
        value = payload.get(key)
        if isinstance(value, dict):
            nested = unwrap_note(value)
            return nested or value
    return payload


def first_value(source: dict[str, Any], *keys: str, default: Any = "") -> Any:
    for key in keys:
        value = source.get(key)
        if value not in (None, "", []):
            return value
    return default


def count_value(value: Any) -> int:
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value or "0").strip().replace(",", "")
    multiplier = 10000 if text.endswith("万") else 1
    text = text.removesuffix("万")
    try:
        return int(float(text) * multiplier)
    except ValueError:
        return 0


def candidate_url(candidate: dict[str, Any]) -> str:
    url = str(first_value(candidate, "url", "noteUrl", "note_url", "shareUrl", "link"))
    if url:
        return url
    note_id = str(first_value(candidate, "noteId", "note_id", "id"))
    token = str(first_value(candidate, "xsec_token", "xsecToken"))
    if note_id and token:
        return f"https://www.xiaohongshu.com/explore/{note_id}?xsec_token={token}&xsec_source=pc_search"
    return ""


def candidate_id(candidate: dict[str, Any], url: str) -> str:
    value = str(first_value(candidate, "noteId", "note_id", "id"))
    if value:
        return value
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]


def extract_note_id(value: str) -> str:
    text = str(value or "")
    match = re.search(r"(?:explore|search_result)/([A-Za-z0-9]+)", text)
    return match.group(1) if match else text


def image_urls(note: dict[str, Any]) -> list[str]:
    values = first_value(note, "images", "imageList", "image_list", "remoteImages", default=[])
    if not isinstance(values, list):
        return []
    result: list[str] = []
    for value in values:
        if isinstance(value, str):
            url = value
        elif isinstance(value, dict):
            url = str(first_value(value, "url", "urlDefault", "url_default", "originUrl", "original"))
        else:
            url = ""
        if url and url not in result:
            result.append(url)
    return result


def candidate_type(candidate: dict[str, Any]) -> str:
    value = str(first_value(candidate, "type", "noteType", "modelType", default="image")).lower()
    return "video" if "video" in value else "image"


def has_type_hint(candidate: dict[str, Any]) -> bool:
    return any(first_value(candidate, key) not in ("", None, []) for key in ["type", "noteType", "modelType"])


def collectable_candidates(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return list(candidates)


def normalize_note(candidate: dict[str, Any], detail_payload: Any, keyword: str, capture_time: str, task_id: str) -> dict[str, Any]:
    detail = unwrap_note(detail_payload)
    combined = {**candidate, **detail}
    url = candidate_url(combined) or candidate_url(candidate)
    note_id = candidate_id(combined, url)
    title = str(first_value(combined, "title", "displayTitle", "name", default="未命名笔记"))
    note = default_note(note_id, url, title, keyword, capture_time)
    author_value = first_value(combined, "author", default="")
    user = first_value(combined, "user", default={})
    if not isinstance(user, dict):
        user = {}
    interact = first_value(combined, "interactInfo", "interact_info", "stats", default={})
    if not isinstance(interact, dict):
        interact = {}
    note.update({
        "type": candidate_type(combined),
        "publishDate": str(first_value(combined, "publishDate", "publish_date", "published_at", "date")),
        "accountName": str(first_value(combined, "accountName", "nickname", default=first_value(user, "nickname", "name", default=author_value))),
        "authorId": str(first_value(combined, "authorId", "author_id", "userId", default=first_value(user, "userId", "user_id", "id"))),
        "authorUrl": str(first_value(combined, "authorUrl", "author_url", default=first_value(user, "url"))),
        "likes": count_value(first_value(combined, "likes", "likedCount", "liked_count", default=first_value(interact, "likedCount", "liked_count"))),
        "collects": count_value(first_value(combined, "collects", "collectedCount", "collected_count", default=first_value(interact, "collectedCount", "collected_count"))),
        "comments": count_value(first_value(combined, "comments", "commentCount", "comment_count", default=first_value(interact, "commentCount", "comment_count"))),
        "content": str(first_value(combined, "content", "desc", "description")),
        "tags": first_value(combined, "tags", "hashtags", default=[]),
        "remoteImages": image_urls(combined),
        "taskIds": [task_id],
    })
    if not isinstance(note["tags"], list):
        note["tags"] = [part for part in re.split(r"[,，、;；\s]+", str(note["tags"])) if part]
    note["tags"] = [str(tag.get("name") if isinstance(tag, dict) else tag) for tag in note["tags"]]
    note["viralScore"] = viral_score(note)
    note["viralLevel"] = "强爆款" if note["viralScore"] >= 5000 else "高潜力" if note["viralScore"] >= 1000 else "普通候选"
    return note


def is_image_file(path: Path) -> bool:
    return path.suffix.lower() in IMAGE_EXTENSIONS


def is_video_file(path: Path) -> bool:
    return path.suffix.lower() in VIDEO_EXTENSIONS


def normalize_downloaded_assets(note: dict[str, Any], note_files_dir: Path) -> list[str]:
    files = sorted(path for path in note_files_dir.rglob("*") if path.is_file())
    image_paths: list[str] = []
    has_video = any(is_video_file(path) for path in files)
    has_cover = False
    for index, source in enumerate(files, start=1):
        if is_video_file(source):
            role = "video"
        elif is_image_file(source) and not has_cover:
            role = "cover"
            has_cover = True
        elif is_image_file(source):
            role = "image"
        else:
            role = "file"
        target_name = build_asset_filename(
            "xhs", note["id"], note.get("authorId", ""), note.get("publishDate", ""), index,
            role, source.suffix or ".bin",
        )
        target = note_files_dir / target_name
        if source != target:
            if target.exists():
                target.unlink()
            source.replace(target)
        if role in {"cover", "image"}:
            image_paths.append(str(target))
    if has_video:
        note["type"] = "video"
    elif image_paths:
        note["type"] = "image"
    note["filesDir"] = str(note_files_dir)
    note["images"] = image_paths
    note["coverImage"] = image_paths[0] if image_paths else ""
    if image_paths:
        note["assetStatus"] = "success"
        note["assetError"] = ""
    else:
        note["assetStatus"] = "failed"
        note["assetError"] = "素材目录里没有可展示图片，无法生成网页封面。"
    return image_paths


def iter_payload_items(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]
    if isinstance(payload, dict):
        items = find_dict_list(payload)
        return items or [payload]
    return []


def comment_count(payload: Any) -> int:
    if isinstance(payload, dict):
        for key in ["comments", "items", "list", "data"]:
            value = payload.get(key)
            if isinstance(value, list):
                return len([item for item in value if isinstance(item, dict)])
    return len(iter_payload_items(payload))


def backfill_publish_date_from_raw(note: dict[str, Any], raw_root: Path) -> bool:
    if note.get("publishDate") or not raw_root.exists():
        return False
    note_ids = {
        extract_note_id(str(note.get("id", ""))),
        extract_note_id(str(note.get("noteId", ""))),
        extract_note_id(str(note.get("url", ""))),
    }
    note_ids.discard("")
    note_title = str(note.get("title", "")).strip()
    for path in sorted(raw_root.glob("**/*search*.stdout.txt")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8").strip() or "null")
        except json.JSONDecodeError:
            continue
        for item in iter_payload_items(payload):
            published_at = first_value(item, "published_at", "publishDate", "publish_date", "date")
            if not published_at:
                continue
            item_ids = {
                extract_note_id(str(item.get("id", ""))),
                extract_note_id(str(item.get("noteId", ""))),
                extract_note_id(str(item.get("note_id", ""))),
                extract_note_id(str(item.get("url", ""))),
                extract_note_id(str(item.get("noteUrl", ""))),
            }
            item_ids.discard("")
            item_title = str(first_value(item, "title", "displayTitle", "name")).strip()
            if note_ids.intersection(item_ids) or (note_title and item_title == note_title):
                note["publishDate"] = str(published_at)
                return True
    return False


def write_notes(library_root: Path, incoming: dict[str, Any]) -> None:
    path = library_root / "notes.json"
    notes = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    existing = next((note for note in notes if note.get("id") == incoming.get("id")), None)
    next_note = merge_note(existing, incoming) if existing else incoming
    notes = [note for note in notes if note.get("id") != incoming.get("id")]
    notes.append(next_note)
    path.write_text(json.dumps(notes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def preflight(timeout: int) -> None:
    for executable in ["agent-reach", "opencli"]:
        if not shutil.which(executable):
            raise CommandFailure(f"missing executable: {executable}")
    run_json_with_retry(["agent-reach", "doctor", "--json"], timeout)
    run_text_command(["opencli", "doctor"], timeout)
    run_json_with_retry(["opencli", "xiaohongshu", "whoami", "-f", "json"], timeout)


def new_task(args: argparse.Namespace, root: Path) -> dict[str, Any]:
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    task_id = "da-lv-shen-" + datetime.now().strftime("%Y%m%d%H%M%S")
    config_path = root / "analysis-config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    return {
        "taskId": task_id,
        "keywords": args.keyword,
        "collectionMode": args.mode,
        "status": "running",
        "startedAt": now,
        "endedAt": "",
        "libraryRoot": str(root),
        "configSnapshot": config,
        "summary": {key: 0 for key in [
            "candidateCount", "selectedCount", "skippedVideoCount", "detailSuccessCount",
            "commentSuccessCount", "assetSuccessCount", "transcriptSuccessCount",
            "analysisSuccessCount", "documentSuccessCount",
        ]},
        "failureSummary": "",
        "keywordResults": [],
        "notes": [],
    }


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    root = initialize_library(args.library_root)
    config_path = root / "analysis-config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    try:
        args.comment_limit = resolve_comment_limit(args.comment_limit, config)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    clear_stop_signal(root)
    try:
        preflight(args.timeout)
    except Exception as exc:
        print(f"╭(°A°`)╮孩儿啊，婶子这边的 Agent Reach / OpenCLI / Chrome / 小红书登录环境没准备好：{exc}", file=sys.stderr)
        return 2

    task = new_task(args, root)
    raw_dir = root / "raw" / task["taskId"]
    write_tasks(root, task)
    browser_errors = 0
    budget = RequestBudget(args.max_requests)
    selected_seen: set[str] = set()

    for keyword_index, keyword in enumerate(args.keyword, start=1):
        if should_stop(root):
            task["status"] = "stopped"
            task["endedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            task["failureSummary"] = (task["failureSummary"] + "; 用户点击网页端紧急停止").strip("; ")
            write_tasks(root, task)
            stop_opencli_daemon(args.timeout)
            return 5
        keyword_result = {"keyword": keyword, "status": "running", "candidateCount": 0, "error": ""}
        task["keywordResults"].append(keyword_result)
        write_tasks(root, task)
        search_cmd = ["opencli", "xiaohongshu", "search", keyword, "--limit", str(args.candidate_limit), "-f", "json"]
        try:
            payload, stdout, stderr = run_json_with_retry(search_cmd, args.timeout, budget=budget, root=root)
            if args.write_raw:
                save_raw(raw_dir, f"{keyword_index:02d}_search_{safe_slug(keyword)}", stdout, stderr)
            candidates = find_dict_list(payload)[: args.candidate_limit]
            keyword_result.update({"status": "success", "candidateCount": len(candidates)})
            task["summary"]["candidateCount"] += len(candidates)
        except Exception as exc:
            keyword_result.update({"status": "failed", "error": str(exc)})
            task["failureSummary"] = (task["failureSummary"] + f"; {keyword}: {exc}").strip("; ")
            if args.write_raw:
                save_raw(raw_dir, f"{keyword_index:02d}_search_{safe_slug(keyword)}", getattr(exc, "stdout", ""), getattr(exc, "stderr", str(exc)))
            browser_errors = browser_errors + 1 if is_browser_error(exc) else 0
            write_tasks(root, task)
            if isinstance(exc, SafetyStop) or is_rate_limit_error(exc):
                task["status"] = "rate_limited" if is_rate_limit_error(exc) else "stopped"
                task["endedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                if is_rate_limit_error(exc):
                    task["failureSummary"] = (task["failureSummary"] + "; 小红书提示访问太频繁，已自动停止").strip("; ")
                write_tasks(root, task)
                stop_opencli_daemon(args.timeout)
                return 4
            if browser_errors >= 2:
                break
            continue

        selected = select_notes(
            collectable_candidates(candidates),
            args.mode,
            args.fixed_per_keyword,
            args.max_selected_per_keyword,
            image_per_keyword=args.image_per_keyword,
            video_per_keyword=args.video_per_keyword,
            publish_start=args.publish_start,
            publish_end=args.publish_end,
        )
        keyword_result.update({
            "candidateSelectedForReview": len(selected),
            "selectedCount": 0,
            "selectedImageCount": 0,
            "selectedVideoCount": 0,
        })
        write_tasks(root, task)
        keyword_image_count = 0
        keyword_video_count = 0

        for candidate in selected:
            if (
                args.image_per_keyword
                and args.video_per_keyword
                and keyword_image_count >= args.image_per_keyword
                and keyword_video_count >= args.video_per_keyword
            ):
                break
            url = candidate_url(candidate)
            if not url:
                task["failureSummary"] = (task["failureSummary"] + "; 搜索结果缺少完整 URL/xsec_token").strip("; ")
                continue
            note_id = candidate_id(candidate, url)
            if note_id in selected_seen:
                continue
            selected_seen.add(note_id)
            note_files_dir = root / "files" / "xhs" / safe_slug(note_id)
            note_files_dir.mkdir(parents=True, exist_ok=True)
            task_note = {
                "noteId": note_id,
                "url": url,
                "status": "running",
                "steps": {
                    name: {"status": "pending", "error": ""}
                    for name in ["detail", "comment", "asset", "transcript", "analysis", "document"]
                },
                "retryActions": [],
            }
            task["notes"].append(task_note)
            commands = build_note_commands(url, note_files_dir, args.comment_limit, args.with_replies, args.download_assets)
            detail_payload: Any = candidate
            comment_payload: Any = None

            for command_index, command in enumerate(commands):
                step = {"note": "detail", "comments": "comment", "download": "asset"}[command[2]]
                task_note["steps"][step]["status"] = "running"
                write_tasks(root, task)
                try:
                    payload, stdout, stderr = run_json_with_retry(command, args.timeout, budget=budget, root=root)
                    if args.write_raw:
                        save_raw(raw_dir, f"{safe_slug(note_id)}_{command_index + 1:02d}_{step}", stdout, stderr)
                    task_note["steps"][step] = {"status": "success", "error": ""}
                    browser_errors = 0
                    if step == "detail":
                        detail_payload = payload
                        task["summary"]["detailSuccessCount"] += 1
                    elif step == "comment":
                        comment_payload = payload
                        docs_dir = root / "documents" / "xhs" / safe_slug(note_id)
                        docs_dir.mkdir(parents=True, exist_ok=True)
                        (docs_dir / "comments-snapshot.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                        task["summary"]["commentSuccessCount"] += 1
                    elif step == "asset":
                        task["summary"]["assetSuccessCount"] += 1
                except Exception as exc:
                    task_note["steps"][step] = {"status": "failed", "error": str(exc)}
                    task_note["retryActions"].append(step)
                    if args.write_raw:
                        save_raw(raw_dir, f"{safe_slug(note_id)}_{command_index + 1:02d}_{step}", getattr(exc, "stdout", ""), getattr(exc, "stderr", str(exc)))
                    browser_errors = browser_errors + 1 if is_browser_error(exc) else 0
                    if isinstance(exc, SafetyStop) or is_rate_limit_error(exc):
                        task_note["status"] = "failed"
                        task["status"] = "rate_limited" if is_rate_limit_error(exc) else "stopped"
                        task["endedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                        task["failureSummary"] = (task["failureSummary"] + f"; {exc}").strip("; ")
                        if is_rate_limit_error(exc):
                            task["failureSummary"] = (task["failureSummary"] + "; 小红书提示访问太频繁，已自动停止").strip("; ")
                        write_tasks(root, task)
                        stop_opencli_daemon(args.timeout)
                        return 4
                write_tasks(root, task)
                if browser_errors >= 2:
                    break

            capture_time = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            note = normalize_note(candidate, detail_payload, keyword, capture_time, task["taskId"])
            backfill_publish_date_from_raw(note, root / "raw")
            if not publish_date_in_range(note, args.publish_start, args.publish_end):
                task_note["status"] = "skipped"
                task_note["steps"]["analysis"] = {"status": "skipped", "error": "发布时间不在本轮要求范围内，未入库。"}
                task["failureSummary"] = (
                    task["failureSummary"]
                    + f"; {keyword}: {note.get('title', note.get('id'))} 发布时间 {note.get('publishDate') or '未知'} 不在要求范围内，未入库"
                ).strip("; ")
                write_tasks(root, task)
                sleep_for_range(NOTE_DONE_DELAY_RANGE)
                continue
            docs_dir = root / "documents" / "xhs" / safe_slug(note["id"])
            note["filesDir"] = str(note_files_dir)
            note["documentsDir"] = str(docs_dir)
            if task_note["steps"]["comment"]["status"] == "success":
                note["commentStatus"] = "success"
                note["commentFile"] = str(docs_dir / "comments-snapshot.json")
                note["commentCapturedAt"] = capture_time
                note["commentCapturedCount"] = comment_count(comment_payload)
                note["commentError"] = ""
            else:
                note["commentStatus"] = task_note["steps"]["comment"]["status"]
                note["commentError"] = task_note["steps"]["comment"]["error"]
            if args.download_assets:
                note["images"] = normalize_downloaded_assets(note, note_files_dir)
                if task_note["steps"]["asset"]["status"] == "failed":
                    note["assetStatus"] = "failed"
                    note["assetError"] = task_note["steps"]["asset"]["error"]
            else:
                note["assetStatus"] = "skipped"
                task_note["steps"]["asset"] = {"status": "skipped", "error": ""}
            if args.image_per_keyword or args.video_per_keyword:
                if note["type"] == "image" and args.image_per_keyword and keyword_image_count >= args.image_per_keyword:
                    task_note["status"] = "skipped"
                    task_note["steps"]["analysis"] = {"status": "skipped", "error": "图文配额已满，未入库。"}
                    write_tasks(root, task)
                    sleep_for_range(NOTE_DONE_DELAY_RANGE)
                    continue
                if note["type"] == "video" and args.video_per_keyword and keyword_video_count >= args.video_per_keyword:
                    task_note["status"] = "skipped"
                    task_note["steps"]["analysis"] = {"status": "skipped", "error": "视频配额已满，未入库。"}
                    write_tasks(root, task)
                    sleep_for_range(NOTE_DONE_DELAY_RANGE)
                    continue
            if note["type"] == "video":
                keyword_video_count += 1
            else:
                keyword_image_count += 1
            task["summary"]["selectedCount"] += 1
            keyword_result.update({
                "selectedCount": keyword_image_count + keyword_video_count,
                "selectedImageCount": keyword_image_count,
                "selectedVideoCount": keyword_video_count,
            })
            failed_steps = [name for name, state in task_note["steps"].items() if state["status"] == "failed"]
            task_note["status"] = "partial" if failed_steps else "running"
            write_notes(root, note)
            write_tasks(root, task)
            if browser_errors >= 2:
                break
            sleep_for_range(NOTE_DONE_DELAY_RANGE)
        if args.image_per_keyword and keyword_image_count < args.image_per_keyword:
            task["failureSummary"] = (
                task["failureSummary"]
                + f"; {keyword}: 2026 年候选里缺图文 {args.image_per_keyword - keyword_image_count} 篇"
            ).strip("; ")
            keyword_result["status"] = "partial"
        if args.video_per_keyword and keyword_video_count < args.video_per_keyword:
            task["failureSummary"] = (
                task["failureSummary"]
                + f"; {keyword}: 2026 年候选里缺视频 {args.video_per_keyword - keyword_video_count} 篇"
            ).strip("; ")
            keyword_result["status"] = "partial"
        write_tasks(root, task)
        if browser_errors >= 2:
            break
        if keyword_index < len(args.keyword):
            sleep_for_range(KEYWORD_DONE_DELAY_RANGE)

    if browser_errors >= 2:
        task["status"] = "failed"
        task["endedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        task["failureSummary"] = (task["failureSummary"] + "; 连续 2 次浏览器连接类错误，任务已停止").strip("; ")
        write_tasks(root, task)
        return 3
    task["status"] = "partial" if task["failureSummary"] else "running"
    write_tasks(root, task)
    print(f"collection staged: {task['summary']['selectedCount']} notes; task {task['taskId']} awaits AI analysis")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
