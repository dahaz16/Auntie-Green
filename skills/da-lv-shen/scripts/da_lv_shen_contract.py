from __future__ import annotations

import copy
import re
from typing import Any


VIRAL_LEVELS = {"强爆款", "高潜力", "普通候选"}
NOTE_TYPES = {"image", "video"}
TRANSCRIPT_STATUSES = {"pending", "running", "success", "failed", "skipped"}


def safe_slug(value: str, fallback: str = "unknown") -> str:
    text = re.sub(r"[^A-Za-z0-9_-]+", "_", str(value or "")).strip("_")
    return text or fallback


def build_asset_filename(
    platform: str,
    note_id: str,
    author_id: str,
    publish_date: str,
    index: int,
    role: str,
    ext: str,
) -> str:
    clean_ext = ext if str(ext).startswith(".") else f".{ext}"
    return (
        f"{safe_slug(platform)}_"
        f"{safe_slug(note_id)}_"
        f"{safe_slug(author_id, 'unknown-author')}_"
        f"{safe_slug(publish_date, 'unknown-date')}_"
        f"{int(index):02d}_"
        f"{safe_slug(role)}"
        f"{clean_ext.lower()}"
    )


def default_note(note_id: str, url: str, title: str, capture_keyword: str, capture_time: str) -> dict[str, Any]:
    return {
        "id": note_id,
        "noteId": note_id,
        "platform": "小红书",
        "type": "image",
        "favorite": False,
        "title": title,
        "url": url,
        "publishDate": "",
        "accountName": "",
        "authorId": "",
        "authorUrl": "",
        "likes": 0,
        "collects": 0,
        "comments": 0,
        "content": "",
        "tags": [],
        "captureKeyword": [capture_keyword] if capture_keyword else [],
        "captureTime": capture_time,
        "firstCaptureTime": capture_time,
        "lastCaptureTime": capture_time,
        "dataUpdatedAt": capture_time,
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
        "taskIds": [],
    }


def normalize_keywords(value: Any) -> list[str]:
    if isinstance(value, list):
        raw = value
    else:
        raw = re.split(r"[,，、;；]", str(value or ""))
    result: list[str] = []
    for item in raw:
        text = str(item).strip()
        if text and text not in result:
            result.append(text)
    return result


def validate_note(note: dict[str, Any]) -> None:
    required = ["id", "platform", "type", "title", "url", "likes", "collects", "comments", "captureKeyword"]
    for key in required:
        if key not in note:
            raise ValueError(f"missing note field: {key}")
    if note["type"] not in NOTE_TYPES:
        raise ValueError(f"invalid note type: {note['type']}")
    if note.get("viralLevel") not in VIRAL_LEVELS:
        raise ValueError(f"invalid viral level: {note.get('viralLevel')}")
    for key in ["likes", "collects", "comments", "commentCapturedCount", "transcriptProgressIndex", "transcriptProgressTotal"]:
        if not isinstance(note.get(key, 0), int):
            raise ValueError(f"{key} must be int")
    if not isinstance(note.get("favorite"), bool):
        raise ValueError("favorite must be boolean")
    if not isinstance(note.get("tags"), list):
        raise ValueError("tags must be list")
    if not normalize_keywords(note.get("captureKeyword")):
        raise ValueError("captureKeyword must not be empty")
    transcript_status = note.get("transcriptStatus", "pending")
    if transcript_status not in TRANSCRIPT_STATUSES:
        raise ValueError(f"invalid transcript status: {transcript_status}")


def merge_note(existing: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(incoming)
    merged["favorite"] = bool(existing.get("favorite", False))
    merged["remark"] = str(existing.get("remark", ""))
    keywords = normalize_keywords(existing.get("captureKeyword")) + normalize_keywords(incoming.get("captureKeyword"))
    merged["captureKeyword"] = []
    for keyword in keywords:
        if keyword not in merged["captureKeyword"]:
            merged["captureKeyword"].append(keyword)
    merged["firstCaptureTime"] = existing.get("firstCaptureTime") or incoming.get("firstCaptureTime", "")
    existing_tasks = existing.get("taskIds") if isinstance(existing.get("taskIds"), list) else []
    incoming_tasks = incoming.get("taskIds") if isinstance(incoming.get("taskIds"), list) else []
    merged["taskIds"] = []
    for task_id in existing_tasks + incoming_tasks:
        if task_id and task_id not in merged["taskIds"]:
            merged["taskIds"].append(task_id)
    validate_note(merged)
    return merged
