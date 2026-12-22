# Lessons and the lesson standard

The six released lessons, the rules they follow, and the Dashboard that opens them.

**Owner of the facts:** [SPOKES-STANDARD.md](../SPOKES-STANDARD.md) for rules, [lesson-registry.json](../lesson-registry.json) for each lesson's status and counts.

## Why this shape

Each lesson is one `index.html` that runs with no server, so it carries its own copy of the styles and navigation. That keeps lessons portable. The cost is that a shared fix must be made in every copy.

## What to know

- Status: all six are out of QA and ready for teaching (`CLAUDE.md:46`).
- Three things are fixed: the 11 colors, the logo and readability. Everything else should differ between lessons (`SPOKES-STANDARD.md:20`). There are no theme packages (`SPOKES-STANDARD.md:30`).
- Rules have IDs. Find one with `grep -n -A6 "^### A11Y-07" SPOKES-STANDARD.md`. Sections: 1 color and logo, 2 type, 3 accessibility, 4 components, 5 navigation, 6 theme, 7 touch, 8 performance, 9 engagement, 10 reduced motion, 11 print, 12 design.
- Severity: CRITICAL blocks the edit, WARN is flagged, INFO is noted.
- Britt's decisions of December 1 on the sidebar, look-alike templates and codes: `docs/qa-reports/project-review-2026-12-01.md:197`.

## If you change this

**Any edit to a released `index.html` hits:**

1. The validator, which runs on every edit (`CLAUDE.md:21`).
2. The print pictures. Retake them: `node scripts/capture-print-slides.mjs <lesson-folder>` (`SPOKES-STANDARD.md:583`).
3. BeSpoke's comparison data, which stores a checksum of each lesson: `node scripts/generate-lesson-fingerprints.mjs`.
4. The slide index: `python3 scripts/slide-index.py`. The gate does not check this one (`docs/slide-index.md:4`).
5. The offline copy already given to teachers. It never updates itself (`README.md:127`).
6. The full gate: see [quality.md](quality.md).

**It also hits, when relevant:**

- Slide, video, title or status changed: update `lesson-registry.json` and `FALLBACK_LESSONS` in `Dashboard.html` (`Dashboard.html:700`), then run `python3 scripts/check-registry-sync.py`.
- Navigation: the key handler, swipe guard and sidebar cue are one identical block in all six lessons and `SPOKES Builder/template.html`. Change all seven and run `node --test scripts/test-lesson-navigation.mjs`. `showSlide` and `buildSidebar` still differ by lesson (`.claude/MEMORY.md:107`). The standing rule is not to modify the navigation engine directly (`CLAUDE.md:18`), so ask Britt first.
- A new video: it needs a captions track (A11Y-07).

**Does not hit:** the Netlify service, team codes or saved designs.

## Looks right, but is not

- "Sidebar closed by default": an early question in the December 1 review. Decided the other way (NAV-16).
- A 13px or 14px text floor: now 12px (TYP-06, `SPOKES-STANDARD.md:135`).
