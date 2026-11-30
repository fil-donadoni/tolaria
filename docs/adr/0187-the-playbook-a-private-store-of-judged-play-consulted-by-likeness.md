# The Playbook: a private store of judged play the Brain consults by likeness, in a service of its own

Date: 2026-11-30

## Status

Accepted as a direction (2026-11-30, owner grill "database vettoriale e esame
sul bot"). Nothing is built by this record: it fixes what the PRD cut from it
must respect. It takes over the questions ADR 0186 Amendment I left open (the
freeze, the Promotion marker, the exam's permanent share) and ends ADR 0186's
weight table as a path of its own.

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
