# BeSpoke

The tool a Round 2 team uses on a call to suggest colors, fonts and layouts, save them together, and send them to Britt. It gathers design choices. It does not write or build lessons.

**Owner of the facts**

| Question | File |
|---|---|
| What was decided | [decisions.md](../docs/bespoke/decisions.md). Newest dated entry wins. The file is not in date order: November 6 is at the bottom. |
| How a saved design is received and used | [builder-handoff.md](../docs/bespoke/builder-handoff.md) |
| Service setup, codes, token, hosted checks | [auto-handoff-setup.md](../docs/bespoke/auto-handoff-setup.md) |
| How the page works, file by file | [bespoke/README.md](../bespoke/README.md) |
| What teachers are told | [team-guide.html](../bespoke/team-guide.html) |

## Why this shape

The page is static on GitHub Pages. A small Netlify service holds the only secrets and saves each design encrypted on the `bespoke-drafts` branch. Send opens a draft pull request, so nothing reaches a lesson without review.

## What to know

- Stages: Lesson & team, Pick a look, Make it yours, Send (`docs/bespoke/builder-handoff.md:43`).
- Live: v2 passed hosted Save, Open and Send on October 30, 2026 (`docs/bespoke/auto-handoff-setup.md:370`). The Send changes merged in November had not been run hosted as of December 1 (`docs/qa-reports/project-review-2026-12-01.md:229`).
- Team codes and what turns them off: `docs/bespoke/auto-handoff-setup.md:281`. Replacing the service token does not change them.
- The first service token was set to expire December 21, 2026 (`docs/bespoke/auto-handoff-setup.md:376`). Confirm it was replaced before you say Save works.
- Every design needs Britt's final approval before a lesson uses it (`docs/bespoke/decisions.md:15`).
- Proposals are public. Keep private links and codes out of them.

## If you change this

- **Page files hit:** the live tool as soon as `main` updates. No service deploy.
- **Files the service bundles hit:** the Netlify service too, which must be staged and deployed first. The list is in `scripts/bespoke-stage-service.mjs:10` and includes the model, catalogs, font slots, background structures and both schemas.
- **The catalog or model also hits:** the generated v2 schema (`node scripts/generate-selection-v2-schema.mjs`) and the presets (`node scripts/build-bespoke-presets.mjs`).
- **A changed Netlify setting hits:** nothing until the next deploy.
- **Deleting `bespoke-drafts` hits:** every team's saved work. Do not merge it into `main` either (`docs/bespoke/auto-handoff-setup.md:246`).
- **Does not hit:** released lessons.

## Looks right, but is not

- `docs/bespoke/auto-handoff-setup.md:17` says v2 has three stages and is only prepared for local review. The same file's line 370 is current.
- Older entries in `decisions.md`: three stages, six or nine presets, background textures, one private link per team. Each was replaced by a later entry.
