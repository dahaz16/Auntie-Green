from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path


def initialize_library(root: str | Path) -> Path:
    root = Path(root).expanduser()
    root.mkdir(parents=True, exist_ok=True)
    for sub in ["raw", "files/xhs", "documents/xhs"]:
        (root / sub).mkdir(parents=True, exist_ok=True)
    for name, default in [("notes.json", []), ("tasks.json", [])]:
        path = root / name
        if not path.exists():
            path.write_text(json.dumps(default, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    secrets = root / "secrets.local.json"
    if not secrets.exists():
        secrets.write_text(
            json.dumps({"schemaVersion": "da-lv-shen.secrets.v1", "asr": {}}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    source_config = Path(__file__).resolve().parents[1] / "examples" / "analysis-config.default.json"
    target_config = root / "analysis-config.json"
    if not target_config.exists():
        shutil.copyfile(source_config, target_config)
    return root


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--library-root", required=True)
    args = parser.parse_args()
    root = initialize_library(args.library_root)
    print(f"initialized {root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
