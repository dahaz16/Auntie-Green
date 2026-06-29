import json
import tempfile
import unittest
from pathlib import Path

from scripts.init_library import initialize_library
from scripts.validate_da_lv_shen_output import validate_note_assets, validate_tasks


class LibraryToolTests(unittest.TestCase):
    def test_initializer_creates_required_store_and_archive_layout(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            initialize_library(root)
            for relative in [
                "notes.json",
                "tasks.json",
                "analysis-config.json",
                "secrets.local.json",
                "raw",
                "files/xhs",
                "documents/xhs",
            ]:
                self.assertTrue((root / relative).exists(), relative)
            self.assertEqual(json.loads((root / "notes.json").read_text(encoding="utf-8")), [])

    def test_task_validator_rejects_unknown_status(self):
        task = {"taskId": "task-1", "keywords": ["AI"], "status": "mystery", "startedAt": "now", "summary": {}, "notes": []}
        with self.assertRaisesRegex(ValueError, "invalid task status"):
            validate_tasks([task])

    def test_asset_validator_rejects_video_cover_and_missing_image_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            video = root / "files" / "xhs" / "note-1" / "clip.mp4"
            image = root / "files" / "xhs" / "note-1" / "cover.jpg"
            video.parent.mkdir(parents=True)
            video.write_bytes(b"video")
            image.write_bytes(b"image")
            note = {
                "id": "note-1",
                "noteId": "note-1",
                "platform": "小红书",
                "type": "video",
                "title": "视频笔记",
                "url": "https://www.xiaohongshu.com/explore/note-1",
                "likes": 1,
                "collects": 1,
                "comments": 0,
                "captureKeyword": ["英语"],
                "viralLevel": "普通候选",
                "favorite": False,
                "tags": [],
                "commentCapturedCount": 0,
                "filesDir": str(video.parent),
                "coverImage": str(video),
                "images": [str(image), str(root / "files" / "xhs" / "note-1" / "missing.jpg")],
            }
            with self.assertRaisesRegex(ValueError, "coverImage must be an image"):
                validate_note_assets(note, root)

            note["coverImage"] = str(image)
            with self.assertRaisesRegex(ValueError, "image path does not exist"):
                validate_note_assets(note, root)

    def test_comment_validator_allows_successful_zero_comments_with_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = root / "files" / "xhs" / "note-1" / "cover.jpg"
            comment_file = root / "documents" / "xhs" / "note-1" / "comments-snapshot.json"
            image.parent.mkdir(parents=True)
            comment_file.parent.mkdir(parents=True)
            image.write_bytes(b"image")
            comment_file.write_text("[]", encoding="utf-8")
            note = {
                "id": "note-1",
                "noteId": "note-1",
                "platform": "小红书",
                "type": "image",
                "title": "图文笔记",
                "url": "https://www.xiaohongshu.com/explore/note-1",
                "likes": 1,
                "collects": 1,
                "comments": 0,
                "captureKeyword": ["英语"],
                "viralLevel": "普通候选",
                "favorite": False,
                "tags": [],
                "commentStatus": "success",
                "commentCapturedCount": 0,
                "commentFile": str(comment_file),
                "coverImage": str(image),
                "images": [str(image)],
                "filesDir": str(image.parent),
            }
            validate_note_assets(note, root)

            note["commentStatus"] = "failed"
            note["commentError"] = ""
            with self.assertRaisesRegex(ValueError, "commentError"):
                validate_note_assets(note, root)


if __name__ == "__main__":
    unittest.main()
