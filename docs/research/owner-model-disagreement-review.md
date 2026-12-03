# The owner rules the Judge's disagreements; the exam's corrected baseline (issue #11337, ADR 0187 Decision 7)

> **Measured at `bbf165bd7` (2026-12-03)**, Rome time throughout.
>
> - **Judge re-run (what was reviewed):** 2026-12-01, 09:05–09:11, positions
>   built at `352d2713f`, `claude-opus-5-5`, `--effort high`, 1 pass, prompt
>   `judge-2`, no guidance, reasoning kept; 111 exam Verdicts, 80 agreements,
>   31 disagreements, list cost $4.95.
> - **Rulings:** given by the owner on `/admin/verdicts` (prod), 2026-12-01
>   17:58–18:57; one re-ruled on 2026-12-03 00:41 (`7527a72c`, below).
> - **Corrected exam:** `bun run verdicts:exam` on 2026-12-03 00:44 at
>   `4db435874`. The lock went from 188 to 209 Verdicts: 17 corrected in place,
>   8 regraded, 21 new exam Verdicts, weights moved 0. The exam is 132
>   Verdicts (19 on the hash side, 113 by rule), one of them Indifferent.
> - **Model on the corrected exam:** `bun run verdicts:judge` on 2026-12-03,
>   00:53–01:00, at `bbf165bd7`. Same model, effort, pass count and prompt as
>   above; 131 Verdicts asked; list cost $5.65.
> - **Brain on the corrected exam:** `BLADE_VERDICT_SEARCH_OUT=… bun run verdicts:pick-agreement`
>   on 2026-12-03, 00:44–01:55, at `bbf165bd7`: every locked exam Verdict at
>   400 iterations × 5 seeds.
>
> Re-run before quoting any number here against a later lock, Bot or model.

**Every agreement figure below is read on the corrected exam. None of them is
comparable with a figure read before 2026-12-01** (the date of the
corrections; every held-out block now prints it). Before that date: the Brain
had 53% of 555 seeded picks over 111 Verdicts
(`held-out-agreement-enlarged-exam-baseline.md`), and the model had 75% at the
Judge gate (`judge-gate-language-model-vs-brain.md`) and 72.1% (80/111) on the
run reviewed here.

## The rulings

The owner ruled all 31 disagreements:

- **I was right**: 6. The Verdict stands, and the ruling is Play Guideline
  material.
- **The model was right**: 17. The Verdict is corrected to the model's move,
  and the old one stays in the Verdict Store with its reason.
- **Both stand**: 8. Seven Verdicts are now read _Preferred_, with the model's
  move accepted. One is read _Indifferent_ (`7527a72c`, Explosive Growth):
  the Verdict said "pass is wrong" and the model passed, so with both
  standing every move stands. It was first ruled "I was right" by mistake
  (note: "we agree"). Changing it took issue #11502 (an "I was right" can be
  changed) and issue #11660 ("both stand" on a "move X is wrong" Verdict reads
  Indifferent).

| Decision Class    | Disagreements | Owner |  Model |  Both |
| ----------------- | ------------: | ----: | -----: | ----: |
| activate          |             3 |     0 |      3 |     0 |
| cast              |             8 |     1 |      5 |     2 |
| declare-attackers |             3 |     1 |      2 |     0 |
| declare-blockers  |             2 |     1 |      1 |     0 |
| land-drop         |             6 |     1 |      1 |     4 |
| pass              |             7 |     2 |      4 |     1 |
| resolution-choice |             2 |     0 |      1 |     1 |
| **all**           |        **31** | **6** | **17** | **8** |

The model won more rulings than the owner in every class except
`declare-blockers` and `land-drop`, both ties at one each. In `land-drop`,
four of the six disagreements were sequencing choices that make no
difference ("it doesn't really matter", "just for sequencing"). Of the 31
disagreements, 25 were not the model's mistake.

## The positions the owner won, by kind of mistake

This is the raw material for the first Play Guidelines. Each entry gives the
Verdict, its class, the owner's move, the model's move, and the owner's reason
in short.

**1. It spends mana because the mana is there.** The model reads unused mana
as waste, even when the extra mana buys nothing.

- `12d1b4ad` (pass). Owner: pass. Model: Candelabra of Tawnos X=7, untapping
  seven lands. Reason: "no use for 7 mana… a useless and complicated move".
- `ffa13894` (cast). Owner: Battlefield Scrounger. Model: Karmic Guide,
  returning Birds of Paradise, "using all five lands". Reason: stall the board
  with a 3/3 and keep Karmic Guide to reanimate something better later.

**2. It does not see the opponent's answer.** The model judges the line as if
the opponent's open interaction did not exist.

- `7bf231a2` (declare-attackers). Owner: no attack. Model: attack with Phelia,
  Exuberant Shepherd. Reason: the opponent can sacrifice a land to give the
  Sentinel shroud, so Phelia dies cheaply. Otherwise two Cat tokens block her
  and the opponent gets another Map token.
