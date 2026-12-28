# A scenario spec carries its stack: the position is declared, not replayed

_Dated (2026-11-08, issue #8726): repo paths named below that no longer exist (path retired): `convex/gre/ai/verdicts/journal.ts`, `src/lib/ai/stack-journal.ts`._

## Status

accepted (2026-09-12, verdict-quiz design session; PRD #3397, issue #3513)

amended 2026-09-13 (issue #3515): decision 8 is lifted — a spec carrying a
stack IS loadable into a live game. See below.

## Context

`ScenarioSpec` (`convex/debugScenarioSpec.ts`) describes a BOARD. Until this
record it had no stack, so a decision taken with anything in flight could not
be written down — and that is most of the decisions worth judging. The verdict
quiz exists to file a human's judgement on one Bot decision (ADR 0124), and the
interesting ones are responses: hold priority over your own spell, answer the
opponent's.

Issue #3480 answered that with a RECORDER. `convex/gre/ai/verdicts/journal.ts`
plus `src/lib/ai/stack-journal.ts` keep the board as it last stood with an
empty stack, plus the moves taken since, and the lowering replays them as a
`setup` walk. The mechanism is sound; its coverage is not. The browser journal
is fed from exactly one call site (the vs-AI driver), so it sees the Bot's
moves and no human's — and this engine hands priority to the NON-caster once a
cast commits, so essentially every live response window contains at least one
move the journal never saw
(`docs/findings/3480-human-moves-never-reach-the-stack-journal.md`). Two real
refusals, both from live play:

```
the journalled walk rebuilt a different stack — in play [opp Powder Keg spell], on the rebuild []
the journalled walk rebuilt a different stack — in play [me Rishadan Port ability:rishadan-port-ability-2 | opp Impulse spell], on the rebuild []
```

The journal's own doc argues, correctly, that a stack cannot be INVERTED: you
cannot derive the board as it stood before the spell was paid for, because
there is no event log and `manaCommitted` is a bare boolean with no attribution
to the spell it paid for. That argument is about inversion. It says nothing
about DECLARING.

## Decision

**A `ScenarioSpec` carries an ordered, bottom-up `stack` of declared objects,
and `specFromState` lowers a live stack into it.**

Declaring is not inverting. What is lowered is the LIVE board — mana already
spent, card already out of hand, every cast trigger already on the queue — with
the objects in flight NAMED. Nothing is walked back, so the impossibility the
journal established is not contradicted; it is sidestepped.

1. **A top-level array, not a `zone: "stack"` on `ScenarioCard`.** An activated
   ability on the stack is not a card: its source permanent is already on the
   battlefield, and a second `ScenarioCard` naming it would build a second Port
   and make every by-name battlefield match ambiguous. The array's ORDER is the
   LIFO semantics (CR 608.1) — index 0 is the bottom.

2. **Two kinds ship: `spell` and `ability`.** A `trigger` needs a `GameEvent`
   vocabulary the spec does not have, and is a later slice. It needs no special
   case to stay out: `placeTriggersOnStack` always writes `triggerEvent`, which
   the residue rule below refuses. (Amended by issue #3516 — see the amendment
   at the end: a third kind, `trigger`, ships with that vocabulary.)

3. **Targets are a full list, and the index is load-bearing** (CR 608.2b,
   `illegalTargetSlots`, `{ target: N }` in an Effect Script). Four shapes:
   permanent by name and seat, player by seat, another stack object by its
   INDEX in the same array, graveyard card by name and seat. `hand-card` is
   never a real announced target (issue #1101), so it is unrepresentable rather
   than refused.

4. **A reference carries `nth`** — the position of the intended object among
   the same-named ones in that zone. `resolveCombatants`' consuming convention
   (a repeated name names a second instance) is deliberately NOT borrowed here,
   for two reasons: it cannot express one spell naming the SAME object in two
   slots, which CR 601.2c expressly allows ("if the spell uses the word 'target'
   in multiple places, the same object or player can be chosen once for each
   instance" — the Plague Spores case, whose CR 608.2b example is about those
   slots' resolution-time LEGALITY, not the permission to pick them), and with
   two same-named permanents
   — one damaged, one not — it resolves to whichever is unconsumed, which is a
   different board with an identical candidate list.

5. **A `spell` reference points at a LOWER index than its own.** You can only
   target what is already on the stack.

6. **The rebuild writes `stackSourceId` with the engine's own rule**,
   `triggerSourceId ?? item.id` (CR 113.7a): an activated ability's stack item
   borrows its source permanent's battlefield id, a trigger's is fresh. Getting
   this wrong loses Tishana's-Tidebinder-class effects silently, so the rule is
   written rather than guessed, and the item itself is built by the engine's own
   `buildActivatedAbilityStackItem`.

7. **Fail closed, per item and per field.** `StackItem` is `CardInstanceState`
   plus ~45 announcement fields. An allowlist names what the spec carries or the
   rebuild re-derives; anything else PRESENT is reported naming the item and the
   field (`isCopy`, `kickerPayments`, `chosenModeId`, `castCopySnapshot`,
   `sourceLki`, …), and the WHOLE stack is then withheld. A partially described
   stack is not a smaller loss than none: it rebuilds a position that looks
   complete, and its candidate list can match the live one move for move while
   the board differs — the argument `COMBAT_DROPPED_PREFIX` already makes.

8. ~~**A spec carrying a stack is NOT loadable into a live game.**~~
   **AMENDED by issue #3515: it is.** The refusal read "the objects were never
   announced, so no payment, target window or cast trigger behind them exists"
   — but each of those is SPENT by the time the objects are in flight, so what
   the spec describes is the board AFTER the announcement, which a live game
   continues from exactly as it continues from a response window it reached by
   play. `assertLoadableIntoLiveGame` now refuses only `hiddenHand`; a second
   assertion over the BUILT position (`assertLiveGameCanContinue`) refuses a
   board nobody can ACT in. It asks `computeExpectedInput` — the engine's own
   authority on who is owed a decision (ADR 0047) — rather than listing phases:
   the `MULLIGAN` phase grants no priority at all (CR 117.3a), and a combat
   whose turn-based action is unconfirmed is refused exactly when the mutation
   that would confirm it is closed to everybody (CR 508.1 — the attack
   declaration needs the ACTIVE player holding priority; CR 509.1 — the block
   declaration needs to BE the expected input, which an attacker-less combat
   never makes it). A position a seat can confirm out of is strange, not
   frozen, and loads.

## Consequences

- The stack journal loses its reason to exist. Keeping both would leave two ways
  to lower a stack and a `lowerDecision` that picks between them — and the
  less-travelled branch is the browser one, which is where the journal is
  already blind. It is retired in the next slice (issue #3514).
- `castOffSorceryTiming` (CR 601.2 / 307.1, issue #2473) is lowered rather than
  re-derived. It is an ANNOUNCEMENT-time snapshot, and the board a targeted cast
  commits on is not the board it was announced on — so recomputing it from the
  rebuilt position answers a different question. Every instant cast into a
  response window carries it, so a residue rule that refused it would refuse the
  whole class this field exists for.
- A spell in flight and a same-named card in `cards` are TWO objects. The spec
  names cards, never instances, and the builder creates a fresh instance for a
  stack entry rather than consuming a `cards` one. This is the ordinary position
  — a caster still holding a second copy of what they just cast — and
  `specFromState` produces it verbatim, so a name-collision rule would be a
  round-trip failure rather than a guard.
- A `sacrifice`-cost ability whose source has left the battlefield is refused:
  the spec describes an ability BY its source, and there is none to name
  (CR 608.2h). So is a snapshot that has drifted from its still-present source,
  which the spec has one entry for, not two.
- `stack` joins `combat`, `manaPool`, `restrictedMana` and `continuousEffects`
  as `preserved` in the admin form and excluded from the LLM generator: it
  cross-references the card list by name and seat, and one entry points at
  another by index. It is captured or hand-written, never typed.

## Alternatives rejected

- **Keep replaying (issue #3480's journal, widened).** Fixing the coverage hole
  means feeding the recorder from every move site on the client — and the
  recorder can only ever be as complete as the surface driving it, which is a
  browser hook, not the engine. The gap is structural, not a missing call.
- **Seed the stack by re-running the moves through the engine at build time.**
  The same objection `seedDeclaredCombat` answers (ADR 0070 §4): the board being
  rebuilt is a CAPTURED one that already carries every consequence of the cast,
  so replaying the move applies them a second time and builds a position that
  never existed.
- **Invert to the pre-cast board and replay forward.** Impossible, for the
  reasons `verdicts/journal.ts` records: no event log, and `manaCommitted` is a
  bare boolean.

## Amendment: the third kind, and what a `GameEvent` costs to name (2026-09-13)

Issue #3516 added `trigger`, the kind decision §2 deferred. What it needed was
the EVENT vocabulary, and the measurement that justified building one: on the
issue #3480 protocol (robots vs erhnamgeddon, six games, seeds 1..6, 60
iterations), trigger fields blocked **111 of 423** decisions with a stack —
26.2%, the largest single share in the blocker table.

Three decisions, all following the ones above rather than extending them.

1. **The event is lowered WHOLE, or the trigger is refused.** A trigger's
   resolution reads its event at four sites — the CR 603.4 intervening-if
   re-check, `resolve(ctx, event)`, `$event.<field>` refs through
   `EVENT_FIELD_REGISTRY` (ADR 0049), and the branch guard in `resolveTopOfStack`
   that requires an event at all. "How much of the event does a trigger read"
   therefore has no safe partial answer: a subset is a board nobody played.

2. **Every field of every `GameEvent` member is classified**
   (`gre/triggerEventVocabulary.ts`): `scalar` (no identity in it — an amount,
   a phase, a type line, a card definition id), `player`, `object`,
   `objectList`, `target`, or `residue`. The table is a mapped type over the
   union with `-?` on each member's keys, so a new event member needs a row, a
   new FIELD on a member needs a cell, and `tsc` reds on either — the same
   "structurally impossible to drift" shape `PERSISTED_OPTIONAL_KEYS` has.

3. **An object an event names travels by ZONE, name, seat and `nth`** — wider
   than an announced target's four shapes, because an event names objects an
   announcement never can: the creature that just died (a graveyard), the card
   just discarded, the spell being cast (the stack). Three things are refused
   rather than approximated: an object in no zone the spec describes (a TOKEN
   that has ceased to exist, CR 111.7 — including one still lingering in a
   graveyard before the CR 704.5d sweep, which a rebuild would sweep away), a
   face-down object (CR 708.2), and an opaque hidden-hand placeholder.

What stays out, and is now counted rather than assumed: a trigger whose SOURCE
is not on the battlefield (a dies / leaves-the-battlefield trigger, sourced
from last known information — the spec has one `cards` entry per card, not one
per object CR 603.10 remembers), a `triggerEventBatch` (CR 603.3b), and
`sourceLki`. Each is a named blocker field in the sweep.

Amended by issue #12013: a self dies / leaves-the-battlefield trigger whose
source is a face-up card in a graveyard or in exile now lowers, naming that
card as `source: { zone, seat, nth }`. The card's own entry carries the
last known `countersAtLeave` the item spreads. A source in a hidden zone, a
face-down exiled card, or a token stays a blocker
(`trigger-source-not-on-battlefield`).

Amended by issue #12014: an evoked permanent's enter triggers lower. The
permanent's `evoked` marker (CR 702.74a) is a `ScenarioCard` field, so the
trigger items that spread it are compared against it like any other clone
key. A `trigger` entry also carries `additionalSacrificeSnapshot` when its
source is a card in a zone that no longer holds one. This is the saved shape:
the save codec keeps the snapshot on a stack item (`compactStackItem`) but
drops it from a permanent (`compactCard`), and the trigger's resolution reads
the snapshot on the item. A trigger whose source still holds a snapshot keeps
being compared on it, and a cast trigger sourced from its spell on the stack
spreads the spell entry's own snapshot instead.

One fail-open closed in the same pass: `pendingTriggerBatch` — simultaneous
triggers parked off-stack while their controller orders them (CR 603.3b) — was
a `dropped` note, so those positions rebuilt with the triggers simply gone. It
is now a `stack-not-lowerable` blocker beside `pendingCast` /
`pendingActivation`, which is what `midFlightPaymentBlockers` becoming
`offStackObjectBlockers` records.

## Amendment: the top object's resolution checkpoint (2026-11-03)

Issue #5525 closed the one structural refusal the declared stack kept:
`stack-mid-resolution`, fired on any object partway through resolving
(CR 608.2). Every Bot answer to a Pending Choice raised during a resolution —
a sacrifice, a discard, a tutor pick, a may-pay — sat behind it, and those are
the decisions where the Evaluation's preference is cheapest to judge.

Three decisions, following the ones above.

1. **The checkpoint is declared; the Pending Choice is REPLAYED, never
   declared.** The top entry gains `resolution: { step, collected? }` —
   `StackItem.resolutionStep` and `collectedChoices`, nothing else. The engine's
   own resume contract is "re-run the checkpointed step, which reads its answer
   from `collectedChoices` or re-raises the same choice", so
   `buildStateFromScenario` seeds the pair and calls `resolveTopOfStack` on the
   finished board: the choice regenerates with its live candidate list on
   reassigned ids, and `different-decision` proves the round trip move for
   move. A `PendingChoice` has some fifteen fields and a kind taxonomy; a second
   schema for it would drift. A checkpoint that resolves THROUGH instead of
   re-suspending throws — a different position under the same spec.

2. **A collected answer is classified by its binding's FAMILY, never by its
   value.** The store is flat `string[]`, and an instance id is a plain numeral
   (`allocInstanceId`): "2" is a power or the second object allocated, so no
   value-level rule is fail-closed. `gre/resolutionCheckpoint.ts` reads the
   family off the script's own declarations (`bindingDeclarationsOf`, the
   authority the static validator types refs with): a `picks` binding is
   instance ids, a `snapshot` has player ids at its controller and owner
   slots and an object id at its id slot, `number` / `boolean` are scalars.
   The implicit `$source` / `$host` are snapshots. Every id travels as the
   event vocabulary's `ScenarioEventValue` (`object` by zone, name, seat and
   `nth`; `player` by seat), with one widening: a spell's `$source` names the
   resolving object ITSELF, a self-reference the event ports refuse, resolved
   to the item's own index at both ends.

3. **The residue is a `stack-not-lowerable` blocker named by field, not a
   kind.** `pendingChoices` — a choice with no checkpointed object behind it (an
   imperative `resolve()` body re-runs whole on resume, CR 608.2; a stackless
   entry choice); `resolutionStep` — a checkpoint on a non-top object or with
   no choice of its own outstanding; `collectedChoices:<key>` — an answer whose
   key names no declared binding (an Op's fixed choice id such as
   `dig-to-hand`, the scry's `order-top-<item id>`, an ambiguous name) or an
   object the spec cannot place. `stack-mid-resolution` retires; its name is
   never reused (the frozen-union rule in `lowering.ts`).
   A suspended TRIGGERED ability always refuses today, through
   `abilityResolutionRecorded` (not allowlisted — re-recording on resume would
   double-count the per-turn resolution tally), so the checkpoint lowers spells and
   activated abilities; the trigger case is counted under that field.

Measured on the default sweep protocol (mono-red-burn vs channel-fireball, six
games, seeds 1..6, 60 iterations) the corpus is unchanged — 300 of 2322
decisions judgeable before and after, `stack-mid-resolution` 0 on that pair,
which raises no in-resolution choice. The gain is structural: the class is
reachable, and what stays out is counted under the fields above.

## Amendment: an event nothing reads is not lowered whole (2026-11-17)

Issue #9868 narrows decision 1 of the previous amendment ("the event is
lowered WHOLE, or the trigger is refused") to the triggers it protects. That
rule exists for three readers: the intervening-if re-check, an imperative
`resolve(ctx, event)`, and the `$event` reads of an Effect Script. An ability
with none of them resolves to the same board whatever its event carries, so
refusing it over a field it cannot read lost positions the rebuild would have
reproduced — every "whenever a creature you control dies" payoff watching a
TOKEN die, whose `creatureInstanceId` names an object in no zone (CR 111.7).

1. **`abilityReadsTriggerEvent` is the question, asked of the ability**
   (`gre/triggerEventVocabulary.ts`). An intervening-if, `resolve`,
   `resolveSteps` or `modes` makes a reader outright; otherwise the script
   (and `aiEffects`) is walked as DATA for any `$event.` ref string and for
   the two selector sets the interpreter fills from the event
   (`eventAttackers`, `exiledWithSource`). The walk ignores the Op grammar on
   purpose: the only mistake it can make is calling a non-reader a reader. An
   emblem's ability and one the lookup cannot find are readers.

2. **For a non-reader, a field the spec cannot name is left out** of the
   declared event instead of refusing it; the nameable fields still travel.
   The answer is all-or-nothing per ability, never per field: a script that
   reads `$event.card` keeps EVERY field mandatory, because the registry row
   behind a ref is a function and says nothing of which raw fields it reads.

3. **The rebuild check compares an unread event by type alone**
   (`triggerEventFingerprint`): the declared event may legitimately lack the
   omitted fields, and there is no fact in it the resolution could lose.

4. **A census pins the interpreter's event reads.** `triggerEventVocabulary.test.ts`
   counts every `ctx.triggerEvent` read under `convex/gre/`; a new one must be
   taught to the walk before the count moves.

Diagnosed on the way: the `combatPartnerIds` of the second of two creatures
that die together names its partner by the retired combat-record id
(`<id>~left<n>`, CR 506.4, issue #6333), not by the id of the card now in a
graveyard — which is why a nameable card was refused. It stays unnameable, by
design (a card back under its old id is a new object, CR 400.7): omitted for a
non-reader, refused for a reader with a sentence that says what it is. The
combat record itself refused such a decision as `combat-not-captured` until
issue #10120 gave `spec.combat` a `departed` vocabulary: each tombstoned slot
is declared by position (an attacker's `slot`, a blocker's `blocking`), with
`now` naming the card the combatant was so the last-known lookup by its id is
rebuilt (CR 608.2h). The rebuilt slot is a tombstone minted by the engine's own
writer, never the card's id. A departed card the spec cannot name (a library,
the stack, face down, a hidden hand) is still a `combat:` note and a refusal.

## Amendment: the fourth kind, an engine-owned keyword trigger (2026-11-19)

Issue #9875. Rebound's and Madness's reflexive cast-trigger and Warp's delayed
exile (CR 702.88a, CR 702.35a, CR 702.185a) belong to the keyword, not to a
card definition: their stack item carries neither `abilityId` nor
`triggeredAbilityId`, only a marker naming its subject's instance id
(`reboundTrigger`, `madnessTrigger`, `warpTrigger`). It was therefore labelled
`spell`, its marker was in no allowlist, and every decision taken over one was
refused `stack-not-lowerable`.

1. **A fourth kind, `keywordTrigger`: a `keyword` and a `subject`.** No ability
   id to name and no firing event to carry — the item IS which keyword and
   which card. The subject is a `ScenarioObjectRef` in the one zone the
   keyword's resolution looks in (`KEYWORD_TRIGGER_SUBJECT_ZONE`: exile for
   Rebound and Madness, the battlefield for Warp); the rebuild goes through the
   engine's own three builders, which stamp the marker with the rebuilt
   subject's id.
2. **A closed list, admitted by table, never by allowlist.**
   `KEYWORD_TRIGGER_MARKER` is exhaustive over the keyword union; a marker of
   a keyword not in it classifies as nothing and is refused by name. The kind
   has its own EXACT key list, so an announcement field (`targets`, `chosenX`,
   a checkpoint) on one is refused rather than excused.
3. **The subject's flag is card state, and rides the card.** The resolution
   re-checks `reboundExiled` / `madnessExiled` / `warped` on the subject, so a
   declared trigger over a card rebuilt without it would resolve to nothing,
   silently. All three are `ScenarioCard` fields of the same name. (`warped`
   sat in `CARD_STATE_ALLOWLIST` as "spec-keyed" with no spec field behind it.)
4. **Fail-closed on the subject.** One the spec cannot name where the keyword
   expects it — it left the zone, it is face down — refuses the item
   (`subject:<keyword>`), though the live trigger would merely do nothing.
5. **The fingerprint sees the subject and its flag**
   (`trigger:<keyword> subject=… {awaiting}`), for the reason it sees a
   trigger's source and event: seat, name and kind are the lowering's own
   output.

Still out: a delayed trigger not yet fired (`delayedTriggers`), and the cast
window a resolved trigger opens (`reboundCastWindow` / `madnessCastWindow`).

## Amendment: what an activation paid rides its entry (2026-12-14)

Issue #12467. An activated ability remembers what its cost paid (CR 602.2b
applies the casting steps, costs included, to an activation): the permanent
sacrificed as an additional cost (CR 118.8), whose last known
characteristics its resolution reads (CR 608.2h), and the one permanent a
station-shaped `tapOtherFilter` leg tapped (CR 702.184a). Both sat on the
item and nowhere in the spec, so every decision taken over such an ability
was refused `stack-not-lowerable` — every "Sacrifice a …:" activation whose
source stays on the battlefield (Arcbound Ravager, Freyalise Supplicant).
`additionalSacrificeSnapshot` was the largest cause row behind that kind in
the modern sweep (`docs/research/lowering-sweep-modern-round-robin.md`).

1. **An `ability` entry carries `additionalSacrificeSnapshot`**, the same
   value shape a spell's carries, and the rebuild stamps it over the clone:
   the ENTRY's snapshot is the item's, never the rebuilt source's (which
   holds none). A `trigger` entry now carries its item's snapshot whenever it
   has one, not only when its source has lost its own — the rebuilt source
   never holds one, so comparing the two answered nothing.
2. **An `ability` entry carries `costTapped`**: `card`, a zone reference, and
   the last known `lkiPower` / `lkiToughness` once the permanent has left.
   The resolution reads it live while it is on the battlefield, so a record
   without last known values must name it there; with them, `card` is
   identity only, omitted when the spec cannot place it, and the rebuild
   mints an id no object answers to. Declared on any other kind, the
   normalizer drops it and the builder throws.
3. **Snapshot drift compares clone keys only.** The comparison between an
   ability's or trigger's item and its source now reads only the keys the
   source's own entry lowers (`STACK_ABILITY_CLONE_KEYS`) — the one fact the
   spec has a single entry for. Any other key is the item's announcement
   (carried by the entry) or residue the scan already refused by name, or the
   source's own, which its lowering reports. Before this, an item-only key
   such as `grantedSourceCardId` or `sourceLki` was counted twice, once bare
   and once as `snapshot:<key>`. The bare blocker stands, under the issue
   that lowers it.

Still out: drift on a real clone key while the ability waits — a counter put
on the source, its graveyard-arrival flag — stays a `snapshot:<key>` refusal
until issue #12593 shows each key inert or keeps it by design.

## Amendment — a stack object whose source left after it went on the stack (issue #12468)

An `ability` or `trigger` still on the stack after its source was sacrificed,
destroyed or exiled (CR 608.2h) now lowers. The entry names the departed card
the way a dies trigger's does, `source: { zone, seat, nth }`, which an
`ability` entry may now carry too. Beside it, `sourceLki` carries the source's
last known information as the facts the card in its new zone no longer keeps:
`power` (the layer-folded `sourceLkiPower`), `tapped`, `damageMarked`,
`summoningSick`. The rest of the snapshot is the card itself, with the
counters it left with (`countersAtLeave`) back on it.

1. **One derivation, both ends.** `departedSourceImage` turns a card in a
   graveyard or in exile plus those facts into the permanent it last was. The
   rebuild clones the item from it and stamps `sourceLki`. `lowerStack`
   derives the same image from the LIVE card and compares it with the live
   `sourceLki` key by key. A fact the derivation cannot rebuild (a class
   level, monstrous, an attachment, a combat flag the departure cleared) is a
   `sourceLki:<key>` blocker, never a silent loss.
2. **The item's clone drift exempts what the snapshot supersedes.** The item
   was cloned when the object went on the stack, the snapshot when the source
   left; `counters`, `damageMarked` and `damagedBySources` differ between the
   two (the damage that killed it) and every reader answers from `sourceLki`
   first. Every other clone key stays compared.
3. **The fingerprint reads the snapshot.** `stackFingerprint` appends a
   departed ability's source location and the last known power,
   characteristics, counters and battlefield facts, so a rebuild that lost
   any of them is a `stack-rebuild-mismatch`.

A source the spec cannot place — a hidden zone, a face-down exiled card, a
token that ceased to exist (CR 111.7) — stays a blocker:
`ability-source-not-on-battlefield` beside the trigger's
`trigger-source-not-on-battlefield`. The old `source-left-battlefield` field is
retired with it. A source that left and came back with the same id (a blink,
CR 400.7) keeps its `sourceLki` blocker: the snapshot of the object that left
has no entry of its own.

## Amendment: a land's own entry choice, declared as `landEntry` (2026-12-28)

Issue #15033. Playing a land uses no stack (CR 305.1), and a choice a
replacement effect that modifies how a permanent enters requires is made
before it enters (CR 614.12a). So a land's own "as it enters" choice
(Cavern of Souls' creature type, Multiversal Passage's basic land type) and
its CR 614.12 "pay or enter tapped" choice (a shock land) have no stack object
whose checkpoint could carry them, and the amendment above counted every one
of them under the `pendingChoices` blocker.

The checkpoint is a new spec field, `landEntry`: which land (a zone reference
by name, seat and `nth`), whose, which point of the entry it stopped at
(`awaiting: "as-enters" | "entry-payment"`), which CR 712.9 face, and the
as-enters answers already given. The prompt is not declared, as decision 1
above rules: `buildStateFromScenario` replays the entry through the engine's
own play-land transition (`replayLandPlay`) once the board is built, and the
choice regenerates from the rebuilt card. A land an effect put onto the
battlefield, its CR 614.12 payment still owed after that resolution ended,
re-raises its payment from its definition. A replay that raises no choice, or
another one, throws.

What is declared: a land played with an empty stack, from a hand, a graveyard
or exile, parked on its as-enters choices with none answered yet
(`stagedEntries` turns `lowered`; the parked card is lowered into the zone it
was played from), or waiting on its payment; and an effect-put land waiting
on its payment. Every other shape keeps the `pendingChoices` blocker, whose
item now names the shape: a play from the top of the library (no spec places
a library card by name), a play inside a resolution, an entry partway through
its as-enters choices, several entries at once, and any parked entry that is
not a played land's (a spell's, a token's, an effect's).

Two defects behind that refusal are fixed with it. `canonicalMoveKey`
substitutes the entering card's handle inside an as-enters choice id
(`as-enters-<id>-<kind>`), which no other rule of it reads, so the live and the
rebuilt candidates match. `describeMove` names the option an as-enters answer
picks, so a judge can tell the candidates apart and a Bot pick matched by its
sentence is recorded as itself, not as the first candidate.
