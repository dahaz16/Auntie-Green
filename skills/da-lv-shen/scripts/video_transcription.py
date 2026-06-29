from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import subprocess
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

try:
    from .da_lv_shen_contract import safe_slug, validate_note
except ImportError:
    from da_lv_shen_contract import safe_slug, validate_note


VIDEO_EXTENSIONS = {".m4v", ".mov", ".mp4", ".webm"}
VOLCENGINE_AUC_V2_PROVIDER = "volcengine_auc_v2"
VOLCENGINE_AUC_RESOURCE_ID = "volc.seedasr.auc"
VOLCENGINE_AUC_SUBMIT_ENDPOINT = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit"
VOLCENGINE_AUC_QUERY_ENDPOINT = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query"
VOLCENGINE_AUC_SUCCESS_CODE = 20000000
VOLCENGINE_AUC_PROCESSING_CODE = 20000001
CommandRunner = Callable[[list[str], int], tuple[str, str]]
TranscriptionRequester = Callable[[Path, dict[str, Any], int], Any]


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def resolve_path(value: str, library_root: Path) -> Path:
    path = Path(str(value or ""))
    return path if path.is_absolute() else library_root / path


def find_video_file(note: dict[str, Any], library_root: Path) -> Path | None:
    files_dir_value = note.get("filesDir")
    if not files_dir_value:
        return None
    files_dir = resolve_path(str(files_dir_value), library_root)
    if not files_dir.exists() or not files_dir.is_dir():
        return None
    videos = sorted(path for path in files_dir.rglob("*") if path.is_file() and path.suffix.lower() in VIDEO_EXTENSIONS)
    return videos[0] if videos else None


def documents_dir(note: dict[str, Any], library_root: Path) -> Path:
    value = str(note.get("documentsDir", ""))
    if value:
        return resolve_path(value, library_root)
    return library_root / "documents" / "xhs" / safe_slug(str(note.get("id") or note.get("noteId") or "unknown"))


def build_ffmpeg_command(video_path: Path, audio_path: Path) -> list[str]:
    return [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        str(audio_path),
    ]


def run_command(command: list[str], timeout: int) -> tuple[str, str]:
    completed = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr.strip() or f"command exited {completed.returncode}")
    return completed.stdout, completed.stderr


def normalize_transcript_response(payload: Any) -> str:
    if isinstance(payload, str):
        return payload.strip()
    if isinstance(payload, dict):
        for key in ["text", "transcript", "content"]:
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        for key in ["data", "result", "results"]:
            value = payload.get(key)
            text = normalize_transcript_response(value)
            if text:
                return text
    if isinstance(payload, list):
        parts = [normalize_transcript_response(item) for item in payload]
        return "\n".join(part for part in parts if part).strip()
    return ""


def json_post(
    endpoint: str,
    payload: dict[str, Any],
    headers: dict[str, str],
    timeout: int,
    open_url: Callable[..., Any] = urllib.request.urlopen,
) -> Any:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(endpoint, data=data, headers=headers, method="POST")
    try:
        with open_url(request, timeout=timeout) as response:
            raw = response.read().decode("utf-8")
            response_headers = {str(key).lower(): str(value) for key, value in getattr(response, "headers", {}).items()}
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="replace")
        except Exception:
            detail = ""
        suffix = f": {detail[:300]}" if detail else ""
        raise RuntimeError(f"transcription API returned HTTP {exc.code}{suffix}") from exc
    if not raw.strip():
        payload = {}
    else:
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            payload = raw
    if isinstance(payload, dict) and response_headers:
        payload["_response_headers"] = response_headers
    return payload


def volcengine_header_config(asr_config: dict[str, Any], request_id: str) -> dict[str, str]:
    api_key = str(asr_config.get("apiKey", "")).strip()
    if not api_key:
        raise ValueError("missing asr.apiKey in secrets.local.json")
    return {
        "Content-Type": "application/json",
        "x-api-key": api_key,
        "X-Api-Resource-Id": str(asr_config.get("resourceId") or VOLCENGINE_AUC_RESOURCE_ID),
        "X-Api-Request-Id": request_id,
        "X-Api-Sequence": "-1",
    }


def volcengine_audio_payload(audio_path: Path, asr_config: dict[str, Any]) -> dict[str, Any]:
    audio = {
        "format": "wav",
        "codec": "raw",
        "rate": 16000,
        "bits": 16,
        "channel": 1,
        "data": base64.b64encode(audio_path.read_bytes()).decode("ascii"),
    }
    payload: dict[str, Any] = {"audio": audio}
    request_config: dict[str, Any] = {}
    if asr_config.get("language"):
        request_config["language"] = str(asr_config["language"])
    if asr_config.get("model"):
        request_config["model_name"] = str(asr_config["model"])
    if "enableItn" in asr_config:
        request_config["enable_itn"] = bool(asr_config["enableItn"])
    if request_config:
        payload["request"] = request_config
    return payload


