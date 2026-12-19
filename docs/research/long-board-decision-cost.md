# Decision cost on long control boards (issue #13582)

> **Dated:** 2026-12-19, base `2d8cc60f4`, on the Huawei runner (Intel
> i7-8550U, 8 threads, 16 GB, on mains), Bun 1.4.2, nothing else running.
> The clock speed of this machine drifts between runs, so the wall-clock
> figures below are only compared inside one table. Shares and counts do not
> drift. **Every number below is as of that commit, that machine and that
> day.** Slice of issue #13552 (`playbook:synthetic sample` timeouts).

**Question.** At a fixed 100 ISMCTS iterations a decision usually costs well
under 2 s. In long control games the cost keeps rising with the board, to
30–60 s a decision, and a sampled game runs past the sample's per-game limit
while it is still making progress. Where does an iteration's time go on these
boards: rollout length, move enumeration or determinization? And can the cost
of an iteration be bounded without changing what the Bot decides?

**Verdict up front.**

1. **The rollout is all of it: 89–98% of the search.** Determinization costs
   13–22 ms per 100 iterations, nothing. Building the tree costs the rest.
2. **The rise comes from rollout length first and cost per ply second.**
   From the turn-6 board to the turn-12 board, plies per rollout go from
   39 to 126 (×3.2) and the cost per ply from 1.3 to 3.4 ms (×2.6). The
   product is the ×8.6.
3. **The plies are legal play, not a defect.** On the Parallax Wave board
   the Bot's Wave is a creature (Opalescence) that can exile itself and come
   back with fresh fade counters. So the rollout activates it in almost every
   step. Each activation adds four to six plies: the activation, the passes,
   the leave-the-battlefield trigger, more passes. The repetition rule
   (`withoutRepeats`) already allows only one lap per step.
4. **No: this cost cannot be bounded without changing decisions.** A ply cap
   of 150, above the board's mean of 126, already changes the Bot's move
   there (§ 4). A cap of 60 still pays half the cost. Every remaining exact
   saving this profile shows is under a tenth of the search (§ 3). Together
   they do not change the picture.
5. **What follows for issue #13552:** a long control game costs what its
   rollouts cost. A sample that must finish such games has to budget per
   game for them (its own knob), or accept the loss as a named Bot cost.
   This slice changes no Bot code.

## 1. The boards

The issue's two games, replayed on `2d8cc60f4` with the deck population
`syntheticPopulation` builds today. Each seat runs 100 iterations, and the
game seed is the one in the game id. Today's decks and engine take a
different line from the issue's run at `81ca0e3e9`: the same seed reaches
the expensive boards at earlier turns. Four decisions were saved the moment
they were played (the search's exact inputs: position, seat, budget, search
seed, repetition history) and searched again on their own:

| board | game | turn | Bot | move kinds on offer |
| --- | --- | --- | --- | --- |
| P6 | `psychatog` vs `parallax-replenish`, seed 11357 | 6 | parallax-replenish | land, cast, pass |
| L7 | `landstill` vs `enchantress`, seed 11384 | 7 | landstill | manland activation, pass |
| L9 | the same game | 9 | landstill | land, pass |
| P12 | the first game | 12 | parallax-replenish | four Wave targets, pass |

On the replay, game P was at turn 12 when one of its decisions took 57 s of
CPU, the cost the issue read at turns 16–17. Game L was at 15–18 s of CPU per
decision by turn 9.

## 2. Where an iteration goes

The engine was instrumented in place: timers around the rollout's four
phases, around `determinize`, and around each call of `iterate`. That
instrumentation was then reverted. Every search returned the same move under
instrumentation as without it. Times are wall clock for one search of 100
iterations.

| board | search | in rollouts | determinize | plies / rollout | ms / ply | greedy plies | ms / greedy ply |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P6 | 5.6 s | 89% | 14 ms | 38.9 | 1.27 | 566 | 4.5 |
| L7 | 7.2 s | 92% | 13 ms | 38.1 | 1.70 | 969 | 3.9 |
| L9 | 9.1 s | 93% | 13 ms | 45.9 | 1.84 | 1192 | 4.2 |
| P12 | 43.3 s | 98% | 17 ms | 126.2 | 3.35 | 3873 | 7.0 |

The rollout on P12, by phase:

| phase | share of the rollout |
| --- | --- |
| choosing the move: the greedy probe (`selectRolloutMove`, up to `ROLLOUT_PROBE_CAP` = 3 candidates cloned, settled, evaluated) | 64% |
| `enumerateMoves` | 16% (half of it on the 6248 plies whose only move was `pass`) |
| applying the chosen move | 12% |
| the repetition rule's progress reads (`progressOf`, a `materialMargin` each) | about 10% |
| `advanceToDecision`, the leaf score | under 1% |

The same search under Bun's CPU profiler, inclusive shares of the whole
search: the leaf evaluation (`playerScore`) 31%, state-based actions 22%
(half of that is the layers 2–5 derivation), `enumerateMoves` 16%, stack
resolution 14%, the progress reads 10%, `cloneValue` 9%. No function owns
more than 5% of self time. This is the same spread
`wide-board-iteration-cost.md` § 4 found on a wide board: the board's width
paid for by the engine's ordinary work.

