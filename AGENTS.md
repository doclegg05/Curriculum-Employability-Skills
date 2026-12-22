# SPOKES curriculum

Self-contained HTML lessons for adult learners, plus BeSpoke, the tool instructor teams use to suggest a lesson's look. This file only routes. The facts live in the files it points to.

Read [CLAUDE.md](CLAUDE.md) for the standing rules. Before you create or change any lesson, read [SPOKES-STANDARD.md](SPOKES-STANDARD.md) in full.

## Route by task

Open one card. It names the governing file, what a change hits, and what looks right but is out of date.

| If the question is about | Open |
|---|---|
| A released lesson, a lesson rule, navigation, the Dashboard | [map/lessons.md](map/lessons.md) |
| Building a new lesson, the template, the build steps | [map/builder.md](map/builder.md) |
| BeSpoke: stages, team codes, saved designs, Send, the service | [map/bespoke.md](map/bespoke.md) |
| The Round 2 lessons, Money Management, instructor content | [map/round-2.md](map/round-2.md) |
| Handouts, PDFs, Print slides | [map/handouts-and-print.md](map/handouts-and-print.md) |
| Tests, the quality gate, whether something is ready | [map/quality.md](map/quality.md) |
| Where it is hosted, deploying, the offline copy | [map/hosting.md](map/hosting.md) |
| Whether a document is current, or two names that look alike | [map/CONTEXT.md](map/CONTEXT.md) |

## When documents disagree

1. `SPOKES-STANDARD.md` wins on lessons.
2. For BeSpoke, the newest dated entry in [docs/bespoke/decisions.md](docs/bespoke/decisions.md) wins.
3. Code wins over a description of the code.
4. Otherwise the later dated decision by Britt wins. Say which file you rejected.

## The one rule

A plan, a saved design or an approved look never authorizes building a lesson. That takes Britt's explicit go and complete instructor content.

## Keep it current

When a test, deploy or decision changes a fact, update the file that owns that fact in the same change. A result written only in the vault, a chat or a handoff note does not reach the next reader here.

## Definition of done

- The source for the task was read.
  - Check: the session shows `CLAUDE.md` and the file your card names for the task.
    Expected: both were read before the first change.
- The map still points at real places.
  - Check: open each `path:line` the card you used cites for the fact you changed.
    Expected: the line supports the card. If not, the card is corrected in the same change.
- Your answer or change names its source.
  - Check: Britt reviews the file and line you cite.
    Expected: a live document or the code, not one listed as leftover in `map/CONTEXT.md`.
