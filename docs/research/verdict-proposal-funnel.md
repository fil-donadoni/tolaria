# How many proposals does a real game produce? (issue #3595, ADR 0129 §8)

> **Dated:** 2026-12-27, instrument shipped at `d2045adb7`; no numbers yet.
>
> **Status: instrument shipped, games owed.** Nothing has been measured yet.
> No agent can play a real game, so the result tables below stay empty until
> someone plays at least three games with the measurement on. Then this file
> gets its numbers, with the sha of the build that produced them.

**Question.** ADR 0129 sizes the end-of-game proposal queue at about ten a
game. Its §8 says not to build the confirmation step until that number has
been measured: at three proposals a game confirming them costs nothing, at
sixty nobody will do it twice.

## The instrument

Each decision the human seat owed, in a vs-Bot or a solo game, is counted
through four stages. Each stage is a subset of the one before:

| Stage            | A decision counts when …                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| **decisions**    | the seat owed an input and answered it with a move the capture could identify                                   |
| **distinct**     | at least two candidates settle to different boards. Two copies of a land, or two bears for the same cost, are one candidate |
| **disagree**     | the evaluation's 1-ply favourite is worth more than the move the player made                                     |
| **above margin** | by more than `FUNNEL_MARGIN` = the fit's `FIT_MARGIN` (100). Below that the difference is a tie, not a violation |

The probe is the fit's own: `candidateSettledState` (the board the Eval Pairs
read their features from), ordered by `policyValueOfSettled`. It runs no search
(`convex/gre/ai/verdicts/funnel.ts`). The breakdown is by Decision Class, using
the census vocabulary in `verdicts/coverage.ts`. These are the classes ADR 0129
§5's per-class quotas will be sized from.

**Above margin** is the stage that maps to what ADR 0129 §2 would propose,
before the cap and the quotas. A decision no legal move realises (a cancelled
cast, an `endTurn` shortcut) is reported as **unidentified**, beside the
table.

## Bounds of the measurement

- **It reads only what the capture keeps.** The capture runs for testers and
  admins only (`useVerdictProposalCapture`). It keeps up to `captureLimit`
  decisions a game (`tolaria.config.json` § verdictProposals, 200) by
  reservoir sampling. If a game's decision count reaches that limit, its row
  is a sample of the game, not the whole game.
- **The view is the seat's own view.** The opponent's hand is hidden, exactly
  as the proposal judge sees it.
- **The probe looks one ply ahead.** A move that pays off two turns later can
  read as a disagreement. That is the bias the proposals would inherit, so the
  count includes it.

## How to measure

1. In the browser console of a tester or admin account, run
   `localStorage.setItem("tolaria.verdictFunnel", "1")`.
2. Play a game against the Bot, or a solo game, to the end. Once it is over,
   the console prints one `[verdict-funnel] {…}` line. The line holds class
   counts only: no card, no position, and nothing is sent or stored.
3. Repeat for at least three games in mixed formats. Change each line's
   `label` to the game's format if you like.
4. Paste the lines into a file and run `bun run verdicts:funnel <file>`. It
   prints the per-class table and the per-game median for the sections below.
5. Turn it off again with `localStorage.removeItem("tolaria.verdictFunnel")`.

## Results

_Owed: no game measured._

## What it implies for ADR 0129

_Owed, read against this rule. The rule was registered before any game was
measured._

- **Median "above margin" ≤ 5 a game.** The cap of ~10 never binds.
  Confirmation is cheap. The per-class quotas only need to keep the agreeing
  sample (§2) from crowding out the disagreements.
- **Median 6–15.** The design holds as written: cap at ~10, ranked by violation
  margin. Each class's quota follows its share of the "above margin" column.
- **Median > 15.** The queue becomes a chore. Before anything is built, either
  raise the margin, lower the cap with a stricter rank, or sample across games
  instead of per game.
- **If one class holds most of "above margin"** (land drops or priority
  passes, the classes ADR 0129 calls saturated), its quota has to be the
  smallest, whatever the median says.
