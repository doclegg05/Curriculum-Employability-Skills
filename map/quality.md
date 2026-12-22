# Quality gate and readiness

One script decides whether a change is safe: `bash scripts/quality.sh`. GitHub runs the same script on every pull request and on `main`.

**Owner of the facts:** [scripts/quality.sh](../scripts/quality.sh). Read the script, not a description of it.

## What to know

- It needs the browser tools: `npm ci && npx playwright install chromium`. Without them it fails, unless you set `QUALITY_ALLOW_SKIP=1` to accept a partial run (`scripts/quality.sh:9`). A partial run proves little, so say so.
- Report-only: the readability grades never fail the gate (`scripts/quality.sh:137`).
- Not in the gate: `scripts/test-cushion-browser.mjs`, whether handout PDFs match their pages, and whether the slide index is current.
- The validator checks many rules by looking for words. A pass does not prove the behavior works. Known limits: `docs/qa-reports/project-review-2026-12-01.md:129`.
- Release steps for a lesson: [release-checklist.md](../docs/release-checklist.md). Its "Instructor prompt panel" lines describe a feature no lesson has (`docs/qa-reports/project-review-2026-12-01.md:146`).

## Is it ready?

| Thing | Read |
|---|---|
| A released lesson | `status` in `lesson-registry.json` |
| A Round 2 lesson | [round-2.md](round-2.md) |
| BeSpoke | "What to know" in [bespoke.md](bespoke.md), then hosted evidence. Local tests do not prove the hosted service works. |
| Open work | `.claude/MEMORY.md`, "Open Items" |

## If you change this

- **A lesson, template or BeSpoke file hits:** the gate. The change list is on that part's card.
- **`scripts/quality.sh` hits:** every pull request.
- **Generated files:** run the generator, then its `--check`. Do not edit the output by hand.
