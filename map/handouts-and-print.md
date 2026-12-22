# Handouts and Print slides

Two separate systems that both end on paper.

| | Handouts | Print slides |
|---|---|---|
| What | PDFs a lesson links to | The lesson itself as a Student or Teacher workbook |
| Edit | The page in `handout-src/` | The lesson's `index.html` |
| Rebuild | `node scripts/build-handouts.mjs <name>` | `node scripts/capture-print-slides.mjs <lesson-folder>` |
| List | [handouts.json](../handout-src/handouts.json) | `print/print-settings.json` in each lesson |
| Gate check | None. A stale PDF is not caught. | `--check` fails when a lesson changed after its pictures |

**Owner of the facts:** the header comment in each script, and rule PRT-01 in the standard.

## Why this shape

Handout pages are web pages, so they share one style and rebuild to the same path the lesson already links to. Print slides uses saved pictures because live slides size themselves from the screen and do not survive a paper page (`SPOKES-STANDARD.md:584`).

## If you change this

- **A handout page hits:** its PDF. Rebuild it and commit both. If the page count changes, update `pages` in `handouts.json`, or the build stops (`scripts/build-handouts.mjs:9`).
- **`handout-src/spokes-handout.css` hits:** every handout PDF.
- **A lesson edit hits:** the print pictures, not the handouts.
- **Answers:** list tabs that hold answers under `teacherOnlyTabs` in `print-settings.json`, then check that the Student version hides them (`SPOKES Builder/build-process.md:173`).
- **Either one hits:** the offline copy, which must be rebuilt.

## Looks right, but is not

- Editing a PDF listed in `handouts.json` directly. The next build overwrites it.
- A PDF missing from `handouts.json` has no source page here.
