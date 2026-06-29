from __future__ import annotations

import shutil
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SKILL_ROOT = ROOT / "skills" / "da-lv-shen"
DIST_DIR = ROOT / "dist"
ZIP_PATH = DIST_DIR / "da-lv-shen-skill.zip"
PACKAGE_ROOT = ROOT / ".tmp" / "da-lv-shen-package" / "da-lv-shen"
INCLUDED = ["SKILL.md", "agents", "references", "scripts", "examples"]
EXCLUDED_PARTS = {"tests", "__pycache__"}
EXCLUDED_NAMES = {".DS_Store", "secrets.local.json", "web-demo.md"}
EXCLUDED_SUFFIXES = {".pyc", ".pyo"}
PERSONAL_PROJECT_ROOT = str(ROOT)
TEXT_SUFFIXES = {".md", ".yaml", ".yml", ".json", ".py"}


def should_copy(path: Path) -> bool:
    relative = path.relative_to(SKILL_ROOT)
    if any(part in EXCLUDED_PARTS for part in relative.parts):
        return False
    if path.name in EXCLUDED_NAMES:
        return False
    if path.suffix in EXCLUDED_SUFFIXES:
        return False
    return True


def copy_skill() -> None:
    if PACKAGE_ROOT.exists():
        shutil.rmtree(PACKAGE_ROOT)
    PACKAGE_ROOT.mkdir(parents=True)
    for name in INCLUDED:
        source = SKILL_ROOT / name
        target = PACKAGE_ROOT / name
        if source.is_dir():
            for child in source.rglob("*"):
                if child.is_file() and should_copy(child):
                    destination = target / child.relative_to(source)
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(child, destination)
        elif source.is_file() and should_copy(source):
            shutil.copy2(source, target)


def sanitize_packaged_text() -> None:
    for path in PACKAGE_ROOT.rglob("*"):
        if not path.is_file() or path.suffix not in TEXT_SUFFIXES:
            continue
        text = path.read_text(encoding="utf-8")
        if path.name == "SKILL.md":
            text = "\n".join(
                line
                for line in text.splitlines()
                if "references/web-demo.md" not in line
            )
            if text:
                text += "\n"
            text = text.replace("7. Read `references/persona.md`", "6. Read `references/persona.md`")
            text = text.replace("8. Read `references/install-sync.md`", "7. Read `references/install-sync.md`")
            text = text.replace("、Demo 代码", "")
        text = text.replace(f"{PERSONAL_PROJECT_ROOT}/data", "<libraryRoot>")
        text = text.replace(PERSONAL_PROJECT_ROOT, "<projectRoot>")
        path.write_text(text, encoding="utf-8")


def write_zip() -> None:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for file_path in sorted(PACKAGE_ROOT.rglob("*")):
            if file_path.is_file():
                archive.write(file_path, file_path.relative_to(PACKAGE_ROOT.parent))


def main() -> int:
    try:
        copy_skill()
        sanitize_packaged_text()
        write_zip()
    finally:
        shutil.rmtree(PACKAGE_ROOT.parent, ignore_errors=True)
    print(f"wrote {ZIP_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
