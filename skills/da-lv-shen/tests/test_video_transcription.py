import tempfile
import unittest
import urllib.error
from pathlib import Path

from scripts.da_lv_shen_contract import default_note
from scripts.video_transcription import (
    build_ffmpeg_command,
    call_volcengine_auc_v2,
    configured_asr,
    normalize_transcript_response,
    transcribe_library,
    transcribe_note,
)


class FakeResponse:
    def __init__(self, payload, headers=None):
        self.payload = payload
        self.headers = headers or {}

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def read(self):
        return self.payload


class FakeUrlOpen:
    def __init__(self, payloads):
        self.payloads = [
            (payload.encode("utf-8"), {}) if isinstance(payload, str) else (payload[0].encode("utf-8"), payload[1])
            for payload in payloads
        ]
        self.requests = []

    def __call__(self, request, timeout):
        self.requests.append((request, timeout))
        if not self.payloads:
            raise AssertionError("unexpected extra HTTP request")
        payload, headers = self.payloads.pop(0)
        return FakeResponse(payload, headers)


class VideoTranscriptionTests(unittest.TestCase):
    def test_ffmpeg_command_extracts_mono_16k_wav_audio(self):
        command = build_ffmpeg_command(Path("/tmp/video.mp4"), Path("/tmp/audio.wav"))
        self.assertEqual(command[:4], ["ffmpeg", "-y", "-i", "/tmp/video.mp4"])
        self.assertIn("-vn", command)
        self.assertEqual(command[-7:], ["-ac", "1", "-ar", "16000", "-acodec", "pcm_s16le", "/tmp/audio.wav"])

    def test_transcript_response_accepts_common_shapes(self):
        self.assertEqual(normalize_transcript_response({"text": "第一种结果"}), "第一种结果")
        self.assertEqual(normalize_transcript_response({"data": {"text": "第二种结果"}}), "第二种结果")
        self.assertEqual(normalize_transcript_response({"result": {"transcript": "第三种结果"}}), "第三种结果")
        self.assertEqual(normalize_transcript_response({"result": {"text": "豆包结果"}}), "豆包结果")

    def test_volcengine_auc_v2_submit_uses_json_base64_audio_headers_and_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            audio_path = Path(directory) / "video-audio.wav"
            audio_path.write_bytes(b"fake-audio")
            opener = FakeUrlOpen([
                "{}",
                '{"code": 20000000, "result": {"text": "视频逐字稿"}}',
            ])

            payload = call_volcengine_auc_v2(
                audio_path,
                {
                    "provider": "volcengine_auc_v2",
                    "apiKey": "test-api-key",
                    "resourceId": "volc.seedasr.auc",
                    "submitEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit",
                    "queryEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query",
                    "language": "zh-CN",
                },
                timeout=30,
                open_url=opener,
                request_id_factory=lambda: "fixed-request-id",
                sleep=lambda seconds: None,
            )

            self.assertEqual(payload["result"]["text"], "视频逐字稿")
            submit_request = opener.requests[0][0]
            self.assertEqual(submit_request.full_url, "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit")
            headers = {key.lower(): value for key, value in submit_request.header_items()}
            self.assertEqual(headers["content-type"], "application/json")
            self.assertEqual(headers["x-api-key"], "test-api-key")
            self.assertEqual(headers["x-api-resource-id"], "volc.seedasr.auc")
            self.assertEqual(headers["x-api-request-id"], "fixed-request-id")
            self.assertEqual(headers["x-api-sequence"], "-1")
            body = __import__("json").loads(submit_request.data.decode("utf-8"))
            self.assertEqual(body["audio"]["format"], "wav")
            self.assertEqual(body["audio"]["codec"], "raw")
            self.assertEqual(body["audio"]["rate"], 16000)
            self.assertEqual(body["audio"]["bits"], 16)
            self.assertEqual(body["audio"]["channel"], 1)
            self.assertEqual(body["audio"]["data"], __import__("base64").b64encode(b"fake-audio").decode("ascii"))

    def test_volcengine_auc_v2_reuses_request_id_and_polls_processing_then_success(self):
        with tempfile.TemporaryDirectory() as directory:
            audio_path = Path(directory) / "video-audio.wav"
            audio_path.write_bytes(b"fake-audio")
            sleeps = []
            opener = FakeUrlOpen([
                "{}",
                '{"code": 20000001, "message": "processing"}',
                '{"code": 20000000, "result": {"text": "轮询成功逐字稿"}}',
            ])

            payload = call_volcengine_auc_v2(
                audio_path,
                {
                    "provider": "volcengine_auc_v2",
                    "apiKey": "test-api-key",
                    "submitEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit",
                    "queryEndpoint": "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query",
                    "pollIntervalSeconds": 0.01,
                },
                timeout=30,
                open_url=opener,
                request_id_factory=lambda: "same-request-id",
                sleep=lambda seconds: sleeps.append(seconds),
            )

            self.assertEqual(payload["result"]["text"], "轮询成功逐字稿")
            self.assertEqual([request.full_url for request, _ in opener.requests], [
                "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit",
                "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query",
                "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query",
            ])
            request_ids = [
                {key.lower(): value for key, value in request.header_items()}["x-api-request-id"]
                for request, _ in opener.requests
            ]
            self.assertEqual(request_ids, ["same-request-id", "same-request-id", "same-request-id"])
            self.assertEqual(sleeps, [0.01])

    def test_volcengine_auc_v2_reads_status_code_from_response_headers(self):
        with tempfile.TemporaryDirectory() as directory:
            audio_path = Path(directory) / "video-audio.wav"
            audio_path.write_bytes(b"fake-audio")
            sleeps = []
            opener = FakeUrlOpen([
                ("{}", {"X-Api-Status-Code": "20000000"}),
                ('{"audio_info": {}, "result": {"text": ""}}', {"X-Api-Status-Code": "20000001"}),
                ('{"audio_info": {}, "result": {"text": "头部状态成功"}}', {"X-Api-Status-Code": "20000000"}),
            ])

            payload = call_volcengine_auc_v2(
                audio_path,
                {
                    "provider": "volcengine_auc_v2",
                    "apiKey": "test-api-key",
                    "pollIntervalSeconds": 0.01,
                },
                timeout=30,
                open_url=opener,
                request_id_factory=lambda: "header-request-id",
                sleep=lambda seconds: sleeps.append(seconds),
            )

            self.assertEqual(payload["result"]["text"], "头部状态成功")
            self.assertEqual(sleeps, [0.01])

    def test_bytedance_legacy_endpoint_config_is_normalized_to_auc_v2(self):
        asr_config = configured_asr({
            "schemaVersion": "da-lv-shen.secrets.v1",
            "asr": {
                "apiKey": "test-api-key",
                "endpoint": "https://openspeech.bytedance.com/api/legacy/transcribe",
                "language": "zh-CN",
            },
        })

        self.assertEqual(asr_config["provider"], "volcengine_auc_v2")
        self.assertEqual(asr_config["resourceId"], "volc.seedasr.auc")
        self.assertEqual(asr_config["submitEndpoint"], "https://openspeech.bytedance.com/api/v3/auc/bigmodel/submit")
        self.assertEqual(asr_config["queryEndpoint"], "https://openspeech.bytedance.com/api/v3/auc/bigmodel/query")
        self.assertEqual(asr_config["language"], "zh-CN")

    def test_transcribe_note_extracts_audio_calls_api_and_updates_note(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            video_dir = root / "files" / "xhs" / "video-1"
            video_dir.mkdir(parents=True)
            (video_dir / "clip.mp4").write_bytes(b"fake-video")
            note = default_note(
                "video-1",
                "https://www.xiaohongshu.com/explore/video-1",
                "视频笔记",
                "AI产品经理",
                "2026-06-23 10:00:00",
            )
            note["type"] = "video"
            note["filesDir"] = str(video_dir)
            commands = []

            def fake_runner(command, timeout):
                commands.append((command, timeout))
                Path(command[-1]).write_bytes(b"fake-audio")
                return "", ""

            def fake_request(audio_path, asr_config, timeout):
                self.assertTrue(audio_path.exists())
                self.assertEqual(asr_config["endpoint"], "https://asr.example.test/transcribe")
                return {"text": "视频里说了三步选题方法。"}

            updated = transcribe_note(
                note,
                root,
                {"endpoint": "https://asr.example.test/transcribe", "apiKey": "secret"},
                command_runner=fake_runner,
                request_transcription=fake_request,
            )
            self.assertEqual(updated["transcriptStatus"], "success")
            self.assertEqual(updated["transcriptText"], "视频里说了三步选题方法。")
            self.assertTrue(Path(updated["audioFile"]).exists())
            self.assertTrue(Path(updated["transcriptFile"]).exists())
            self.assertEqual(Path(updated["transcriptFile"]).read_text(encoding="utf-8").strip(), "视频里说了三步选题方法。")
            self.assertEqual(
                __import__("json").loads((Path(updated["transcriptFile"]).parent / "video-transcript.raw.json").read_text(encoding="utf-8")),
                {"text": "视频里说了三步选题方法。"},
            )
            self.assertEqual(len(commands), 1)

    def test_transcribe_note_marks_failed_when_api_times_out(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            video_dir = root / "files" / "xhs" / "video-timeout"
            video_dir.mkdir(parents=True)
            (video_dir / "clip.mp4").write_bytes(b"fake-video")
            note = default_note(
                "video-timeout",
                "https://www.xiaohongshu.com/explore/video-timeout",
                "超时视频",
                "AI产品经理",
                "2026-06-23 10:00:00",
            )
            note["type"] = "video"
            note["filesDir"] = str(video_dir)

            def fake_runner(command, timeout):
                Path(command[-1]).write_bytes(b"fake-audio")
                return "", ""

            def fake_request(audio_path, asr_config, timeout):
                raise TimeoutError("query timed out after 1 seconds")

            updated = transcribe_note(
                note,
                root,
                {"provider": "volcengine_auc_v2"},
                command_runner=fake_runner,
                request_transcription=fake_request,
            )
            self.assertEqual(updated["transcriptStatus"], "failed")
            self.assertIn("query timed out", updated["transcriptError"])

    def test_transcribe_library_writes_running_progress_before_each_video(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            notes = []
            for index in range(2):
                note_id = f"video-{index + 1}"
                video_dir = root / "files" / "xhs" / note_id
                video_dir.mkdir(parents=True)
                (video_dir / "clip.mp4").write_bytes(b"fake-video")
                note = default_note(
                    note_id,
                    f"https://www.xiaohongshu.com/explore/{note_id}",
                    f"视频标题{index + 1}",
                    "AI产品经理",
                    "2026-06-23 10:00:00",
                )
                note["type"] = "video"
                note["filesDir"] = str(video_dir)
                notes.append(note)
            (root / "notes.json").write_text(__import__("json").dumps(notes, ensure_ascii=False), encoding="utf-8")
            (root / "secrets.local.json").write_text(
                __import__("json").dumps({"schemaVersion": "da-lv-shen.secrets.v1", "asr": {"endpoint": "https://asr.example.test/transcribe"}}),
                encoding="utf-8",
            )
            running_snapshots = []

            def fake_runner(command, timeout):
                snapshot = __import__("json").loads((root / "notes.json").read_text(encoding="utf-8"))
                running = [item for item in snapshot if item.get("transcriptStatus") == "running"]
                running_snapshots.append((running[0]["title"], running[0]["transcriptProgressIndex"], running[0]["transcriptProgressTotal"]))
                Path(command[-1]).write_bytes(b"fake-audio")
                return "", ""

            def fake_request(audio_path, asr_config, timeout):
                return {"text": f"{audio_path.parent.name} 的逐字稿"}

            changed = transcribe_library(root, command_runner=fake_runner, request_transcription=fake_request)
            self.assertEqual(changed, 2)
            self.assertEqual(running_snapshots, [("视频标题1", 1, 2), ("视频标题2", 2, 2)])

    def test_transcribe_library_can_limit_to_one_note_id(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            notes = []
            for index in range(2):
                note_id = f"video-{index + 1}"
                video_dir = root / "files" / "xhs" / note_id
                video_dir.mkdir(parents=True)
                (video_dir / "clip.mp4").write_bytes(b"fake-video")
                note = default_note(
                    note_id,
                    f"https://www.xiaohongshu.com/explore/{note_id}",
                    f"视频标题{index + 1}",
                    "AI产品经理",
                    "2026-06-23 10:00:00",
                )
                note["type"] = "video"
                note["filesDir"] = str(video_dir)
                notes.append(note)
            (root / "notes.json").write_text(__import__("json").dumps(notes, ensure_ascii=False), encoding="utf-8")
            (root / "secrets.local.json").write_text(
                __import__("json").dumps({"schemaVersion": "da-lv-shen.secrets.v1", "asr": {"endpoint": "https://asr.example.test/transcribe"}}),
                encoding="utf-8",
            )
            transcribed = []

            def fake_runner(command, timeout):
                Path(command[-1]).write_bytes(b"fake-audio")
                return "", ""

            def fake_request(audio_path, asr_config, timeout):
                transcribed.append(audio_path.parent.name)
                return {"text": f"{audio_path.parent.name} 的逐字稿"}

            changed = transcribe_library(root, command_runner=fake_runner, request_transcription=fake_request, note_id="video-2")
            saved = __import__("json").loads((root / "notes.json").read_text(encoding="utf-8"))
            self.assertEqual(changed, 1)
            self.assertEqual(transcribed, ["video-2"])
            self.assertEqual(saved[0]["transcriptStatus"], "pending")
            self.assertEqual(saved[1]["transcriptStatus"], "success")


if __name__ == "__main__":
    unittest.main()
