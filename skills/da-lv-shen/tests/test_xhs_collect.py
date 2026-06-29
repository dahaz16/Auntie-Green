import json
import tempfile
import unittest
from pathlib import Path

from scripts.xhs_collect import (
    ACTION_DELAY_RANGE,
    CommandFailure,
    KEYWORD_DONE_DELAY_RANGE,
    NOTE_DONE_DELAY_RANGE,
    RequestBudget,
    RETRY_DELAY_RANGE,
    SafetyStop,
    backfill_publish_date_from_raw,
    build_note_commands,
    comment_count,
    collectable_candidates,
    is_rate_limit_error,
    normalize_downloaded_assets,
    normalize_note,
    resolve_comment_limit,
    run_json_with_retry,
    select_notes,
    sleep_for_range,
    should_stop,
    stop_signal_path,
    viral_score,
    write_tasks,
)


class XhsCollectorTests(unittest.TestCase):
    def test_viral_score_and_selection_follow_configured_mode(self):
        notes = [
            {"id": "low", "likes": 100, "collects": 0, "comments": 0},
            {"id": "high", "likes": 50, "collects": 100, "comments": 100},
            {"id": "mid", "likes": 150, "collects": 0, "comments": 0},
        ]
        self.assertEqual(viral_score(notes[1]), 250)
        self.assertEqual([item["id"] for item in select_notes(notes, "fixed_count", 2, 10)], ["high", "mid"])
        self.assertEqual([item["id"] for item in select_notes(notes, "quality_first", 1, 1)], ["high"])

    def test_selection_can_enforce_publish_range_and_type_quotas(self):
        notes = [
            {"id": "old-video", "type": "video", "publishDate": "2025-12-31", "likes": 99999, "collects": 0, "comments": 0},
            {"id": "image-low", "type": "image", "publishDate": "2026-02-01", "likes": 100, "collects": 0, "comments": 0},
            {"id": "image-high", "type": "image", "publishDate": "2026-03-01", "likes": 100, "collects": 100, "comments": 100},
            {"id": "video-high", "type": "video", "publishDate": "2026-04-01", "likes": 200, "collects": 0, "comments": 0},
            {"id": "unknown-date", "type": "image", "likes": 99999, "collects": 0, "comments": 0},
        ]

        selected = select_notes(
            notes,
            "quality_first",
            fixed_per_keyword=1,
            max_selected=10,
            image_per_keyword=1,
            video_per_keyword=1,
            publish_start="2026-01-01",
            publish_end="2026-12-31",
        )

        self.assertEqual([item["id"] for item in selected], ["image-high", "video-high"])

    def test_viral_score_accepts_chinese_count_strings(self):
        notes = [
            {"id": "plain", "likes": "999", "collects": 0, "comments": 0},
            {"id": "wan", "likes": "1.6万", "collects": 0, "comments": 0},
        ]
        self.assertEqual(viral_score(notes[1]), 16000)
        self.assertEqual([item["id"] for item in select_notes(notes, "fixed_count", 1, 10)], ["wan"])

    def test_retry_stops_after_first_success_and_never_exceeds_two_attempts(self):
        attempts = []
        sleeps = []

        def runner(command, timeout):
            attempts.append((command, timeout))
            if len(attempts) == 1:
                raise RuntimeError("temporary failure")
            return {"ok": True}, '{"ok": true}', ""

        payload, stdout, stderr = run_json_with_retry(
            ["opencli", "xiaohongshu", "search"],
            timeout=23,
            runner=runner,
            sleeper=sleeps.append,
            random_between=lambda start, end: start,
        )
        self.assertEqual(payload, {"ok": True})
        self.assertEqual(len(attempts), 2)
        self.assertEqual(attempts[0][1], 23)
        self.assertEqual(stderr, "")
        self.assertEqual(sleeps, [3, 8, 3])

    def test_rate_limit_error_is_not_retried(self):
        attempts = []
        sleeps = []

        def runner(command, timeout):
            attempts.append(command)
            raise CommandFailure("command blocked", stderr="too many requests")

        with self.assertRaisesRegex(CommandFailure, "command blocked"):
            run_json_with_retry(
                ["opencli", "xiaohongshu", "search"],
                timeout=23,
                runner=runner,
                sleeper=sleeps.append,
                random_between=lambda start, end: start,
            )
        self.assertEqual(len(attempts), 1)
        self.assertEqual(sleeps, [3])
        self.assertTrue(is_rate_limit_error(CommandFailure("blocked", stderr="验证码 / too many requests")))

    def test_successful_json_error_payload_is_treated_as_rate_limit(self):
        sleeps = []

        def runner(command, timeout):
            return {"error": "too many requests, please try later"}, '{"error":"too many requests"}', ""

        with self.assertRaisesRegex(CommandFailure, "too many requests"):
            run_json_with_retry(
                ["opencli", "xiaohongshu", "search"],
                timeout=23,
                runner=runner,
                sleeper=sleeps.append,
                random_between=lambda start, end: start,
            )
        self.assertEqual(sleeps, [3])

    def test_default_throttle_ranges_keep_collection_requirements_unchanged(self):
        self.assertEqual(ACTION_DELAY_RANGE, (3, 9))
        self.assertEqual(NOTE_DONE_DELAY_RANGE, (8, 15))
        self.assertEqual(KEYWORD_DONE_DELAY_RANGE, (10, 18))
        self.assertEqual(RETRY_DELAY_RANGE, (8, 15))

    def test_sleep_for_range_uses_injected_random_value(self):
        sleeps = []
        sleep_for_range((10, 18), sleeper=sleeps.append, random_between=lambda start, end: end)
        self.assertEqual(sleeps, [18])

    def test_request_budget_stops_before_unbounded_refreshing(self):
        budget = RequestBudget(max_requests=2)
        budget.consume(["opencli", "xiaohongshu", "search"])
        budget.consume(["opencli", "xiaohongshu", "note"])
        with self.assertRaisesRegex(SafetyStop, "请求次数已经到上限"):
            budget.consume(["opencli", "xiaohongshu", "comments"])

    def test_emergency_stop_signal_is_plain_json_under_runtime(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = stop_signal_path(root)
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps({"reason": "用户点击网页端紧急停止"}), encoding="utf-8")
            self.assertTrue(should_stop(root))

    def test_note_commands_are_serializable_and_keep_full_url(self):
        url = "https://www.xiaohongshu.com/explore/note123?xsec_token=secret"
        commands = build_note_commands(url, Path("/tmp/note123"), comment_limit=50, with_replies=True, download_assets=True)
        self.assertEqual([command[2] for command in commands], ["note", "comments", "download"])
        self.assertTrue(all(url in command for command in commands))
        self.assertEqual(commands[1][-2:], ["-f", "json"])

    def test_comment_limit_defaults_to_config_total_limit(self):
        self.assertEqual(resolve_comment_limit(None, {"comments": {"totalLimit": 50}}), 50)
        self.assertEqual(resolve_comment_limit(None, {"comments": {"topLevelLimit": 30}}), 30)
        self.assertEqual(resolve_comment_limit(None, {"comments": {}}), 50)
        self.assertEqual(resolve_comment_limit(12, {"comments": {"totalLimit": 50}}), 12)

    def test_comment_limit_validation_allows_configurable_risk_range(self):
        with self.assertRaisesRegex(ValueError, "between 1 and 200"):
            resolve_comment_limit(0, {})
        with self.assertRaisesRegex(ValueError, "between 1 and 200"):
            resolve_comment_limit(201, {})

    def test_note_commands_use_resolved_comment_limit(self):
        url = "https://www.xiaohongshu.com/explore/note123?xsec_token=secret"
        commands = build_note_commands(url, Path("/tmp/note123"), comment_limit=50, with_replies=True, download_assets=False)
        self.assertEqual(len(commands), 2)
        self.assertEqual(commands[1], [
            "opencli", "xiaohongshu", "comments", url, "--limit", "50",
            "--with-replies", "true", "-f", "json",
        ])

    def test_write_tasks_replaces_same_task_id(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tasks.json").write_text(json.dumps([{"taskId": "same", "status": "running"}]), encoding="utf-8")
            write_tasks(root, {"taskId": "same", "status": "success"})
            tasks = json.loads((root / "tasks.json").read_text(encoding="utf-8"))
            self.assertEqual(tasks, [{"taskId": "same", "status": "success"}])

    def test_video_candidates_are_kept_and_normalized_as_video_notes(self):
        candidates = [
            {"id": "image-1", "type": "image"},
            {"id": "video-1", "type": "video"},
        ]
        self.assertEqual([item["id"] for item in collectable_candidates(candidates)], ["image-1", "video-1"])
        note = normalize_note(
            {"id": "video-1", "type": "video", "url": "https://www.xiaohongshu.com/explore/video-1", "title": "视频笔记"},
            {},
            "露营",
            "2026-06-23 10:00:00",
            "task-video",
        )
        self.assertEqual(note["type"], "video")

    def test_downloaded_video_asset_uses_video_role(self):
        with tempfile.TemporaryDirectory() as directory:
            files_dir = Path(directory)
            (files_dir / "cover.jpg").write_bytes(b"cover")
            (files_dir / "clip.mp4").write_bytes(b"video")
            note = {"id": "video-1", "type": "image", "authorId": "author", "publishDate": "2026-06-23"}
            assets = normalize_downloaded_assets(
                note,
                files_dir,
            )
            self.assertTrue(any(path.endswith("_cover.jpg") for path in assets))
            self.assertFalse(any(path.endswith(".mp4") for path in assets))
            self.assertEqual(note["type"], "video")
            self.assertTrue(note["coverImage"].endswith("_cover.jpg"))
            self.assertEqual(note["images"], assets)

    def test_detail_field_value_array_is_normalized(self):
        note = normalize_note(
            {
                "id": "field-note-1",
                "url": "https://www.xiaohongshu.com/explore/field-note-1",
                "title": "旧标题",
            },
            [
                {"field": "title", "value": "手把手教你完形填空，精讲2"},
                {"field": "author", "value": "英语洒洒老师"},
                {"field": "content", "value": "#英语完形填空 #初中英语"},
                {"field": "likes", "value": "1.6万"},
                {"field": "collects", "value": "1.1万"},
                {"field": "comments", "value": "110"},
                {"field": "tags", "value": "#英语完形填空, #初中英语"},
                {"field": "published_at", "value": "2025-12-18"},
            ],
            "初中英语",
            "2026-06-23 10:00:00",
            "task-field",
        )
        self.assertEqual(note["title"], "手把手教你完形填空，精讲2")
        self.assertEqual(note["accountName"], "英语洒洒老师")
        self.assertEqual(note["likes"], 16000)
        self.assertEqual(note["collects"], 11000)
        self.assertEqual(note["comments"], 110)
        self.assertEqual(note["tags"], ["#英语完形填空", "#初中英语"])
        self.assertEqual(note["publishDate"], "2025-12-18")

    def test_downloaded_video_without_cover_is_asset_failed(self):
        with tempfile.TemporaryDirectory() as directory:
            files_dir = Path(directory)
            (files_dir / "clip.mp4").write_bytes(b"video")
            note = {"id": "video-no-cover", "type": "image", "authorId": "", "publishDate": ""}
            assets = normalize_downloaded_assets(note, files_dir)
            self.assertEqual(assets, [])
            self.assertEqual(note["type"], "video")
            self.assertEqual(note["coverImage"], "")
            self.assertEqual(note["assetStatus"], "failed")
            self.assertIn("没有可展示图片", note["assetError"])

    def test_comment_count_distinguishes_successful_zero_comments(self):
        self.assertEqual(comment_count([]), 0)
        self.assertEqual(comment_count({"comments": []}), 0)
        self.assertEqual(comment_count({"comments": [{"id": "c1"}, {"id": "c2"}]}), 2)

    def test_publish_date_is_backfilled_from_local_raw_search_result(self):
        with tempfile.TemporaryDirectory() as directory:
            raw_root = Path(directory)
            search_dir = raw_root / "task-1"
            search_dir.mkdir()
            (search_dir / "01_search_english.stdout.txt").write_text(
                json.dumps(
                    [
                        {
                            "title": "完形填空想拿分，记住这12个口诀就行！",
                            "url": "https://www.xiaohongshu.com/search_result/6943ded6000000001f00849d?xsec_token=token",
                            "published_at": "2025-12-18",
                        }
                    ],
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            note = {
                "id": "6943ded6000000001f00849d",
                "noteId": "6943ded6000000001f00849d",
                "url": "https://www.xiaohongshu.com/explore/6943ded6000000001f00849d?xsec_token=token",
                "title": "不同标题也能靠 note id 匹配",
                "publishDate": "",
            }
            self.assertTrue(backfill_publish_date_from_raw(note, raw_root))
            self.assertEqual(note["publishDate"], "2025-12-18")


if __name__ == "__main__":
    unittest.main()
