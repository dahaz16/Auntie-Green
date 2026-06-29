import tempfile
import unittest
from pathlib import Path

from scripts.write_obsidian_docs import write_note_documents


class ObsidianDocumentTests(unittest.TestCase):
    def test_write_note_documents_preserves_manual_remark_block(self):
        note = {
            "id": "xhs-sample-001",
            "noteId": "xhs-sample-001",
            "platform": "小红书",
            "title": "示例标题",
            "url": "https://www.xiaohongshu.com/explore/xhs-sample-001",
            "publishDate": "2026-06-18",
            "accountName": "示例账号",
            "authorId": "author1",
            "likes": 1,
            "collects": 2,
            "comments": 3,
            "tags": ["#标签"],
            "favorite": True,
            "content": "正文",
            "imageAnalysis": "图片分析",
            "contentAnalysis": "内容分析",
            "commentAnalysis": "评论分析",
            "viralAnalysis": "爆点分析",
            "remark": "网页备注",
            "viralLevel": "强爆款",
            "captureKeyword": ["AI"],
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            docs_dir = root / "documents" / "xhs" / "xhs-sample-001"
            docs_dir.mkdir(parents=True)
            (docs_dir / "index.md").write_text("旧内容\n## 人工备注\n保留这句\n", encoding="utf-8")
            write_note_documents(note, root)
            index_text = (docs_dir / "index.md").read_text(encoding="utf-8")
            self.assertIn("favorite: true", index_text)
            self.assertIn("## 人工备注\n保留这句", index_text)
            self.assertTrue((docs_dir / "original.md").exists())
            self.assertTrue((docs_dir / "analysis.md").exists())


if __name__ == "__main__":
    unittest.main()
