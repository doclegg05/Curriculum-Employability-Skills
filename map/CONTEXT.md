# How to use this map

Each card covers one part of the project. It gives the reason that part has its shape, cites the file that owns each fact, and lists what a change hits. The cited file is the authority. If a card and its source disagree, trust the source and fix the card.

Cards were checked against commit `7388509` on 2026-12-22. Line numbers move, so search for the quoted term if a line looks wrong. Status changes faster than rules: for open work, read `.claude/MEMORY.md` and check its "as of" date.

Adapted from RinDig/icm-architect (MIT).

## Names that collide

| Name | Means | Not |
|---|---|---|
| Phase 2, Round 2 | The six lessons built with instructor teams | "Phase 2" in `conductor/tracks.md` and the Execution Spec, which are older plans |
| Builder | `SPOKES Builder/`, the lesson template and build steps | BeSpoke, whose code also says "builder" (`bespoke/builder-*.mjs`) |
| BeSpoke v2 | The live tool at `bespoke/index.html` | v1, the original wizard at `bespoke/legacy.html` |
| Team code | Opens and edits a team's design | View code (read-only), or the service token (teams never see it) |
| Send to Britt | Opens a draft design proposal | Permission to build a lesson |
| `lesson-Goal-Setting/` and other capitalized lesson folders | Round 2 working folders. A `slides.html` in one is not a released lesson. | Lowercase `lesson-*/`, the six released lessons |

## Which documents are in force

**Live**

- `SPOKES-STANDARD.md`, `CLAUDE.md`, `lesson-registry.json`
- `docs/bespoke/decisions.md`, `builder-handoff.md`, `auto-handoff-setup.md` (see its stale paragraph in [bespoke.md](bespoke.md)), and `bespoke/README.md`
- `docs/phase-2/`, `docs/briefs/instructor-to-html-intake-2026-09-17.md`, `lesson-Money-Management/lesson-structure.md`
- `SPOKES Builder/` (known wrong step in [builder.md](builder.md))
- `docs/qa-reports/project-review-2026-12-01.md`: the latest review. Its follow-up section replaces parts of the sections above it.

**Leftover.** Kept as history. Do not quote these as current.

- `conductor/`: March 2026. Says three lessons are complete and lists a different order of precedence.
- `SPOKES-Agent-Runbook.md`, `SPOKES-Master-Action-Plan.md`, and the dated milestones in `SPOKES-Agent-Execution-Spec.md` and `SPOKES-Project-Plan.md`
- `docs/migration-status.md`, `docs/nightly-work-log-*`, `docs/sprint-close-*`, `docs/work-completed-*`, `docs/review-2026-04-21.md`, `docs/baseline-validation-report.md`
- `docs/qa-reports/` before December 2026
- `docs/bespoke/` files with a date in the name, and `slide-builder-spec.md`
- `docs/superpowers/plans/` and `specs/`: how a change was designed, not how it works now
- `docs/briefs/instructor-lesson-studio-concept-2026-09-17.md`
- `Dashboard-*.html`: rejected prototypes. `Dashboard.html` is the real one.

**Ghost.** Named somewhere, but not real.

- `SPOKES Builder/brand-palette.md`: absorbed into the standard.
- `lesson-Money-Management/cushion-challenge.html`: the game sits in the Part 2 folder.
- The "View Prompt" panel the Execution Spec requires on interaction cards: no lesson has one.
