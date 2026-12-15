"""Shared selection and PDF integrity checks for the website and teacher copy."""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

MANIFEST = Path("config/released-pdfs.json")


SHARED_PATHS = (
    "Dashboard.html",
    "SPOKES-Logo.png",
    "fonts",
    "scripts/print-slides.js",
    "scripts/print-planner.js",
)
EXCLUDED_FOLDER = "Source Material"


class InputError(Exception):
    """The repo cannot be read: no registry, no released lessons, git failed."""


def git(root: Path, *args: str) -> str:
    result = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
    if result.returncode != 0:
        raise InputError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


def ready_lessons(root: Path) -> list[str]:
    """Folder names of the lessons the registry marks ready."""
    try:
        registry = json.loads((root / "lesson-registry.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise InputError(f"cannot read lesson-registry.json: {error}") from error
    folders = [
        Path(entry["path"]).parent.as_posix()
        for entry in registry.get("lessons", [])
        if entry.get("status") == "ready"
    ]
    if not folders:
        raise InputError("lesson-registry.json has no lessons with status ready")
    return folders


def belongs_in_copy(rel: str) -> bool:
    parts = rel.split("/")
    # Source presentations may contain internal links in notes or metadata.
    return (Path(rel).suffix.lower() in {".html", ".js", ".json", ".pdf", ".vtt", ".mp4",
                                       ".jpg", ".jpeg", ".svg", ".png", ".webp", ".woff2"}
            and EXCLUDED_FOLDER not in parts and not any(part.startswith(".") for part in parts))


def select_files(root: Path, lessons: list[str]) -> list[str]:
    listed = git(root, "ls-files", "-z", "--", *lessons, *SHARED_PATHS).split("\0")
    return sorted(rel for rel in listed if rel and belongs_in_copy(rel))


def copy_files(root: Path, files: list[str], dest: Path) -> None:
    for rel in files:
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / rel, target)


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def pdf_inventory(root: Path, files: list[str]) -> dict[str, str]:
    return {rel: digest(root / rel) for rel in sorted(files) if rel.lower().endswith(".pdf")}


def check_pdfs(root: Path, files: list[str], manifest: Path) -> list[str]:
    try:
        expected = json.loads(manifest.read_text(encoding="utf-8"))
        if not isinstance(expected, dict) or not expected:
            raise ValueError("empty or invalid inventory")
    except (OSError, ValueError) as error:
        return [f"Cannot verify released PDFs: {error}"]
    actual = pdf_inventory(root, files)
    return [f"PDF added, removed or changed: {name}. Run scripts/audit-release-pdfs.py before packaging."
            for name in sorted(actual.keys() | expected.keys()) if actual.get(name) != expected.get(name)]