def volcengine_status_code(payload: Any) -> int | None:
    if not isinstance(payload, dict):
        return None
    value = payload.get("code", payload.get("status_code", payload.get("statusCode")))
    if value is None and isinstance(payload.get("_response_headers"), dict):
        headers = payload["_response_headers"]
        value = headers.get("x-api-status-code") or headers.get("x-api-code")
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def volcengine_error_message(payload: Any) -> str:
    if isinstance(payload, dict):
        headers = payload.get("_response_headers")
        if isinstance(headers, dict):
            for key in ["x-api-message", "x-api-status-message", "x-api-error-message"]:
                value = headers.get(key)
                if value:
                    return str(value)
        for key in ["message", "msg", "error", "errorMessage"]:
            value = payload.get(key)
            if value:
                return str(value)
    return json.dumps(payload, ensure_ascii=False)[:300]


def call_volcengine_auc_v2(
    audio_path: Path,
    asr_config: dict[str, Any],
    timeout: int,
    open_url: Callable[..., Any] = urllib.request.urlopen,
    request_id_factory: Callable[[], str] | None = None,
    sleep: Callable[[float], None] = time.sleep,
    monotonic: Callable[[], float] = time.monotonic,
) -> Any:
    submit_endpoint = str(asr_config.get("submitEndpoint") or VOLCENGINE_AUC_SUBMIT_ENDPOINT).strip()
    query_endpoint = str(asr_config.get("queryEndpoint") or VOLCENGINE_AUC_QUERY_ENDPOINT).strip()
    if not submit_endpoint:
        raise ValueError("missing asr.submitEndpoint in secrets.local.json")
    if not query_endpoint:
        raise ValueError("missing asr.queryEndpoint in secrets.local.json")
    request_id = request_id_factory() if request_id_factory else str(uuid.uuid4())
    headers = volcengine_header_config(asr_config, request_id)
    submit_payload = volcengine_audio_payload(audio_path, asr_config)
    json_post(submit_endpoint, submit_payload, headers, timeout, open_url=open_url)

    poll_interval = float(asr_config.get("pollIntervalSeconds", 2))
    query_timeout = float(asr_config.get("queryTimeoutSeconds", timeout))
    deadline = monotonic() + query_timeout
    while True:
        payload = json_post(query_endpoint, {}, headers, timeout, open_url=open_url)
        text = normalize_transcript_response(payload)
        code = volcengine_status_code(payload)
        if code == VOLCENGINE_AUC_SUCCESS_CODE:
            if text:
                return payload
            raise RuntimeError("volcengine AUC v2 succeeded but result.text is empty")
        if code is None and text:
            return payload
        if code == VOLCENGINE_AUC_PROCESSING_CODE:
            if monotonic() >= deadline:
                raise TimeoutError(f"volcengine AUC v2 query timed out after {query_timeout:g} seconds")
            sleep(poll_interval)
            continue
        raise RuntimeError(f"volcengine AUC v2 failed with code {code}: {volcengine_error_message(payload)}")


def multipart_body(audio_path: Path, fields: dict[str, str], boundary: str) -> bytes:
    chunks: list[bytes] = []
    for name, value in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        chunks.append(str(value).encode("utf-8"))
        chunks.append(b"\r\n")
    mime_type = mimetypes.guess_type(audio_path.name)[0] or "application/octet-stream"
    chunks.append(f"--{boundary}\r\n".encode("utf-8"))
    chunks.append(
        (
            f'Content-Disposition: form-data; name="file"; filename="{audio_path.name}"\r\n'
            f"Content-Type: {mime_type}\r\n\r\n"
        ).encode("utf-8")
    )
    chunks.append(audio_path.read_bytes())
    chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks)


def call_transcription_api(audio_path: Path, asr_config: dict[str, Any], timeout: int) -> Any:
    provider = str(asr_config.get("provider", "")).strip()
    if provider == VOLCENGINE_AUC_V2_PROVIDER:
        return call_volcengine_auc_v2(audio_path, asr_config, timeout)

    endpoint = str(asr_config.get("endpoint", "")).strip()
    if not endpoint:
        raise ValueError("missing asr.endpoint in secrets.local.json")
    fields = {str(key): str(value) for key, value in asr_config.get("fields", {}).items()}
    for key in ["model", "language"]:
        if asr_config.get(key):
            fields[key] = str(asr_config[key])
    boundary = f"----da-lv-shen-{uuid.uuid4().hex}"
    headers = dict(asr_config.get("headers", {}))
    api_key = str(asr_config.get("apiKey", "")).strip()
    if api_key and "Authorization" not in headers:
        headers["Authorization"] = f"Bearer {api_key}"
    headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    request = urllib.request.Request(endpoint, data=multipart_body(audio_path, fields, boundary), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"transcription API returned HTTP {exc.code}") from exc
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return raw