- `23368e5a` (pass). Owner: pass (Spellbomb after combat damage). Model: fire
  Pyrite Spellbomb now for exact lethal. Reason: the opponent may not have
  counted the Spellbomb's 2 damage. Let combat damage land first, then use
  effects the opponent could answer by shrinking combat damage.

**3. It plans resources on a short horizon.**

- `aa588776` (land-drop). Owner: Polluted Delta. Model: a basic Island, to
  keep life and the second fetch. Reason: plenty of lands between battlefield
  and hand plus draw engines, so thin the library while at 20 life.
- `ffa13894` above belongs here too: the model spends Karmic Guide on Birds
  now and gives up a better target later.

**4. It over-insures in combat.**

- `1f65cee3` (declare-blockers). Owner: block Bloodfire Colossus with two
  creatures. Model: block with three, to beat a +1 pump. Reason: guarding
  against one more point of damage buys little. A real pump (+3/+3) beats all
  three blockers anyway, and the third blocker is exposed for nothing.

## Agreement on the corrected exam

| Decision Class    | Model (n = 131)     | Brain, seed-averaged (5 seeds) |
| ----------------- | ------------------- | ------------------------------ |
| activate          | 9/10 (90.0%)        | 27/50 (54.0%)                  |
| cast              | 25/29 (86.2%)       | 79/145 (54.5%)                 |
| declare-attackers | 14/15 (93.3%)       | 47/75 (62.7%)                  |
| declare-blockers  | 6/7 (85.7%)         | 15/35 (42.9%)                  |
| land-drop         | 30/33 (90.9%)       | 72/165 (43.6%)                 |
| optional-payment  | 3/3 (100.0%)        | 10/15 (66.7%)                  |
| pass              | 25/29 (86.2%)       | 85/145 (58.6%)                 |
| resolution-choice | 4/5 (80.0%)         | 6/25 (24.0%)                   |
| **all**           | **116/131 (88.5%)** | **341/655 (52.1%)**            |

Three readings of the model, and why they differ:

- **The reviewed run, re-read on the corrected answers: 104/110 (94.5%).** The
  110 is the 111 minus the Indifferent Verdict. The 80 agreements stand, the
  17 concessions and the 7 Preferred regrades now agree, and the 6 the owner
  won remain disagreements. This mostly measures the review itself: every
  answer the owner did not uphold has become right.
- **A fresh run on the corrected exam: 116/131 (88.5%).** It covers 21 new
  exam Verdicts (one Indifferent, left out) that nobody has reviewed against
  the model. Between two runs on the same position the model does not always
  pick the same move.
- **Before the corrections: 80/111 (72.1%).** Not comparable, as said above.

**The Brain: 59/131 Verdicts (45.0%) with every seed agreeing, 341/655
seeds (52.1%).** It is the same Bot as before, read on the corrected answers.
By Verdict that is timing 24/55 and everything else 35/76; both are
indicative, under the 100 a claim needs.

**The admission rule on these numbers.** The rule is the Judge gate's: n ≥ 10
and the model ahead of the Brain's seed average by at least 10 points. The
no-guidance arm passes every class it can be read on:

| Decision Class    | Model − Brain | Admitted |
| ----------------- | ------------: | -------- |
| activate          |     +36.0 pts | PASS     |
| cast              |     +31.7 pts | PASS     |
| declare-attackers |     +30.7 pts | PASS     |
| land-drop         |     +47.3 pts | PASS     |
| pass              |     +27.6 pts | PASS     |
| declare-blockers  |     +42.9 pts | n < 10   |
| optional-payment  |     +33.3 pts | n < 10   |
| resolution-choice |     +56.0 pts | n < 10   |

The corrections are what made these margins. The owner conceded 25 of the 31
positions where the model differed, so the model now agrees on more of the
exam by construction. This is not evidence that the model judges better than
it did before. It is evidence that on this exam, the owner's own judgement
after review sits with the model far more often than with the Brain. An
admission still needs the `must`-tier floor of rule 4, and the decision to
admit Synthetic Verdicts belongs to the admission ticket, not to this note.

## The `must` tier is unaffected

`verdicts:exam` re-runs the Weight Fit over the widened lock and refuses
unless the weights come back byte-identical: "weights moved: 0". The Bot that
plays is therefore the one the `must` tier last read. Read again on this branch, after the lock was written: `bun run test:blade`
(`BLADE_TIER=must`) on 2026-12-03 at 01:56–02:21, at `bbf165bd7`. Result: 14 files
passed, 7 skipped; 745 tests passed, 17 skipped.

## What this changes

- The exam no longer rewards the Bot for repeating the owner's mistakes: 17
  of them are corrected and 8 more no longer punish the model's move.
- The six positions the owner won, in four kinds of mistake, are ready for
  the Play Guidelines ticket (PRD issue #11330, story 7).
- Two gaps in the review surfaced and are fixed:
    - issue #11486: `verdicts:exam` dropped a concession held out by hash and
      every "both stand" regrade;
    - issues #11502 and #11660: an "I was right" ruling could not be changed,
      and "both stand" on a "move X is wrong" Verdict was refused.
