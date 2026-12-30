# ADR 0015 — ISMCTS rollout terminates at a turn boundary, not a fixed ply count

_Maintenance 2026-11-08 (issue #8723): citations of the client-side ISMCTS decision now cite the record by its file number, ADR 0000._

**Status:** Accepted (2026-06-16); amended 2026-11-28 (Amendment I, issue
#9934: the horizon is measured on the search root's clock, at the Bot's next
precombat main phase, and bounds the tree too) and 2026-12-29 (Amendment II,
issue #14452: a win off the Bot's own library is read one turn past it)

**Refines:** [ADR 0000](0000-ai-opponent-client-side-ismcts.md) (the rollout
truncation parameter of the client-side ISMCTS opponent).

## Context

The vs-AI opponent (ADR 0000) is an ISMCTS search over the real GRE. Each
search iteration descends the tree, then plays a **truncated rollout** forward
to a leaf and scores it with `evaluate`. The rollout is bounded by
`ROLLOUT_DEPTH = 8` **plies**, where a ply is one decision by whoever holds
priority (pass, cast, declare attackers, declare blockers, …).

A fixed-**ply** horizon is asymmetric with respect to passing:

- When the bot **acts**, it keeps acting on its own turn — the rollout spends
  its limited plies on bot-favorable development, and the leaf is scored before
  the opponent replies.
- When the bot **passes**, it immediately cedes plies to the opponent's turn —
  the opponent develops, and the leaf is scored _after_ that development.

So "do something on my own turn" buys more of the scarce rollout budget than
"pass" does. The search therefore exhibits a **systematic action bias**: it
prefers _any_ action over passing, including strictly wasteful ones.

This was reproduced empirically with the diagnosis harness
(`convex/gre/__tests__/ai-diagnosis.test.ts`). At the medium budget the bot
actually plays at (400 iterations), it casts **Braingeyser with X = 0** —
drawing zero cards for a card plus two mana — rather than passing. Every neutral
action outranks `pass` at 400 iterations; the bias only washes out around
~20,000 iterations, far beyond the live budget.

Crucially, the **leaf evaluation is not at fault**: the immediate post-pass
position (more untapped mana, the spell still in hand) already scores higher
than the wasteful cast. The defect is the **asymmetric horizon** of the rollout,
not the weights. (Two earlier "dumb play" reports — a suicidal 2/2-into-3/3
attack, and Braingeyser gifting the opponent draws — were shown by the same
harness to be already handled: the issue-#138 margin tie-break and the
opponent-hand term in `evaluate` respectively.)

## Decision

Terminate each rollout at a **game-clock boundary** — the start of the bot's
next turn (optionally + K full turns) — instead of after a fixed number of
plies. Every candidate is then scored after a **complete round** in which both
players have had symmetric opportunity to act, removing the
who-got-more-plies asymmetry.

Accept the longer rollouts this implies by raising the per-decision time budget
(`DIFFICULTY_BUDGETS.timeMs`) to roughly **1000–2000 ms**. This stays well under
human decision pace and still reads as a fluid, credible opponent.

A hard cap of K turns bounds the rollout against stall loops (board states that
never advance the turn).

## Consequences

- **+** Removes the action bias at the live budget; `pass` competes fairly with
  acting, so the bot stops spending cards/mana for zero effect.
- **+** Leaves are comparable across candidates — all judged at the same
  game-clock horizon rather than at whoever-happened-to-be-acting.
- **−** Longer rollouts mean **fewer iterations per fixed time** → less tree
  width. Mitigated by the higher `timeMs`; the exact depth/width balance is
  tuned empirically with the harness on representative boards.
- **−** Requires a turn-boundary stop condition in the rollout loop and a
  K-turn safety cap; slightly more rollout bookkeeping than a ply counter.
- **Validation (done):** the `it.fails` action-bias episode (`episode A` in
  `convex/gre/__tests__/ai-diagnosis.test.ts`) flipped to passing and is now a
  plain `it(...)`. At the real play budget (400 iterations) the bot no longer
  prefers the strictly-wasteful `Braingeyser X=0` cast: `pass` now out-rewards
  every `X=0` line (it could not under the old ply horizon), and the bot picks
  the genuinely-better `X=1 → self` draw. The combat/lethal scenarios
  (suicidal-attack tie-break, lethal detection) stay green, and the
  Braingeyser-targets-opponent episode (`episode #3`) is now **reliably**
  correct rather than flaky — the gift to the opponent is judged at the same
  game-clock horizon as targeting self, so `bestSelf > bestOpp` deterministically.

## Implementation notes

- `ROLLOUT_DEPTH = 8` (a fixed ply count) is replaced in `search.ts` by a
  turn-clock horizon: `rollout` stops at the START of the bot's next turn
  (measured on the search root's clock, at its precombat main phase, since
  Amendment I), bounded by
  `MAX_ROLLOUT_TURNS = 6` and a `MAX_ROLLOUT_PLIES = 300` backstop against stall
  loops. `DEFAULT_BUDGET.timeMs` is raised 300 → **1500 ms** so the 400-iteration
  budget completes despite the longer (full-round) rollouts.
- **Residual, out of scope (ADR 0016 eval work):** at very high budgets
  (~20k iterations) the `X=0` cast begins out-_evaluating_ `pass` again — an
  eval blind spot (drawing zero cards is scored as non-negative), NOT a horizon
  artifact. The horizon fix removes the _action bias_ at the live budget; the
  leaf-eval blindness is the deferred Forge-comparison eval enrichment.

## Amendment I (issue #9934) — the horizon is measured on the search root's clock

The decision above says every candidate is judged "after the same game-clock
progress", but the implementation measured the boundary from the turn each
**rollout started** in. A tree line made of single forced-looking moves (pass,
opponent pass, pass, …) is deepened by PUCT past the bot's next turn; its
rollouts then started on that turn and played on a further round, while a
branching line stayed shallow and was scored a round earlier. The narrow line
was credited with a payoff the branching one was never asked to reach
(measured on the issue #9838 bounce-land entry: the `pass` edge's rollouts
started a turn later and outscored the float edge inside `outcomeEps`).

**The reference is the search root's clock.** One boundary holds for every
leaf of one search: the **precombat main phase of the first turn after the
root's on which the bot is the active player** (`pastRootHorizon`,
`search.ts`; a tracker per iteration records that turn the first time it
sees it). Both players have had a complete turn's chance to act, and the
bot's own untap, upkeep and draw have happened, at the same point for every
candidate. Two seams hold it:

- `rollout` reads it from the iteration's tracker, so a rollout that starts
  at or past the boundary scores at once;
- **the tree stops descending there**: a node at the boundary is a leaf,
  scored where every other line's rollout stops, and is never expanded.

**Why the precombat main and not the turn start.** The owner chose it on
2026-11-26 from a six-arm hosted census of the `must` tier (PRD issue #10815,
issue #9934's comments). A boundary at the bot's next turn START with the tree
stopped there redded 14 entries: their payoff sits in the bot's next beginning
phase (an upkeep cost owed, the draw after a scry or an explore, a tax on next
turn's casts). Bounding the rollouts alone (the tree descending freely) redded
6 but does not keep the invariant. A later boundary (the end of the bot's next
turn, or its second next turn) redded 33–36 and was 23–63% slower than the
base. The precombat main redded 7, and the entries red on the root clock
since were repaired before this amendment too: by a term in the evaluation
(issues #10818–#10822, #10925, #10986), by the search reading a line on the
root clock where it still did not (issues #10882, #11033), or by a blade
board that poses the decision it names (issue #11032) — never by a change to
the horizon. It costs fewer milliseconds per iteration than the old horizon,
since the deep pass-chain lines no longer play a further round.

`ROLLOUT_EXTRA_BOT_TURNS` (always `0`) is retired, and so is the `horizon-b`
search variant that carried the design while its reds were repaired: a count
of further bot turns cannot be read off a state measured from the root, and
nothing ever set it. `MAX_ROLLOUT_TURNS` stays a stall cap counted from the
rollout's own start. A rollout called on its own (a test, a probe) treats the
state it starts from as its root.

## Amendment II (issue #14452) — a win off the Bot's own library is read one turn past the boundary

The boundary is the bot's precombat main phase BEFORE it acts, so an effect that
leaves its controller a library of a few cards built to win on the turn after
(Doomsday) sat exactly behind it: every such line was scored as the cards and
the life it had paid. No evaluation term can stand in for the payoff, because
two libraries of the same size read alike and only one of them wins.

A leaf at the boundary is still scored there. When the bot's library is inside
the evaluator's own decking range (`deckingHorizon`) and it owns a card that
wins off a small library, `horizonLeaf` (`search.ts`) also plays that one turn
on a clone with the rollout policy, up to `LIBRARY_WIN_TRIES` times. A **win**
it reaches is the leaf, paying the game time it took (`scoreLeaf`); any other
result is thrown away and the boundary's score stands, so no line gains a turn
of development over its rivals and the invariant of Amendment I holds for every
line that does not win. Everywhere else the search draws and scores exactly as
before.

It is not read where the board already wins on a draw from an empty library
(Jace, Wielder of Mysteries): the decking terms price that approach, and the
second reading tied emptying the library now with emptying it a turn later.

Known optimism: the tries keep the best of several playouts, so an opponent who
answers in only some of them is read as not answering.

## Alternatives rejected

- **Only raise `ROLLOUT_DEPTH`.** Attenuates the bias but never removes the
  asymmetry, and trades iterations for depth — another magic constant.
- **Pass-aware rollout policy alone** (mover passes when no move improves its
  immediate reward). Reduces playout noise but leaves the structural own-turn
  plies advantage intact. Retained only as an optional complement to the
  turn-boundary horizon.
- **Tempo / whose-turn correction term in `evaluate`.** Leaky and hard to
  calibrate; treats the symptom in the leaf rather than the cause in the
  horizon.
