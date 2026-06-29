from __future__ import annotations

from typing import Any


def _number(value: Any) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _part(label: str, value: Any) -> str:
    text = str(value or "").strip()
    return f"{label}：{text}" if text else ""


def _comment_header(index: int, comment: dict[str, Any]) -> str:
    parts = [f"一级评论 {index}", _part("用户", comment.get("author"))]
    if comment.get("isAuthor"):
        parts.append("作者")
    for label, key in [("时间", "time"), ("地区", "location")]:
        value = _part(label, comment.get(key))
        if value:
            parts.append(value)
    likes = _number(comment.get("likes"))
    replies = _number(comment.get("replyCount"))
    if likes:
        parts.append(f"赞：{likes}")
    if replies:
        parts.append(f"回复：{replies}")
    return f"[{'｜'.join(parts)}]"


def _reply_header(comment: dict[str, Any]) -> str:
    parts = ["回复", _part("用户", comment.get("author")), _part("回复", comment.get("replyTo"))]
    if comment.get("isAuthor"):
        parts.append("作者")
    for label, key in [("时间", "time"), ("地区", "location")]:
        value = _part(label, comment.get(key))
        if value:
            parts.append(value)
    likes = _number(comment.get("likes"))
    if likes:
        parts.append(f"赞：{likes}")
    return f"[{'｜'.join(part for part in parts if part)}]"


def build_comment_analysis_input(note: dict[str, Any], comments_state: dict[str, Any]) -> str:
    comments = [item for item in comments_state.get("comments", []) if str(item.get("text", "")).strip()]
    if not comments:
        raise ValueError("没有真实评论数据，不能生成评论分析输入")
    source_count = _number(comments_state.get("sourceCommentCount", note.get("comments")))
    captured_count = _number(comments_state.get("capturedCount", len(comments)))
    top_level_count = _number(comments_state.get("topLevelCount", len([item for item in comments if not item.get("isReply")])))
    reply_count = _number(comments_state.get("replyCount", len(comments) - top_level_count))
    lines = [
        f"笔记标题：{str(note.get('title') or '未命名笔记').strip()}",
        f"原文评论数：{source_count}",
        f"已获取评论数：{captured_count}",
        f"一级评论数：{top_level_count}",
        f"二级回复数：{reply_count}",
        "",
        "评论线程：",
        "",
    ]
    top_index = 0
    for comment in comments:
        text = str(comment.get("text") or "").strip()
        if comment.get("isReply"):
            lines.append(f"  {_reply_header(comment)}")
            lines.append(f"  {text}")
            lines.append("")
            continue
        top_index += 1
        lines.append(_comment_header(top_index, comment))
        lines.append(text)
        lines.append("")
    return "\n".join(lines).strip() + "\n"
