# Roadmap to Diffusion: milestones are Target Lists completed in order, and the board's bands follow them

**Header note (2026-11-08, issue #8726):** the status below lists Amendments up to VIII; Amendment IX (issue #6676, 2026-10-28) also exists in the body and reverses Amendment VI (the metagame now completes on playable).

_Dated (2026-11-08, issue #8726): "208/310 playable" is a reading of 2026-09-20; the metagame Target stands at 310/310 since 2026-10-28 (Amendment IX)._

**Amendment IX's open integer 2 settled by ADR 0175 (2026-11-08, issue #8725):** `modern-metagame` ranks second.

## Status

accepted — grilled 2026-09-20 (issue #3854, the final ticket of the roadmap
map, issue #3846). Builds on ADR 0137 (grammar-first authoring), ADR 0138 (bot
strength is Held-out Agreement) and the resolutions of the map's tickets:
Target List + Coverage Invariant (issue #3848), the clause census (issue
#3849), the backlog triage rule (issue #3851), the Diffusion checklist (issue
#3853), Target timelines (issue #4085) and the whole-Target Bot-play
measurement (issue #4149). **Amends the band rule of issue #3851**: a band is
no longer an id hard-coded in `targetBand()`, it is derived from the Target
registry (§ Bands follow the Targets).

**Amended 2026-09-21** (issue #4228, the ruling of issue #4222): the v1 gate
gains a fourth clause (§ The v1 gate); an issue that touches no card reaches
`P1` through three doors, and `Priority` is a hand priority on such a row
(§ Bands follow the Targets). "A band means a milestone, and nothing else" is
retired, and the hand source is now `user-decision`.

**Amended 2026-10-01** (issue #4928, Amendment IV): an issue filed while
working another inherits its band, copied by `issue:inherit-band` — the one
script that may write `P0`, and only by copying it.

**Amended 2026-10-18** (issue #5871, Amendment V): the origin band of issue
#4158 is retired — `gaps:sync` files every gap under its computed Target
umbrella, and no run files into a `P0` umbrella.

**Amended 2026-10-19** (issue #6085, Amendment VI): `premodern-metagame`'s
first clause is 100% playable over a **closed** hand-written set — the cards
hand-written that day, by name (`completion: "closed-tail"`); no new Hand
Tail. It supersedes the 100% `ready` exit of issue #4519.

**Amended 2026-10-25** (issue #6902, Amendment VII): every open issue
labelled `bug` + `area:workflow` is `P0`, written by `issue:workflow-band` —
the second script that may write `P0`.

**Amended 2026-10-27** (issue #7095, Amendment VIII): a `closedTail` card owes
no `grammar` claim — the list settles it as Hand Tail.

**Amended 2026-11-09** (issue #9000, Amendment XI): a system-filed Bot fault
(`bug` + `bot-fault`) is `P0` too, written by the same `issue:workflow-band`.

**Amended 2026-12-20** (issue #13737, Amendment XIII): every computed band is
retired — the owner sets `Priority` by hand on top-level issues, and
`gaps:sync` mirrors it onto their descendants. Supersedes § Bands follow the
Targets and Amendments IV, V, VII, X, XI, XII.

**Amended 2026-12-24** (Amendment XV): inside each priority bugs go first,
under an umbrella or not. Supersedes Amendment II's standalone-before-slice
key and its place for `bug`.

## Context

Tolaria is deployed and played by a few friends. The owner asked for the road
from here in short / medium / long-term vocabulary, with gates that are
numbers. Eight tickets of the map measured the ground first; this ADR is what
they add up to.

Measured on 2026-09-20 (`bun run oracle:report --targets`, base tip
`8120bceed`): `premodern-metagame` **208 of 310 playable (67.1%)**, 68 `ready`;
`vintage-cube` 472 of 542 playable. The grammar-first window is days old —
`ready` on the metagame went 40 → 68 in one day — so every rate below is a
prior, not a trend.

Three measurements shaped the decisions:

- **The two first Targets share almost no grammar.** Of 66 above-floor gaps on
  each, one is common. The cube inherits nothing from the metagame work; they
  are sequential, not overlapping.
- **Leverage on a Target is ~1 card per rule.** The keyword-line wave the map
  was charted around is real but small on the metagame: Cycling, Echo,
  Madness, Protection, Flashback and Morph sit in its top 20 gaps (~15 cards);
  the corpus's top gap ("Enchant creature", 894 cards) is not among them — it
  is a pool gap.
- **The Bot half was under-priced.** On the playable cards of the metagame the
  Bot-owed rate is **15%** (30 of 201: 26 `never-chosen` in 20 classes, 4
  `frozen` in one), against a 5% prior, at ~1.3 cards per fix instead of 2.7. A
  further 12 cards are unmeasured by a bound of the sweep itself (9
  `no-progress`, 3 `position-unmodelled`).

And one finding about the board: 158 open issues sit in `P1`, most by
inheritance from PRDs hand-set months ago — cube mechanics, a Shortcut PRD,
accessibility work — while the umbrellas that should hold the v1 critical
track (Ops, Bot Gaps) are empty and a Hand Tail umbrella for the metagame does
not exist. The band rule works; its roots are stale, and nothing in it moves
when a Target completes.

## Decision

### Milestones are Target Lists, completed in registry order

A milestone is a **Target List** reaching `completed`; the order is the
`priority` column of `data/targets.json`. The three terms the owner reads the
roadmap in are defined by EVENTS; a date beside one is a forecast published at
its pessimistic end (issue #4085), never a commitment.

| Term       | Milestone                                                                              | Opens when                                                        | Closes when                               | Forecast                                          | Band            |
| ---------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------- | --------------- |
| **Short**  | **v1 — Diffusion**: `premodern-metagame` completed, announced to strangers             | now                                                               | the v1 gate is green, plus one fixed week | 2026-11-02 – 2026-11-25, re-priced below          | `P1`            |
| **Medium** | **v1.1** — `vintage-cube` completed (Supported); then **`format-premodern`** completed | the metagame's grammar-owed queue is empty (§ The exit threshold) | `format-premodern` is `completed`         | cube to 2027-01-19; the premodern pool is undated | `P2`, then `P3` |
| **Long**   | **v2** — constructed formats beyond premodern (pauper, legacy, vintage, modern, …)     | `format-premodern` is `completed`                                 | —                                         | undated; revisit 2026-10-19                       | none            |

The premodern pool moves from "v2, first" (the map's charting) into the medium
term: it is the third Target, so it is the third band. v2 is what lies beyond
it.

**After v2, ordered but unplanned:** full-block Limited, the DraftBot doctrine
(the same Verdict → fit → held-out loop over pick scores), multiplayer for
three or more players, a public player profile. **Out of the roadmap:** an RPG
around the game, ante and subgames (ADR 0010), a neural evaluation over the raw
board.

### The v1 gate

`premodern-metagame` (25 archetypes, one pinned list each, 310 cards):

1. **100% playable** — every card `ready` or hand-written, the Hand Tail
   declared by name; never 100% grammar (issue #3848).
2. **The Coverage Invariant green** on the Target (`check:targets`).
3. **Bot-play green**, which means exactly three clauses:
    - **`frozen` = 0, hard.** A freeze breaks a stranger's game. Today: the
      four Elemental Blasts, one class.
    - **Every `never-chosen` card is either fixed or covered by a `must` Test
      Position** that shows the Bot playing it in a position where playing it is
      sensible. The sweep judges in one generic position — a wrath with no enemy
      board, a ritual with nothing to cast — so part of the 26 are artefacts of
      that position; a Test Position closes such a card with a proof instead of
      a valuation change. Declared by name, like the Hand Tail; never silent.
    - **Harness-bound cards do not gate v1 and are listed by name.** Neither
      cause is a claim about the Bot, the engine or the compiler; both are
      limits of `convex/gre/ai/botReach.ts`. `position-unmodelled` (a spell that
      needs a spell or ability on the stack to target) is fixed in the sweep's
      position generator. `no-progress` is **undiagnosed**: twelve follow-through
      decisions are too many for Opt to be a tight bound, so the first Bot
      ticket is to diagnose it on one simple card, not to raise the bound — and
      if the loop exists in the live driver too, those cards are `frozen` and
      fall under the first clause.
4. **No open defect that falsifies or blocks a game, that breaks the
   first-session path, or that stops the pipeline.** Three doors, defined in
   § Bands follow the Targets; each is a defect that keeps the announcement
   from being made:
    - **Falsifies or blocks a game** — a loss or a stall, corrupted state, no
      workaround. _This prevents the announce to strangers._
    - **Breaks the first-session path** — a defect on one of the five surfaces
      a stranger meets first. _This prevents the announce to strangers._
    - **Stops the pipeline** — the gate, `land`, the worktree, the queue: it
      blocks v1 by blocking everyone building v1. _This prevents the announce
      to strangers._

    The clause counts defects, not cards, so it is not a condition of a Target
    List's `completed`. A `P1` the owner sets by the override (§ Bands follow
    the Targets) is a priority, not a door, and does not gate v1 by itself.

5. **Every deck of the Target seeded as a preset.**
6. The Diffusion readiness PRD (issue #4063) done, its children promoted when
   the pessimistic forecast is three weeks away or less.

Then one fixed week for the owner's checklist and a friends' dry run, and the
announcement: targeted (the premodern communities), promising Premodern only.
The Vintage Cube ships at launch as **Beta**.

**Bot strength does not gate v1.** Held-out Agreement (ADR 0138) is published
and followed without a threshold: the Verdict corpus and its split do not exist
yet, so any number chosen today would be invented. The promise to a stranger is
"the Bot plays every card", not "the Bot plays well".

**Re-pricing.** Issue #4085 priced the Bot half at 6–12 fixes; measured, it is
~21 classes sharing the grammar slots. The pessimistic end moves by one to two
weeks past 2026-11-25; the first re-measure (2026-10-04) states the new figure.

### The steering metric

Tickets are ranked by **cards unlocked per Grammar Rule per Target List**, in
registry order, the corpus count as the leverage tie-break. Line-level corpus
counts mislead (median leverage of a blocking line is 1.0); per-Target ordering
buys 1.5–2× on its Target at equal effort. The unit of a FORECAST is different
and stays so: rules per week plus hand-written cards per week, two parallel
tracks (issue #4085).

### The order of work

1. **Pilot** — PRD #3820 and the APC set, `P0`, in flight.
2. **Inside `P1`**, in this order:
    1. the `frozen` class and the `no-progress` diagnosis — cheap, and the
       diagnosis may uncover more freezes;
    2. the metagame's Grammar Gaps (keyword-line and templating first, by the
       steering metric), its Ops, and its Hand Tail in parallel — a card that is
       not playable has no Bot verdict, so playable precedes Bot-play;
    3. `never-chosen` fixes **batched after playability**, because every newly
       playable card brings its own verdict; exception: a class of three or more
       cards is taken at once (today only the mass-destroy sorceries);
    4. defects through the three doors of the v1 gate's fourth clause
       (§ Bands follow the Targets).
3. **The exit threshold** — below.
4. **The cube compositional wave** (planeswalker, saga, class, leveler,
   adventure, MDFC frames), then the premodern pool.

The Held-out build (issue #3980) and the Diffusion readiness PRD are `P2`
fillers for free slots — never the critical track; the latter returns to `P1`
on its numeric trigger.

Declared risk: batching `never-chosen` puts ~20 fixes in the last weeks. If at
90% playable more than 15 classes are open, the pessimistic date slips and the
re-measure says so.

### The exit threshold

Grammar slots leave the metagame for the cube when **the metagame's
grammar-owed queue is empty** — every residual Grammar Gap at or above
`handTailFloor` closed or with its PR open. It is an event read off
`oracle:report --targets`, it is NOT the v1 gate (Hand Tail, Bot fixes and
Diffusion readiness close v1 in parallel), and it is deliberately not a pool
percentage: a threshold on the premodern pool would be a medium-term number
smuggled into the short term. Until then the pool receives only the rules the
metagame needed, the corpus breaking ties.

### Bands follow the Targets

A band means a milestone for every issue a card can band. An issue that
touches no card — the **residue** — is banded by three doors and a default
(below), and `Priority` is no longer milestone-only on it.

| Band   | Means                                                                                     |
| ------ | ----------------------------------------------------------------------------------------- |
| `P0`   | in flight, hand-set — never written or cleared by a script                                |
| `P1`   | the critical track of the first Target not yet completed                                  |
| `P2`   | the second                                                                                |
| `P3`   | the third                                                                                 |
| (none) | not on the road: everything past the premodern pool, and a residue row that nothing bands |

- **`P1` holds what the v1 gate counts**: the metagame's Grammar Rules, Ops,
  Hand Tail and Bot Gaps, each under its umbrella, an engine issue that blocks
  a metagame card through a native `## Unlocks` edge, and a defect through one
  of the three doors. On a residue row it also holds what the owner says is
  now (§ `Priority` is no longer milestone-only, below).
- **Three doors to `P1`, for an issue that touches no card.** The card sources
  give such an issue no band, and this section's previous clause for it —
  engine defects "banded by severity", the rest by the cards they touch —
  could not fire for a UI bug, which touches no card. An issue that passes one
  door is `P1`, because it is a v1 blocker in its own right (§ The v1 gate,
  fourth clause):
    1. **Falsifies or blocks a game** — loss or stall, corrupted state, no
       workaround.
    2. **Breaks the first-session path** — a defect on one of the surfaces
       enumerated by the Diffusion checklist (issue #3853, PRD #4063): the
       lobby **welcome panel**, the **first game against the Bot** ("Play your
       first game"), the **controls sheet**, the **report tool**, and
       **sign-in / registration**. Never "the UI that matters": the boundary is
       fixed by this list, and a sixth surface is an amendment of it — otherwise
       the door grows to cover all of `src/`.
    3. **Stops the pipeline** — the gate, `land`, the worktree, the queue. The
       other two doors measure an effect on a player and a loop defect has
       none, so without this door `area:workflow` falls to `P3` while "`land`
       is wedged" outranks nearly everything in `P1`. It enters through the
       gate like the others.
- **The rungs below `P1`.** `P2` — reachable in normal play, with a
  workaround (the game stands). `P3` — a corner case, cosmetic, or an
  owner-only surface: admin, monitoring, limited-bot, docs, tooling. `P0` is
  unchanged: hand-set only, never written or cleared by a script.
- **`Priority` is no longer milestone-only.** "A band means a milestone, and
  nothing else" is **amended, not extended**. On a residue row `Priority` is a
  classic hand priority with all four values, none capped, and board-wide
  `P1` reads _critical track **or** the owner says now_. This is a partial
  return to the field's original rationale in `docs/agents/issue-tracker.md`
  ("the maintainer flags the few that matter now"), which this ADR had
  narrowed to milestone. The alternative — a `P2` cap on the residue, keeping
  `P1` single-meaning — was put and declined: the owner wants the override.
- **The write rule and the default.** No `## Band` line → the band is the
  default computed from the labels; a `## Band` line present → it is the
  truth, always. A hand ruling travels as a `## Band` section in the issue
  body (`P1 — <reason>`), never as a hand-typed board value: the board field
  is the OUTPUT of `backlog:triage --write`, and the board stores a value, not
  its author, so a script could not tell its own default from a ruling. The
  source that reads the line is `user-decision`. The default is deliberately
  coarse — the hand corrects it:
    - `user-report` → `P1`
    - `bug` + `area:mechanics`, `area:game-bot`, `area:ui-ux` or `area:cards`
      → `P2`
    - `bug` + any other area → `P3`
    - `enhancement` → `P3`
    - `prd` → no default, listed only
    - `P0` → never written by the machine

    The machine cannot tell "`land` is broken" from "a scorecard column is
    crooked": both are `bug` + `area:workflow`, both default to `P3`, and the
    first is exactly the row a `## Band` line promotes through door three. The
    sibling slices of PRD #4207 build the rule; this ADR states it.

- **The band is derived, not written in code.** `targetBand()` becomes: the
  position of the Target among the NOT completed Targets that carry a
  `priority`, in `priority` order. Today: metagame → `P1`, cube → `P2`,
  `format-premodern` → `P3`; every other `set-*` / `format-*` row has
  `priority: null` and lends no band — which also ends the undifferentiated
  `P3` that held the premodern pool beside every other set and format. The
  `tier1-*` lists stop lending `P1` (they are subsets of the metagame).
- **`completed` is computed, never typed**: the three conditions of the gate
  (playable, Coverage Invariant, Bot-play), printed by one status command. When
  the metagame turns `completed`, the next `backlog:triage --write` lifts the
  cube to `P1` and the pool to `P2` with no code change.
- **Umbrellas are named after their Target, not their band** ("Grammar Rules —
  premodern-metagame"); the umbrella's board value follows its Target and the
  children inherit it as they do today, so a band shift re-parents nothing. A
  gap that serves several Targets lives under the strongest one not completed.

This is a small build (registry-derived band, the status command, the umbrella
rename) and it goes BEFORE the re-banding of the stale roots, so the roots are
not banded twice. The re-banding itself is one owner session over the ~20 root
issues that lend a band by inheritance, then `backlog:triage --write`; the
residue (240 issues on 2026-09-20) is ruled by `## Band` lines in batches
(issue #4202), in parallel, and blocks nothing — the default fills the rest.

### The umbrella governs the band — Amendment II (issue #4371, PRD #4373)

Band inheritance (issue #3212) took the STRONGER of a child's own board
`Priority` and its umbrella's, never demoting. **Amended**: the umbrella's
value governs whenever the umbrella carries one, demotions included; a child
with no prioritised umbrella competes on its own. `effectivePriority` is the
one definition — `queue:plan`, the dashboard's depth line and `land`'s origin
band all read it — and there is no second derivation to disagree with it.

Why. The umbrella is the ruling the owner maintains: one row, re-read every
time the plan changes. A child's own value is set per slice, usually at
filing time, and rots there; under "stronger wins" every such slip became a
board-wide override nobody ruled on again. Measured on the live queue the day
it shipped (2026-09-22): 291 of 451 `ready-for-agent` issues sat under a
prioritised umbrella and had their own value made inert; 8 changed band, all
demotions — five hand-marked `P0` under a `P1` PRD, the exact shape that
filed the issue — 0 lifted; the first 81 queue positions did not move.

Consequences for the rules above. **A `## Band` line governs on a residue
issue with no prioritised umbrella** (§ The write rule and the default, door
three): on a slice it orders the slice INSIDE the umbrella's turn and moves
the band not at all — the sentence "a `## Band` line present → it is the
truth, always" is true of what `backlog:triage --write` writes, and of the
queue band only where no umbrella rules. The umbrella's own value "follows
its Target and the children inherit it" now reads literally: they inherit it
whatever their own row says. _(The order in the rest of this paragraph is
superseded by Amendment XV.)_ A new key sits between the band and own
priority: **standalone before slice** — inside one band an issue with no
umbrella leads the children of an umbrella that landed in the same band,
because `P0` on a lone issue points at that issue and nothing else. The
order the owner enumerated: no umbrella + `P0` · umbrella `P0` + `P0` ·
umbrella `P0` + weaker · `P1` with no umbrella · umbrella `P1` + … , with
`bug` below all three priority keys. `P0` stays hand-set and unwritten by
any script; a hand-set `P0` on the umbrella is how a family is put first.

Not changed: one level of inheritance; `P3` strictly above unprioritised
(issue #4051); the residue's causes; the labels default.

### v2 is Commander — Amendment III (grilled 2026-09-24)

The Long term above named v2 "constructed formats beyond premodern (pauper,
legacy, vintage, modern, …)" and put multiplayer for three or more players
"after v2, ordered but unplanned". **Amended**: v2 is **Commander**, and
multiplayer moves inside it. Concretely, v2 opens when `format-premodern` is
`completed` (unchanged) and is the fourth Target in registry order:
`commander-staples`, a name-list Target (EDHREC's most-played cards, cut to a
list when the term opens — the count is decided then, not here), with the
non-card work the Target drags in, in this internal order:

1. the Commander **Game Variant** at two players — Command Zone, commander
   tax, Commander Damage, the **Commander Profile** family (Brawl, Duel
   Commander) and the Formats that map to it;
2. the engine at N players in the Standard Variant — Free-for-All
   (CR 806), players leaving the game (CR 800.4), the Bot under **Paranoid
   Reduction**;
3. EDH at three or more players — the `edh` Profile over that engine, the
   **Focus View** / **Mosaic View** board.

The other constructed formats (pauper, legacy, vintage, modern) become v3:
each is one more Target List over the same grammar and no rule change, so
they are cheap whenever they come; Commander is cards PLUS two deep rule
changes, and it is the most-played format by a wide margin — the diffusion
value sits there. Terms in `GLOSSARY.md`: **Game Variant**, **Commander
Profile**, **Command Zone**, **Commander**, **Command Slot**, **Color
Identity**, **Commander Damage**, **Paranoid Reduction**, **Focus View**,
**Mosaic View**.

### A filed issue inherits the band it was born of — Amendment IV (issue #4928, 2026-10-01)

"`P0` … never written or cleared by a script" (§ Bands follow the Targets,
and Amendment II) is **amended by one exception**, at the owner's ruling. An
issue a `/next-ticket` session files while working issue N takes N's band:
`bun run issue:inherit-band <N> <new>`, run straight after the issue is
created. Examples are an abort prerequisite, or a follow-up split off an
acceptance criterion the PR cannot meet. The shape that prompted it: issue
#4917, split out of P0 issue #4896, sat unprioritised until the owner set it
by hand.

The script COPIES a band; it never derives one. The value is N's effective
band — the `originBandOfIssue` read, once also what `land` handed to
`gaps:sync --band` — so a `P0` it writes is always a `P0` a human set on N
or on N's umbrella. It refuses to overwrite a band already set, and it never
clears one. Every other script still never writes or clears `P0`.

### A gap's band is its Target's — Amendment V (issue #5871, 2026-10-18)

The origin band of issue #4158 — `gaps:sync --band P0`, the band of the
work that triggered the run, overriding the computed Target band for every
gap the run created or found homeless — is **retired**. `housekeeping`
passed it for a whole batch when any PR of the batch closed P0 work, so one
P0 PR in an hour filed that hour's long-tail grammar gaps under the P0
umbrellas, and "nothing moves out of P0" kept them there. Now "`P0` is
hand-set only" holds without exception for the filer: a gap's parent is the
umbrella of the Target its cards serve, `gaps:sync --band` is refused, and
no post-merge step derives a band. `issue:inherit-band` (Amendment IV) is
untouched: it copies a human's band onto an issue a human-directed session
files, which is not a computed gap.

### The metagame's Hand Tail is closed — Amendment VI (issue #6085, 2026-10-19)

_Superseded by Amendment IX (issue #6676): the metagame completes on
`playable`._

The v1 gate's first clause (§ The v1 gate) admits a Hand Tail declared by
name. The issue #3838 grill tightened it for `premodern-metagame` to
**100% `ready`** (`completion: "ready"`, issue #4519), so every hand-written
card counted as missing. The owner's ruling of 2026-10-19 (on issue #4601,
the wave's exit) sits between the two:

- **Green = `ready` ∪ the hand-written cards that exist today.** The 29
  metagame cards that were hand-written and not `ready` on 2026-10-19 are
  named in the row's `closedTail` (`data/targets.json`). The measure that day:
  258 of 310 playable, 52 owed.
- **No new hand-written card.** A card written by hand later is not in the
  list, so it still counts as missing. The cards still owed close only
  through grammar: the Target stays floorless, like `ready`. A below-floor gap
  owes a `grammar` claim, and a `hand-tail` claim or marker never settles a
  card.
- **The list only shrinks.** A `closedTail` name that resolves outside the
  Target throws, and one no longer hand-written (retired once `ready`) is a
  Coverage Invariant red asking to drop it.

The mechanism is a third completion mode, `closed-tail` (`isFloorless` in
`scripts/lib/targets.ts`), not a special case for one Target. Clauses 2–4
are unchanged.

### A workflow bug is P0 — Amendment VII (issue #6902, 2026-10-25)

At the owner's ruling, a second exception to "`P0` … never written by a
script": an open issue labelled both `bug` and `area:workflow` takes `P0` on
the board the moment it carries both labels. `.github/workflows/issue-band.yml`
runs `bun run issue:workflow-band <N>` on every `labeled` event. The script
raises a lower band and never lowers or clears one. Of the two exceptions,
this is the only one that DERIVES a band, and it derives exactly one value.

The night of 2026-10-24 showed why. Issue #6795 (the dispatcher never ran a
`land-failed` repair) and issue #6897 (a P1 losing its files to P3 picks) were
pipeline bugs, and each held the queue for hours behind work of a lower band.
A pipeline bug costs every issue behind it, so no feature band outranks it.

### A declared tail card owes no claim — Amendment VIII (issue #7095, 2026-10-27)

Amendment VI kept the Target floorless for every card, the 29 `closedTail`
cards included, so each gap one of them held owed a `grammar` claim however
few corpus cards carried it. For a protocol card the Effect Script cannot
express, that claim is an issue no Grammar Rule closes: Doomsday's gap
(a library + graveyard pick whose second count derives from the first, and
an exile of the complement of both) is carried by Doomsday alone, so its only
closing rule is an Op named for one line (issue #1917). The owner's ruling of
2026-10-27:

- **A `closedTail` card is Hand Tail by the list itself.** `coverageVerdict`
  settles it `hand-tail` with no claim, and `enforcedCardIds` /
  `floorlessCardIds` leave it out, so `gaps:sync` files no Grammar Gap for it.
  A quarantined tail card is settled the same way: the list is its claim.
- **The rest of Amendment VI stands.** A card outside the list is still owed
  a `grammar` claim for every gap, below the floor or not; the list still only
  shrinks; a tail card that compiles `ready` is still retired.
- A tail card's gap still counts toward its key's corpus leverage, so a gap
  that other cards also hold is filed for them.

### The metagame completes on playable — Amendment IX (issue #6676, 2026-10-28)

The owner's ruling (grill of 2026-10-24, confirmed 2026-10-28) reverses
Amendment VI. `premodern-metagame` is complete when every card of its 25
lists is **playable**, `ready` OR hand-written: `completion: "playable"`, the
mode every other Target uses, and `closedTail` is dropped. Those cards exist
and play. Grammar growth is the pool Target's job (the frame backlog,
`oracle:report --frames`, issue #6632), not the job of one-card issues on
cards that already play.

- **The measure** (base `8aca6581d`, 2026-10-28): 310 of 310 playable. 301
  are `ready`. The other 9 are hand-written: Animate Dead, Decree of Justice,
  Doomsday, Frantic Search, Lim-Dûl's Vault, Mana Short, Price of Progress,
  Shallow Grave and Standstill. The 24 October count of 297 was taken while
  13 cards had no definition at all. Twelve of them are `ready` today, and
  Lim-Dûl's Vault is a protocol card.
- **Amendment VIII's list clause has nothing left to read.** With no
  `closedTail`, a tail card is settled by its own `hand-tail:` marker. Animate
  Dead, Doomsday and Lim-Dûl's Vault carry one.
- **Bot-play stands at one card.** The same pass re-measured the sweep: 307
  of 310 cards `played`. Meddling Mage is now played, after the search learned
  to answer an as-enters name choice. Phyrexian Dreadnought is covered by a
  `must` Test Position, and Misdirection is harness-bound. Teferi's Response
  is the one `bot-play` red left. It is a valuation gap, not a reach gap: the
  Bot holds a counter rather than save a land, and Counterspell and Mana Leak
  share the class. The owner accepted the promotion with it open, and issue
  #7337 tracks it under the cube's Bot Gaps.
- **The Target leaves the ranking.** A completed Target keeps its row and is
  still measured, but it has no `priority`, so it no longer ranks Grammar
  Gaps (§ Format Tiers). `vintage-cube` takes priority 1. The integer 2 is
  left open, because the owner will decide later whether a `modern-metagame`
  Target takes it. `format-premodern` keeps `priority: 3`. Bands follow the
  ORDER of the ranked Targets (`rankTargetBands`), not the integer, so until a
  Target takes 2 the cube lends `P1` and the premodern pool lends `P2`. The
  metagame's umbrellas stay in `BAND_UMBRELLAS` and lend nothing.

### A grammar gap on a playable card lends no band — Amendment X (issue #8945, 2026-11-08)

The owner's ruling (2026-11-08, after PR #8940): the twelve
`[Cluster] grammar: vintage-cube tail` claim holders (issue #8493 – issue
#8504) "are not needed to make vintage cube playable, only to widen the
grammar". Amendment V still holds — a gap's band is the band of the Target its
cards serve — but a **hand-written** card is already served: it plays. So a
`grammar` gap's band is computed over its reached cards **minus the
playable ones** (`gapCardBand`, `poolOracleIds()`; `claimedCards` drops them
for `backlog:triage`). One whose ranked cards are all playable takes
`LOWEST_RANKED_TARGET` explicitly, its family's fallback umbrella (Grammar
Rules — format-premodern, issue #4094), so `planMove` moves an existing issue
there and a cluster's band-raise votes that band.

- **Only `grammar`.** A quarantined card (`mechanic`, `scenario`) is not
  playable; a playable card the Bot ignores (`bot`) still blocks its Target's
  Bot-play clause; a `hand-tail` card is unparsed and unwritten. Their bands
  are unchanged.
- **The Coverage Invariant is unchanged.** A playable card's above-floor gap
  still owes its claim (`gap-pending`); only the claim's band moves.
- **`(op) › <Op>` keys** reach hand-written Op users by construction, so the
  Op-census grammar gaps fall to the fallback too — the same rule.

### A Bot fault is P0 — Amendment XI (issue #9000, 2026-11-09)

The owner's ruling (2026-11-09, PRD issue #8998): a Bot that freezes a vs-AI
game is a blocking defect class. The server files each fault itself
(`convex/botFaultReport.ts`) labelled `bug` + `area:game-bot` + `bot-fault` +
`ready-for-agent`, and `issue:workflow-band` raises `bug` + `bot-fault` to `P0`
exactly as it raises `bug` + `area:workflow` — same `labeled` trigger
(`issue-band.yml`), same never-lowers semantics. No third script writes `P0`.

### A user Bug Report is P0 — Amendment XII (issue #9013, 2026-11-12)

The owner's request (issue #9013): a Bug Report filed from the in-app button
waits for the owner at the top of the board, never behind a `P0` or beside every
other `P1`. `convex/bugReports.ts` files it labelled `user-report` +
`needs-triage` (never `ready-for-agent`), and `issue:workflow-band` raises an
open `user-report` issue to `P0` — the third `P0` writer rule, after
`bug` + `area:workflow` (Amendment VII) and `bug` + `bot-fault` (Amendment XI).
The rules are now ONE table (`scripts/lib/p0-label-rules.ts`): the script plans
from it and `issue-band.yml`'s `if:` is checked against it by
`scripts/__tests__/p0-label-rules.test.ts`. Same `labeled` trigger, same
never-lowers, read-back semantics; `backlog:triage`'s `P1` default for
`user-report` is untouched and never overwrites a `P0`. (The issue named this
"Amendment X"; X and XI were taken, so it is XII.)

### The owner sets the band, the tree mirrors it — Amendment XIII (issue #13737, 2026-12-20)

The owner's ruling (2026-12-20): "gestisco io manualmente la priorità di issue
di primo livello". The board's `Priority` is a hand ruling on **top-level**
issues only, and no rule computes one:

- **Retired**: the registry-derived band (§ Bands follow the Targets,
  `backlog:triage`, its `## Band` line and its residue), the inherited band of a
  filed issue (Amendment IV, `issue:inherit-band`), the Target-keyed gap
  umbrellas and their `P0` slot (Amendments V and X, the band-raise of a Gap
  Cluster), and every `P0` writer — the label rules of Amendments VII, XI and
  XII (`issue:workflow-band`, `issue-band.yml`), the health-red `P0` and the
  release issue's `P0`.
- **The mirror**: `gaps:sync` (and `bun run priority:mirror` by hand) copies
  each open top-level issue's `Priority` onto every open descendant, at any
  depth, and clears it where the root has none. It reads the whole board and
  the whole open-issue tree first and writes nothing on a partial read: a
  missing value read as "none" would clear real ones.
- **One umbrella per gap kind**: grammar, Ops, Bot Gaps, Hand Tail, Scenario,
  Migration — the umbrellas the partition had left open. The owner rules each
  one's `Priority`.
- **Unchanged**: `queue:plan` reads `Priority` as the pick's zeroth key, an
  open parent governs its child at pick time (Amendment II), a blocker competes
  in the band of what it blocks, a waiting `P0` reserves; `prd:copy` carries
  the original PRD's value to the copy.

### One active Target — Amendment XIV (issue #14056, 2026-12-24)

The owner's rulings of 2026-12-22:

- **One active Target at a time**: the one row of `data/targets.json` with a
  `priority` and `enforced: true`. After the Vintage Cube swap it is `set-blb`.
  `vintage-cube`, `modern-metagame`, `format-premodern` and `set-apc` lose
  priority and enforcement; every row stays registered as a measure. This
  replaces the multi-Target order (§ Milestones, Amendment IX's open integer
  2, ADR 0175).
- **No issue for a playable card.** `gaps:sync` creates a gap issue only when
  the gap reaches a card of the active Target that is neither `ready` nor
  hand-written; an issue already filed still reconciles. The Coverage
  Invariant asks a claim of the same cards only. A hand-written card migrates
  if a rule written for other cards happens to cover it: a `hand-tail:` marker
  on a `ready` card still reds, a gap that climbed to the floor does not.
- **Grammar vs Hand Tail, every Target.** A construct shared by 3 or more
  unparsed corpus cards, partial benefit included, is grammar; Hand Tail is
  only the rest. `gaps:sync` counts the near-exact gap key and cannot see the
  construct, so whoever cuts the tickets decides, and a `grammar` claim on the
  key records it (`/new-card`, `/new-set`, `/cluster-gaps`).

### Bugs first inside each priority — Amendment XV (2026-12-24)

The owner's ruling, which replaces the order enumerated in Amendment II (issue
#4371), where `bug` sat below every priority key: **`P0` bugs · other `P0` ·
`P1` bugs · other `P1` · `P2` bugs · other `P2` · `P3` bugs · other `P3`**,
whether or not an issue sits under a PRD.

- The **standalone before slice** key is retired.
- A child's own value only orders the slices of one umbrella.
- **Unchanged**: an open parent's `Priority` governs its child, a blocker
  competes in the priority of what it blocks, and a ruled-on issue leads an
  unprioritised bug.

### Format Tiers

What a player is told about a format is derived from the Target registry,
never set by hand: **Supported** (its Target is `completed`), **Beta** (a
registered Target at 85% playable or more — "Beta — N of 542 cards"),
**Experimental** (everything else). At launch: Premodern Supported, Vintage
Cube Beta.

### What is NOT fixed here

**The numbers of the medium and long term.** The clause census puts the
premodern pool near 45% `ready` at 800 rules, and 72% of blocking clause shapes
match no known verb rule: the lever past that point is unknown. This ADR
therefore gives `format-premodern` a gate of SHAPE (`completed`, as above) and
no number. It is amended — a dated section in this file, not a new ADR — at the
2026-10-19 revisit or when the effect-verb lever is identified, whichever comes
first.

### Re-measure

Every two weeks from 2026-10-04, with the existing commands
(`oracle:report --targets`, the grammar/card PR count, the whole-Target Bot
sweep), as a comment on issue #3854 (closed; it stays the roadmap's log). A block of more than two days on the critical track waiting for the
owner slips the forecast by as much, declared at the next re-measure.

## Consequences

- The board says what the roadmap says: reading `P1` is reading the short
  term. The price is that a PRD the owner cares about but that is not on the
  road (Shortcut, replacement ordering, Preparation) loses its band and must be
  argued back in by a `## Band` line (the `user-decision` source).
- Completing a Target is an operation (`backlog:triage --write`), not a
  re-planning session.
- The v1 promise is narrow by construction — Premodern, a Bot that plays every
  card — and every other format wears its tier until its Target completes.
- A Bot that plays every card badly would pass the gate. Accepted: the
  strength loop has no corpus to set a threshold from, and ADR 0138's number
  is printed from the first Promotion on.
- Pool completeness remains the differentiator against permissive parsers, but
  it is now explicitly a medium-term claim with no date.

## Alternatives considered

- **A literal "zero ignored" Bot gate.** Unreachable by construction (the
  harness-bound cards) and it would spend valuation fixes on artefacts of the
  sweep's one position.
- **Waiting for 2026-10-19 to write this with v2's numbers.** It would hold the
  short term — which IS measurable — hostage to the term that is not.
- **An exit threshold as a pool `ready` percentage.** The charting-time idea;
  superseded once v1 became a Target List and the two gap sets proved disjoint.
- **Band-named umbrellas kept, children re-parented at each shift.** Dozens of
  edits per shift for no information the Target name does not already carry.
- **A `Wave` or milestone field on the board.** Rejected by issue #3851 and
  again here: the band already is the milestone.
- **A parallel urgency axis for bugs (a second board field).** Rejected for
  `Wave`'s reason: `Priority` is the zeroth key of `queue:plan`, and two
  meanings on one key make the planner arbitrate a comparison nobody defined.
  A bug earns its band through the v1 gate instead.
- **A `P2` cap on the residue**, keeping `P1` single-meaning. Put and
  declined (§ Bands follow the Targets): the owner wants the override.
