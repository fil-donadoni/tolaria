# End-of-game data: Convex I/O analysis (2026-12-04)

> **Dated:** 2026-12-04, base `e93398c01`. Every number below is as of that
> sha. The analysis ADR 0188 owes before issue #11684 starts (issue #11683,
> PRD issue #11670, user stories 37–40).

## The question

PRD issue #11670 asks the engine to save, per game, both life totals turn by
turn (the life chart and its turning points) and a handful of running counts
per player, shipped to the client only once the game is over. Story 40 adds a
constraint: the per-game read bill must not grow. This file states the size,
the readers that would pay for it, and where each half of the data lives.

## Decision

| Data                   | Home                                                                                 | Why                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Six counts per player  | the hot `gameStates` row, inside the persisted `GameState`, projected only once over | written by the engine on most actions; a companion would cost a read on every mutation to save ≤ 128 bytes     |
| Life series (per turn) | a new companion row, one per game, split out by `splitCompactState`                  | a cold field (read once, at game over) that grows every turn: on the hot row every subscriber would re-read it |

Neither half is an event log: both are part of the snapshot, recomputed from
nothing and replayed by nothing (CLAUDE.md § Data model).

## The counts (six, fixed)

Running totals for the whole game, one set per player, never reset. Each is
incremented at the engine choke point the rule names; "the player" is the one
the row is about.

| Key             | Definition                                                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cardsDrawn`    | Cards the player drew (CR 121.1), counted after the opening hand is kept: the opening hand and mulligan redraws are not counted. A replaced draw is not a draw. |
| `spellsCast`    | Spells the player cast (CR 601.2i). Already on the row as `spellsCastThisGame`: reused, not duplicated. A copy that is not cast does not count.                 |
| `landsPlayed`   | Lands the player played (CR 305.1). A land put onto the battlefield by an effect is not played and does not count.                                              |
| `damageDealt`   | Damage dealt by sources the player controlled, to any recipient (CR 120.1), combat and noncombat, after prevention and replacement: the amount actually dealt.  |
| `lifeGained`    | Life the player gained, summed over every life gain event (CR 119.9: a gain of 0 is no event). Life paid or lost is not subtracted.                             |
| `creaturesLost` | Creatures the player controlled that died (CR 700.4), tokens included, read from last known information.                                                        |

Six, not seven: the PRD's examples (cards drawn, spells cast, damage dealt)
plus three that tell how a game went. Counters already on the player (poison,
energy, experience) are shown live on the medallion and are not duplicated
here.

## The life series

- **Shape:** one flat array of integers, two per entry, in `players` order.
  Entry 0 is the starting life totals; entry `k` is both life totals as turn
  `k` (`GameState.turn`, the global sequence) ends, recorded by the engine at
  the turn transition. The game-over point is not stored: the client reads it
  from the final state, which the projection already ships.
- **Recorded by the engine**, not by the store: a mutation that crosses a turn
  without a stable save (a skipped turn, a drain) still records every turn.
- **Bound:** at most 200 turns are recorded; later turns are not (the final
  point still comes from the game-over state). Each stored value is clamped
  to ±999,999, a display range the chart cannot exceed anyway.

## Sizes

Measured as `JSON.stringify(...).length` on synthetic payloads of the stated
shape (`docs/agents/convex-io.md` § Measuring); a document's id, creation time
and `gameId` fields add about 100 bytes to the companion.

| Payload                                        | Bytes          |
| ---------------------------------------------- | -------------- |
| Life series, 10 / 25 / 40 turns, life 0–20     | 63 / 123 / 183 |
| Life series, 200 turns, every value ±9,999     | 2,413          |
| Life series, 200 turns, every value ±99,999    | 2,815          |
| Life series, 200 turns, the clamp's worst case | 3,217          |
| Life series, 200 turns, unclamped doubles      | 10,051         |
| Counts, two seats, a typical game              | 34             |
| Counts, two seats, every value six digits      | 89             |

Expected: a two-player game runs about 15–40 global turns (an estimate: no
measured game-length distribution exists), so ~60–180 bytes of series and
~35 bytes of counts. **Bound: ≤ 128 bytes of counts on the hot row, ≤ 3.3 KB of
series on the companion** — asserted by a test in issue #11684.

The hot row measured 7.5–14.5 KB in production before issue #10897 (2026-11-26,
five vs-AI games at game end), which targeted at least 40% less; it was not
re-measured since, so the percentages below use ~4.5 KB, the smallest
plausible row.

## Readers and writers

| Path                                                 | Today reads/writes                                           | Change                                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `getPublicState` re-run (each subscriber, each save) | hot row + `gameCardIds`; skips cold companions by proof      | +≤ 128 B of counts (≤ 3% of a 4.5 KB row); the series companion is skipped until the game is over     |
| Every game mutation (`getLatestGameState`)           | hot row + every companion                                    | +≤ 128 B of counts, +1 companion read (typically ~200 B, at most ~3.3 KB)                             |
| `saveGameState` (every stable point)                 | patches the hot row; writes a companion only when it changed | +≤ 128 B per hot-row write; the series companion is written once per turn, never on an unchanged save |
| `getPublicState` once the game is over               | as above                                                     | reads the series companion: once per subscriber, since a finished game is no longer written           |
| `deleteGameStateRows` (`convex/gameStateRows.ts`)    | the four position tables                                     | the new table joins its list                                                                          |

Frequency and fan-out: `getPublicState` ran 87K times and `passPriority` 20K
times in the window issue #10897 measured (950 MB and 697 MB of Database I/O).
At those counts the counts add about 11 MB and 3 MB, the series companion about
4 MB on mutations (at ~200 B), roughly 1% of either line.

The rejected placement, the series on the hot row: the same ~120 bytes in a
typical game, but its worst case (3.3 KB, 70% of a 4.5 KB row) would be paid
by every subscriber on every save for the rest of the game; ADR 0188 makes a
cold field on a hot row a blocking finding. Putting the series on the row but
outside the projection changes nothing: a read is billed by the whole
document.

## Checklist (`docs/agents/convex-io.md`)

1. **Hot and cold apart: applied** to the series (companion). Not applied to
   the counts: the engine writes them on most actions, so moving ≤ 128 bytes
   off the row would add a companion read to every mutation and a companion
   write to most saves.
2. **Point lookup over range read: applied.** The companion is read by
   `by_gameId` with `.first()`, like `gameLibraries`.
3. **Read once what does not change: not applicable.** Both halves change
   during the game; the series is read by subscribers only once it stops.
4. **Skip unchanged writes: applied.** The companion is written only on a save
   whose series differs from the loaded row (once per turn), as
   `saveLibraryRow` does.
5. **Wake-up rows: not applicable.** `gameTicks` already carries `gameOver`;
   nothing new subscribes.
6. **Mirror small hot facts: not applicable.** Whether a view needs the series
   comes from the existing projection proof (`publicViewNeeds`), extended to
   the new companion with its own `publicViewNeeds*` flag on the row; it reports
   "needed" exactly once the game is over.
7. **Compact repeated strings: not applicable.** Integers only, no ids.
8. **One subscription per datum: applied.** The data arrives through the
   existing `getPublicState` subscription; the end-of-game screen opens none.

## Not decided here

- Field and table names, and the compact encoding of the counts on each
  player: issue #11684.
- Search clones the `GameState` per node: the series rides along in memory.
  At ≤ 402 integers this is CPU, not I/O, and outside this analysis.
