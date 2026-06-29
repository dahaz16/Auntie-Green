import unittest

from scripts.comment_analysis_input import build_comment_analysis_input


class CommentAnalysisInputTests(unittest.TestCase):
    def test_builds_thread_input_without_internal_fields(self):
        note = {"title": "标题", "comments": 347}
        comments_state = {
            "sourceCommentCount": 347,
            "capturedCount": 2,
            "topLevelCount": 1,
            "replyCount": 1,
            "comments": [
                {
                    "author": "作者",
                    "isAuthor": True,
                    "text": "大家想要小册子就私信我",
                    "likes": 5,
                    "replyCount": 1,
                    "time": "06-21",
                    "location": "上海",
                    "userId": "secret",
                    "profileUrl": "https://example.com",
                },
                {
                    "author": "路人",
                    "replyTo": "作者",
                    "isReply": True,
                    "text": "求资料",
                    "likes": 1,
                    "time": "06-22",
                    "location": "北京",
                    "rank": 2,
                },
            ],
        }
        text = build_comment_analysis_input(note, comments_state)
        self.assertIn("笔记标题：标题", text)
        self.assertIn("原文评论数：347", text)
        self.assertIn("已获取评论数：2", text)
        self.assertIn("[一级评论 1｜用户：作者｜作者｜时间：06-21｜地区：上海｜赞：5｜回复：1]", text)
        self.assertIn("[回复｜用户：路人｜回复：作者｜时间：06-22｜地区：北京｜赞：1]", text)
        self.assertIn("求资料", text)
        self.assertNotIn("secret", text)
        self.assertNotIn("profileUrl", text)
        self.assertNotIn("rank", text)

    def test_empty_comments_refuse_analysis_input(self):
        with self.assertRaisesRegex(ValueError, "没有真实评论数据"):
            build_comment_analysis_input({"title": "标题", "comments": 0}, {"comments": [], "capturedCount": 0})


if __name__ == "__main__":
    unittest.main()