def transcribe_note(
    note: dict[str, Any],
    library_root: str | Path,
    asr_config: dict[str, Any],
    command_runner: CommandRunner = run_command,
    request_transcription: TranscriptionRequester = call_transcription_api,
    timeout: int = 120,
) -> dict[str, Any]:
    library_root = Path(library_root)
    if note.get("type") != "video":
        note["transcriptStatus"] = "skipped"
        note["transcriptError"] = "非视频笔记不需要转写。"
        validate_note(note)
        return note
    video_path = find_video_file(note, library_root)
    if not video_path:
        note["transcriptStatus"] = "failed"
        note["transcriptError"] = "素材目录里没有找到可转写的视频文件。"
        validate_note(note)
        return note
    target_dir = documents_dir(note, library_root)
    target_dir.mkdir(parents=True, exist_ok=True)
    audio_path = target_dir / "video-audio.wav"
    transcript_json = target_dir / "video-transcript.raw.json"
    transcript_text = target_dir / "video-transcript.txt"
    try:
        command_runner(build_ffmpeg_command(video_path, audio_path), timeout)
        payload = request_transcription(audio_path, asr_config, timeout)
        text = normalize_transcript_response(payload)
        if not text:
            raise RuntimeError("transcription API response did not contain text")
        write_json(transcript_json, payload)
        transcript_text.write_text(text + "\n", encoding="utf-8")
        note["audioFile"] = str(audio_path)
        note["transcriptFile"] = str(transcript_text)
        note["transcriptText"] = text
        note["transcriptCapturedAt"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        note["transcriptStatus"] = "success"
        note["transcriptError"] = ""
    except Exception as exc:
        note["transcriptStatus"] = "failed"
        note["transcriptError"] = str(exc)
    validate_note(note)
    return note


def configured_asr(secrets: dict[str, Any]) -> dict[str, Any]:
    value = secrets.get("asr", {})
    if not isinstance(value, dict):
        return {}
    asr_config = dict(value)
    provider = str(asr_config.get("provider", "")).strip()
    endpoint = str(asr_config.get("endpoint", "")).strip()
    api_key = str(asr_config.get("apiKey", "")).strip()
    resource_id = str(asr_config.get("resourceId", "")).strip()
    if (
        not provider
        and api_key
        and (
            "openspeech.bytedance.com" in endpoint
            or resource_id == VOLCENGINE_AUC_RESOURCE_ID
            or asr_config.get("submitEndpoint")
            or asr_config.get("queryEndpoint")
        )
    ):
        asr_config["provider"] = VOLCENGINE_AUC_V2_PROVIDER
        asr_config["resourceId"] = resource_id or VOLCENGINE_AUC_RESOURCE_ID
        if not asr_config.get("submitEndpoint"):
            asr_config["submitEndpoint"] = endpoint if endpoint.endswith("/submit") else VOLCENGINE_AUC_SUBMIT_ENDPOINT
        if not asr_config.get("queryEndpoint"):
            asr_config["queryEndpoint"] = endpoint if endpoint.endswith("/query") else VOLCENGINE_AUC_QUERY_ENDPOINT
    return asr_config


def is_asr_configured(asr_config: dict[str, Any]) -> bool:
    provider = str(asr_config.get("provider", "")).strip()
    if provider == VOLCENGINE_AUC_V2_PROVIDER:
        return bool(str(asr_config.get("apiKey", "")).strip())
    return bool(asr_config.get("endpoint"))


def video_notes_requiring_transcription(notes: list[dict[str, Any]], note_id: str = "") -> list[dict[str, Any]]:
    return [
        note for note in notes
        if note.get("type") == "video" and note.get("transcriptStatus") not in {"success", "skipped"}
        and (not note_id or note.get("noteId") == note_id or note.get("id") == note_id)
    ]


def transcribe_library(
    library_root: str | Path,
    timeout: int = 120,
    command_runner: CommandRunner = run_command,
    request_transcription: TranscriptionRequester = call_transcription_api,
    note_id: str = "",
) -> int:
    root = Path(library_root)
    notes_path = root / "notes.json"
    notes = load_json(notes_path, [])
    secrets = load_json(root / "secrets.local.json", {})
    asr_config = configured_asr(secrets)
    if not is_asr_configured(asr_config):
        raise SystemExit(
            "missing ASR API config: set asr.provider=volcengine_auc_v2 and asr.apiKey, "
            "or set the legacy asr.endpoint in secrets.local.json from the web configuration"
        )
    queue = video_notes_requiring_transcription(notes, note_id=note_id)
    total = len(queue)
    for index, note in enumerate(queue, start=1):
        note["transcriptStatus"] = "running"
        note["transcriptError"] = ""
        note["transcriptProgressIndex"] = index
        note["transcriptProgressTotal"] = total
        write_json(notes_path, notes)
        transcribe_note(
            note,
            root,
            asr_config,
            command_runner=command_runner,
            request_transcription=request_transcription,
            timeout=timeout,
        )
        note["transcriptProgressIndex"] = index
        note["transcriptProgressTotal"] = total
        write_json(notes_path, notes)
        time.sleep(0.2)
    return total


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract audio from collected video notes and call the configured ASR API.")
    parser.add_argument("--library-root", required=True)
    parser.add_argument("--timeout", type=int, default=120)
    parser.add_argument("--note-id", default="", help="Only transcribe the matching video note id.")
    args = parser.parse_args()
    changed = transcribe_library(args.library_root, args.timeout, note_id=args.note_id)
    print(f"transcribed {changed} video notes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
