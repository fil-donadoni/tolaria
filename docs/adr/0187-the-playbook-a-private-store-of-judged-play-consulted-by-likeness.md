# The Playbook: a private store of judged play the Brain consults by likeness, in a service of its own

Date: 2026-11-30

## Status

Accepted as a direction (2026-11-30, owner grill "database vettoriale e esame
sul bot"). Nothing is built by this record: it fixes what the PRD cut from it
must respect. It takes over the questions ADR 0186 Amendment I left open (the
freeze, the Promotion marker, the exam's permanent share) and ends ADR 0186's
weight table as a path of its own.

**Amended 2026-12-03 (issue #11339): the engine and the definition of
"alike" are measured and chosen.** See § Amendment I, at the end.

**Amended 2026-12-08 (issue #11347): the first reading misses; the freeze
stands until PRD issue #11330 closes.** See § Amendment III, at the end.

**Amended 2026-12-09 (issue #12086): a hole is a way in for Synthetic
Verdicts, on the owner's hand review.** See § Amendment IV, at the end.

## Context

ADR 0186 built a **Generated Vector** and fitted ONE weight table over it.
The owner had meant something else from the start: a store of judged
positions queried by similarity, so that what was right in the nearest
positions proposes the move, and the search shrinks as the store grows. The
word "vector" named a row of counts in the ADR and a database to him; four
gates measured the table.

The Prototype gate read the table (`docs/research/prototype-gate-and-four-gate-report.md`):
it orders positions better (eval agreement 370 → 383 of 449) and does not
pick better moves. The owner ruled the direction continues; this record says
which direction.

Facts the decisions rest on, each checked on 2026-11-30:

- The Brain runs in the player's browser (`src/lib/ai/brain.worker.ts`).
  Whatever it reads is downloaded and can be copied.
- The search already takes per-move preferences (`actionPriors`,
  `convex/gre/search.ts`).
- The Generated Vector has 10,671 columns
  (`generatedColumns()`, `convex/gre/ai/generatedVector/columns.ts`): a grid
  of class × carrier × zone × side, nearly all zero on any position. The
  gate's fit touched 574 of them over 669 Verdicts.
- Convex's vector index (docs read that day) holds 2–4,096 dimensions, an
  array holds 8,192 elements, similarity is cosine only, and every search is
  billed on the whole index. The vector as it stands fits neither limit; it
  is sparse, and Convex wants it dense.
- No public source holds decision-level play by named players. 17Lands'
  replay data is a per-turn summary with anonymous skill buckets, Arena
  Limited only; Arena and MTGO logs exist on each player's machine; no tool
  reads a position off video.
- The Judge gate (`docs/research/judge-gate-language-model-vs-brain.md`): a
  language model agrees with the owner on 75% of the 111 exam Verdicts, the
  Brain on 53%; robust in two **Decision Classes**, thin in the rest (6
  blocking Verdicts, 2 resolution choices). The model read no guidance, and
  every disagreement was counted against it.

## Decision

1. **The Playbook.** A store of positions, each kept with the move that is
   right there, in the shape of a **Verdict**; every entry carries its
   source. The Brain consults it by likeness.

2. **It steers the search first, and replaces it only by measurement.** What
   the Playbook proposes enters the search as a preference at the root. The
   share of decisions where its first proposal is the right move is recorded
   per Decision Class and per distance to the nearest entry; the search is
   switched off only where that share, measured, allows it.

3. **It stays on the server.** The Brain sends the position and receives
   proposed moves, once per real decision; nothing of the Playbook reaches
   the browser. Inside the search's simulated positions the Evaluation is
   today's. Questions are rate-limited per account, which is the only use of
   the player's identity: an unlimited asker rebuilds the store.

4. **A service of its own, outside Convex and outside the public
   repository.** Tolaria knows one question — "this position: which moves?".
   The engine is chosen by a short comparison on the real Verdicts: quality
   of the neighbours measured on the exam, response time, cost per decision.
   The requirement that discriminates is native sparse vectors with a
   per-column weighting. What "alike" means is settled by that comparison,
   not here.

5. **Sources, and who vouches for each.**
    - _Named players the owner designates_: admitted on trust, by identity.
      Their decisions are not checked one by one nor measured against the
      owner's — they are how the Bot comes to play better than he does. The
      data is their play ON Tolaria, which is complete, attributed and held
      by nobody else. A translator from Arena or MTGO logs a player hands
      over is a later experiment, after Wizards' terms are read.
    - _Synthetic Verdicts_: a language model judges positions taken from real
      and Bot-against-Bot games. Admitted per Decision Class, on the rule the
      glossary already holds (it agrees with players' unseen Verdicts more
      often than the Brain does). The owner moderates a class once; then it
      scales alone. Volume goes to the classes where the Brain is weak, not
      to the ones it already wins.
    - Not a source: a move merely played by a player nobody designated.

6. **What the model reads before judging.** **Play Guidelines** (rules of
   judgement per Decision Class, agreed with the owner) and **Archetype
   Primers** (how an Archetype is played), distilled in the project's own
   words from what strong players have published; the sources are read,
   never kept. Each stays only while the Judge gate, re-run with and without
   it, shows the model agreeing with players more often with it. They live
   with the Playbook, outside the repository.

7. **The disagreement review comes first.** The model's run is repeated
   keeping its reasoning, and the owner rules on each Verdict where they
   differ: he was right (material for a Play Guideline), the model was right,
   or both moves stand (the Verdict accepts both). When he concedes, the
   Verdict is corrected at once — a **Verdict Resolution**: the corrected
   Verdict replaces the old one on the exam, the old one stays in the
   **Verdict Store** with its reason. Agreement numbers on either side of a
   correction are not comparable, and a report says so.

8. **The exam is per source.** One game in five of every source is held out
   for ever, never stored in the Playbook, and a Brain consulting a source is
   measured on that source's held-out decisions. The share is cut by WHOLE
   GAMES: two decisions a turn apart are near-copies, and splitting them
   lets the store answer the exam by lookup. The owner's Verdicts are one
   source among the others. The `must` tier stays the floor whatever is
   loaded. Games won, Bot against Bot, remain ADR 0138's unowed experiment
   for a large claim.

9. **The freeze stands until the Playbook is first read on the exam, or
   until 2026-12-21**, whichever comes first; at that date with no reading
   the owner rules again. `data/prototype-gate-read.json` stays unwritten
   and no Promotion runs until then: new player Verdicts go to the exam and
   to the Playbook, not to the **Weight Fit**. The first reading's pass rule
   is written in its ticket and confirmed by the owner before the run.

10. **The weight table stops as a correction of the Evaluation.** No second
    prototype of ADR 0186's table. The Generated Vector stays, as the key the
    Playbook is searched by; the Weight Fit may return as the weighting of
    that likeness, if the engine comparison says so.

## Consequences

- One network call per real Bot decision, and a second deployment to
  operate. A Bot that cannot reach the service plays as it does today.
- The Bot's strength becomes a property of data that is not in the
  repository: the code alone no longer reproduces it. The Evaluation, the
  search and the `must` tier stay reproducible from the code.
- Synthetic entries carry the model toward the Bot — roughly its own
  agreement with players, no further. Beyond that is what designated
  players are for, and their volume is what Tolaria's own play supplies.
- A Brain per named player is possible later at no cost now: every entry
  names its source.
- Blunders pile up as entries rather than fixes while the freeze holds. A
  bug, a Bot Gap, a `must` forced loss and a missing quantity still get code.

## Alternatives considered

- **The Playbook in the browser, whole or distilled.** No network call and
  usable inside the search — and copyable, which ends what the owner wants
  it to be.
- **Convex's vector index behind a narrow boundary.** No new operations. The
  vector must be compressed to fit, and the cost of every search grows with
  the whole index: about 0.03 $ a game at 100,000 entries on an estimate
  resting on two unverified assumptions (8 bytes a number, 100 Bot decisions
  a game).
- **Bulk import of professionals' games.** The data does not exist in public.
- **Every entry validated by the owner.** Caps the store at thousands and
  the Bot at his level.
- **A model teaching in every class at once.** One entry in four wrong, and
  unknown where.
- **Keeping the exam as the owner's Verdicts, uncorrected.** Rewards the Bot
  for repeating his mistakes.
- **Lifting the freeze now.** Every hand fix moves the baseline the Playbook
  is read against and spends an entry.

## Amendment I (2026-12-03, issue #11339): the engine and "alike", measured; the owner chooses

Decision 4 left the engine and the definition of "alike" to a comparison on
the real Verdicts. The comparison is
`docs/research/playbook-engine-and-likeness.md` (measured at `5be84c377`).
On 2026-12-03 the owner chose:

1. **The engine is the exact index** (the service's, issue #11338). At 10^6
   synthetic entries it answers in 18.7 ms (median) in about 0.9 GB.
    - Qdrant stores sparse vectors natively, but scores them by dot product
      only. Its ranking shares 0–3% of the ten nearest with L1's.
    - Qdrant matches L1 only through a unary encoding that stores 4.8 times
      the values. Its query time is then 45.5 ms (median) at 10^6, with 2 GB
      on disk, and it would be a second deployment answering only the
      nearest-entries step.
    - MongoDB has no sparse vectors and caps dense ones at 8,192 dimensions.
    - "Native sparse vectors with a per-column weighting", the requirement
      Decision 4 named, is met by neither engine. No weighting is used, so it
      no longer discriminates.
2. **Positions are compared by unweighted L1, with no Decision Class
   restriction.**
    - Neither the fitted table of ADR 0186 nor a class restriction moves
      agreement on the exam outside the noise: 47–49 of 131 at k = 5, against
      45 for "always the least change".
    - Decision 10's door for the Weight Fit as the likeness weighting stays
      closed until a larger store measures otherwise.
    - A class restriction is read off the CANDIDATES' move kinds, never off an
      entry's `decisionClass`: that field is the class of the right move, and
      filtering a question by it hands over the answer.
3. **Two changes to the answer, contract 2.** Both are measured, and neither
   was among the four definitions:
    - **Moves are mapped by direction.** A neighbour's right move maps to the
      candidate whose change has the smallest cosine distance. Under L1 every
      move that did not nearly coincide fell to the empty change, pass: `cast`
      read 0 of 29.
    - **Supporters vote 1 / (1 + distance).** Counted by heads, an entry asked
      its own position lost to farther neighbours 36 times in 77 at k = 5.
    - Together: 48 → 62 of 131 on the exam, and 77 of 77 entries asked back.
    - The service and Tolaria implement it bit for bit, and the contract
      fixture is copied in step (`PLAYBOOK_CONTRACT_VERSION` 2).
4. **Re-measured when the store grows.** Every per-class number rests on 77
   store entries and a few questions per class. The note is re-run once
   designated players and Synthetic Verdicts fill the store, before any
   threshold of Decision 2 is set from it.

## Amendment II — a designated player's decision is moderated before it enters (2026-12-03, issue #11342)

The owner ruled, while issue #11342 was built: a designated player's
decisions are not admitted on trust alone. An agent moderates each one before
it becomes an entry, so a bad decision (a misclick, a concession line, a
position the lowering misread) never enters a store where it could no longer
be found. Decision 5's "their decisions are not checked one by one" is
replaced by this; the rest of Decision 5 stands — they are still not measured
against the owner's.

What issue #11342 built, and the choices the owner made with it:

- **Who.** An account the owner names in the deployment's
  `PLAYBOOK_DESIGNATED_ACCOUNTS` (user ids). It captures nothing until it has
  accepted a plain notice, shown once, before its first captured game;
  declining is for good (`playbookNotices`). Anyone else contributes nothing.
- **What.** Every human-seat decision of the account's vs-Bot games, not the
  Verdict Proposal sample: the position as the seat saw it, every legal move,
  the one made, the game, `seq`, the account (`<deployment>:<userId>`) and
  the game's side of the split, as one record
  (`convex/gre/ai/playbook/designated.ts`).
- **Where.** A Convex outbox (`playbookDesignatedOutbox`) drained to the
  Verdict Store's bucket under a prefix of its own, `playbook-designated/`,
  and deleted once read back — never the Verdict corpus, so no reader of the
  owner's Verdicts (the exam, the pack, Held-out Agreement) ever sees one.
- **Not yet an entry.** The records are unmoderated until a ruling admits
  them; the moderation, and `playbook:export` reading the admitted ones, is
  issue #11718 (below).

The moderation, as issue #11718 built it, with the owner's choices of
2026-12-05:

- **What the agent checks.** First the position: a record whose position no
  longer rebuilds, or that leaves no choice once interchangeable candidates
  are collapsed, is rejected without a question. Then the Judge of
  `playbook:synthetic`, reading the approved Play Guidelines, picks its own
  move and rules on the player's. The record is admitted when the Judge's
  pick is the player's move or when it holds the player's move as good as
  its own; otherwise it is rejected as a blunder, a misclick, a concession,
  or a misread position.
- **A rejection is final.** No owner queue: the report counts admitted and
  rejected per source and per reason, and the owner reads a sample of the
  rejections.
- **Model and budget.** The defaults of `playbook:synthetic`
  (`claude-opus-5-5`, effort high); `plan` estimates the spend before any
  question.
- **Where it runs.** On a machine, in batches. The records are captured in
  production, where every real game is played. The machine reads them with
  its read key and never writes the bucket. Each ruling is kept as one file
  per record (`<recordId>.json`) in a directory outside the checkout — the
  private Playbook checkout's `moderation/` — created once and never
  rewritten.
- **The export.** `playbook:export --rulings <dir>` lowers the admitted
  Playbook-side records to entries of the `designated-player` kind (source
  id = the account handle). Each entry carries the record id and the ruling's
  model, effort, prompt version and reason. An exam-side record is never
  exported, whatever its ruling.

## Amendment III (2026-12-08, issue #11347): the first reading misses; the freeze stands until the PRD closes

Decision 9 held the freeze until the Playbook was first read on the exam, or
until 2026-12-21. The reading is `docs/research/playbook-first-reading.md`
(measured on 2026-12-07). Its pass rule, confirmed by the owner
before the run, was a no-harm rule at `playbookRootWeight` 1: strict pick
agreement not below the Brain's, and no `must` entry turning red.

It misses on the second condition:

- 84 of 748 `must` entries turn red. In 83 the Playbook proposed a forbidden
  move from a neighbour 69–257 away (median 135) and the search played it.
- Pick agreement is not below: 90 against 78 of 177 strict. Over the seeds
  the arms tie, 455 against 452 of 885.
- The Playbook's proposal alone is right on 77 of 177, level with the Brain.
  A later reading of the same exam, on the store the breadth round left, is
  `docs/research/playbook-policy-first-reading.md` (2026-12-21): Brain alone
  81, likeness 70, the Playbook Policy 115 of 177.
- The pull does not read the distance: the steered search plays the proposal
  on 68–79% of seeds in every distance band, while the proposal alone falls
  from 57% right in the nearest quarter to 37–40% in the far half.

On 2026-12-08 the owner ruled:

1. **The marker stays unwritten and no Promotion runs.**
   `data/prototype-gate-read.json` is written by the reading that passes.
2. **The freeze stands until PRD issue #11330 closes.** This replaces
   Decision 9's date of 2026-12-21.
3. **The pull is continuous in the Playbook's confidence.** One weight for
   every proposal is replaced by a pull that follows how near the supporting
   entries are and how far they agree. The curve is fitted on the store
   alone, never on the exam, and again whenever the store grows. This is how
   Decision 2's "steers" is built; where the search is switched off is still
   set only by measurement.
4. **A decision kind no entry holds gets no proposal, and each such question
   is recorded.** The record is a census of holes, and a hole is closed with
   entries. The Playbook is meant to cover whatever a game can ask.
5. **The `must` tier is a source.** Every `must` entry is lowered to an
   entry, with variants around it that are verified to keep its answer, at
   every export. One `must` position in five stays out of the store, with
   its variants, so the floor still measures generalisation and not lookup.
   This adds a source to Decision 5.
6. **A second reading follows**, under the same no-harm rule. The
   improvement threshold, and the growth of the store to 10–100×, aimed by
   Tolaria's decks, their Primers, combos and synergies, wait for it.

**Point 3, followed up (issue #12061).** On 2026-12-08 the owner kept the
calibrated pull and dropped the near-tie arm, which issue #12079 retired
(`docs/research/playbook-confidence-pull.md` § 6). The scale at full
confidence was then to be tared on the held-out fifth of the `must` tier. It
was not: refitted over the store the service would load, the `must` source
included, the curve no longer rises with the confidence (slope −0.009 on
`ln(confidence)`, against +0.258 without it), so the pull is 0 at every
scale (§ 8 there, measured 2026-12-09). On 2026-12-09 the owner ruled to
record this and move on: `playbookRootWeight` stays 0, and issue #12169
measures why the `must` source flattens the curve before a scale is tared
again.

## Amendment IV (2026-12-09, issue #12086): a hole admits Synthetic Verdicts by kind, on the owner's hand review

Decision 5 admits Synthetic Verdicts per Decision Class, on the Judge gate's
rule: at least ten exam Verdicts in the class and the model ahead of the
Brain by ten points. Every kind Amendment III point 4's first census named
(`resolution-choice`, `submit-target`, `declare-blockers`, `may-pay`,
`number-choice`, `name-card`, `replacement-order`) falls in a class the rule
does not admit. Some have too few exam Verdicts (`declare-blockers` 7,
`resolution-choice` 5, `optional-payment` 3), and some have no reading at
all (`targeting`, `protocol`). Under Decision 5 alone, a synthetic round could
not close any of these holes.

On 2026-12-09 the owner ruled:

1. **A hole round is aimed at move kinds, not at classes.** `playbook:synthetic
plan --kind <kinds>` takes positions where one of the candidates is of an
   aimed kind, with every kind weighing the same. Its answers are admitted by
   kind: an answer whose right moves are all of one aimed kind enters, even
   when its class is not admitted. Each such entry records the kind
   (`synthetic.holeKind`), so a later reading can count it apart.
2. **The owner's hand review stands in for the gate.** Every hole round
   writes a reading sample that covers every aimed kind, and the owner rules
   on it before the round's entries are used for a reading.
3. **Usage is not a gate.** The judge runs on the owner's subscription, and
   a round's volume is chosen by what the sample holds, not approved per
   round.

The no-harm reading (Amendment III point 6) still decides whether the store,
holes included, may steer the search.

## Amendment V (2026-12-09, issue #12172): three rules so the `must` tier teaches without flattening the pull

Amendment III point 5 made the `must` tier a source. With it in the store the
curve stopped rising with the confidence and every proposal pulled nothing
(point 3's follow-up above). Issue #12169's question, why, is answered in
`docs/research/playbook-confidence-pull.md` § 9:

- The flat curve comes from the `must` questions alone. Asked back, the
  owner's and the Synthetic entries keep a rising curve; the `must` entries
  do not, and they were more than half of the questions.
- The `must` tier is built of contrasts: one board, the opposite answer for
  one detail. Besides the declared Minimal Pairs there are many undeclared
  ones. The Generated Vector does not see the detail that decides, so the
  nearer a `must` supporter is, the more often it holds the opposite answer.
- One `must` position with its three variants filled four of the five
  neighbours of an answer with one judgement, which read as agreement.
- In real games the `must` entries hardly appear among the supporters, so
  the curve the pull needs in play is the one over game questions.

On 2026-12-09 the owner chose three rules. No rule reads the source of an
entry to decide its pull: "no pull from `must`" would make the tier useless
and the floor pass by construction.

1. **A separability gate at every export.** An entry enters the store only
   when the Generated Vector tells it apart from the entries that say the
   opposite. An entry with an opposing entry of another unit within ε is
   refused, whatever its source (`convex/gre/ai/playbook/separability.ts`).
   Entry B opposes entry A when, asked A's own question, B supports a
   candidate and none it supports is one of A's right moves. The gate is one pass over every entry offered to the
   export, refused ones included, so its outcome does not depend on order. A
   `must` position is refused with all its variants; a game loses only the
   decision. The refusals are counted in a census, by the declared Minimal
   Pair's Discriminant where the opponent is the pair's other half. The
   census is the list of what the Generated Vector must learn to see: when a
   feature lands and a pair separates, the next export admits it with no
   other step.
2. **One vote per unit.** The reference answer reads the `k` nearest units,
   each by its nearest entry. A unit is a game, a `must` position with its
   variants, or an entry no game names. This is contract 6, and the service
   answers the same.
3. **The curve is fitted on game questions.** The owner's, the designated
   players' and the Synthetic entries are asked back against the whole
   store, `must` entries included as answers. A `must` entry is never a
   question of the fit. The pull acts in play, so it is calibrated on what
   play asks.

**ε is fixed on the store**, never on an exam Verdict nor on the held-out
fifth: 14, the size of a change that by construction does not change the
answer. It is the distance from a `must` entry to its own `hand` variant, the
largest of the three variant kinds in the usual case (§ 9 there).

**What is given up.** The store holds fewer `must` judgements: each refused
one is a position where the Playbook would have answered its twin wrongly
with high confidence. The curve says nothing about `must` questions; the
held-out fifth of the `must` tier measures those, by running them.

`playbookRootWeight` stays 0 in the shipped vector. The held-out fifth under
the calibrated pull with the three rules is in § 9 of the note.
