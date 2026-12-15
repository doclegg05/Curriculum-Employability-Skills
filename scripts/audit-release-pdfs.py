# /// script
# requires-python = ">=3.11"
# dependencies = ["pymupdf==2.2", "pikepdf==10.18.4"]
# ///
"""Examine the released PDFs locally. Only --update records new SHA-256 hashes."""
import argparse
import json
from pathlib import Path

import pikepdf
import pymupdf

from release_materials import MANIFEST, check_pdfs, pdf_inventory, ready_lessons, select_files

ROOT = Path(__file__).resolve().parents[1]


def audit(path):
    with pikepdf.open(path) as pdf, pymupdf.open(path) as doc:
        tree = pdf.Root.get("/StructTreeRoot")
        if not tree or not tree.get("/K") or not tree.get("/ParentTree") or not pdf.Root.get("/MarkInfo", {}).get("/Marked"):
            raise ValueError("missing PDF structure tree, parent tree or marked flag")
        for page, raw in zip(doc, pdf.pages, strict=True):
            if "/StructParents" not in raw or b"/MCID" not in page.read_contents():
                raise ValueError(f"page {page.number + 1} lacks marked content")
            text = page.get_text() + " ".join(link.get("uri", "") for link in page.get_links())
            if "sharepoint." in "".join(text.lower().split()):
                raise ValueError(f"page {page.number + 1} contains an internal reference")
        return len(doc)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--update", action="store_true")
    args = parser.parse_args()
    files = select_files(ROOT, ready_lessons(ROOT))
    inventory = pdf_inventory(ROOT, files)
    if not inventory:
        raise SystemExit("No PDFs selected")
    pages = 0
    for rel in inventory:
        try:
            pages += audit(ROOT / rel)
        except ValueError as error:
            raise SystemExit(f"{rel}: {error}") from error
    if args.update:
        (ROOT / MANIFEST).write_text(json.dumps(inventory, indent=2) + "\n", encoding="utf-8")
    problems = check_pdfs(ROOT, files, ROOT / MANIFEST)
    if problems:
        raise SystemExit("\n".join(problems))
    print(f"Checked {len(inventory)} PDFs, {pages} pages and distribution hashes.")


if __name__ == "__main__":
    main()
