# Round 2 lessons

Seven new lessons built with instructor teams: Goal Setting, Money Management (Budget), Professionalism and Diversity, Knowing Your Rights in the Workplace, Communicating Assertively, Workplace Ethics, The Benefits Cliff. None is built. March 2027 is a soft target (`README.md:30`).

**Owner of the facts:** [round-2-lesson-structure.md](../docs/phase-2/round-2-lesson-structure.md) for every lesson, [lesson-structure.md](../lesson-Money-Management/lesson-structure.md) for Money Management.

## Why this shape

Teams write in parts. Taught as separate mini-lessons, nine parts would repeat the opening and closing nine times. So the parts become segments inside one lesson (`docs/phase-2/round-2-lesson-structure.md:13`).

## What to know

- Length, objectives and rubric: the decision table at `docs/phase-2/round-2-lesson-structure.md:9`. Minutes per stage and the brief for part owners are below it.
- What each Money Management part has and lacks: `lesson-Money-Management/lesson-structure.md:107`. Open decisions: `:129`. Sections marked "Proposed" are not approved.
- Money Management audience, required topics and wording to avoid: [topic map](../docs/phase-2/money-management-tanf-snap-topics-2026-09-17.md).
- Received design proposals land in `docs/phase-2/submissions/`. It holds only a README so far.
- The Benefits Cliff joined after the first six. It is in the plan, but BeSpoke does not list it yet (`bespoke/catalog.json:7`), so its team has no code. Steps 2 to 6 below are still to do.

## If you change this

- **The shared structure hits:** every Round 2 lesson, including Money Management's applied version.
- **A part folder hits:** nothing in Git. Git ignores `Part-*`, except Money Management Part 2, until licenses are reviewed (`docs/phase-2/round-2-lesson-structure.md:68`). The repo is public.
- **Adding or removing a lesson hits:**
  1. `docs/phase-2/round-2-lesson-structure.md:3` and `README.md:27`, which count and name the lessons.
  2. BeSpoke's lesson list, `bespoke/catalog.json`, then both generated schemas: `python3 scripts/generate-selection-schema.py` and `node scripts/generate-selection-v2-schema.mjs`.
  3. Suggested looks per lesson in `bespoke/brief.js`, and the "one of the six lessons" message in `netlify/functions/bespoke-handoff.mjs`.
  4. `scripts/test-bespoke-provision.mjs`, which expects six codes.
  5. Team codes. The script cannot add one new lesson to the existing set: `--reissue <new-lesson>` stops (`scripts/bespoke-provision.mjs:98`), and `--reissue all` replaces every team's code. Ask Britt which to do, or change the script first.
  6. The service, deployed with the new code table before the page goes live. It refuses a table that names a lesson it does not know (`scripts/bespoke-provision.mjs:99`).
- **Does not hit:** the six released lessons.

## Looks right, but is not

- `slides.html` in a Round 2 folder is a design deck from October, not the new lesson. For Money Management, the redesigned old deck is reference only (`lesson-Money-Management/lesson-structure.md:144`).
- BeSpoke's id `professionalism-and-diversity` does not match the folder `lesson-Professionalism-Diversity`.
