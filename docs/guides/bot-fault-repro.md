# Reproduce a Bot fault

A `[Bot Fault]` issue is filed by the system (PRD issue #8998): the Bot faulted
in a vs-AI game and the server force-advanced it. The issue body is public, so
it carries a board summary and a **report row id**; the frozen game state, the
client diagnostics and the raw error stay on the `bugReports` row.

## Start from the exact position

```bash
bun run bug-report:pull <reportId> --prod --out bug-report-<reportId>.json
```

The issue body prints this line with its own id filled in. It reads the row
through the internal `bugReports:getReport` (from the primary checkout, where
the deployment state lives) and lowers the frozen state with `specFromState`.
It prints one JSON object on stdout:

- `spec` — the position as a `ScenarioSpec`;
- `dropped[]` and `stackBlockers[]` — everything the lowering could NOT carry
  (a pending choice, a mid-flight payment, a stack item the spec has no field
  for). The spec is the position **minus** these: read them before trusting a
  replay;
- `clientDiagnostics` — a one-line-per-fact summary (build, Bot ring depths,
  console / failed-request counts). The full object: `bugReports:getReport`.

`--out` writes `{ "label", "spec" }`, the shape a `## Preset scenario` fence
and the debug-scenario panel take. `--seat <playerId>` picks which seat is
`"me"`; the default is the human `-p1` seat (the Bot is `"opp"`). Without
`--prod` it reads the local deployment.

Exit 1 with a message: no such row, or a row with no state (a user report
filed outside a game, or with diagnostics declined) — nothing to lower.

It works on user-button rows too (`/admin/bug-reports` shows their id).

## A report about one decision

"Report anomaly" in the Bot trace files a report about ONE decision (issue
#15034). Its public issue says so and prints the command; the decision itself
is on a private row beside the report (`bugReportDecisions`):

```bash
bun run bug-report:pull <reportId> --prod --decision
```

`decisionLog` is the text "Copy decision" gives: the Playbook's reading, every
root move with its rating and its parts, then the whole trace as JSON. `spec`
is the position **the decision was taken on**, not the board at filing time,
which the same command gives without `--decision`. It is the Bot's own view:
the player's hidden cards are not in it. A decision too large to store keeps
its log and says the position was left out.

**A decision on a kept tree does not replay from its board** (ADR 0185). The
Brain Worker continues from the tree its last search grew, so a live decision
also depends on what it kept. Read the decision's DecisionTrace first (the
Debug panel's box, the `[AI] decision` console line): `iterationsKept: 0` is a
fresh tree, and the spec at the same seed and budget reproduces it;
`iterationsKept > 0` is not, and a fresh replay answers the position without
those visits — the decision the blade asserts, not the one the game made. Pondering (ADR 0185 Amendment I) adds to the kept visits while the human
decides: `ponder.kept` says how many of them it grew, so such a decision also
depended on how long the human took.

## When the Bot passed instead of faulting

A Brain consult that gives no answer (`search-error`, `worker-error`,
`timeout`) never files a `[Bot Fault]`: the driver's ladder passes legally, so
the game moves on (issue #9502). Each such consult is counted server-side,
with no consent-gated payload, against the game:

```bash
bunx convex run botLiveness:getConsultFailures '{"gameId":"<gameId>"}' --prod
```

`null` = the Bot never failed a consult in that game. Otherwise per-outcome
counters plus the most recent samples (state `seq`, turn, phase, whether a
land drop was legal, the truncated Brain message). A report filed with a game
id carries the counters on `bugReports:getReport` as `botConsultFailures`.

## When the Bot played weakly: was it cut short?

A Bot that answers every consult can still be starved: the search stops at its
wall-clock cap long before its iteration budget, and nothing fails. Every
vs-Bot game reports once how its searches went on the player's device (issue
#9526) — a structured log named `bot search`, counters and a coarse device
class only, no consent-gated payload. The report goes out at game over, when
the game is left (30 s after the board unmounts, so a remount continues the
same report), or when the page is hidden or closed, whichever comes first
(issue #10022); a game whose page was hidden mid-play reports only the part
before it. A game with no Brain consult has no report.

Read one game in Sentry (Explore → Logs):

```
message:"bot search" gameId:<gameId>
```

| Attribute                                                          | Reads as                                                         |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `iterations.ratio`                                                 | completed / requested over the game's searches: 1 = as tested    |
| `iterations.kept`                                                  | root visits the searches started from, kept from the last tree   |
| `iterations.p10` / `rootVisits.p10`                                | a search's low tail: fresh iterations, and fresh plus kept       |
| `ponder.iterations` / `ponder.kept`                                | iterations pondered while the human decided, visits they grew    |
| `ponderMs.p50`                                                     | pondering time before a consult that followed one                |
| `stopped.time` / `.iterations` / `.settled`                        | how many searches the clock ended, against the other two stops   |
| `settled.unusedMs`                                                 | the time cap the early-stopped searches left unused, summed      |
| `msPerIteration.p50` / `.p90`                                      | the device's speed over every board the game reached             |
| `msPerIteration.first`                                             | the device's speed at the game's first search: an early board    |
| `probesPerIteration.p50` / `.p90`                                  | what the boards cost: candidates the rollout tried per iteration |
| `msPerProbe.p50`                                                   | what the machine made of them: time per candidate tried          |
| `idleMs.p50`                                                       | the time between two consults (the Worker ponders through it)    |
| `calibration.first` / `.last` / `.min` (+ `...Units`)              | the machine itself: fixed work on a fixed board, ms per unit     |
| `calibration.count` / `.skipped`                                   | readings taken, and due readings skipped after a slow search     |
| `searchMs.*` against `consultMs.*`                                 | the gap is what stood before the search (Worker start, a queue)  |
| `consults.timeout` / `.worker-error` / `.search-error` / `.inline` | consults that gave no answer, or ran in-thread                   |
| `device.engine` / `.os` / `.cores` / `.mobile`                     | engine family, OS family, core bucket, phone or iPad             |

Across games, group the same query by `device.engine`, `device.os` or
`device.cores` and average `iterations.ratio`. A ratio between two engines is
read on `msPerIteration.first` within one `device.os` (issue #10128): later
boards cost more, so `.p50` makes a long game read slower on the same machine,
and the OS family tells the machines behind the engines apart.

**A slow game: costly boards, or a slow machine?** (issue #10321) A probe is
one candidate move the rollout cloned, applied and evaluated; on a late board
the probes are most of an iteration. Many probes per iteration
(`probesPerIteration.p50`) with an ordinary time per probe is a game that
reached costly boards; the `.p90` reads its probe-heavy tail (issue #10993).
A high `msPerProbe.p50` is a slow or busy machine. The time per probe is the
search's whole time over its probes: it carries the tree's own work too, so
it reads high on a search of few iterations
(compare searches of similar `iterations.completed`). `idleMs` is read only
between two consults the Worker itself answered: after a timeout, a failure
or an in-thread consult the next one has none.
The `calibration.*` keys hold the board still (issue #10451). A reading is
a number of identical units — build one small fixed board, search it for one
iteration — run until the reading's time budget is spent, after each of the
game's first three consults and then at most every 30 s. It reports the mean
milliseconds per UNIT and, beside it, how many units it ran (`...Units`):
every device measures the same work, a slower one over fewer units. A unit
is not an iteration of a game's search — it carries the board's build and
the root's read — so a calibration figure is compared with other calibration
figures, never with a consult's `msPerIteration`. A reading of one or two
units ran mostly cold code (the browser was still compiling it), so read
`.first` with `.firstUnits`. `.min` is the machine at its best and the
number to compare two machines on.

`.last` is the latest reading TAKEN, not the end of the game. No reading is
asked for while the page is hidden, one during which the page was hidden or
shown is discarded, and a due reading is skipped after a search whose last
iteration ran more than 300 ms past its cap (`calibration.skipped` counts
those). On a device whose late-game iterations all run that long, every late
reading is skipped and `.last` is an early-game reading: with
`calibration.skipped` above zero, `.last` against `.min` says nothing about
the end of the game; read the consults' own `msPerProbe` there. A freeze
the browser reports no visibility change for (a laptop suspended with the
page in front) is not detected: a reading that spans one reads as a very
slow one, on one or two units.

A reading lasts its budget plus at most one unit of the device's own; a
consult posted while one runs waits for it, and that wait is on the consult's
span (`calibrationWaitMs`, already out of its `consultMs`). The wait is
known only when the reading came back: after a calibration the page got no
answer to, the next consult the Worker answers has no `calibrationWaitMs`
and no `idleMs`, and keeps its `consultMs` whole. The measured lengths are
in `docs/research/calibration-reading.md`.

**One decision at a time.** Each consult also records a span named
`bot.consult` (Explore → Traces, `span.op:bot.consult gameId:<gameId>`), in
order (`consult` = 1, 2, …), under the same boundary as the report: counters,
durations, the turn and step, the device class.

| Span attribute                                     | Reads as                                              |
| -------------------------------------------------- | ----------------------------------------------------- |
| `consult`                                          | the consult's place in the game on this page          |
| `outcome` / `via`                                  | how it ended, in the Worker or in-thread              |
| `consultMs` / `searchMs`                           | posting to verdict, and the search inside it          |
| `idleMs`                                           | the time since the previous consult's verdict         |
| `iterations.requested` / `.completed`, `stoppedBy` | what the search asked for, got, and what stopped it   |
| `iterations.kept`                                  | the visits a kept subtree started this search with    |
| `ponder.iterations` / `ponder.kept` / `ponderMs`   | pondered since the last consult, visits kept, time    |
| `msPerIteration`                                   | this decision's speed                                 |
| `probes` / `msPerProbe`                            | candidates the rollout tried, and the time per one    |
| `turn` / `phase` / `permanents`                    | where the game was, and how many permanents stood     |
| `calibration` / `calibrationUnits`                 | the game's latest calibration reading at that consult |
| `calibrationWaitMs`                                | time this consult waited behind a calibration reading |
| `gameId`, `difficulty`, `device.*`                 | as on the report                                      |

**What links to what.** A consult's transaction leaves with its span's
attributes and its trace context alone: no page address, no user-agent
header, no breadcrumbs. Two things still tie it to the rest of what Sentry
holds, by design. Its `gameId` is the game's id, the same one the game
page's address carries (`/game?gameId=…`) and the `bot search` report names.
And its trace id is the trace of the page's latest navigation: the SDK
starts one trace per navigation and every transaction after it joins it, so
in Sentry a consult sits in the same trace as that page-load or navigation
transaction, which carries the page's address and the browser's user-agent
header. Sentry derives the browser and OS it shows from the user-agent
header an event carries; a consult's transaction carries none.
