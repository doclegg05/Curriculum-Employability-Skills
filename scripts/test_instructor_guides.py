"""Verify released lesson guides without a browser or PDF utilities."""

import json
import re
import runpy
import unittest
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
GUIDES = runpy.run_path(str(ROOT / "scripts/build-instructor-guides.py"))


class InstructorGuides(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        entries = json.loads(
            (ROOT / "lesson-registry.json").read_text(encoding="utf-8")
        )
        cls.decks = {
            d.slug: d
            for d in (
                GUIDES["Deck"](e) for e in entries["lessons"] if e["status"] == "ready"
            )
        }

    def test_markdown_targets_and_pdf_coverage(self):
        def targets(page):
            links = re.findall(r"\]\(([^)]+)\)", page.read_text(encoding="utf-8"))
            paths = {(page.parent / unquote(link)).resolve() for link in links}
            for path in paths:
                self.assertTrue(path.is_relative_to(ROOT) and path.is_file(), path)
            return paths

        index = targets(ROOT / "START-HERE.md")
        for deck in self.decks.values():
            with self.subTest(lesson=deck.slug):
                self.assertIn(deck.md, index)
                linked = targets(deck.md)
                self.assertIn(deck.path, linked)
                self.assertIn(deck.start, linked)
                self.assertEqual(
                    set(deck.names), {x for x in linked if x.suffix == ".pdf"}
                )

    def test_classroom_counts_match_the_instructor_cards(self):
        registry = json.loads((ROOT / "lesson-registry.json").read_text(encoding="utf-8"))
        for entry in registry["lessons"]:
            if entry["status"] == "ready":
                deck = self.decks[entry["id"].removeprefix("lesson-")]
                with self.subTest(lesson=deck.slug):
                    self.assertEqual(entry["slides"], deck.slides)
                    self.assertEqual(entry["chapters"], len(deck.chapters))
                    self.assertEqual(entry["videos"], deck.videos)

    def test_slide_only_worksheet(self):
        deck = self.decks["communicating-with-the-public"]
        self.assertEqual(
            deck.where(deck.find("Self-Advocacy Binder Project")), "Slide 32"
        )

    def test_guide_outside_teacher_resources(self):
        deck = self.decks["employee-accountability"]
        self.assertEqual(deck.guide.parent.name, "resources")
