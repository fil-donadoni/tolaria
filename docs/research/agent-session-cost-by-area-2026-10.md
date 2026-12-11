# Agent session cost and duration, by issue area (issue #12424)

> **Measured at e5b580bff (2026-12-11).** Data window 2026-10-02 to
> 2026-10-31: the local telemetry store stopped ingesting on 2026-10-31
> 09:10 (Rome), so "the last 30 days" means the last 30 days the store holds.
> Taken from `.claude/telemetry/telemetry.db` on the development MacBook
> immediately before the chain that wrote it was deleted (ADR 0191 §9). This
> is the only table that store held which GitHub does not.

**Question.** What does one agent session cost and how long does it run, by
the `area:*` of the issue it worked?

**Method.** Every Claude Code session with at least one assistant message on
or after 2026-10-02 (799 sessions: main thread plus its subagents, grouped by
session id). Cost = the store's `llm.cost`, the token usage priced per model
by the ingest at the time; it is an estimate, not a bill. Duration = last
minus first message timestamp of the session: wall clock, idle gaps
included, so it overstates active time. A session is tied to an issue only
when its first slash command was `/next-ticket N`; the issue's area is the
`area:*` label GitHub gave it when the store last fetched it ("no area label"
= the issue had none, or the fetch never reached it).

## `/next-ticket` sessions by area (502 sessions, 3,891 USD)

| area                | sessions | total USD | mean USD | mean min |
| ------------------- | -------: | --------: | -------: | -------: |
| (no area label)     |      112 |       916 |     8.18 |       92 |
| workflow            |      138 |       912 |     6.61 |       41 |
| mechanics           |      104 |       903 |     8.69 |       89 |
| game-bot            |       59 |       453 |     7.68 |       72 |
| infra               |       25 |       306 |    12.23 |      102 |
| ui-ux               |       45 |       253 |     5.62 |       65 |
| cards               |        7 |        79 |    11.28 |       24 |
| limited-bot         |        3 |        23 |     7.62 |       54 |
| docs                |        1 |        12 |    11.76 |      115 |
| monitoring          |        2 |        10 |     5.02 |       43 |
| admin               |        1 |         1 |     0.94 |        3 |
| **all next-ticket** |      502 |     3,891 |     7.75 |       71 |

## Everything else

| sessions                                   | count | total USD | mean USD | mean min |
| ------------------------------------------ | ----: | --------: | -------: | -------: |
| not started by `/next-ticket` (other work) |   297 |     2,194 |     7.39 |       94 |

**Reading.** A `/next-ticket` session costs about 7.75 USD and 71 minutes of
wall clock on average. `area:workflow` is the largest single line by session
count (138) and, with the unlabelled sessions and `area:mechanics`, carries
about 70% of the `/next-ticket` spend. `area:infra` is the most expensive per session
(12.23 USD) and `area:cards` the cheapest in time (24 min) at a high per-session
cost (11.28 USD) on seven sessions, too few to read. The 297 non-ticket
sessions cost 2,194 USD, 36% of the 6,085 USD total, and have no issue to
attribute to.

**Limits.** Estimated cost, not billed. Duration includes idle time. The
unlabelled row is the largest by spend: the area is joined from a cache of GitHub, not
from the issue as it stood when the session ran. Sessions whose issue was
reached through a `--resume` or a repair carry that pass's cost only.
