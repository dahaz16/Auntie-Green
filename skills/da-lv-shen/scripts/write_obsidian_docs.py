from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any


def yaml_list(values: list[str]) -> str:
    return "[" + ", ".join(json.dumps(v, ensure_ascii=False) for v in values) + "]"


def extract_manual_remark(existing: str, fallback: str) -> str:
    match = re.search(r"## 人工备注\n(?P<body>.*?)(?:\n## |\Z)", existing, re.S)
    if match:
        return match.group("body").strip()
    return fallback.strip()


def write_note_documents(note: dict[str, Any], library_root: str | Path) -> None:
    root = Path(library_root)
    note_id = str(note.get("noteId") or note.get("id"))
    docs_dir = root / "documents" / "xhs" / note_id
    docs_dir.mkdir(parents=True, exist_ok=True)
    index_path = docs_dir / "index.md"
    existing = index_path.read_text(encoding="utf-8") if index_path.exists() else ""
    remark = extract_manual_remark(existing, str(note.get("remark", "")))
    tags = note.get("tags") if isinstance(note.get("tags"), list) else []
    keywords = note.get("captureKeyword") if isinstance(note.get("captureKeyword"), list) else []
    frontmatter = "\n".join([
        "---",
        "platform: 小红书",
        f"noteId: {json.dumps(note_id, ensure_ascii=False)}",
        f"title: {json.dumps(str(note.get('title', '')), ensure_ascii=False)}",
        f"url: {json.dumps(str(note.get('url', '')), ensure_ascii=False)}",
        f"publishDate: {json.dumps(str(note.get('publishDate', '')), ensure_ascii=False)}",
        f"accountName: {json.dumps(str(note.get('accountName', '')), ensure_ascii=False)}",
        f"authorId: {json.dumps(str(note.get('authorId', '')), ensure_ascii=False)}",
        f"likes: {int(note.get('likes', 0))}",
        f"collects: {int(note.get('collects', 0))}",
        f"comments: {int(note.get('comments', 0))}",
        f"viralLevel: {json.dumps(str(note.get('viralLevel', '普通候选')), ensure_ascii=False)}",
        f"favorite: {'true' if note.get('favorite') else 'false'}",
        f"tags: {yaml_list(tags)}",
        f"captureKeyword: {yaml_list(keywords)}",
        "---",
        "",
    ])
    index_body = f"""# {note.get('title', '')}

原文链接：{note.get('url', '')}

## 爆点摘要

{note.get('viralAnalysis', '')}

## 人工备注
{remark}

## 文件

- 原文：[[original]]
- 分析：[[analysis]]
"""
    index_path.write_text(frontmatter + index_body, encoding="utf-8")
    (docs_dir / "original.md").write_text(
        f"# 原文\n\n## 标题\n\n{note.get('title', '')}\n\n## 正文\n\n{note.get('content', '')}\n\n## Hashtag\n\n"
        + "\n".join(tags)
        + "\n",
        encoding="utf-8",
    )
    (docs_dir / "analysis.md").write_text(
        f"# AI 分析\n\n## 图片分析\n\n{note.get('imageAnalysis', '')}\n\n## 内容分析\n\n{note.get('contentAnalysis', '')}\n\n## 评论分析\n\n{note.get('commentAnalysis', '')}\n\n## 爆点分析\n\n{note.get('viralAnalysis', '')}\n",
        encoding="utf-8",
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--notes", required=True)
    parser.add_argument("--library-root", required=True)
    args = parser.parse_args()
    notes = json.loads(Path(args.notes).read_text(encoding="utf-8"))
    for note in notes:
        write_note_documents(note, args.library_root)
    print(f"wrote documents for {len(notes)} notes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