**Why P12's rollouts run to 126 plies.** A census of the 12,618 plies:
5738 are the opponent passing with `pass` as the only legal move, and about
3000 are the Bot's Wave activations and the passes between them. One
rollout, traced ply by ply, activates the Wave in nearly every step of turns
12, 13 and 14. Of the 100 rollouts, 55 stop at the root-clock horizon
(precombat main of the Bot's next turn). The other 45 stop where no seat owes
a decision (`advanceToDecision` returns none). None hits the 300-ply or
6-turn cap, and 96 span exactly two turns. The length is two turns of a board where the Bot acts in every
window.

## 3. What an exact change could still remove

Each of these keeps every move the same. None was made in this slice.
Together they are under a fifth of P12's search, and the verdict above does
not depend on them.

| saving | size on P12 | why it was not made |
| --- | --- | --- |
| Skip `enumerateMoves` when the only legal move is `pass`. `onlyPassIsLegal` misses these plies because any permanent with an activated ability fails it (`hasStackAbility`). | 7.8% of the rollout | An exact test needs the cost-payability check that the enumeration itself makes. Without that check the result is a heuristic, not a proof. |
| Read `progressOf` once a ply. `withoutRepeats` and `recordRepetition` can read it twice on the same state. | 1259 of 5266 reads, about 2.4% | Too small to justify a new parameter in the repetition API. |
| The settle's defensive clone (`settleStackForBreakdown` clones before every settle and uses the copy only on a bail). | a share of `cloneValue`'s 9% | `settleFrom` mutates its input. A copy-on-bail needs an undo the engine does not have. |

The three engine items in `wide-board-iteration-cost.md` § 4 (the leaf
evaluation, the layers 2–5 derivation inside state-based actions,
enumeration) stay the large exact levers, under PRD issue #10017.

## 4. A bound that does change decisions

The rollout ply cap (`MAX_ROLLOUT_PLIES`, 300) was lowered on P12 alone,
with everything else unchanged, in consecutive runs:

| cap | plies / rollout | search | Bot's move |
| --- | --- | --- | --- |
| 300 (today) | 126.2 | 43.3 s | activate the Wave on itself |
| 150 | 112.7 | 39.3 s | **pass** |
| 100 | 94.0 | 33.9 s | activate the Wave on itself |
| 60 | 58.7 | 19.2 s | activate the Wave on itself |

A cap that binds cuts some rollouts short. Those rollouts score a different
leaf and draw a different random stream, so the tree takes a different
shape. Here a cap above the mean already changes the move, and only a cap
at half the mean halves the cost. Whether such a cap would cost strength
is a Held-out Agreement question (ADR 0138, PRD issue #3980). This slice
does not measure it. It is a Bot behaviour change, so it would also owe its
`must` entries.

## 5. Not measured

- The issue's own positions at `81ca0e3e9`: the sample files are on another
  machine, and today's engine plays these seeds differently.
- Whether a cap or a rollout preference against repeated activations would
  cost strength (§ 4).
- Boards from other decks. The cost per greedy ply (3.9–7.0 ms) is the
  number to compare against.

## 6. Reproduce

Two scratch drivers. They are not part of the repository because they need
an instrumented `convex/gre/search.ts` to print the phase split. Put them in
a directory inside the checkout, so the `@convex/…` paths resolve. Exclude
that directory from git.

```ts
// play.ts <deckA> <deckB> <seed> <dumpAboveMs>: replay one synthetic game,
// printing each decision's CPU time; save a slow decision's inputs.
import { writeFileSync } from "node:fs";
import { serialize } from "bun:jsc";
import { syntheticPopulation } from "../scripts/lib/playbook-synthetic-population";
import { createInitialGameState, search } from "@convex/gre";
import { deckToPlayerInput } from "../src/lib/ai/selfplay/decks";
import { runHeadlessGame } from "../src/lib/ai/selfplay/playGame";
const [a, b, seed, above] = process.argv.slice(2);
const { decks } = syntheticPopulation(process.cwd());
const deck = (id: string) => decks.find((d) => d.id === id)!;
let seq = 0;
const timed: typeof search = (pos, pid, budget, s, k, rep) => {
    const saved = serialize({ pos, pid, budget, s, rep });
    const c0 = process.cpuUsage();
    const m = search(pos, pid, budget, s, k, rep);
    const cu = process.cpuUsage(c0);
    const ms = (cu.user + cu.system) / 1000;
    console.log(`#${seq} t${pos.turn} ${pid} ${pos.phase} ${ms.toFixed(0)}ms`);
    if (ms > Number(above)) writeFileSync(`slow-${a}-${seq}.bin`, saved);
    seq++;
    return m;
};
runHeadlessGame(
    createInitialGameState(
        [deckToPlayerInput(deck(a), 0, "A"), deckToPlayerInput(deck(b), 1, "B")],
        Number(seed)
    ),
    { id: "A", budget: { iterations: 100 } },
    { id: "B", budget: { iterations: 100 } },
    Number(seed),
    timed
);
```

```ts
// one.ts <file.bin>: search one saved decision again.
import { readFileSync } from "node:fs";
import { deserialize } from "bun:jsc";
import { search, moveKey } from "@convex/gre/search";
const d = deserialize(readFileSync(process.argv[2])) as any;
const w0 = performance.now();
const m = search(d.pos, d.pid, d.budget, d.s, undefined, d.rep);
console.log(`${(performance.now() - w0).toFixed(0)}ms ${m ? moveKey(m) : "-"}`);
```

```bash
bun play.ts psychatog parallax-replenish 11357 20000
bun play.ts landstill enchantress 11384 8000
bun --cpu-prof-md --cpu-prof-dir=<dir> one.ts slow-psychatog-227.bin
```

The phase split in § 2 comes from timers in `rollout` around
`advanceToDecision`, `enumerateMoves`, the move choice, `applyMoveInSearch`
and `scoreLeaf`, plus timers around `determinize` in `iterate` and around
each call of `iterate` in `runSearchWithTrace`. The cap rows in § 4 come
from `MAX_ROLLOUT_PLIES` read from an environment variable.
