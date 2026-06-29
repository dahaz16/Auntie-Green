import json
import unittest
from pathlib import Path


SKILL_ROOT = Path(__file__).resolve().parents[1]


class ConfigContractTests(unittest.TestCase):
    def test_default_config_contains_all_analysis_rules(self):
        path = SKILL_ROOT / "examples" / "analysis-config.default.json"
        self.assertTrue(path.exists(), "default analysis config must exist")
        config = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(config["schemaVersion"], "da-lv-shen.analysis-config.v1")
        self.assertEqual(config["collection"]["mode"], "quality_first")
        self.assertEqual(config["comments"]["totalLimit"], 50)
        self.assertEqual(config["comments"]["topLevelLimit"], 50)
        self.assertTrue(config["comments"]["withReplies"])
        self.assertTrue(config["transcription"]["enabled"])
        self.assertEqual(config["transcription"]["provider"], "volcengine_auc_v2")
        self.assertEqual(config["transcription"]["audioFormat"], "wav")
        self.assertEqual(config["transcription"]["sampleRate"], 16000)
        self.assertEqual(config["transcription"]["channel"], 1)
        self.assertTrue(config["archive"]["generateObsidianDocuments"])
        for name in ["image", "content", "comment", "viral"]:
            self.assertGreater(len(config["analysisRules"][name]), 100)
            self.assertIn("不得编造", config["analysisRules"][name])

    def test_analysis_rules_and_field_contract_are_complete(self):
        rules_path = SKILL_ROOT / "references" / "analysis-rules.md"
        contract_path = SKILL_ROOT / "references" / "field-contract.md"
        self.assertTrue(rules_path.exists(), "analysis-rules.md must exist")
        self.assertTrue(contract_path.exists(), "field-contract.md must exist")
        rules = rules_path.read_text(encoding="utf-8")
        contract = contract_path.read_text(encoding="utf-8")
        for heading in ["图片分析规则", "内容分析规则", "评论分析规则", "爆点分析规则"]:
            self.assertIn(heading, rules)
        self.assertIn("视频转写文本", rules)
        self.assertIn("爆点分析必须最后生成", rules)
        self.assertIn("result.text", contract)
        self.assertIn("submitEndpoint", contract)
        self.assertIn("queryEndpoint", contract)
        self.assertIn("apiKey", contract)
        self.assertIn("DA_LV_SHEN_NOTE_ANALYSIS_COMMAND", contract)
        self.assertIn("DA_LV_SHEN_VIDEO_ANALYSIS_COMMAND", contract)
        self.assertIn("不得写入模板", contract)
        self.assertIn("已有逐字稿", contract)
        for enum in ["task status", "step status", "asset status", "comment status", "document status"]:
            self.assertIn(enum, contract)
        self.assertIn("transcript status", contract)
        for schema in ["notes.json", "tasks.json", "comments-snapshot.json", "video-transcript.txt", "app-config.json"]:
            self.assertIn(schema, contract)


if __name__ == "__main__":
    unittest.main()
