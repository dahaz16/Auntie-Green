import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("skill packaging is available as a repeatable npm script", async () => {
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(packageJson.scripts["package:skill"], "python3 scripts/package_da_lv_shen_skill.py");

  const script = await readFile(new URL("../scripts/package_da_lv_shen_skill.py", import.meta.url), "utf8");
  assert.match(script, /da-lv-shen-skill\.zip/);
  assert.match(script, /EXCLUDED_PARTS = \{"tests", "__pycache__"\}/);
  assert.match(script, /secrets\.local\.json/);
  assert.match(script, /web-demo\.md/);
  assert.match(script, /sanitize_packaged_text/);
  assert.match(script, /SKILL\.md/);
  assert.match(script, /references/);
  assert.match(script, /scripts/);
  assert.match(script, /examples/);
});

test("packaged skill examples do not include the old fake sample note", async () => {
  const sampleNotes = await readFile(new URL("../skills/da-lv-shen/examples/sample-notes.json", import.meta.url), "utf8");
  const sampleTasks = await readFile(new URL("../skills/da-lv-shen/examples/sample-tasks.json", import.meta.url), "utf8");
  assert.doesNotMatch(sampleNotes, /xhs-sample-001|AI 产品经理如何做选题/);
  assert.doesNotMatch(sampleTasks, /xhs-sample-001|da-lv-shen-sample-task/);
});
