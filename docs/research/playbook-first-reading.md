# The Playbook's first reading on the exam (issue #11347, ADR 0187 Decision 9)

> **Later reading:** the same exam, on the store the breadth round left, read
> by likeness and by the Playbook Policy: `playbook-policy-first-reading.md`
> (issue #12508, 2026-12-21).

> **Measured at** `bbb303863` on 2026-12-07, 18:28–22:53 Rome. That commit is
> the base `6bea47d75` (`origin/staging`) plus the commit of this note's PR
> that adds the Playbook arm. It was rebased before landing, so the sha is on
> no branch; the arm's code is unchanged in the PR as landed. Both arms ran on that commit, that day and the
> same Verdict Lock: 255 Verdicts, 178 on the exam, one of them Indifferent,
> so n = 177. Both ran through `bun run verdicts:pick-agreement`, every exam
> Verdict at 400 iterations × 5 seeds. The `must` tier ran through
> `bun run test:blade`.
>
> The machine was the MacBook runner (Apple M1 Pro, 8 cores). Other sessions
> loaded it throughout, load average 27–177, and the four runs shared it. The
> picks do not depend on the load (fixed iterations and seeds); every time
> below does.
>
> The store was 1,477 entries, all computed under catalogue
> `2bf496947409a536`:
>
> - the 77 owner Verdicts on the store side (`bun run playbook:export`, at
>   that commit);
> - the 1,400 Synthetic Verdicts of the first batch (issue #11346), every one
>   judged again under the pass Play Guideline v6 (private PR #8) with the
>   other approved texts unchanged, and lowered at that commit.
>
> Re-run before quoting a number against a later store, Bot or lock.

**Question.** ADR 0187 Decision 9 holds the freeze until the Playbook is first
read on the exam. Does a Brain that consults the Playbook do worse than the
Brain alone, and where would the Playbook's own proposal already do the job?

**Verdict up front: the reading MISSES its pass rule on the second
condition.** 84 `must` entries that are green under the Brain turn red under
Brain + Playbook. In 83 of them the Playbook proposed a wrong move and the
search played it. Pick agreement is not below the Brain's: strict 90/177
against 78/177. But the strict gain comes from the proposal making the pick the
same on every seed, not from better picks. Over the seeds the two arms tie
(455 against 452 of 885), and where a Verdict flips whole the flips split 25
right against 24 wrong.

| condition (confirmed 2026-12-07, before the run)             | Brain         | Brain + Playbook | reading                          |
| ------------------------------------------------------------ | ------------- | ---------------- | -------------------------------- |
| pick agreement on the exam, strict, not below the Brain's    | 78/177, 44.1% | 90/177, 50.8%    | **pass**                         |
| no `must` entry green under the Brain red under the Playbook | 748/748 green | 664/748 green    | **miss**: 84 red, 83 by proposal |

Beside the rule, the "Playbook alone" column: the first proposal taken as the
pick, with no search, is right on 77 of 177 (43.5%) and answers 172 of 177. On one more Verdict it
proposes a move that is none of the Verdict's candidates: that is a miss, and
it is why the distance bands below count 173 proposals.
That is level with the Brain's search, not above it, in total and in the
nearest quarter of the store.

## 1. The pass rule

Confirmed by the owner in session on 2026-12-07, before either arm ran, and
posted on issue #11347. The Playbook arm passes when both hold:

1. Strict pick agreement on the whole exam (every one of 5 seeds picks an
   allowed move) is not below the Brain's. The seed-averaged rate is
   reported, not ruled on.
2. No `must` entry that is green under the Brain is red under
   Brain + Playbook.

A no-harm rule, on purpose. The store is small, so an improvement threshold
would read "too early" as "wrong direction". The improvement threshold, and
ADR 0187 Decision 2's thresholds, wait for a store 5–10× larger.

Fixed before the run:

- `playbookRootWeight` = 1 (the `playbook-root-weight-1` variant), never
  tuned on the exam;
- the store's content, the pass class judged again under v6 (owner's choice,
  then all 1,400, since v6 also moves cast and activate timing);
- the in-memory Playbook answering from the files the service loads, by
  contract 2's reference answer.

## 2. How each arm ran

- **Brain**: no variant. It was handed the store as well. The Playbook is
  asked on every Verdict and its proposal is read against the picks, but the
  search is never handed it at weight 0 (`searchVerdict`), so the searches are
  today's.
- **Brain + Playbook**: `BLADE_VARIANT=playbook-root-weight-1`. The search is
  handed the Playbook, which steers the root.
- **`must` tier**: `bun run test:blade` as is, and again with
  `BLADE_PLAYBOOK=<the two files> BLADE_VARIANT=playbook-root-weight-1`.

The two pick-agreement runs exited 1, and only on vitest's 3-hour ceiling,
which tripped after each body had searched every Verdict and written its rows.
Both outputs hold 178 rows with no unsearchable Verdict, so the receipt check
(`heldOutReceiptRefusals`) is empty on both. The PR removes that ceiling, as
the blade suite did (issue #6567). The two outputs stay outside the repository. The tables of § 3 and the
proposal columns of § 5 are
`docs/research/scripts/playbook-first-reading/compare.mjs` over them. The
flip counts of § 3, the strict columns of § 5 and the post-hoc figure there
were counted by hand from the same two files.

## 3. Pick agreement, per source and per Decision Class

Every exam decision today is the owner's. The synthetic exam-side games were
never played, and no designated player has a record, so "per source" is one
row.

|                   |   n | Brain, strict | Brain + Playbook, strict | Brain, seeds | Brain + Playbook, seeds | Playbook alone |    answered |
| ----------------- | --: | ------------: | -----------------------: | -----------: | ----------------------: | -------------: | ----------: |
| **all = owner**   | 177 |    78 (44.1%) |               90 (50.8%) |      452/885 |                 455/885 |     77 (43.5%) | 172 (97.2%) |
| activate          |  15 |             6 |                        5 |        32/75 |                   25/75 |              7 |          15 |
| cast              |  34 |            15 |                       15 |       85/170 |                  76/170 |             12 |          34 |
| declare-attackers |  22 |            14 |                        9 |       79/110 |                  45/110 |              6 |          19 |
| declare-blockers  |  10 |             4 |                        3 |        20/50 |                   19/50 |              4 |          10 |
| land-drop         |  38 |            12 |                       22 |       88/190 |                 110/190 |             16 |          37 |
| optional-payment  |   3 |             1 |                        3 |         6/15 |                   15/15 |              3 |           3 |
| pass              |  48 |            25 |                       29 |      136/240 |                 145/240 |             24 |          47 |
| resolution-choice |   7 |             1 |                        4 |         6/35 |                   20/35 |              5 |           7 |

Only the total clears n = 100, so every per-class row is indicative. Two
moves stand out of the noise:

- **land-drop**: up 10 strict and 22 seeds. The class got the most synthetic
  entries (370).
- **declare-attackers**: down 5 strict and 34 seeds, though it holds 230
  entries.

**What the strict gain is.** Under Brain + Playbook a Verdict's seeds almost
never split: 90 agree on 5 seeds and 85 on none, against the Brain's 78 and 75
with 24 in between. Taken apart:

- **Gained**: 37 Verdicts. 25 went from 0/5 to 5/5. The other 12 the Brain
  already got on 1–4 seeds; the steered search now gets them on all 5.
- **Lost**: 25 Verdicts. 24 went from 5/5 to 0/5, and one to 4/5.

Whole flips are a tie, 25 against 24. The net +12 is the 12 partly-right
Verdicts made consistent. On the paired sign test the 62 discordant Verdicts
would need a net gain of about 16 (2√62) to count; +12 does not.

## 4. The `must` floor

84 of 748 entries turn red under Brain + Playbook; none is red under the
Brain. Every red is a wrong pick: no timeout and no crash. Each was read
again with no search: the Playbook's first proposal on the entry's root, and
whether that move meets the entry's expectation.

| what happened                                                      |                 entries |
| ------------------------------------------------------------------ | ----------------------: |
| the proposal is a move the entry forbids, and the search played it |                      83 |
| the proposal meets the expectation, the search still erred         | 1 (a Thoughtseize hold) |

- **The proposals.** 29 casts, 21 resolution choices, 12 passes, 7
  activations, 6 attack declarations, 3 land drops, 3 optional payments, and
  one each of a block, a foretell and a replacement order.
- **Decisions the store never holds.** Every one of the store's 1,477
  entries is in one of five classes: activate, cast, declare-attackers,
  land-drop, pass. None is a resolution choice, an optional payment, a
  replacement order, a block or a foretell. The proposal maps a neighbour's right move onto
  whichever candidate points the same way (Amendment I's mapping by
  direction), so it proposes there anyway.
- **Far neighbours.** The nearest entry is 69–257 away (median 135). One
  red lies inside the exam's nearest quarter (up to 73); the rest are beyond
  it. The support is owner and synthetic
  together on 64 entries, synthetic alone on 20.

## 5. Distance

The question is the share of decisions where the first proposal was the move
made, by distance to the nearest entry. The bands are quartiles of the 173
proposals' distances. The evidence is for switching the search off; no switch
is made.

| distance   | Verdicts | Playbook alone | Brain, strict | Brain + Playbook, strict | Brain's pick = proposal (seeds) | Brain + Playbook's pick = proposal |
| ---------- | -------: | -------------: | ------------: | -----------------------: | ------------------------------: | ---------------------------------: |
| [2, 73]    |       44 |     25 (56.8%) |            24 |                       28 |                  85/220 (38.6%) |                    150/220 (68.2%) |
| (73, 134]  |       43 |     19 (44.2%) |            18 |                       17 |                  96/215 (44.7%) |                    170/215 (79.1%) |
| (134, 181] |       46 |     17 (37.0%) |            18 |                       20 |                  78/230 (33.9%) |                    170/230 (73.9%) |
| (181, 393] |       40 |     16 (40.0%) |            14 |                       21 |                  58/200 (29.0%) |                    141/200 (70.5%) |

- **The proposal is better when the neighbour is near.** Playbook alone falls
  from 56.8% in the nearest quarter to 37–40% in the far half.
- **Its pull does not fall with distance.** At weight 1 the steered search
  plays the proposal on 68–79% of seeds in every band. The term
  `playbookRootBonus` reads the weight and the visits, never the distance.
  The `must` reds sit exactly where the proposal is weakest.
- **Switching the search off is not supported anywhere yet.** In the nearest
  quarter the proposal alone gets 25 of 44, the Brain's search 24: parity on
  44 Verdicts, not a margin.

**A post-hoc reading, not a measured arm.** It is chosen after seeing the
exam and so proves nothing; it only shapes the next question. Suppose the
proposal steered only where the nearest entry is at most 73 away (the first
quartile). Composing the two outputs gives 82 of 177 strict, and 1 of the 84
`must` reds lies inside that distance.

## 6. Time and cost

- **Asking.** The question, computed in memory over 1,477 entries, took a
  median of 41–45 ms per decision on this loaded machine. That covers the
  Generated Vector of the position, a settled probe and vector per
  candidate, and contract 2's reference answer. In play the Brain Worker
  computes the vectors and the service answers. The service measured
  18.7 ms at 10^6 entries (`playbook-engine-and-likeness.md`).
- **Not measured here.** The network legs, browser → Convex → service →
  Convex → browser, are not measured: the reading ran in memory. The consult
  bounds them at 800 ms (`PLAYBOOK_ASK_TIMEOUT_MS`), taken out of the
  search's wall-clock cap, never added to it.
- **Search time.** One search took a median of 10.1–10.9 s per decision on
  this machine under this load, the same in both arms. Asking adds about
  0.4% of it. The Playbook arm's figure includes the search's own question.
- **Cost per decision.** One Convex action call and one service request.
    - At Convex's list price (read 2026-12-07, Starter), a call is
      $2.20 per million, and action compute is $0.33 per GB-hour past the
      included 20 GB-hours.
    - An action held for the service's whole 400 ms timeout at 0.5 GB is
      about $0.00002. The call alone is $0.0000022.
    - The service runs as one Cloud Run instance with a fixed cost, whose
      price could not be read on 2026-12-07.
- **Cost per game.** The Bot decides about 38 times a game: half the median
  of 76 decisions per decided Bot-against-Bot game of the synthetic batch
  (118 games). That is at most about $0.0008 a game at the timeout bound, and
  about $0.0001 for the calls alone.

## 7. What this reading does not show

- **The exam is not independent of the judge.** The pass Guideline v6 was
  revised on the exam's own disagreements, and the owner conceded some exam
  Verdicts to the model. The judge's agreement with the owner on this exam
  (354 of 393 over three passes) therefore overstates what a synthetic store
  can reach. The 46 exam Verdicts added on 2026-12-07, and every later one,
  are the clean measure; a second reading reports them apart.
- **The service does not hold this store.** The reading answered in memory
  from the two files. Loading them into the service takes the owner's
  credentials and was not done. In play nothing changes, since the shipped
  weight is 0.
- **The Brain arm was handed the store to read.** The search never receives
  it at weight 0, and a test pins that on one board. It was not checked
  against a run with no store over the whole exam. The `must` tier under the
  Brain ran with no store.
- **Why the floor breaks and the exam does not.** On a `must` entry the Brain
  is right by construction, so an override can only harm. On the exam the
  Brain is right on 44% of Verdicts, so an override that is right 40% of the
  time is about neutral. The floor asks for more than accuracy: the Playbook
  must not overrule a search that is sure.
- **Not the budget.** The pull is strongest on a small budget, but 60 of the
  84 reds run at 400 iterations, the exam's budget.

## 8. Recommendation

**The reading misses, so it goes back to the owner** (Decision 9): the
marker stays unwritten and Promotion stays shut.

Before a second reading the Playbook needs a pull that follows how sure it
is, no proposal at a decision kind the store does not hold, and the `must`
positions among its sources. The per-class Playbook-alone figures name no
class where the search could be switched off: the largest leads are 5 of 7
resolution choices and 3 of 3 optional payments, too few to read.

## 9. Ruling, 2026-12-08

The owner ruled in session (ADR 0187 Amendment III):

- **The reading is a miss.** `data/prototype-gate-read.json` stays unwritten.
- **The freeze stands until PRD issue #11330 closes**, in place of
  2026-12-21.
- **The pull becomes continuous.** It follows the Playbook's confidence in
  its proposal instead of one weight for every distance: near and agreeing
  neighbours pull, far or split ones barely do. The curve is fitted on the
  store alone and again whenever the store grows.
- **A decision kind the store does not hold gets no proposal, and is
  recorded**, so each hole becomes entries. Such cases should grow rare: the
  Playbook is meant to cover whatever a game can ask.
- **Every `must` entry becomes a Playbook source**, with verified variants
  around it, taken in at every export. One `must` position in five stays out
  of the store, so the floor still measures generalisation.
- **Growth to 10–100× follows validation**, aimed by Tolaria's decks, their
  Primers, combos and synergies.
- **A second reading** under the same no-harm rule follows those slices.
