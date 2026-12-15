"""Prepare or compare a static website locally. No publishing capability."""
from __future__ import annotations

import argparse
import hashlib
import json
import tempfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

from release_materials import MANIFEST, check_pdfs, copy_files, digest, git, ready_lessons, select_files

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = "https://spokes-skills.github.io/Employability-Skills-Curriculum/"
INDEX = "release-sha256.json"
EXTRA = ("index.html", "lesson-registry.json", "SPOKES Builder/bespoke-library-catalog.json",
         "SPOKES Builder/theme-options.json", "SPOKES Builder/library-preview.html")


def sources():
    lessons = ready_lessons(ROOT)
    files = select_files(ROOT, lessons)
    wizard = git(ROOT, "ls-files", "-z", "--", "bespoke").split("\0")
    files += [name for name in wizard if name and not name.startswith("bespoke/mockups/")
              and Path(name).suffix in {".mjs", ".js", ".html", ".css", ".json"}]
    files += list(EXTRA)
    for rel in files:
        if not (ROOT / rel).is_file() or ROOT not in (ROOT / rel).resolve().parents:
            raise SystemExit(f"Missing or external website file: {rel}")
    problems = check_pdfs(ROOT, files, ROOT / MANIFEST)
    if problems:
        raise SystemExit("\n".join(problems))
    return lessons, {name: digest(ROOT / name) for name in sorted(files)}


def verify_folder(folder, hashes, manifest):
    actual = {p.relative_to(folder).as_posix(): digest(p) for p in folder.rglob("*") if p.is_file()}
    expected = {**hashes, INDEX: hashlib.sha256(manifest).hexdigest(), ".nojekyll": hashlib.sha256(b"").hexdigest()}
    return sorted(key for key in actual.keys() | expected.keys() if actual.get(key) != expected.get(key))


def compare_public(lessons, hashes, manifest):
    # Compare the entire published inventory and also fetch the entry points themselves.
    targets = [INDEX, "index.html", "Dashboard.html", "lesson-registry.json", "bespoke/index.html",
               "bespoke/builder-app.mjs", "scripts/print-planner.js", *(f"{lesson}/index.html" for lesson in lessons)]
    expected = {**hashes, INDEX: hashlib.sha256(manifest).hexdigest()}
    problems = []
    for name in targets:
        try:
            request = Request(PUBLIC + quote(name), headers={"Cache-Control": "no-cache"})
            with urlopen(request, timeout=15) as response:
                if hashlib.sha256(response.read()).hexdigest() != expected[name]:
                    problems.append(f"Different: {name}")
        except OSError as error:
            problems.append(f"Unavailable: {name} ({error})")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--stage", type=Path, help="stage in a new folder instead of dist/website-<hash>")
    modes.add_argument("--check-live", action="store_true", help="read-only comparison with the public site")
    modes.add_argument("--check", type=Path, help="verify an existing staged folder")
    args = parser.parse_args()
    lessons, hashes = sources()
    manifest = (json.dumps(hashes, indent=2) + "\n").encode()
    if args.check_live:
        errors = compare_public(lessons, hashes, manifest)
        if errors:
            raise SystemExit("\n".join(errors))
        print("Published inventory and sampled public files match.")
        return
    target = args.check or args.stage or ROOT / "dist" / ("website-" + hashlib.sha256(manifest).hexdigest()[:16])
    if not args.check and not target.exists():
        target.parent.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target.parent) as work:
            staged = Path(work) / "site"
            copy_files(ROOT, list(hashes), staged)
            (staged / ".nojekyll").touch()
            (staged / INDEX).write_bytes(manifest)
            changed = verify_folder(staged, hashes, manifest)
            if changed:
                raise SystemExit(f"Sources changed while staging: {changed}")
            staged.rename(target)
    errors = verify_folder(target, hashes, manifest)
    if errors:
        raise SystemExit("Different, missing or unexpected files: " + ", ".join(errors))
    print(f"Verified {len(hashes)} local website files in {target}")


if __name__ == "__main__":
    main()
