# Hosting and the offline copy

**Owner of the facts:** [auto-handoff-setup.md](../docs/bespoke/auto-handoff-setup.md) for the service, `.claude/MEMORY.md:95` for the two repositories.

## Where things run

| Piece | Host | Changes when |
|---|---|---|
| Lessons, Dashboard, BeSpoke page | GitHub Pages, from `main` | `main` updates |
| BeSpoke Save, Open, Send | Netlify service | Britt deploys it. A merge does not. |
| Public publisher site | A second repository, `SPOKES-Skills/Employability-Skills-Curriculum` | Someone pushes to it. It was behind as of December 1 (`.claude/MEMORY.md:69`). |
| Offline copy | A dated folder and zip | Someone builds and shares a new one |

SPOKES hosting stays separate from VisionQuest (`CLAUDE.md:38`).

## If you change this

- **Merging to `main` hits:** the live lessons and the live BeSpoke page.
- **A service change hits:** saved designs and Send. Deploy the service before the page when both change. Then run the hosted checks at `docs/bespoke/auto-handoff-setup.md:341`.
- **A Markdown file with double curly braces hits:** the whole Pages build, unless `_config.yml` excludes it.
- **A released lesson hits:** the offline copy. Build with `python3 scripts/build-offline-package.py`, then test it with `node scripts/check-offline-package.mjs <folder>`. Only lessons marked `ready` go in (`README.md:114`).
- **Pages does not hit:** the Netlify service, the publisher site or copies teachers already have.
