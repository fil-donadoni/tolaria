# The affected player chooses which replacement applies first, raised by a probe of the whole unit of work

## Status

accepted (2026-12-05, issue #3350, slice 4 of PRD issue #2054). Generalises
ADR 0061 (the draw-replacement resumable seam).

## Context

CR 616.1: when two or more replacement and/or prevention effects would modify
the same event, the affected player (or the affected object's controller)
chooses which applies first, and asks again after each one applies (CR
616.1f); two players choosing at once choose in APNAP order. Until now the
engine never asked. It applied a fixed order (`orderReplacementCandidates`),
which slices 1–3 of the PRD made explicit: one ordered candidate set, the CR
616.1a–d ladder (`narrowByPrecedenceLadder`) and the CR 616.1e equivalence
predicate (`isReplacementChoiceOwed`), which says when the order can change
the outcome.

The damage funnel (`runDamageReplacement`) is pure and synchronous. It is
called from deep inside a resolving Effect Script and from the combat damage
step, and CR 510.2 forbids dealing part of a combat damage step: a prompt
raised between two of its damage events would break the simultaneity. ADR
0061 solved a narrower version for draws with a resumable seam at the draw
step, a single known site.

## Decision

1. **A choice is discovered by a probe of the whole unit of work.** A unit is
   a stack resolution (`resolveTopOfStack`) or a combat damage step
   (`dealCombatDamageStep`). When two or more effects that can join the free
   choice are up (`damageReplacementChoicePossible`, a cheap
   over-approximation), the unit first runs on a clone of the state
   (`cloneGameState`) inside a probe session (`gre/replacementOrder.ts`). Every owed round
   the ledger cannot answer is recorded and stood in for by the conservative
   order, so the probe finds every open choice of the unit in one run, but
   only the first open round of each event: later rounds depend on the
   answer.
2. **Open choices suspend the unit before any of it runs.** They are enqueued
   as `replacement-order` pending choices, APNAP-ordered (CR 101.4). Only the
   FIFO head awaits an answer. The real state is untouched. A combat step
   keeps its assignments on `state.combat` and stays unconfirmed.
3. **The answer goes to a ledger keyed by event identity.**
   `submitReplacementOrder` commits the pick under the event's key (source,
   recipient, amount, combat-ness and the occurrence within the unit) and its
   CR 616.1f round (`GameState.replacementOrderDecisions`). When the queue
   empties it resumes the unit, which probes again. A new round opened by the
   pick is asked; otherwise the unit runs for real inside a live session,
   reads every pick back and clears the ledger. A resumed pass re-derives the
   same candidates and never re-prompts.
4. **Outside a session the loop never asks.** A damage event dealt by neither
   unit (a mana ability's self-damage) keeps the conservative order, as do
   the Bot's search-side combat shortcuts.
5. **Only the damage family joins in this slice.** The choice ranges over the
   source-scoped CR 615 shields, the CR 614 continuous replacements, and the
   one-shot prevent-and-gain-life shield (Reverse Damage), which the loop can
   apply ahead of its store's downstream rank. The other one-shot shields,
   the target-keyed CR 615 shields and protection keep their downstream
   rank. Each later family or class joins this seam in its own slice.
6. **The Bot answers in-tree.** One candidate per offered option, valued by
   search through the same submit primitive. The non-chooser's wire copy
   carries the pause and the event but not the options or the ledger key. No
   label ever names a face-down permanent.

## Consequences

- The canonical divergence is fixed: a source-scoped shield beside Reverse
  Damage on one event offers both orders. Reverse Damage first prevents the
  damage and gains the life.
- A unit that may owe a choice runs twice, once on the clone and once for
  real. The gate keeps the common board at one candidate scan per unit.
- `tracked-by: #2054` leaves the damage funnel. The orders not yet on the
  seam keep their markers, re-pointed at the slices that will move them.

## Amendment I — the draw family joins (2026-12-05, issue #3351)

Draw replacements (`CardDefinition.drawReplacement`, ADR 0061) are members of
the shared candidate set as a `draw-replacement` class, ranked with the CR 614
replacements: the drawing player's own permanents first, then everyone
else's, each in battlefield order. Their private ordering rule is gone.

- **One round per application.** `resolveDrawReplacements` applies one per CR
  616.1f round through the ladder and `isReplacementChoiceOwed`. A count
  outcome resizes the draw and the process repeats. The first terminal outcome
  applied ends the draw.
- **When the drawing player is asked.** Two terminals that end the draw
  differently, or a `+N` beside a factor (`+1` then `x2` reads 4, `x2` then
  `+1` reads 3), owe the choice. Counts of one kind commute, and terminals
  with the same result are equivalent (`isDrawReplacementChoiceOwed`).
- **Units.** A draw inside a stack resolution belongs to that unit. The draw
  step's turn-based draw is a unit of its own: it is probed on a clone,
  suspends before the draw, and resumes through `resumeDrawStepDraw`
  (`resume: "draw-step"`).
- **The pay choice comes after.** A picked Zur's Weirding raises its
  `draw-replacement` (draw step) or `may-pay` (DSL `draw` Op) pay choice from
  the re-run, after the order is settled. The DSL `draw` Op keeps that pay
  plan across its own suspension, so the resumed resolution does not ask the
  order again.
- **A resized draw is individual draws** (CR 121.2, issue #3669). Once a
  count has resized the draw, a terminal no longer replaces it whole. The
  draw becomes that many individual draws, each an event contained within
  the resized one (CR 616.1g). Each goes back through the seam with the
  counts already applied excluded (CR 614.5), so a terminal, or a
  replacement reading the turn's draw index (Leovold, CR 121.2b), is asked
  about each draw. A count beside a terminal is therefore owed. The draw
  step's probe draws the individual draws, so a pick one of them owes
  suspends the step. Of a resized draw-step draw, only the first individual
  draw is the turn-based one (CR 504.1). A pay choice inside an individual
  draw suspends at that draw (issue #14257): the DSL `draw` Op keeps the
  resized plan and gives each individual draw its own replay marker
  (`#draw:<pos>:<i>:<j>`); the draw step's `draw-replacement` choice carries
  the draw's place (`individualDraw`) and its answer draws the rest. The
  synchronous `drawCards` primitive still declines it. An armed Aladdin's Lamp
  look is a candidate of every draw this turn whose caller can suspend on its
  keep prompt (issue #14579): the draw step's draw, a resolution's `draw` Op,
  and an individual draw of a resized one (the look is terminal, so a count
  applied first leaves it unspent). It is spent only when it applies
  (CR 614.5 / 614.6). The DSL `draw` Op suspends on a stack-coupled
  `draw-look-keep` pick; an individual draw-step draw's keep carries
  `individualDraw` and its answer draws the rest. The synchronous
  `drawCards` primitive does not offer it, and leaves it armed.

## Amendment II — the graveyard-bound and entry families join (2026-12-05, issue #3352)

Graveyard-bound and enters-battlefield replacements ask the affected
object's controller, or its owner when it has none (CR 616.1), through the
same session as damage. The event's `controllerId` names that player: the
controller of a permanent or spell, the owner of a card in any other zone,
and the player an entering object enters under.

- **The chosen redirect ends the event.** A graveyard-bound event rewritten
  away from the graveyard, or an entry rewritten away from the battlefield,
  has no replacement of its kind left to apply (`isDestinationRewritten`, CR
  614.6 / 616.1f). Of Rest in Peace and Blightsteel Colossus's shuffle, the
  one chosen applies and the other does nothing. Before this, both applied in
  sequence, so the later one's destination won.
- **When the player is asked.** Each such replacement only rewrites the event
  (`destinationRewriteReplacements.catalogue.test.ts`), so the predicate asks
  each applicable one what it would produce. Two that settle the event
  identically are not owed (two Rest in Peace, or Rest in Peace beside
  Yawgmoth's Will's grant). Two that differ are owed: exile against a
  shuffle, or a plain exile against one stamping a counter or a link.
  (`isDestinationRewriteChoiceOwed`.)
- **One candidate set.** Yawgmoth's Will's turn-scoped grant is a member,
  ranked after the continuous replacements and applied by the loop. Its
  separate post-loop applier is gone. The object's own any-zone clause
  (Blightsteel) ranks first in the conservative order, as a discarded card's
  own clause already did. Its private "last place" rule is gone.
- **The entry ladder.** Rungs 616.1a–d declared on CR 614 entry replacements
  are applied first, unasked. An "as it enters" copy choice (616.1c) is not a
  candidate, but a nontoken entry owing one now parks before the CR 614 entry
  replacements run, and they run on the resume against the copy (CR 614.12).
  A token's resume does not re-run them, so a token still meets them first.
  A reanimated Phyrexian Metamorph copying an artifact is no longer exiled by
  Containment Priest. CR 616.1g: a token's entry is asked after its creation,
  once per created token.
- **Units.** These events are asked inside a stack resolution
  (`rewriteReplacementChoicePossible` gates the probe). A creature that dies
  to a state-based action, a card discarded to hand size in cleanup, and a
  permanent sacrificed as a cost are not inside a unit, and keep the
  conservative order. So does the CR 614 loop an as-enters resume runs
  outside a resolution (issue #11884).

## Amendment III — the remaining families join (2026-12-05, issue #3353)

Life change (`lifegain`, `lifeloss`, `damage-lifeloss`), discard, lose-game,
tap, destroy, token-created and counter-placed events ask their affected
player through the same session. Every family the CR 614 loop serves is now
on the seam, and `orderReplacementCandidates` is only the stand-in outside a
unit of work.

- **Who is asked.** The player whose life changes, who discards (a card in
  hand has no controller, so its owner), who would lose the game, or under
  whose control the tokens would be created; the controller of the permanent
  that would become tapped, be destroyed or get counters (CR 616.1).
- **When.** These replacements may do more than rewrite the event: Lich draws
  cards, Library of Leng moves the card, regeneration taps the permanent. So
  the predicate does not read the effects' shape. It applies each choice on a
  clone of the state (`cloneGameState`), lets the rest of the event's
  replacements apply in the conservative order, and compares the settled
  events and the states they leave (`isOutcomeChoiceOwed`). Two choices that
  leave the same game are not owed: two Sulfuric Vortexes, two Lichs, two
  token doublers. Lich beside Sulfuric Vortex is owed, and so is regeneration
  beside umbra armor, or a `+1` counter replacement beside a doubler. A later
  round the player could still order is asked when it comes (CR 616.1f). The
  predicate runs only when two or more effects apply to one event inside a
  session.
- **Regeneration and umbra armor are destroy candidates** (CR 614.8,
  702.89a). This amends ADR 0125, which kept regeneration outside the
  framework. The destroy event's set is the permanent-bound destroy
  replacements, then Pyramids' one-shot shields, then the destroyed
  permanent's regeneration shield, its `auto-regenerate`, and each umbra
  armor Aura on it. The conservative order is the order the old code
  applied them in. "Can't be regenerated" (CR 701.19c) travels on the event
  and keeps regeneration out of the set. Indestructible is checked before
  the loop: a permanent that can't be destroyed meets no destruction
  replacement (CR 702.12b), so a Pyramids shield is no longer spent on it.
  `regenerateOrDestroy` is folded into `destroyWithReplacements`.
- **Units.** `subjectReplacementChoicePossible` gates the probe of a stack
  resolution and of a combat damage step, so a creature dying to combat
  damage asks before any of the step's damage is dealt. A state-based action
  (a creature with lethal damage, a player at 0 life), a cost, and the
  cleanup discard are not inside a unit, and keep the conservative order,
  like the graveyard-bound events in Amendment II (issue #11884).

## Amendment IV — the pause must not reveal a hidden card (2026-12-05, issue #11896)

A `replacement-order` pause reaches both seats. The options go only to the
chooser (`redactReplacementOrderFor`), but the pause itself is public. Library
of Leng beside a discarded Dodecapod opened a pause that no other discarded
card opened. If p1 picked Leng, the card went on top of the library
unrevealed (CR 701.9c), and p2 still knew it was a Dodecapod.

Of the two fixes issue #11896 offered, this amendment takes the first: the
other seat cannot tell this pause from one that happens anyway. The second,
showing that the case cannot arise, would have meant letting Leng's standing
preference (`discardRouting`) answer the order. That preference only stands
in for a player decision: no mutation sets it, so it is always "library", and
Dodecapod could never reach the battlefield. That outcome is legal under CR
616.1e, so the second fix would have removed it.

- **An optional replacement is asked even alone.** A replacement that says
  "you may … instead" (CR 614.1a) declares `optional: true`. Inside a unit of
  work, when every effect left in its CR 616.1f round is optional and the
  affected player controls them all (one Leng, or two that leave the same
  game in either order), the affected player is asked through the same
  `replacement-order` choice, with one decline option beside them
  (`declinableRound`). The decline spends each declined effect's one
  opportunity (CR 614.5), and the next round goes on without them.
- **So Leng pauses on every effect-caused discard.** A discarded Grizzly
  Bears offers Leng or its decline. A discarded Dodecapod offers Dodecapod or
  Leng. Picking Leng applies it, and declining Leng would give the same game
  as picking Dodecapod. Both pauses have the same kind, chooser, prompt ("p1
  would discard a card. Choose which effect applies first.") and wire shape,
  so p2's view of the window is the same. A test compares the two projections
  in full.
- **The gates.** One optional effect on the battlefield is enough for the
  subject, rewrite and damage gates to probe the unit.
- **Outside a unit** the preference still stands in for the answer, as
  before.

## Amendment V — three more units of work (2026-12-06, issue #11884)

Amendments II and III left four paths outside a unit. Three of them are now
units: they are probed on a clone, suspend before any of their events happens,
and resume from the answer through a `resume` value of their own.

- **A state-based-action check** (`checkStateBasedActions`, `resume:
"sba"`). A creature with lethal damage or 0 toughness, a destruction
  meeting regeneration and umbra armor, and a player losing the game ask
  their affected player. The probe runs the whole check, so CR 704.3's
  simultaneity holds: nothing moves until every first round is answered. A
  check made again while the answer is owed does nothing. A check inside a
  resolution or a combat damage step belongs to that unit and is not probed
  again. The answer re-runs the check, and priority goes back to the active
  player, as after the legend-rule keep (`resumeStateBasedActions`).
- **The cleanup step's hand-size discard** (`resume: "cleanup-discard"`,
  CR 514.1). The cards the player picked wait on
  `pendingCleanupDiscard.selectedIds`. The answer discards them and the rest
  of the cleanup step runs (`resumeCleanupDiscard`).
- **An as-enters answer** (`resume: "as-enters"`). A copy choice parks an
  entry before its CR 614 entry replacements (Amendment II). The answer that
  completes the entry runs them outside any resolution, before the parked
  resolution resumes. The answer waits on `StagedEntry.awaitingOrderAnswer`
  (`resumeAwaitingAsEnters`).
- **Two umbra armor Auras on one creature** that would be destroyed by a
  state-based action are now its controller's choice: destroying one Aura or
  the other leaves a different game. Before, the battlefield order chose.
- **Costs stay outside.** A permanent sacrificed as a cost and a card
  discarded as a cost keep the conservative order. Their payments have no
  single commit point, and that work is issue #11935, which the `tracked-by`
  marker in `gre/replacements.ts` now names.

## Amendment VI — the remaining damage classes join (2026-12-06, issue #11835)

Decision 5 left three damage classes at their downstream rank: the other
transient damage entries (`state.damageRedirections`: Jade Monolith and
Mirrorwood Treefolk, Personal Incarnation, Eye for an Eye, Captain's
Maneuver), the CR 615 shields keyed to the recipient
(`recipientPreventionShields`, the recipient-keyed `sourcePreventionShields`,
`preventionEffects`, `playerDamagePrevention`, `targetPreventionShields`) and
protection's damage leg (CR 702.16e). The affected player was never offered
them. A damage-doubling replacement beside a 3-point target-keyed shield
shows the cost: shield first absorbs 2 damage whole, replacement first leaves
1 of the doubled 4.

- **Each class joins the free choice when it applies to the event as it
  stands.** Each entry has an applicability predicate on the current
  recipient and source, and an applier (`gre/damageTargetCandidates.ts`, and
  `stepDamageRedirection` for the transient store). The applier is the one the
  downstream path runs for that entry, so a pick changes only when the entry
  applies. Protection is not a stored entry: its one candidate (store
  `protection`, ranked between `preventionEffects` and
  `playerDamagePrevention`, as the sinks read them) is collected when it
  protects the current recipient from the source.
- **The conservative order is unchanged.** Outside a unit of work, or when
  `isReplacementChoiceOwed` says the order cannot matter, the loop never
  applies these classes. They keep their appliers after it: the transient walk,
  the funnel tail and the sinks.
- **One opportunity per event (CR 614.5), followed by identity.** A stored
  entry the loop applied may stay in its store: a decremented copy, or a
  per-player shield with uses left. The loop follows these entries by object
  identity, not by their `store|slot` id, because using up an earlier entry
  shifts every later slot. The downstream appliers skip them too:
  `runDamageReplacement` returns the set as `spentShields` for
  `applyPlayerDamagePrevention`. A picked split (Captain's Maneuver) keeps its
  remainder even when a later pick prevents the redirected half. A picked
  prevention rider still waits for the end of a combat damage step.
- **The gate** counts every transient entry and every recipient-keyed shield,
  and counts protection on any permanent or player once (one event has one
  recipient).

## Amendment VII — a cost payment is a unit of work (2026-12-09, issue #11935)

Amendment V left costs outside a unit. A permanent sacrificed as a cost, a
card discarded as a cost, life paid or a counter put on as a cost now ask the
payer (CR 616.1: the controller of the sacrificed permanent, the owner of the
card discarded from hand). A cost is paid in one go once every payment is
chosen (CR 601.2h, 602.2b), so a commit that pays it is probed on a clone and
suspends before anything is paid (`runCostPaymentUnit`,
`gre/costPaymentUnit.ts`). The gate is the rewrite and subject gates together
(`costReplacementChoicePossible`).

- **One resume value, three commits.** The answer resumes `resume: "cost"`,
  and `GameState.suspendedCostPayment` names what it re-runs: the deferred
  activation commit from `pendingActivation`, the deferred cast commit from
  `pendingCast`, or the attack declaration's land-sacrifice tax (CR 508.1j)
  from the completed `combat.pendingAttackSacrifice`. It also keeps the player
  who held priority when the commit was entered, so the re-run passes the
  commit's own priority check, and a generic-mana spend order the player
  already answered (CR 601.2g), so it is not asked again.
- **An immediate commit parks.** `activateAbilityOnState`'s inline branch,
  `finalizeTargetSelection`'s inline spell and ability branches and
  `announceCast`'s inline and alternative-cost branches keep nothing a
  suspension could re-run them from. When the cost has a leg that raises a
  replacement event (a sacrifice, a discard, life, a counter put on) and the
  gate is up, they park on `pendingActivation` or `pendingCast` and commit at
  once through the deferred unit
  (`activationCostMayOweReplacementOrder`, `castCostMayOweReplacementOrder`).
  A parked commit may ask the CR 601.2g generic-mana choice the inline branch
  would have settled itself. A loyalty ability never parks: its cost is
  loyalty counters (CR 606.4), which the engine moves without an event.
- **Inside a unit, no probe.** A commit run inside a resolution (a cast made
  during resolution) belongs to that unit. While any pending choice is queued
  (a mana ability paid inside a may-pay window, a unit waiting on its
  answers), a commit runs without a session and keeps the conservative order:
  its choices would queue behind another unit's head, and a live session
  would clear that unit's picks.
- **The commit's tail is in the unit.** The probe runs the whole commit,
  including the auto-passes it drains, so a stack item that auto-resolves
  inside it asks its own CR 616.1 questions before the cost is paid. Event
  keys span the whole session, so the probe and the re-run agree.
- **The Bot's search cannot owe one.** `applyMove`, the search's cast
  sandbox (`applyCastSacrificeVictims`) and `applyMoveInSearch` never open a
  session (Decision 4): their payments keep the conservative order.
- **Still outside.** A mana ability's own sacrifice paid inline
  (`activateFixedSacrificeManaAbility`, `tapSourceIntoPayment`, `tapUntap` in
  `game.ts`) and a cost paid inside a choice answer (the may-pay answer,
  Zur's Weirding's life, a land's entry pay choice) keep the conservative
  order. That work is issue #12137, which the `tracked-by` marker in
  `gre/replacements.ts` now names.

## Amendment VIII — a cost-paying choice answer is a unit of work (2026-12-10, issue #12137)

Amendment VII left two kinds of payment outside a unit: a mana ability's own
cost paid inline and a cost paid in a choice answer. The choice answers now
ask the affected player: a may-pay answer (CR 118.12: the sacrifice, discard
or life of an "unless" or "you may … if you do" cost), a land's entry pay
choice (CR 614.12, a shock land's life) and Zur's Weirding's life at the draw
step.

- **The answer is the unit** (`runChoiceAnswerCostUnit`,
  `gre/costPaymentUnit.ts`). An accepted answer, its payment and what it
  resumes (the resolution, the land's entry, the rest of the draw) are probed
  together on a clone. An open choice suspends the answer before anything is
  paid. A declined answer pays nothing and is not wrapped.
- **One more commit.** `SuspendedCostPayment.commit: "choice-answer"` keeps the
  answer as data (`SuspendedChoiceAnswer`) and the answered choice, taken off
  the queue so the replacement-order choices are asked first. The last
  replacement-order answer puts the answered choice back at the head and
  submits the answer again, which reads every pick back. The public
  projection drops the kept choice: a pending choice reaches a viewer only
  through `pendingChoices`' own redaction.
- **Same limits as a cost commit.** Inside another unit the answer belongs to
  it. While any other choice is queued behind the answered one, the answer
  keeps the conservative order.
- **A number-pick answer is not wrapped.** It pays only mana (CR 107.3f), and
  spending mana raises no replacement event.
- **Still outside.** A mana ability's own cost paid inline
  (`activateFixedSacrificeManaAbility`, `tapSourceIntoPayment`, `tapUntap` in
  `game.ts`) keeps the conservative order. A resume needs a commit to re-run,
  and these bodies live in `game.ts` mutation handlers, which the resume
  dispatcher cannot import. That work is issue #12203, which the `tracked-by`
  marker in `gre/replacements.ts` now names.

## Amendment IX — a mana ability's own cost paid at a tap (2026-12-11, issue #12203)

Amendment VIII left a mana ability's own cost paid inline outside a unit. Now
the player who pays it is asked at the two taps the player chooses: the
priority tap (`tapUntap`) and the cast payment tap (`tapForPayment`). The cost
is a sacrifice, a discard, life or a counter put on (CR 605.3b: Lotus Petal,
Black Lotus, Lion's Eye Diamond, a Treasure).

- **The tap parks, it does not get a commit of its own.** The inline branches
  live in `game.ts` mutation handlers, which the resume dispatcher cannot
  import. The non-stack park the filtered give-up costs already use
  (`beginNonStackFilterCostActivation`, `pendingActivation.resolveWithoutStack`)
  keeps the activation, and its commit is the `activation` cost unit
  (Amendment VII). So the park suspends before anything is paid, and the
  answer re-runs it. The resumed commit re-tries the pending cast, so a cast
  whose last mana came from the parked source commits.
- **Probed before it parks** (`parkManaAbilityOwingCostChoice`). The tap parks
  only when a probe of the park on a clone finds an open choice. Otherwise it
  pays inline as before and keeps the untap refund (CR 106.4) that a park gives
  up (`manaCommitted`).
- **The park carries the delayed-trigger rider.** The non-stack commit now arms
  `armsDelayedTriggerOnTap` (Barbed Sextant's draw at the next upkeep, CR
  603.7a) when the activation tapped or sacrificed its source. The other
  inline-only riders (self-damage, depletion counter, stackless Effect Script)
  are on no card with an event-raising cost leg.
- **Still outside.** Three taps keep the conservative order. A tap paying for a
  parked activation (`tapForActivationPayment`) cannot park, because
  `pendingActivation` holds one activation and that one is already there. A tap
  paying the attack mana tax gets no tax re-check after the resume. An auto-tap
  plan sacrifices Treasures inside a batch loop. That work is issue #12325,
  which the `tracked-by` marker in `gre/replacements.ts` now names. A mana
  ability paid inside a may-pay window stays conservative by design (Amendment
  VII).

## Amendment X — every tap site parks (2026-12-11, issue #12325)

Amendment IX left three tap sites conservative. Now each one asks the player
who pays a mana ability's own cost, through the same park.

- **A tap paying for a parked activation** (`tapForActivationPayment`). The
  activation being paid for steps aside to `GameState.fundedActivation` while
  the park holds the single `pendingActivation` slot. The park's commit
  (`commitNonStackActivation`) puts it back (`restoreFundedActivation`) and
  re-tries its commit with the mana it added, just as it re-tries a pending
  cast. The answer's re-run of the park therefore probes the funded commit
  too, so that commit's own choices are asked in the same unit. One slot is
  set aside at a time. While one is set aside, a further tap that would park
  keeps the conservative order.
- **A tap paying the attack mana tax** (`tapForAttackTax`). The park needs no
  new state. The resume dispatcher's `activation` commit re-checks the tax
  after the park commits (`tryCommitAttackManaTax`, moved to
  `gre/attackDeclaration.ts` so the dispatcher can reach it). When the tax is
  covered, the declaration resumes.
- **The auto-tappers** (`autoTapForPayment`, `autoTapForAttackTax`,
  `autoTapForManaAbilityCost`), through `tapPlanIntoPayment`. A step whose
  mana ability may owe a choice is moved to the end of the plan. Every other
  step is tapped first, then the first owing step parks and the plan stops,
  because the park suspends the payment and a later tap would run against it.
  The park's commit re-tries the payment. A step left over is the player's to
  tap again. `autoTapForManaAbilityCost` funds another mana ability's own mana
  leg. When one of its sources parks, the funded mana ability is not
  activated: the manual sequence again (CR 605.3a), with its first step
  waiting on the answer. The player activates it again once the mana floats.
- **No flush while a funded payment is open.** The non-stack commit does not
  flush queued triggers while `fundedActivation` or the attack mana tax is
  open, the same rule it applies to a parked cast. That payment's own commit
  flushes them, as it flushes an inline payment tap's.
- **Still outside.** A mana ability paid inside a may-pay window stays
  conservative by design (Amendment VII). The `tracked-by` marker leaves
  `gre/replacements.ts`. A paid life cost raises no life-loss event at all
  (`payLifeCost`), so a life-cost mana ability never owes a choice. That is
  recorded in the findings drawer, not here.

## Amendment XI — dredge, an optional draw replacement from a graveyard (2026-12-26, issue #3670)

Dredge (CR 702.52) is the draw family's first optional replacement and its
first that acts from outside the battlefield. It is an engine capability, and
no shipped card has it yet: the registry row stays `planned`.

- **Discovery.** The draw collector also scans the drawing player's own
  graveyard. A card whose keywords there (`resolveZoneKeywords`, CR 113.6b)
  include `dredge N` is a `draw-replacement` candidate with the `dredge`
  outcome, seated with the drawing player's own effects. An opponent's
  graveyard is never scanned. With fewer than N cards in the library, the
  candidate does not apply (CR 702.52b).
- **Optional, so asked even alone.** This is Amendment IV's rule, in the draw
  family. A round with an optional draw candidate is always owed. When every
  draw replacement still applicable is optional, the round also offers
  `draw-normally` ("Draw normally", CR 616.1e). Declining drops every optional
  candidate from the draw. Beside a mandatory replacement (Hullbreacher) there
  is no decline option, because one of them must apply.
- **Never by default.** Outside a unit of work, and as a probe's stand-in for
  a round nobody has answered, the conservative order skips optional
  candidates. Nobody chose them, so they do not apply.
- **Commit.** The draw is replaced: N cards are milled through the single
  `millCards` choke point (a CARD_MILLED each, graveyard-bound replacements
  honoured), then the card goes from graveyard to hand. No card is drawn:
  there is no CARD_DRAWN, nothing on the turn's draw tally, and no
  draw-from-empty flag.
- **Wire.** A dredge option carries `sourceInstanceId`, `sourceZone` and
  `dredge` (N). The decline option carries `declinesReplacement`. As for
  every `replacement-order` choice, only the chooser receives the options.
  The prompt shows the dredge card with its N, and "Draw normally" as a
  secondary button.
