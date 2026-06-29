import unittest

from scripts.da_lv_shen_contract import (
    build_asset_filename,
    default_note,
    merge_note,
    safe_slug,
    validate_note,
)


class ContractTests(unittest.TestCase):
    def test_safe_slug_removes_unsafe_characters(self):
        self.assertEqual(safe_slug("用户 A/中文?* 01"), "A_01")
        self.assertEqual(safe_slug(""), "unknown")

    def test_build_asset_filename_uses_stable_parts(self):
        name = build_asset_filename(
            platform="xhs",
            note_id="note123",
            author_id="user456",
            publish_date="2026-06-18",
            index=1,
            role="cover",
            ext=".jpg",
        )
        self.assertEqual(name, "xhs_note123_user456_2026-06-18_01_cover.jpg")

    def test_default_note_validates(self):
        note = default_note(
            note_id="note123",
            url="https://www.xiaohongshu.com/explore/note123",
            title="标题",
            capture_keyword="AI产品经理",
            capture_time="2026-06-18 10:00:00",
        )
        validate_note(note)
        self.assertEqual(note["transcriptStatus"], "pending")
        self.assertEqual(note["transcriptText"], "")
        self.assertEqual(note["transcriptFile"], "")

    def test_merge_note_preserves_human_fields_and_overwrites_analysis(self):
        existing = default_note("note123", "https://xhs/note123", "旧标题", "旧关键词", "2026-06-18 10:00:00")
        existing["favorite"] = True
        existing["remark"] = "适合拆标题"
        existing["imageAnalysis"] = "旧分析"
        incoming = default_note("note123", "https://xhs/note123", "新标题", "新关键词", "2026-06-18 11:00:00")
        incoming["likes"] = 999
        incoming["imageAnalysis"] = "新分析"
        merged = merge_note(existing, incoming)
        self.assertTrue(merged["favorite"])
        self.assertEqual(merged["remark"], "适合拆标题")
        self.assertEqual(merged["title"], "新标题")
        self.assertEqual(merged["likes"], 999)
        self.assertEqual(merged["imageAnalysis"], "新分析")
        self.assertEqual(merged["captureKeyword"], ["旧关键词", "新关键词"])


if __name__ == "__main__":
    unittest.main()
