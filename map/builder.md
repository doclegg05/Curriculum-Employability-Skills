# SPOKES Builder

The template and steps for turning approved content into a new lesson.

**Owner of the facts:** [SPOKES Builder/CLAUDE.md](<../SPOKES Builder/CLAUDE.md>) for the ten steps, [build-process.md](<../SPOKES Builder/build-process.md>) for detail. The standard wins over both (`SPOKES Builder/CLAUDE.md:5`).

## Why this shape

Instructors own meaning and AI owns format. Hooks, stories, quotes and objectives stay word for word, and nothing is invented to fill a gap (`docs/briefs/instructor-to-html-intake-2026-09-17.md:16`).

## Before you start

A build needs Britt's explicit go and complete instructor content (`CLAUDE.md:45`). Without both, stop.

## What to know

- Intake form: `SPOKES Builder/content-intake-template.md`. Do not make a second one.
- Slide patterns: `SPOKES Builder/components.md`.
- An approved BeSpoke design goes in by hand from its `design.css` and `build-contract.json`. The registry script rejects current (v2) designs (`docs/bespoke/builder-handoff.md:202`).
- The template trails the released lessons: no room-size text rule and fewer components. Gaps and order of work: `docs/qa-reports/project-review-2026-12-01.md:69`, revised at `:271`.

## If you change this

- **Template navigation hits:** all six lessons. See [lessons.md](lessons.md).
- **A new lesson hits:** `lesson-registry.json`, the Dashboard's built-in copy, `print/print-settings.json` and the print pictures (`SPOKES Builder/build-process.md:173`). It also stops `scripts/generate-lesson-fingerprints.mjs`, which expects exactly six lessons (`scripts/generate-lesson-fingerprints.mjs:16`).
- **Template look does not hit:** the released lessons. Each has its own copy.

## Looks right, but is not

- `SPOKES Builder/build-process.md:154` says to add Google Font links. The standard requires self-hosted fonts from `fonts/` (TYP-05).
