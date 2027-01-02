# Synthetic Verdicts at volume — `playbook:synthetic`

How to make a batch of [Synthetic Verdicts](#g-synthetic-verdict) for the
[Playbook](playbook-repo.md): positions taken from decided Bot-against-Bot
games, judged by a language model with the approved
[guidance texts](#g-guidance-text), only in the
[admitted classes](#g-admitted-class), with the volume aimed where the Brain
is weakest. The decision record is ADR 0187 Decision 5; the ticket is issue
#11346.

## Before a batch

**Read the classes that trail the Brain before planning a round** (issue
#13713, PRD issue #13792 Decision 3). The private experiment's
`python -m policy.trailing` prints, per Decision Class, the Playbook Policy's
cross-validated agreement against the Brain's on five seeds, admitted or
trailing, and the trailing classes worst first with what is known about why
and the next round or issue aimed at them (`none filed` is a gap). Every
`policy.export` writes the same report (`policy-trailing.json`); its table
and its trend across exports are on the Playbook Policy dashboard. A round
goes where the report says the Policy trails; a round aimed elsewhere says
why.

**The owner approves the volume and the usage first, on the ticket**, for a
class round; a hole round needs no approval (ADR 0187 Amendment IV) and is
read through its sample instead. The
`plan` step prints both; post them as a comment and wait for the approval
there. Sampling the games costs nothing; the `judge` step is the usage. It
goes through the `claude` CLI, so it draws on the subscription's limits and
is not billed: the dollar figure is its list-price equivalent, a measure of
how much of those limits it takes.

What the machine needs:

- the `claude` CLI logged in (the [model seam](verdicts-judge.md#g-model-seam)
  is the Judge instrument's);
- the [private repository](playbook-repo.md) checked out at a commit holding
  the approved texts (`guidelines/`, `primers/`): `judge --guidance` reads
  that directory;
- a run directory OUTSIDE the checkout: positions, answers and entries are the
  Playbook, which is never published with the code. The script refuses a run
  directory inside the checkout.

## Run it

```bash
RUN=~/playbook-runs/synthetic-1          # anywhere outside the checkout
bun run playbook:synthetic sample --run $RUN --games 300 --top-up 5   # free; hours
bun run playbook:synthetic plan   --run $RUN --total 1400  # the numbers the owner approves
bun run playbook:synthetic render --run $RUN
bun run playbook:synthetic judge  --run $RUN --guidance ../tolaria-playbook
bun run playbook:synthetic lower  --run $RUN
bun run playbook:synthetic report --run $RUN               # counts, usage, the owner's sample
```

**`judge` does not stop when its answers fail** (a usage limit, for one): it
runs to the end, records each failure as an error, and `lower` and `report`
then work on what is left. Count the errors before `lower`; run the identical
`judge` command again until none is left, it keeps the good answers:

```bash
grep -c '"error":' $RUN/judged.jsonl   # 0 before `lower`
```

The owner reads the sample on the board: upload `$RUN/owner-sample.md` to
the **Playbook review** tab of `/admin/verdicts`, the page's default. It draws
each position with the disagreement review's board and rules it with one press
on the right move, by click or by its number key: the model's own move means
the model was right, any other that another move is right. **Both stand** (key
B), the last row, keeps the model's move right beside the one pressed; a file
where no model answered does not offer it. The optional note is saved with the
press, and the next unruled position opens. The download
hands back `owner-sample.ruled.md`, the same text with a `playbook-ruling`
block beside each ruled position. Nothing is stored in Tolaria's backend:
the file is read in the browser and the board comes from a stateless admin
query. The review is also kept in the browser's `localStorage` after every
ruling, so a reload or a laptop gone to sleep resumes it ("Clear saved
review" forgets it; loading another file replaces it, a file that fails to
load leaves it; one copy per browser, so two tabs share it and the last
ruling wins). A file ruled in part
also resumes when uploaded again. The ruled file goes back to the Playbook,
never into this repository.

Then load the entries from the private repository:
`playbook-service load $RUN/entries.jsonl` (`docs/guides/playbook-repo.md`).

| Step     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sample` | Plays `--games` games, one process each, `--workers` at once, at `--iterations` (default 100, the budget the owner approved for the first batch) with fixed seeds; kills a game as undecided once its process has used `--game-timeout` seconds of CPU time (default 1800; [why CPU](#games-that-end-undecided)). `--top-up K` then plays more games, in rounds, until every deck has K decided games: a short deck meets the pool-mate most short itself, and a deck whose games never end gives up after `--top-up-rounds`. Re-running resumes: a game already written is not replayed, and a run directory holds one plan only (another seed, budget or population is refused) |
| `plan`   | Leaves out the positions where a seat is stalled ([below](#stalled-seats); `--keep-stalled` keeps them), printing the count per reason; then chooses `--total` positions: apportioned over the admitted classes by weight, a class short of positions passing the rest to the others; each class spread evenly over the plans, the decks of a plan taking turns, at most `--per-game-cap` of one class from one game; prints planned and available counts per class and plan, and the estimate                                                                                                                                                                                                                                                        |
| `render` | Rebuilds each chosen position and renders it as the model sees it; a position left with one candidate once interchangeable twins collapse is dropped (the [engine half](verdicts-judge.md#g-engine-half), in the blade vitest config)                                                                                                                                                                                                                                                                                                                                                                    |
| `judge`  | Asks the model once per position (`--model`, `--effort`, `--concurrency`), each reading its own texts; answers are appended as they come, and a re-run asks only the positions not yet answered                                                                                                                                                                                                                                                                                                                                                                                                          |
| `lower`  | Turns each answer into an entry, or records why not                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `report` | Entries per Decision Class, plan, pool and source kind; refusals; the Bot's own move against the model's; usage (list-price equivalent); writes `owner-sample.md` (`--sample` entries, private): disagreements with the Bot, half from the commonest shape and the rest dealt across the others, plus a few agreements as a spot check (4 in 30, at most 5) that never stand in for missing disagreements                                                                                                                                                                                                |

**Keep `--iterations` at 100.** More of them did not make the Bot agree with the
owner more often, up to 1320, and did not cure its useless activations
(`docs/research/search-iterations-worth.md`, issue #14776). A deeper search
only makes the games slower.

## Stalled seats

A Bot-against-Bot game can hold a seat that is not playing Magic: it kept a
hand that never found a second land, or it cast nothing. A fit that learns
from such positions learns decisions real games do not ask (attacking an
empty board), so `plan` leaves out a position when, once both seats had
three turns, a seat

- has at most one land on the battlefield (`one-land`), or
- has cast no spell this game and controls no nonland permanent
  (`nothing-played`),

unless the other seat took a land this game: a card of the other seat that
can destroy, exile or bounce a land lies in its graveyard or exile. That is
read from the position itself, never from a deck name: against land
destruction one land is real play. `plan` prints the count left out per
reason; `--keep-stalled` keeps them. The filter does not touch the Bot: why a
hand with no land is kept is the mulligan work of PRD issue #12020
(`scripts/lib/playbook-synthetic-stalled.ts`, issue #13553).

## The deck coverage census

How much of the store each deck holds, before choosing where the next round
goes (issue #13541): a deck the Playbook Policy fit never saw reads worse,
and depth on one deck does not carry to the others (issue #12507).

```bash
bun run playbook:coverage -- --store <store>/entries.jsonl [--min-games K] \
    [--primers ../tolaria-playbook/primers/decks]
```

- **One row per deck of the playable population** (the decks `sample`
  plays): its plan, its **decided games** (the distinct games of its read
  decisions), its **read decisions** (entries from a game, never of the
  `must` tier: what the Policy reading reads) and those per Decision Class,
  and its [Deck Primer](#g-deck-primer)'s status (`-`: none). A deck the
  store never names is listed with zeros: that row is the gap. Fewest games
  first; `*` marks a deck under `--min-games`.
- **Above the table**, the decks under 5, 10 and 15 decided games (and under
  K). **Below it**, apart: the retired lists (`RETIRED_DECKS`, never played
  again, never a gap), any deck the store names that neither holds, and the
  Deck Primers that cover no deck of the store's.
- A deck is read off each entry's `synthetic.deck`, the deciding seat's; a
  Primer covers the deck its header's `deck` names, or the one
  `DECK_PRIMER_OF_DECK` maps to it (`scripts/lib/playbook-coverage.ts`). Only
  the Primer's header is read, never its words, and no entry is printed: the
  output may be quoted. Same file, same table.

`sample --top-up K` is the way to fill the gaps it shows.

## Games that end undecided

A game nobody won yields no position. `sample` ends on one line per cause,
after `undecided: N of M played games` (exam-side games are not played):
`timeout`, a harness guard (`max-plies`, `stall`), and `search-error` /
`resolution-error` counted by the message the game ended on (issue #13552).

- **`timeout` is CPU time, never wall-clock.** The limit reads the game's
  own process (`ps`, every 5 s): a host asleep (lid closed, `caffeinate -i`
  alone does not stop it) or busy with other work no longer kills a game that
  is still progressing. Sleep still pauses the run, so for a long batch keep
  the lid open on AC under `caffeinate -dims`.
- **A game that still times out is a long one.** At a fixed iteration budget
  a decision costs more as the board grows (every iteration rolls the game
  out), so a long control game climbs from a fraction of a second a decision
  to tens of seconds; no decision hangs (issue #13582). `--game-timeout` is
  the knob; a higher one buys those games at their cost.
- **An error names itself.** Replay its game alone to see it again:
  `bun scripts/playbook-synthetic-worker.ts $RUN/sample/game-NNNNN.json
  out.jsonl` prints the reason and the message.
- **Never edit the checkout a sample runs from.** Every game is a fresh
  process that loads the source when it starts, so an edit made mid-run
  plays the rest of the round on it; half-saved, it fails every game started
  meanwhile as a `search-error`. Run from a worktree nobody touches.
- **To play them again**, delete their `game-NNNNN.jsonl` (keep the
  `.json`) and re-run the identical `sample` command: it plays only the
  missing ones.

## A hole round

A hole is a move kind the store holds no entry of, and `bun run
playbook:holes` names them (`docs/guides/playbook-repo.md` § The census of
holes). A hole round aims at those kinds instead of the admitted classes (ADR
0187 Amendment IV, issue #12086):

```bash
RUN=~/playbook-runs/holes-1
mkdir -p $RUN && ln -s ~/playbook-runs/synthetic-1/sample $RUN/sample   # reuse a sample
bun run playbook:synthetic plan --run $RUN --kind resolution-choice,declare-blockers,may-pay,number-choice --total 400
# render, judge, lower, report as above
bun run playbook:holes --store <the store's files>,$RUN/entries.jsonl
```

- **`plan --kind`** takes the positions where one of the candidates is of an
  aimed kind. Each kind weighs the same, and a kind short of positions passes
  its share to the others. The plan's table counts positions per kind. The
  plan also writes `hole-kinds.json` in the run directory, and `lower` reads
  it. A plan without `--kind` removes that file.
- **`lower` admits by kind.** An answer whose right moves are all of one
  aimed kind becomes an entry even when its class is not admitted, and the
  entry records the kind in `synthetic.holeKind`. The report counts entries
  per hole kind.
- **The owner's sample covers every kind.** `owner-sample.md` splits
  `--sample` evenly over the aimed kinds. The owner's hand review stands in
  for the Judge gate here, so the round's entries are used for a reading
  only after the owner has ruled on the sample.
- **Supply.** A kind enters a round only where the sampled games ask it.
  Bot-against-Bot games rarely ask `name-card`, and no sampled game has asked
  `replacement-order` (below). A trigger's `submit-target` lowers: the spec
  declares the pending announcement (`triggerTargetAnnouncement`) and the
  trigger's kicker, mana and mode facts.
  A `name-card` asked under a flashback spell lowers too: the spec declares
  the spell's stack-departure records (its exile on leaving the stack). It is
  still refused when another fact on the stack has no spec field (an evoked
  spell, issue #12014). A name lock never lowers: its node has one candidate,
  by design.
  `sample` counts every decision under the kind of the move the Bot played
  (issue #12173): how many the games asked, how many became positions, why
  the rest were refused and, for `stack-not-lowerable`, which stack field
  blocked the lowering. It prints that census at the end and writes it to
  `sample-kinds.txt`. `sample --kind <kinds>` then plays more games of the
  decks whose games asked a kind with fewer than `--kind-supply` (default 20)
  kept positions: `--kind-games` (default 4) games per deck and round, the
  asking decks paired with each other first, at most `--top-up-rounds`
  rounds. A kind that no game asked has no deck to play more of, and the
  census says so. A kind with no supply stays a hole for this route, and the
  `must` tier is what covers it. The census names the cause: decks that never
  ask the kind, or a lowering that refuses it.
- **`replacement-order` has no Bot-against-Bot route; the `must` tier is its
  floor** (issue #12198). It was looked for where a real list could ask it: a
  vertical round of `hardened-scales` (`sample --focus hardened-scales`) asked
  it in none of its decided games
  (`docs/research/playbook-replacement-order-supply.md`). The deck's Hardened
  Scales and Zabaz, the Glimmerwasp each add one counter, so either order ends
  the same and nobody is asked (`isOutcomeChoiceOwed`). Only its one Loading
  Zone, which doubles, makes the order matter beside them. A later hole round
  need not run this search again. A deck built only to ask the question stays
  out, because it would teach positions no real game reaches.

## A vertical round

A vertical round takes positions from full games of ONE named deck (issue
#12192): the deck plays against every deck of its own pool, itself included
(the mirror), and only the positions it decides are judged, each read with
that deck's [Deck Primer](#g-deck-primer). It is played and judged like a
class round; the opening-hand round on the same deck is a separate round that
adds to it, never a substitute.

```bash
RUN=~/playbook-runs/amulet-vertical-1
bun run playbook:synthetic sample --run $RUN --focus <deck id> \
    --games 40 --target-positions 400
bun run playbook:synthetic plan --run $RUN --focus <deck id> \
    --primer ../tolaria-playbook/primers/decks/<deck>.md --total 400
# render, judge (--guidance for the class Guidelines), lower, report as above
```

- **The games.** `sample --focus` seats the deck in every game. Each pass over
  its pool is shuffled (seeded) and a coin orders the seats. Past the last
  opponent the pool starts over with fresh seeds, so the same pairings repeat
  until the games asked for are played.
- **The target.** `--target-positions N` extends the games by `--games` at a
  time until the deck has decided N positions, ten batches at most. The plan
  for more games extends the plan for fewer, so the games already written are
  skipped, and a run that died resumes. `--top-up` is refused: it would bring
  the other decks up instead; so is `--kind`, whose rounds play more games of
  whichever decks asked the kind (`plan --focus --kind` is accepted).
- **The selection.** `plan --focus` keeps only the positions the deck decides,
  then chooses `--total` of them by class as a class round does. It writes
  `guidance-map.json`, every chosen position mapped to the `--primer` file,
  which `judge` refuses unless it is `status: approved`.
- **A deck left out.** A deck that is not fully playable is left out of the
  population, and `--focus` on it is refused by name.

## An opening-hand round

An opening-hand round asks the model about mulligans for one named deck
(issue #12023, PRD issue #12020). No game is played. The hands are dealt from
the deck's list, and the model rules each one with that deck's own
[Deck Primer](#g-deck-primer). The Primer's keep rules are part of its text.

```bash
RUN=~/playbook-runs/amulet-hands-1
bun run playbook:synthetic plan --run $RUN --deck <deck id> \
    --primer ../tolaria-playbook/primers/decks/<deck>.md --hands 20 --hand-sizes 7,6,5
# render, judge, lower, report as above (judge needs no --guidance)
```

- **The deal.** Every hand is seven cards, as the London mulligan deals them
  (CR 103.5). Hand size 7 asks keep or mulligan. A smaller size asks which
  cards go to the bottom after `7 − size` mulligans: the candidates are every
  distinct set of cards to bottom. Each size is dealt `--hands` times on the
  play and `--hands` times on the draw, and no hand repeats in a window. The
  deal is seeded (`--seed`): one seed gives one round.
- **The candidates are words.** The model reads `Keep`, `Mulligan` or
  `Bottom Forest, Forest`, never a move key. The board starts with a line
  saying play or draw, how many mulligans were taken, and what has to be
  decided.
- **The Primer goes through the guidance map.** `plan` writes
  `guidance-map.json` into the run directory, in the format of
  `verdicts:judge --guidance-map`: each position maps to the Primer file.
  `judge` reads it, and refuses a text that is not `status: approved`. The
  deck Primer takes the place of the plan's Primer. Any approved Guideline of
  the `mulligan` class is still read when `--guidance` is given. A class-round
  `plan` deletes the map.
- **The split and the Bot.** A dealt hand gets an id made of the deck, the
  seed and the deal number. That id is put on one side of the split like a
  game id, and a hand on the exam side is skipped: the next deal replaces it.
  Nobody played the hand, so the Bot's move recorded for it is the move the
  present rule makes (`botPickIndex`). The present rule reads each card from
  its definition (land, colours, mana cost, produced colours), the way the
  Bot's view reads its hand. The report compares the model's answer against
  that move.
- **The bottoming against the Verdicts.** After `judge`,
  `bun run playbook:synthetic bottoming --run $RUN` reads `judged.jsonl` and
  prints how often a bottoming rule names a candidate the Verdict names, at
  three points. The first point is the rule the round was planned with (the
  recorded `botPickIndex`). The second is today's rule reading only which
  cards are lands. The third is today's rule reading colours and costs too.
  Each point splits the rest by how the rule differs from the Verdict: more
  or fewer lands bottomed, or the same land count with the wrong lands, the
  wrong spells, or both. It prints aggregates only.
- **A hole round.** The store has no entry of the mulligan kinds yet, so
  `plan` writes `hole-kinds.json` with `mulligan` and `mulligan-bottom`, and
  `lower` admits answers by kind (ADR 0187 Amendment IV). Entries record
  `synthetic.gameSource: "dealt"`. The owner's sample is split over both
  kinds.
- **The dry plan.** `plan` prints the positions per hand size and side, and
  the estimated spend. It never calls the model.
- **With no Deck Primer, over several decks** (issue #13542). Leave
  `--primer` out and the round writes no guidance map: the hands read the
  approved `mulligan` Guideline alone, through `judge --guidance`, and with
  none approved they read no text. `--deck` then takes a comma list, or `all`
  for every deck of the population; each deck is dealt as it would be alone,
  on the same seed. `--primer` with several decks is refused: a Deck Primer
  is one deck's.

  ```bash
  bun run playbook:synthetic plan --run $RUN --deck all --hands 3
  ```

## The Playbook in real games

A paired round measures what the Playbook does to the Bot's moves in full
games (issue #12396). Each game is played twice on the same seed: the focus
deck without the Playbook, and with it under the variant that would ship
(`playbook-root-weight-1`, the pull off the store's fitted curve). It ships
nothing: the shipped weight stays 0.

```bash
RUN=~/playbook-runs/paired-1
bun run playbook:synthetic paired --run $RUN --focus <deck id> \
    --store <store>/entries.jsonl --primer ../tolaria-playbook/primers/decks/<deck>.md \
    --games 40
bun run playbook:synthetic render --run $RUN
bun run playbook:synthetic judge  --run $RUN --guidance <dir holding the approved guidelines/>
bun run playbook:synthetic paired-report --run $RUN   # report.md, owner-sample.md
# the owner rules owner-sample.md on /admin/verdicts → $RUN/owner-sample.ruled.md
bun run playbook:synthetic paired-report --run $RUN   # again, with the owner's calls
```

- **The games.** The vertical round's plan (`--focus`): the deck against its
  whole pool, mirror included, at seed 12396 by default. The sampled games'
  seed (11346) is refused, so the store never saw these games. One process
  per game and arm; a game killed at `--game-timeout` (CPU seconds) counts as unpaired.
- **The two arms.** Both seats hold both decklists, as the Brain's live
  search does and as the entries' vectors were read. The opponent never reads
  the Playbook. Both arms draw their per-decision seeds from one stream, so
  they play the same game until the Playbook first moves a pick.
- **A moved decision.** In the `with` arm, at every real decision of the focus
  deck where the Playbook proposed with a pull above zero, the same search
  runs again on the same root and seed without the pull: the Bot's own pick.
  Where the two picks differ, the decision is moved and is lowered as a
  position. Its `botPickIndex` is the Bot's own pick. The report counts the
  moved decisions that do not lower, by refusal.
- **Fields the scenario cannot carry yet.** A moved decision is lowered with
  `uncapturedAsNotes`: a field ADR 0189 refuses as `state-not-captured`
  (`castById`, `damagedBySources`, …) is dropped as a note instead, the
  standard the store's entries were lowered under before PR #12301. The
  report counts those positions, and the owner's file names the dropped
  facts above the board. The owner chose this for this round while PRD issue
  #11509 maps the fields; nothing that mints a Verdict uses it.
- **The store.** `--store` is one entries file; its calibration
  (`--calibration`, default `<store>.calibration.json`) must have been fitted
  on exactly those entries. Otherwise the worker refuses: a Playbook with no
  curve pulls nothing.
- **The owner's file.** `owner-sample.md` holds `--sample` moved decisions,
  the classes taking turns. The board's **model** mark is the Playbook's pick
  and the **Bot** mark is the Bot's own; the model's answer is not shown.
  "The model was right" means the Playbook's pick.
- **The report** (`report.md`, aggregates only, for `docs/research/`): the
  Playbook's answers per Decision Class (proposal, hole, no pull), how often
  it moves the pick (per class and per distance fifth), who the model and the
  owner call right on moved decisions, the focus deck's win rate in each arm
  with a Wilson interval, and the wall-clock per decision in each arm. The
  measurement's own second search is not counted in either arm.

### The Playbook Policy over the whole field

Written by issue #13712. With `--policy <dir>` the `with` arm proposes with
the exported [Playbook Policy](playbook-repo.md#the-policy) pair in `<dir>`
(the `unserved-` measurement pair when there is no served one) under
`playbook-policy-weight-1`, in place of the likeness reading; `--store` is the
store the pair was fitted on, or the worker refuses. With `--focus all` every
deck of the population takes the focus seat in turn, against a deck of its own
pool; no Deck Primer is named, so the judge reads the Guidelines and the
Archetype Primers.

```bash
RUN=~/playbook-runs/policy-games-1
caffeinate -dims bun run playbook:synthetic paired --run $RUN --focus all \
    --store <store>/entries.jsonl --policy <export dir> \
    --games 72 --game-timeout 5400 --seed 13712
bun run playbook:synthetic paired-report --run $RUN --also <run>,<run>
```

- **One reading per run.** The run keeps its focus, store and Policy in
  `paired-inputs.json`; a re-run resumes, and other inputs are refused.
- **Only some Decision Classes.** `--classes pass,land-drop` keeps the
  proposal only where the proposed move is in one of those classes: the
  class of the right move is not known at the root, and the search's own
  pick would cost a second search. A dropped proposal counts under
  "nothing" in the report. The verdict search reads the same list from
  `BLADE_VERDICT_SEARCH_PLAYBOOK_CLASSES`.
- **Several seeds.** One run per Policy fit, each with its own `--seed`;
  `--also` reads them together into `report-pooled.md`.
- **The paired win rate** is the mean of (win with − win without) over the
  pairs decided in both arms, with its 95% interval. The report also names
  what class each moved pick was and became, and every deck with 150
  decisions or more.
- **A moved pick is not always the proposal.** The report's class is that of
  the move played; the pull changes the whole search, so the pick can move to
  a class the Policy never proposed. Read `proposedClass` in the games' rows
  before booking a class's reading to the Policy
  (`docs/research/playbook-policy-in-the-bot.md`).
- **`--game-timeout 5400`**: the `with` arm searches most decisions twice, so
  a tight limit would kill its long games and not the other arm's.
- **Exam agreement of the Bot with the Policy** is `verdicts:pick-agreement`
  under the variant:

  ```bash
  BLADE_VERDICT_SEARCH_PLAYBOOK=<store>/entries.jsonl \
    BLADE_VERDICT_SEARCH_PLAYBOOK_POLICY=<export dir> \
    BLADE_VARIANT=playbook-policy-weight-1 \
    BLADE_VERDICT_SEARCH_SHARD=0/4 BLADE_VERDICT_SEARCH_OUT=<rows>.json \
    bun run verdicts:pick-agreement
  ```

  `BLADE_VERDICT_SEARCH_SHARD=<i>/<n>` reads the i-th of n parts, so several
  processes share the hours; add the rows up before reading a number.
- **What the pull costs the other moves.** By default a visit the pull buys
  spends the iteration budget, so the other root moves get fewer.
  `BLADE_VARIANT=playbook-policy-weight-1-added-visits` adds the bought visits
  on top instead, up to twice the budget: a measuring arm, it searches longer.
  Each row carries `iterations` and `boughtVisits` per seed.
  `BLADE_VERDICT_SEARCH_SEEDS=101,102,…` replaces the five seeds: the same arm
  on a second set reads how often a pick moves by chance
  (`docs/research/playbook-policy-pull-added-visits.md`).
- **The confidence in the final score.** By default the proposal only buys
  visits: the pick reads the rollouts' own scores.
  `BLADE_VARIANT=playbook-policy-weight-1-scored` also adds `κ · pull` to the
  proposal's root score, and lets it compete whatever its visits: a measuring
  arm (`docs/research/playbook-policy-root-score.md`; read again on the
  doubled store in `docs/research/playbook-policy-testers-reading.md`).
- **Set a constant on the Playbook side, never on the exam.**
  `BLADE_VERDICT_SEARCH_SIDE=playbook` reads the player Verdicts
  `playbook:export` writes, no exam one. Each row's `playbook.scoreGaps` says,
  per seed, how far the proposal's root score sat below the best move's.

## The exam for the Playbook Policy

The Playbook Policy experiment (PRD issue #12502) fits a model on the store's
entries in the private repository and reads it on the owner's exam Verdicts.
`playbook:exam-export` writes that exam file: every Verdict of the exam split
as one row in the entries' shape.

```bash
bun run playbook:exam-export -- --out ~/playbook-runs/exam.jsonl \
    --store <store>/entries.jsonl --calibration <store>/entries.calibration.json
```

- **A row** is a Playbook entry (`id`, `verdictId`, `position`, `candidates`,
  `rightIndexes`, `decisionClass`, `vectors`: the position's Generated Vector
  and each candidate's) plus `side: "exam"`, `brain` and, with `--store`,
  `likeness`.
- **`brain`** is the Brain alone, searched as `verdicts:pick-agreement`
  searches a locked Verdict: `--iterations` (default 400) on the blade's five
  seeds, under the shipped weights. `picks` holds one Verdict candidate index
  per seed (`null`: a move that is none of them), `agreed` the seeds that
  agree with the Verdict. Hours of search for the whole exam.
- **`likeness`** is the store's first proposal read by likeness, with no
  search behind it (`proposed`, `agrees`, `nearestDistance`, `support`,
  `confidence`, `pull`). The store is read beside the search and never steers
  it. Name the store's curve with `--calibration`, as the first reading did:
  it sets the neighbour count the store answers at and each proposal's pull.
  Without it the store answers at the default count and pulls nothing.
- **The Exam Side only.** A store-side Verdict is refused, and so is an
  Indifferent one (it proposes no move). The report lists each refusal and
  prints both picks' agreement over the rows, to set beside the last reading
  in `docs/research/playbook-first-reading.md`.
- **The reading** of the exam by the Playbook Policy, and the outcome the
  owner declared, is `docs/research/playbook-policy-first-reading.md`.
- **Outside the checkout.** The output path is refused inside it. Without
  `--out` the file goes to the system temp directory. Never commit it.

The third deck-identity variant reads a fingerprint computed from each
decklist. `playbook:deck-fingerprint` writes one row per deck:

```bash
bun run playbook:deck-fingerprint -- --out ~/playbook-runs/deck-fingerprints.jsonl
bun run playbook:deck-fingerprint -- --deck <deck id>[,…] --out <rows.jsonl>
```

- **The decks** are the population `playbook:synthetic` plays (§ The rules it
  keeps) and the retired lists, so every deck an entry names has a row.
  `--deck` takes some of them. An id that is neither is refused by name, and
  so is a deck the population left out, with the reason.
- **The retired lists** (`RETIRED_DECKS` in
  `scripts/lib/playbook-synthetic-decks.ts`, issue #13360) are decks the store's
  entries still name after the population dropped them. Each is frozen as
  names, as it stood when its games were played, and read by the same column
  code. Today there is one: Eldrazi Ramp, the Modern list as it was before
  PR #11855 took it out after the 2026-12 bans. A retired list only feeds the
  fingerprint. `playbook:synthetic` never plays it, so the population does not
  grow.
- **A row** is `deckId`, `list` (`[card name, copies]`, sorted by name) and
  `columns`, the non-zero columns sorted by name. The columns are the Generated
  Vector read on one position: the seat holds its whole list in hand, and its
  Deck Knowledge is that list. A column is named `deck.` plus the vector's
  name without its zone and side, so `op.dealDamage.spell.hand.self` becomes
  `deck.op.dealDamage.spell`.
- **What the columns hold.** The card columns are Ops by carrier, keywords,
  types, mana symbols, mana value and activation-cost legs, each summed over
  the list, and `deck.cap.<capability>.<enabler|payoff>` for each derived
  Capability row admitted into the vector (ADR 0192; today the four Lands
  columns, `land-enters` and `in-graveyard.land`, each side, `discard`, each
  side, and the `in-graveyard` payoff for any card and for creature cards). `deck.cards` is the list's size. The `deck.need.*` columns are the
  Deck Needs measures as the engine reads them today: the requirements the
  list states, how far each one is with every piece in hand, and the searches
  the list holds. No card is left unseen in the library, so the measures of
  what a search could fetch are zero. No column is written by hand.
- **One list, one row.** The same list gives byte-identical rows, whatever
  order its cards come in. The lists are public, so a row holds nothing of
  the Playbook. Without `--out` the file goes to the system temp directory.

## Parallel Scenarios

A [Parallel Scenario](../../GLOSSARY.md) is a position written from the Rule
of Engagement of a `must` or Must-not blade entry — the same rule, other
cards, another board (PRD issue #13792, issue #13803). The Playbook Policy is
taught the rule through them and read on the original entry, which it never
sees. `playbook:parallel` turns a rule file into Playbook entries of the
`parallel` source kind; the rule and its Scenario Specs are written outside
Tolaria (a language model, the owner).

```bash
bun run playbook:parallel -- --rule ~/playbook-runs/parallel-1/rule-01.json \
    --out ~/playbook-runs/parallel-1/entries.jsonl   # outside the checkout
bun run playbook:export -- --out <store>/entries.jsonl \
    --store <synthetic>/entries.jsonl,~/playbook-runs/parallel-1/entries.jsonl
```

A rule file is one JSON object (`RuleOfEngagementFile`,
`convex/gre/ai/playbook/types.ts`): `origin`, the blade label of the `must`
entry; `rule`, the Rule of Engagement in words that name no card; and
`scenarios`, each a Scenario Spec (`spec`, optional `setup`, `bot` — `me`
when absent — and `deckKnowledge`), an `id` for the report, and `expect`:
`{ "moves": [...] }` or `{ "mustNot": [...] }` in the blade matcher's
vocabulary.

Each scenario is built and lowered as a blade entry is
(`verdictFromScenario`), then put to the judge once — `verdicts:judge`'s
prompt and model (`--model`, `--effort`, `--concurrency`; no guidance
text). It is admitted only when the judge picks a move the expectation
accepts. There is no "the Brain already plays it" filter: the positions the
Brain gets wrong are the ones that teach. Every admitted entry names its
origin (`parallel.origin`, `registry:<label>`), carries the rule and the
judge's reasoning, and enters the store through `playbook:export --store`,
where it passes the [separability gate](playbook-export.md) like any entry.

**A decklist is a whole decklist.** The judge is shown the library at what is
left of the list, so a partial `deckKnowledge` needs a stated `libraryCount`.

**The originals stay out.** Once the store holds a Parallel Scenario,
`playbook:export` writes no `must`-tier entry and no entry of any source
standing on a `must` position or a variant of one: every original is held
out of the file the Policy is fitted on. `--variants` is then moot: no variant is
searched. A Parallel Scenario is never one of
the curve's game questions: like a `must` entry, it only answers.

The report counts each origin's scenarios offered and admitted, then the
refusals by reason, one line each:

| Reason               | What it means                                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `unknown-origin`     | `origin` names no blade entry, or a `predicate` one (no move to write a rule from); every scenario of the file refused |
| `unbuildable`        | The spec does not validate against `scenarioSpecValidator` (the detail names the first offending path), the position does not build, the seat owes no decision there, the expectation matches no candidate, or it is not one of `moves` / `mustNot` |
| `forced`             | One candidate, or every candidate right: the position teaches no preference                                                           |
| `original`           | The position is a `must` entry's own, or one of its variants: it never enters the fit                                                  |
| `duplicate`          | An earlier scenario of the file holds the same judgement                                                                               |
| `judge-contradicted` | The judge picked a move the expectation does not accept: no wrong lesson enters the store                                              |
| `judge-unanswered`   | The judge gave no answer (a timeout, an unreadable reply); re-run the file                                                             |

`--rule` takes several files, comma-separated or repeated. The command
writes no owner sample: the owner's ruling on a sample of the admitted
scenarios (PRD issue #13792) reads the entries file. The private repository's
`rules/tools/owner-sample.ts` writes it, in the format the Playbook review of
`/admin/verdicts` reads. **A sample may hold positions with setup steps** (issue
#13988): the position block carries them as `setup`, and the review draws the
board after them, with the attackers and blockers declared and the opponent's
spell on the stack. The candidates are the moves of that board. Steps that no
longer build show the text board of the spec before them, with the builder's
reason.

## Revising a guidance text from the owner's rulings

How a ruled sample turns into a better [guidance text](#g-guidance-text),
done by hand on issue #11346 (the pass Guideline). The texts and every
per-position file stay in the private repository or outside the checkout;
only aggregates cross back.

1. **Find the shape.** Read the round's `judged.jsonl` for where the Bot and
   the model disagree, by Decision Class and by step of the turn. A shape
   the owner's rulings keep confirming is what the revision targets.
2. **Draft** the revision as a file of its own (an arm), next to the
   approved text.
3. **Re-judge only what the change can move.** Copy the matching lines of
   `rendered.jsonl` into a new run directory, put the draft in a copy of the
   guidance directory, and run `playbook:synthetic judge --run <dir>
--guidance <dir>/guidance`. The owner reads only the positions whose
   answer flipped, each with the answer before the change beside it.
4. **Rank drafts on what the owner ruled, three passes each.** Every
   position the owner has ruled so far is the set: one run directory per
   draft and pass. One pass cannot rank two drafts: on a borderline position
   the model's answer to the same text changes from run to run. Score each
   draft against the rulings, separately where the owner wants a pass and
   where the owner wants an action, so a draft that only leans one way shows it.
5. **Measure the winner on the exam**, every class, not only its own: a
   timing rule can cost another class. `bun run verdicts:judge --passes 3
--guidance <arm>`.
6. **Hand the owner the exam Verdicts the draft newly disagrees with**, as
   a file the Playbook review reads (the review file format, with the
   owner's original exam answer in the slot the format calls the Bot's). Where
   the owner concedes, correct the Verdict with `verdictReviewActions:concedeToModel`.
   It is the act behind "The model was right" on the disagreement review,
   which lists only the baseline arm's disagreements, so a draft's arm goes
   through `convex run --identity` as an admin. Then `bun run verdicts:exam`
   (the owner runs it with the production deploy key) and a PR with the new
   lock.
7. **Re-score with the rulings**, then write the text's header
   (`measuredDelta`, `measuredOn`, `motivatedBy`) and open the PR in the
   private repository.

A ruling can also show the position itself is wrong: a move the owner would
play that is missing from the candidates is an engine or enumeration bug,
filed as its own issue (issue #11968). The Verdict waits to be recorded again
after the fix.

## Suspect Verdicts

A store grows with Synthetic Verdicts of uneven quality. To clean it, re-judge
only the [Suspect Verdicts](#g-suspect-verdict), never the whole store.
`playbook:suspects` finds them without asking any model:

```bash
bun run playbook:suspects -- --store $RUN/entries.jsonl[,…] --out $RUN/suspects.jsonl [--k 5]
```

It uses two signals, both read from the store alone:

- **The neighbour test.** Each Synthetic Verdict gets its own question back:
  its position and its candidates. The rest of the store answers it, with the
  entry's whole game left out (`playbookEntryUnit`). The answer is the
  contract's reference answer at `--k` neighbours, the same leave-one-out
  that fits the store's curve. If the store proposes a move the entry does
  not hold right, the entry is a suspect, ranked by that proposal's
  confidence. The line also records which source kinds support the contrary
  move. A player's Verdict or a `must`-tier entry against a Synthetic Verdict
  is stronger evidence than another Synthetic Verdict.
- **Two judges disagree.** A position (`<gameId>#<seq>`) may already hold
  entries from two synthetic sources, for example two prompt versions. If
  they share no right move (compared by candidate key), both entries are
  suspects, with no confidence. The command never creates a second source to
  look for these.

**The blind spot.** Sometimes the rest of the store proposes nothing for an
entry: no other game is left, or no other entry offered a move of its kinds.
Such an entry is never a suspect of the neighbour test. The report counts it
in the blind-spot figure, per Decision Class, so the share of the store the
signal cannot see is printed every time. A wrong entry with no near
neighbour stays unseen until coverage grows around it.

**The output.**

- `--out` is the suspects file, the input of the re-judge slice: one JSON
  line per suspect, most confident first, judges-only suspects last. Each
  line holds `entryId`, `positionId`, `decisionClass`, `deck`, `plan`,
  `sourceId`, `signals` (`neighbours`, `judges`), `contrary` (the proposed
  candidate's index and key), `confidence`, `contrarySourceKinds` and
  `disagreeingSources`.
- The file names entries and positions, so it stays private. The command
  refuses an `--out` inside the checkout.
- The printed report is counts only and may be quoted:
  - suspects and blind spots per Decision Class and per deck, against the
    count of Synthetic Verdicts;
  - neighbour suspects per contrary source kind;
  - the confidence distribution, in buckets.

## Re-judging a slice

`playbook:suspects` finds the entries to look at; `rejudge` asks them again
and settles each by a fixed rule, so the store is cleaned without re-judging
all of it (about $0.04 a position). Code:
`scripts/lib/playbook-synthetic-rejudge.ts` (issue #13799).

```bash
R=~/playbook-runs/rejudge-1             # a new directory outside the checkout
bun run playbook:synthetic rejudge-plan --run $R --store <synthetic entries.jsonl>[,…] \
    --from <the runs that judged them>[,…] --guidance ../tolaria-playbook \
    [--suspects $RUN/suspects.jsonl [--min-confidence 0.5]] [--source <id>] \
    [--texts-read <name|sha256>] [--class <Decision Class>] [--deck <deck id>]
bun run playbook:synthetic rejudge --run $R [--concurrency 4] [--sample 75]
```

- **The slice.** The Synthetic Verdicts of the `--store` files every given
  filter holds for: in the suspects file (a neighbour suspect below
  `--min-confidence` left out; a suspect of the judges alone has no
  confidence and always passes), of a `source.id`, having read a text (by
  name or content hash), of a Decision Class, of a deck. One question per
  position, asked of the first entry of the slice on it.
- **`rejudge-plan` asks nothing.** It prints the slice's size per Decision
  Class and per deck, the positions it cannot ask and why, and the estimate
  (three answers per position, list-price equivalent): the numbers to
  approve. A position is not asked when no `--from` run rendered it
  (`rendered.jsonl`), when the rendered candidates are not the entry's, or
  when a text the entry read is no longer in the guidance directory (texts
  are found by the content hash the entry recorded).
- **Its own judge, three times.** Each position is asked three times with
  the entry's model, effort and texts, on the board its run rendered. The
  prompt is this build's: an entry judged under an earlier prompt version is
  re-judged under another source, which the plan counts. No other model
  votes. Answers are kept as they come (`rejudge.partial.jsonl`): a re-run
  asks only the passes missing.
- **The settling**, per position:

    | Answers                                   | Outcome                                                                     |
    | ----------------------------------------- | --------------------------------------------------------------------------- |
    | 3-0 on another move                       | **overwritten**: the entry is replaced by the new answer's (lowered again)   |
    | 3-0 on the store's move                   | **confirmed**: the entry unchanged                                          |
    | 2-1 either way, three different answers   | **Unsettled**: out of the store, listed in the Unsettled set                |
    | 3-0 on a move that does not lower         | **Unsettled**, with the refusal (a class not admitted, a board that no longer rebuilds) |
    | a pass with no answer                     | **unanswered**: the entry unchanged; re-run `rejudge`                       |

- **What it writes** in `$R`, all private: `entries.jsonl`, the `--store`
  files settled (it replaces them); `unsettled.jsonl`, the Unsettled set;
  `rejudged.jsonl`, the old answer beside the new for every position;
  `rejudge-report.txt`; `unsettled-sample.md`.
- **The report** (counts only, may be quoted): per Decision Class and per
  deck, re-judged, flipped (overwritten), confirmed, Unsettled, unanswered,
  and the flips read both ways side by side — the largest block of one
  direction (`attack → pass`: a Guideline's systematic error) beside how
  many directions they spread over (noise).
- **The owner's sample.** `unsettled-sample.md` holds `--sample` Unsettled
  Verdicts (default 75), dealt across Decision Class × deck, in the review
  file format: upload it to the Playbook review on `/admin/verdicts`. Each
  position shows the store's answer and the three answers above the board;
  the board's **model** mark is the store's answer.

### What happens to the earlier Verdict of the same position

An entry id is the digest of the judgement's Verdict id, its `source`
(`synthetic:<model>:<effort>:<promptVersion>`, kind `synthetic`) and its game
(`playbookEntryIdOf`); `textsRead` is not in it. A Synthetic Verdict's
Verdict id holds its position, its candidates **and its answer**. So:

- a confirmed entry is the same entry, same id;
- an overwritten entry is a **new id** — the same source with another answer
  is another judgement — and so is one re-judged under another prompt
  version. `playbook-service load` upserts by id: loading the new entry
  alone would leave the old one beside it.

Hence **never two synthetic entries side by side on one position**: the
re-judge writes the whole store file again. On a settled position it keeps
the one settled entry and drops every other synthetic entry there (another
source's included); an Unsettled position keeps none. The new file replaces
the old one in `playbook:export --store`, and the export's file is loaded
whole with `playbook-service load --replace` (`docs/guides/playbook-repo.md`).

### The Unsettled set

An [Unsettled Verdict](#g-unsettled-verdict) leaves the store until the
owner has looked. The set is a JSON Lines file kept beside the store in the
private repository (`unsettled.jsonl`: one line per position — `positionId`,
the entry and its source, its class and deck, the store's right moves, the
three answers, and `refused` when a unanimous answer did not lower). Append
each round's `$R/unsettled.jsonl` to it. `playbook:export --unsettled
<set>` leaves out every synthetic entry of its `--store` files standing on
a position of the set, so a store file that still holds one (an older run's
`entries.jsonl`) cannot bring it back. A position comes back by the owner's
ruling: its line leaves the set and its entry enters with the answer the
owner ruled.

## The rules it keeps

- **The decks.** The in-code presets, every Preset Deck list that is fully
  playable (the sweep's 75/75 count), and the owner's nine `[VC]` lists —
  never the ladder rungs. Decks are paired within their pool only. Each deck
  plays under one plan (`scripts/lib/playbook-synthetic-decks.ts`), which
  picks its Primer and is the Archetype a report counts by.
- **Every deck covered.** Games are drawn uniformly over the pairs of a pool,
  so a small pool (the nine `[VC]` lists) gets few; `--top-up` brings every
  deck to a floor of decided games, and `plan` lets the decks of a plan take
  turns, so every deck that supplied a position is in the batch.
- **Only decided games.** A game killed at the time limit or stopped by a
  harness guard yields no position.
- **The guidance directory.** `judge --guidance <dir>` reads every approved
  text under `<dir>/guidelines` and `<dir>/primers`. A round meant to read the
  Guidelines alone is given a directory that holds no `primers/`: an approved
  Archetype Primer there is read by every position of its plan.
- **Never the exam side.** A game's side is a function of its id alone; an
  exam-side game is never played for a round, and `plan` and `judge` refuse a
  positions file that holds one before any question is asked. The exam itself
  can play them (issue #13801): `PLAYBOOK_SYNTHETIC_SIDE=exam` on the sample
  worker plays exam-side games only, and `PLAYBOOK_SYNTH_SIDE=exam` on the
  render phase renders their positions for the owner to rule. No command wraps
  the two yet; the first trial is in `docs/research/playbook-exam-growth.md`.
- **What the model sees** is the deciding seat's view: the opponent's hand as
  a count, both decklists granted (as the Brain's search is).
- **Only admitted classes.** The class of a Synthetic Verdict is the class of
  the move the model picked; an answer outside the admitted classes is
  refused, not stored. The classes and their weights come from the last
  reading of the [admission rule](verdicts-judge.md#g-admission-rule)
  (`ADMISSION_READING` in `scripts/lib/playbook-synthetic.ts`).
- **Volume where the Brain is weak.** An admitted class weighs one minus the
  Brain's exam agreement; a class the Brain already wins is not admitted, so
  it gets nothing.
- **Provenance.** Every entry carries the model, effort, prompt version, the
  texts read (name and content hash), the reasoning and the Factors.

## Known limits

- **Library size.** The scenario spec does not carry a library's size, so the
  rebuilt board shows the builder's default library. Every captured Verdict
  shares this.
- **Real games.** Positions from real games on Tolaria arrive once issue
  #11342 captures them; until then every position from a game is
  Bot-against-Bot.
- **Guidance read together.** A position reads the approved Guideline of every
  class its candidates span, plus its plan's Primer. Each text was measured
  alone (issues #11343, #11344); read together they are not measured.

## Glossary

### <a id="g-synthetic-verdict"></a>Synthetic Verdict

A language model's answer to one position, as a Verdict holds it; a Playbook
entry of the `synthetic` source kind (`GLOSSARY.md`).

### <a id="g-deck-primer"></a>Deck Primer

An Archetype Primer for one named deck rather than a plan (`GLOSSARY.md`),
kept in the private repository under `primers/decks/`. An opening-hand round
reads it for every hand it deals.

### <a id="g-guidance-text"></a>Guidance text

A Play Guideline or an Archetype Primer with `status: approved` in the private
repository. The model reads its body, never its header.

### <a id="g-admitted-class"></a>Admitted class

A Decision Class the Judge gate's rule admits: at least ten exam Verdicts, and
the model ahead of the Brain by at least ten points.

### <a id="g-suspect-verdict"></a>Suspect Verdict

A Synthetic Verdict that a cheap signal marks as probably wrong before anyone
judges it again: the store, asked the entry's question with its game left
out, proposes another move, or a second judge answers otherwise
(`GLOSSARY.md`).

### <a id="g-unsettled-verdict"></a>Unsettled Verdict

A re-judged Synthetic Verdict whose three answers did not agree on one move
(or agreed on one that does not lower): it leaves the store and waits in the
Unsettled set for the owner's diagnosis (`GLOSSARY.md`).
