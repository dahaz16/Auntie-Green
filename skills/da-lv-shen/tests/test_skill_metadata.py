import unittest
from pathlib import Path


SKILL_ROOT = Path(__file__).resolve().parents[1]


class SkillMetadataTests(unittest.TestCase):
    def test_skill_metadata_and_resource_router_are_declared(self):
        path = SKILL_ROOT / "SKILL.md"
        self.assertTrue(path.exists(), "SKILL.md must exist")
        text = path.read_text(encoding="utf-8")
        self.assertTrue(text.startswith("---\nname: da-lv-shen\n"))
        self.assertIn("description:", text)
        self.assertIn("## Required Sub-Skill", text)
        for resource in [
            "workflow.md",
            "agent-reach-xhs.md",
            "field-contract.md",
            "analysis-rules.md",
            "install-sync.md",
            "first-use.md",
        ]:
            self.assertIn(f"references/{resource}", text)
        self.assertNotIn("Read `references/web-demo.md` before shaping", text)
        self.assertIn("Only read `references/web-demo.md`", text)
        self.assertIn("紧急停止", text)
        self.assertIn("不要向用户展示内部排障过程", text)

    def test_openai_metadata_exposes_implicit_invocation(self):
        path = SKILL_ROOT / "agents" / "openai.yaml"
        self.assertTrue(path.exists(), "agents/openai.yaml must exist")
        text = path.read_text(encoding="utf-8")
        self.assertIn('display_name: "大绿婶"', text)
        self.assertIn('brand_color: "#5D9FB6"', text)
        self.assertIn("allow_implicit_invocation: true", text)

    def test_core_references_define_persona_workflow_and_runtime_boundaries(self):
        expected = {
            "persona.md": ["自称：婶子", "称呼用户：孩儿啊", "失败提醒"],
            "workflow.md": [
                "1 到 10 个",
                "环境检测失败不创建任务记录",
                "语音转写 API",
                "先生成图片/内容/评论分析，再生成爆点分析",
                "不重新搜索关键词",
                "first-use.md",
            ],
            "agent-reach-xhs.md": ["串行执行，不并发", "-f json", "xsec_token", "最多重试 1 次", "too many requests", "opencli daemon stop"],
            "first-use.md": ["找笔记", "AI 分析笔记", "语音转写 API", "沉淀到知识库", "第一次真正抓取前", "你可以这样喊我"],
            "web-demo.md": ["保留 Demo", "图文笔记", "AI 分析只读", "favorite", "remark"],
        }
        for filename, phrases in expected.items():
            path = SKILL_ROOT / "references" / filename
            self.assertTrue(path.exists(), f"references/{filename} must exist")
            text = path.read_text(encoding="utf-8")
            for phrase in phrases:
                self.assertIn(phrase, text)


if __name__ == "__main__":
    unittest.main()
