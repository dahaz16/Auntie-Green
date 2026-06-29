from __future__ import annotations

import argparse
import json
from pathlib import Path

try:
    from .da_lv_shen_contract import validate_note
except ImportError:
    from da_lv_shen_contract import validate_note


TASK_STATUSES = {"running", "success", "partial", "failed", "stopped", "rate_limited"}
IMAGE_EXTENSIONS = {".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"}
VIDEO_EXTENSIONS = {".m4v", ".mov", ".mp4", ".webm"}


def load_json(path: str | Path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def validate_tasks(tasks) -> None:
    if not isinstance(tasks, list):
        raise ValueError("tasks must be a list")
    for task in tasks:
        for key in ["taskId", "keywords", "status", "startedAt", "summary", "notes"]:
            if key not in task:
                raise ValueError(f"missing task field: {key}")
        if task["status"] not in TASK_STATUSES:
            raise ValueError(f"invalid task status: {task['status']}")


def is_real_xhs_note(note) -> bool:
    if note.get("id") == "xhs-sample-001" or note.get("noteId") == "xhs-sample-001":
        return False
    return "xiaohongshu.com" in str(note.get("url", ""))


def resolve_path(value: str, library_root: Path) -> Path:
    path = Path(str(value or ""))
    if path.is_absolute():
        return path
    return library_root / path


def directory_video_files(files_dir: Path) -> list[Path]:
    if not files_dir.exists() or not files_dir.is_dir():
        return []
    return [path for path in files_dir.rglob("*") if path.is_file() and path.suffix.lower() in VIDEO_EXTENSIONS]


def validate_note_assets(note, library_root: str | Path) -> None:
    library_root = Path(library_root)
    if not is_real_xhs_note(note):
        return
    if note.get("type") not in {"image", "video"}:
        raise ValueError(f"invalid note type: {note.get('type')}")

    cover = str(note.get("coverImage", ""))
    if not cover:
        raise ValueError(f"{note.get('id')}: coverImage is required")
    cover_path = resolve_path(cover, library_root)
    if cover_path.suffix.lower() not in IMAGE_EXTENSIONS:
        raise ValueError(f"{note.get('id')}: coverImage must be an image")
    if not cover_path.exists():
        raise ValueError(f"{note.get('id')}: coverImage path does not exist: {cover}")

    images = note.get("images")
    if not isinstance(images, list) or not images:
        raise ValueError(f"{note.get('id')}: images must be a non-empty list")
    for image in images:
        image_path = resolve_path(str(image), library_root)
        if image_path.suffix.lower() not in IMAGE_EXTENSIONS:
            raise ValueError(f"{note.get('id')}: images must only contain image files")
        if not image_path.exists():
            raise ValueError(f"{note.get('id')}: image path does not exist: {image}")

    files_dir_value = note.get("filesDir")
    if files_dir_value:
        videos = directory_video_files(resolve_path(str(files_dir_value), library_root))
        if videos and note.get("type") != "video":
            raise ValueError(f"{note.get('id')}: asset directory has video files but note type is not video")
        if note.get("type") == "image" and videos:
            raise ValueError(f"{note.get('id')}: image note must not contain video files")

    comment_status = note.get("commentStatus")
    if comment_status == "success":
        comment_file = str(note.get("commentFile", ""))
        if not comment_file:
            raise ValueError(f"{note.get('id')}: commentFile is required when commentStatus is success")
        if not resolve_path(comment_file, library_root).exists():
            raise ValueError(f"{note.get('id')}: commentFile path does not exist: {comment_file}")
    elif comment_status == "failed" and not note.get("commentError"):
        raise ValueError(f"{note.get('id')}: commentError is required when commentStatus is failed")

    transcript_status = note.get("transcriptStatus")
    if transcript_status == "success":
        transcript_file = str(note.get("transcriptFile", ""))
        if not transcript_file:
            raise ValueError(f"{note.get('id')}: transcriptFile is required when transcriptStatus is success")
        transcript_path = resolve_path(transcript_file, library_root)
        if not transcript_path.exists():
            raise ValueError(f"{note.get('id')}: transcriptFile path does not exist: {transcript_file}")
        if not str(note.get("transcriptText", "")).strip():
            raise ValueError(f"{note.get('id')}: transcriptText is required when transcriptStatus is success")
    elif transcript_status == "failed" and not note.get("transcriptError"):
        raise ValueError(f"{note.get('id')}: transcriptError is required when transcriptStatus is failed")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--notes", required=True)
    parser.add_argument("--tasks")
    args = parser.parse_args()
    notes = load_json(args.notes)
    if not isinstance(notes, list):
        raise SystemExit("notes must be a list")
    library_root = Path(args.notes).resolve().parent
    for note in notes:
        validate_note(note)
        validate_note_assets(note, library_root)
    if args.tasks:
        validate_tasks(load_json(args.tasks))
    print(f"validated {len(notes)} notes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
