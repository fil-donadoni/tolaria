export type Zone =
    | "library"
    | "hand"
    | "battlefield"
    | "graveyard"
    | "exile"
    | "stack";

export type CardAction =
    | "play"
    | "cast"
    | "discard"
    | "putToGraveyard"
    | "putToExile"
    | "putToLibrary"
    | "putToHand";

export type Phase =
    | "MULLIGAN"
    | "UNTAP"
    | "UPKEEP"
    | "DRAW"
    | "PRECOMBAT_MAIN"
    | "BEGINNING_OF_COMBAT"
    | "DECLARE_ATTACKERS"
    | "DECLARE_BLOCKERS"
    | "FIRST_STRIKE_DAMAGE"
    | "COMBAT_DAMAGE"
    | "END_OF_COMBAT"
    | "POSTCOMBAT_MAIN"
    | "END_STEP"
    | "CLEANUP";

/** Where a zone-pick Pending Choice's candidates live — one shared union for
 *  `PendingChoice.zone`, `SpellContext.requestChoice` and the `choice` Op.
 *  Five are zones (CR 400.1). `"battlefield-or-stack"` is not one zone but
 *  the pool CR 609.7a lets a player choose "a source of damage" from — every
 *  permanent, every spell on the stack, every other object something waiting
 *  refers to and every emblem; its
 *  single authority is `damageSourceChoicePool` (`gre/damageSourceChoice.ts`)
 *  and it always travels with an explicit `candidateIds` allow-list.
 *  `"hand-or-graveyard"` is one pick over TWO of the zone owner's own zones
 *  at once (CR 400.1 — each player has their own hand and graveyard): "put a
 *  <descriptor> card from your hand or graveyard onto the battlefield". It is
 *  `kind: "choose-graveyard-card"`'s second pool and always travels with an
 *  explicit `candidateIds` allow-list spanning both zones. */
export type PendingChoiceZone =
    | "battlefield"
    | "hand"
    | "library"
    | "graveyard"
    | "exile"
    | "battlefield-or-stack"
    | "hand-or-graveyard";

/** Pending-choice family taxonomy (see `state.ts` `PendingChoice` for the
 *  full doc). Lives here so it can be imported by both `cards/types.ts`
 *  (typing `SpellContext.requestChoice`) and `gre/state.ts` (typing
 *  `PendingChoice.kind`) without forming an import cycle. */
export type ZonePickKind =
    | "keep-permanents"
    | "sacrifice-permanents"
    | "keep-hand"
    | "search-library"
    | "pick-source"
    | "untap-pick"
    | "discard-hand"
    | "reorder-library"
    | "reveal-hand"
    | "choose-permanents"
    | "partition"
    | "choose-hand-card"
    // Recall (LEG): mid-resolution pick of N cards from the chooser's OWN
    // graveyard to return to hand (CR 400.7). The first graveyard-zone
    // requestChoice kind; `candidateIds` carry the eligible graveyard ids
    // (cards present at the moment the choice is raised, after any earlier
    // discard step in the same resolution).
    | "choose-graveyard-card"
    // Dauthi Voidwalker (MH2, issue #1156): mid-resolution pick of ONE card
    // from an EXILE zone, filtered to those bearing a specific counter type
    // ("an exiled card an opponent owns with a void counter on it"). The
    // first exile-zone requestChoice kind — generalizes `choose-graveyard-
    // card`'s public-zone-with-candidateIds-allow-list shape (ADR 0045
    // "generalize an existing shape before adding a new one") to the exile
    // zone; `candidateIds` are precomputed from `EffectCardFilter.hasCounter`
    // (a filter dimension every zone-choice's `choice` Op shares), exactly
    // like a graveyard/library card-type filter precomputes its allow-list.
    | "choose-exile-card"
    // Intuition (TMP, issue #3205): mid-resolution pick of N cards from a
    // LIBRARY, narrowed to an explicit `candidateIds` allow-list of cards a
    // prior step in the same resolution REVEALED (CR 701.20a — "it remains
    // revealed for as long as necessary to complete the parts of the effect
    // that card is relevant to"). The library twin of `choose-graveyard-card`
    // / `choose-exile-card`, and deliberately NOT `search-library`: the
    // chooser does not get to look at the library (CR 400.2 — it stays a
    // hidden zone), only at the cards the reveal made public, so it carries no
    // `isSearch` and rides the `libraryPeek` channel scoped to
    // `candidateIds`, never the whole-library `librarySearch` channel.
    //
    // The chooser may be a FOREIGN player (Intuition: "Target opponent chooses
    // one") through the `zoneOwnerId` split the Word of Command search path
    // already established — the submit validator is chooser-agnostic and reads
    // `zoneOwnerId ?? playerId` for zone membership.
    | "choose-library-card"
    | "choose-damage-target"
    // Trigger-time PLAYER target (CR 115.1a — a player is a legal target),
    // chosen mid-resolution when a `TriggeredAbility` (which carries no
    // announcement-time `targetRequirement`, ADR 0002) must pick a player.
    // "Up to one" is expressed with `count: { min: 0, max: 1 }` — an empty
    // submission means "none". Players aren't in a zone, so the pick validates
    // against `candidatePlayerIds` (like `choose-damage-target`), not a zone
    // membership check. Endurance (mh2/green.cards.ts, #1207): "up to one target
    // player puts all the cards from their graveyard on the bottom of their
    // library in a random order."
    | "choose-player"
    // Aladdin's Lamp (#189): the chooser looks at the top X library cards
    // (`candidateIds`) and keeps one to draw; the rest are bottomed in a
    // random order. Phase-level (stackItemId === "") when it replaced a draw
    // of the draw step, committed by `finalizeDrawLookKeep`; stack-coupled
    // when it replaced a resolution's draw (the DSL `draw` Op resumes on it).
    | "draw-look-keep"
    // CR 713.8a / 713.8b (ADR 0161): a melded permanent left the battlefield
    // and its two cards landed together in one player's graveyard, library
    // or exile. The owner (graveyard, library) or the exiling player (exile)
    // arranges them: of two cards, choosing the TOP one is the whole order.
    // A phase-level choice (stackItemId === "") raised by the SBA sweep from
    // `GameState.pendingMeldArrangements`, committed by
    // `finalizeMeldArrangement`.
    | "meld-arrange"
    // CR 404.3 (issue #9554): one simultaneous event (a resolving instruction,
    // an SBA pass) put two or more cards into one player's graveyard. The
    // owner arranges them: `candidateIds` are the batch, topmost first, and
    // the submission is the whole batch in its new top-down order. A
    // phase-level choice (stackItemId === "") raised by the SBA sweep from
    // `GameState.pendingGraveyardArrangements`, committed by
    // `finalizeGraveyardArrangement`. `orderRandomly` asks the server for a
    // seeded random order instead.
    | "graveyard-order"
    // Ordered top-of-library placement (CR 701.22 Scry / 701.25 Surveil /
    // "look at the top N, put them back in any order" — Ponder). The drag
    // picker's kind: `candidateIds` are the looked-at top N (from
    // `peekLibraryTop`), exposed face-up as `libraryPeek` exactly like
    // `draw-look-keep`. Unlike that single pick the submit carries TWO ordered
    // lists — the kept top order (`cardInstanceIds`, topmost first) and the
    // cards sent to the second zone (`secondZoneIds`) — and `PendingChoice.destination` names
    // that second zone (`library-bottom` scry, `graveyard` surveil, or `none`
    // for order-only Ponder). Applied by `SpellContext.orderTop`, which reorders
    // the kept cards on top, sends the rest to the destination, and marks the
    // kept cards known to the controller (ADR 0026 — you know your top cards
    // after a scry).
    | "order-top"
    // "Look at the top N, put K to `keepTo` and the rest on the BOTTOM in any
    // order" (CR 401.4 — Impulse, Stock Up; `keepTo`, issue #2070). The
    // unified KEEP/BOTTOM drag picker's kind. Like `order-top` the submit
    // carries TWO ordered lists that PARTITION the looked-at `candidateIds` —
    // the kept cards (`cardInstanceIds`, exactly `count.min === count.max
    // === keep`) and the cards ordered onto the bottom (`secondZoneIds`) —
    // but unlike `order-top` the FIRST list goes to `PendingChoice.keepTo`
    // (`"hand"` — every card shipped before #2070 — `"library-top"`, Thassa's
    // Oracle, or `"battlefield"`, issue #3249), not always back on top, and `PendingChoice.destination`
    // (the SECOND list's target) is always `library-bottom`. Applied by the
    // `lookDistribute` Effect Op (`gre/effects/interpreter.ts`), which moves
    // the kept cards to `keepTo` (`moveCardById`→hand or
    // `putLibraryCardsOnTop`→library top), bottoms the rest in the chosen
    // order, and marks THOSE bottom cards known to the controller (ADR 0026
    // — you looked at and placed them, so their position is certain until a
    // shuffle). Shares `order-top`'s submit validation and `:second` storage
    // in `applyPendingChoiceSubmit`.
    | "look-distribute"
    // Per-category choice from an ALREADY-VISIBLE set (CR 601.2b / 701.9,
    // issue #1945) — the chooser's OWN hand (already known to them; pair
    // with a preceding `reveal` Op when the Oracle text also makes it public
    // — Noxious Vapors) or OWN battlefield (already public — Planar Overlay).
    // Reuses the SAME bipartite-matching legality `look-distribute` uses
    // (`gre/categorizedPick.ts`, `PendingChoice.categories`), but is its own
    // kind rather than a `look-distribute` reuse: that kind's zone-branch
    // validation (`pendingChoiceSubmit.ts`) and wire exposure
    // (`gameProjections.ts`'s `exposeLibraryPeek`) are both hard-wired to
    // `zone: "library"`'s reveal/peek framing, which does not apply here —
    // the domain is already visible, so no peek/reveal exposure is needed at
    // all, only the categorized-legality check (extended to the `hand`/
    // `battlefield` zone branches for this kind). Noxious Vapors keeps the
    // picks IN PLACE and discards the (separately, more broadly filtered)
    // rest; Planar Overlay returns the picks to hand and leaves the rest
    // untouched — opposite actions on the picked/unpicked halves, driven by
    // the `chooseCategorized` Op's `onPicked`/`sweep` fields, not by this
    // kind (which only carries the offer + submitted picks).
    | "choose-categorized"
    // Legend rule (CR 704.5j, #378): when a controller has 2+ legendary
    // permanents that share a name, they keep exactly one (`candidateIds` are
    // the same-name duplicates) and the rest go to their owners' graveyards.
    // An SBA-level choice (stackItemId === "") raised by `checkLegendRuleSBA`,
    // committed by `finalizeLegendKeep`.
    | "legend-keep"
    // Aura host on non-cast entry (CR 303.4f): when an Aura enters the
    // battlefield by any means OTHER than resolving as an Aura spell
    // (reanimation — Replenish, Living Death; exile-return; put-onto-battlefield)
    // and the effect doesn't name what it enchants, its controller chooses a
    // legal host "as it enters". A stackless choice (stackItemId === "") raised
    // during the reanimation staging path; `candidateIds` are the legal hosts
    // (`findAllLegalAuraHosts`), the awaiting Aura is held off-battlefield in
    // `GameState.stagedEntries` until the pick, and `finalizeAsEnters`
    // attaches it and finishes the entry. Auto-resolved (no prompt) when exactly
    // one legal host exists; a zero-host Aura never enters (CR 303.4g). NOT a
    // target — bypasses hexproof/shroud (CR 303.4f). `count` is always 1.
    | "choose-aura-host"
    // A card the chooser OWNS from outside the game (CR 400.11 — "Outside the
    // game is not a zone"; CR 400.11a — the sideboard), raised by the
    // `bringFromOutsideGame` Op (the Wish cards). Carries NO `zone`: the pool
    // is `outsideGamePool` (`gre/outsideGame.ts`), never a zone array, and
    // `candidateIds` is the filtered allow-list. Hidden: the projection
    // exposes the candidates to the CHOOSER alone (`outsideGamePeek`).
    | "choose-outside-game-card";

/** Where the un-kept cards of an `order-top` choice go (the SECOND zone of the
 *  drag picker). `library-bottom` = scry (CR 701.22), `graveyard` = surveil
 *  (CR 701.25), `none` = order-only (Ponder / Index — every card stays on top,
 *  only the order changes). The kept cards always return to the TOP of the
 *  library in the chosen order. */
export type LibraryDestination = "library-bottom" | "graveyard" | "none";

/** Where the un-kept cards of a `look-distribute` choice go (Karn, Scion of
 *  Urza's +1 "exile the other with a silver counter on it", issue #1570). A
 *  superset of {@link LibraryDestination} scoped to the `lookDistribute` Op
 *  ONLY — `"exile"` is NOT a legal `order-top` destination (scry/surveil/ponder
 *  never exile), so it stays out of the shared union rather than teaching
 *  `orderTop` a dead branch. `"exile"` sends each un-kept looked-at card to its
 *  owner's exile (CR 400.7), optionally stamped with counters (the silver
 *  counter) — the same zone move `bottomLookedAtCards`'s graveyard leg already
 *  performs, mirrored with a counter tag. */
export type LookDistributeDestination = LibraryDestination | "exile";
/** Where the KEPT cards of a `look-distribute` choice go (issue #2070) — the
 *  orthogonal twin of {@link LookDistributeDestination}. `"hand"` (Impulse),
 *  `"library-top"` (Thassa's Oracle) or `"battlefield"` (issue #3249, Aang, at
 *  the Crossroads — put, never cast: CR 400.7 zone change). */
export type LookDistributeKeepTo = "hand" | "library-top" | "battlefield";
/** CR 702.26 — condition under which a phased-out bundle phases back in:
 *   - `source-leaves` (Oubliette): phase in when the named source leaves the
 *     battlefield (driven by `removePermanentTo`'s source-leaves hook).
 *   - `untap-cycle`: the controller's next untap step (CR 702.26a), both for the
 *     keyword's toggle (`gre/phasing.ts`) and for the `phaseOut` Op. */
export type PhaseReturnCondition =
    | { kind: "source-leaves"; sourceId: string }
    | { kind: "untap-cycle" };

/** Per-host adjustments applied when a bundle phases back in. Oubliette taps
 *  the creature "as it phases in this way" (CR 702.26 reminder). */
export type PhaseInRider = { tap?: boolean };

export type YesNoChoiceKind = "may-pay";
/** Land-entry pay-choice (CR 614.12, ADR 0051). A yes/no answer — "pay the
 *  cost to enter untapped, or decline and enter tapped" — enqueued by
 *  `applyPlayLand` for a land carrying `entersTappedUnlessPay` (shock lands).
 *  Its own family (not a `may-pay` member) because it is STACKLESS: a land is
 *  played, never cast, so there is no stack item to commit the answer into.
 *  Flows through its own `submitLandEntryChoice` mutation (like `name-card` →
 *  `submitNameCard`); the entering land's instance id rides on
 *  `PendingChoice.landInstanceId`. */
export type LandEntryChoiceKind = "land-entry-tapped";
/** Order family — the chooser determines an ORDER over a set (no zone move, no
 *  subset selection: every candidate is placed, only the sequence is chosen).
 *  Two members today:
 *   - `mulligan-bottom` (CR 103.5): order the N cards bottomed after a London
 *     mulligan (first picked → topmost of the bottomed group).
 *   - `trigger-order` (CR 603.3b, ADR 0058): when a player controls two or more
 *     triggered abilities that triggered from the SAME game event, they choose
 *     the order those triggers go on the stack. The candidate triggers are held
 *     off-stack in `GameState.pendingTriggerBatch` while the choice is pending;
 *     `candidateIds` carries this player's slice (collection / bottom-first
 *     order). The submission is a permutation of that slice, TOPMOST-first
 *     (index 0 = top of stack = resolves first). Auto-ordered (no prompt) when a
 *     slice is ≥2 copies of the same printed target-less ability — swapping
 *     outcome-identical instances has one meaningful result (ADR 0003). */
export type OrderChoiceKind = "mulligan-bottom" | "trigger-order";
/** Opening-hand action window (CR 103.6): once the mulligan process is
 *  complete, the starting player and then each other player in turn order
 *  chooses which opening-hand cards declaring `openingHandAction:
 *  "begin-on-battlefield"` to put onto the battlefield (CR 103.6a), in the
 *  order picked. A stackless pre-game choice (`stackItemId: "opening-hand"`)
 *  raised and committed by `gre/mulligan.ts`; `zone: "hand"`, `candidateIds`
 *  the eligible cards, `count: { min: 0, max: N }` (declining is legal). It is
 *  `privateToChooser`: the eligible cards are in a hidden zone. */
export type OpeningHandChoiceKind = "opening-hand-action";
/** Pick exactly one abstract option from a precomputed list (CR 614.12 /
 *  701.x "as it enters, choose …" body selection). Unlike `ZonePickKind` the
 *  candidates are NOT zone members — they are author-supplied `{id,label}`
 *  options carried on `PendingChoice.options`. Validates against that
 *  allow-list (like `choose-damage-target` validates against
 *  `candidatePlayerIds`) rather than zone membership, then writes the chosen
 *  option id verbatim into `collectedChoices`. Used by the Antiquities
 *  choose-body-on-entry creatures: Primal Clay (3/3 vs 2/2 flyer vs 1/6 Wall)
 *  and Shapeshifter (a number 0–7 fixing power = N, toughness = 7 − N). Flows
 *  through the same `selectResolutionChoice` submit path — no dedicated
 *  mutation. */
export type OptionChoiceKind = "option-pick";

/** Announce the mode of a MODAL TRIGGERED ability (CR 603.3c, issue #2461) —
 *  "When this creature enters, choose one — …". Its own family rather than an
 *  `option-pick` member because the two answer different questions at different
 *  times: `option-pick` is a RESOLUTION-time pick (CR 614.12) whose answer is
 *  written into the resolving stack item's `collectedChoices` for a resolve step
 *  to read back, whereas this is an ANNOUNCEMENT-time pick (CR 700.2a applied to
 *  a trigger via 603.3c) whose answer is written onto the stack item's
 *  `chosenModeId` — locked before targets are chosen and before any player gets
 *  priority, exactly like a modal spell's or activated ability's mode.
 *
 *  Every other modal announcement in the engine rides an argument on the
 *  mutation the player initiated (`announceCast`, `activateAbility`); a trigger
 *  has no such mutation, so the engine raises this choice itself as the ability
 *  goes on the stack. `PendingChoice.options` carries the CHOOSABLE modes only
 *  — a mode whose required targets have no legal candidates is filtered out
 *  before the prompt (CR 603.3c), and a trigger with no choosable mode never
 *  raises this at all: it is removed from the stack. The submission is the
 *  chosen mode's id, validated against `options`, through the ordinary
 *  `submitResolutionChoice` mutation (no dedicated mutation, like
 *  `option-pick`). */
export type TriggerModeChoiceKind = "trigger-mode";

/** Open name-a-card choice (CR 202.3 / 701.x "chooses a card name"). The
 *  chooser names ANY card — the candidate set is the whole card registry, not
 *  a zone or an author-supplied allow-list. Unlike every other family the
 *  submission is a STRING (the chosen card name), not a list of instance ids;
 *  the value is validated server-side against the registry and carried on
 *  `PendingChoice.chosenName` (echoed for display) + written into
 *  `collectedChoices` so the resolve step reads it back. Flows through its own
 *  `submitNameCard` mutation (like `may-pay` → `submitMayPay`). Used by Petra
 *  Sphinx ("Target player chooses a card name …") and unblocks Nebuchadnezzar. */
export type NameCardChoiceKind = "name-card";

/** Random-reveal family (CR 705, ADR 0023). Unlike every other pending-choice
 *  family the chooser makes NO decision: the *engine* draws the outcome from
 *  the seeded PRNG, persists it on the choice, and suspends resolution BEFORE
 *  the consequence is applied so both clients can animate the spin and land on
 *  a WIN/LOSE face. The chooser's client auto-acknowledges when the animation
 *  ends (`submitRandomRevealAck`); no button, no data submitted. A single
 *  member today (`random-reveal`) because the resume path is identical for a
 *  coin and a future die — only the widget and `sides` differ. */
export type RandomRevealKind = "random-reveal";

/** Which random device produced the outcome — drives the overlay widget.
 *  `coin` ships now (2 sides); `die` is reserved for a future card and reuses
 *  the same envelope, kind, and acknowledge mutation (ADR 0023, scope). */
export type RandomKind = "coin" | "die";

/** The realized outcome descriptor carried on a `random-reveal` pending choice.
 *  `face` is the label the coin/die lands on — defaults to `WIN`/`LOSE` for a
 *  win/lose flip, overridable for future non-win/lose flips (Puppet's Verdict
 *  HEADS/TAILS). `consequence` is the one-line preview the overlay shows
 *  ("Create a 5/5 Djinn"). Both are public (CR 705) and survive projection. */
export type RealizedOutcome = {
    face: string;
    consequence: string;
};

/** The side a flipped coin landed on (CR 705.1). */
export type FlipFace = "heads" | "tails";

/** What a flip meant for its flipper (CR 705.2): `win` / `lose` when the flipper
 *  called it, `none` for an effect that only reads the face. */
export type FlipOutcome = "win" | "lose" | "none";

/** One coin of a Flip Sequence, as the Random Reveal carries it. `round` groups
 *  the coins flipped together: 0-based, one record per flipper per round. */
export type FlipRecord = {
    flipperId: string;
    face: FlipFace;
    outcome: FlipOutcome;
    round: number;
};

/** The damage a flip deals its own flipper for each face it can land on, for an
 *  effect that deals damage per face ("deals 1 damage to each player whose coin
 *  comes up tails"). Descriptive only: the effect deals the damage itself, after
 *  the reveal; the reveal carries the stake so both seats can read it on each
 *  coin and total it per seat. */
export type FlipFaceDamage = Record<FlipFace, number>;

/** When a Flip Sequence ends. `count`: after that many rounds. `untilLoss`:
 *  after the first round holding a lost flip, or after `maxRounds` ("that many
 *  times or until you lose a flip"). `until`: after the first round the
 *  caller's predicate holds for ("until both coins come up heads"). */
export type FlipStopRule =
    | { kind: "count"; count: number }
    | { kind: "untilLoss"; maxRounds?: number }
    | { kind: "until"; stop: (round: readonly FlipRecord[]) => boolean };

/** The object a Random Reveal comes from: `cardId` names the card its art, name
 *  and mana cost are read from, `controllerId` who controls the resolving item.
 *  Public, like the flip itself. */
export type RandomRevealSource = {
    cardId: string;
    controllerId: string;
};

/** Spend restriction on a unit of mana (CR 106.6). Mana carrying a
 *  restriction can only pay for costs the restriction permits; it still
 *  empties at end of step/phase like any other mana (CR 500.5).
 *  - `creature-spell`: spendable only to cast creature spells
 *    (Metamorphosis — "Spend this mana only to cast creature spells").
 *  - `artifact-spell`: spendable only to cast artifact spells
 *    (Mishra's Workshop — "Spend this mana only to cast artifact spells").
 *  - `cumulative-upkeep`: spendable only to pay cumulative-upkeep costs
 *    (CR 702.24 — Adarkar Unicorn / Snowfall, ADR 0042). Unlike the two
 *    spell-cast restrictions this one is NOT eligible at any spell-cast site;
 *    it is consumed only by the cumulative-upkeep `may-pay` payment, which
 *    tags its mana leg with this restriction.
 *  - `artifact-ability`: spendable only to activate abilities of artifacts
 *    (Soldevi Machinist — "Spend this mana only to activate abilities of
 *    artifacts", issue #728). The first restriction keyed on the ACTIVATION
 *    payment path rather than the spell-cast one: like `cumulative-upkeep` it
 *    is never eligible at a spell-cast site, and it is consumed only when the
 *    ability being activated belongs to a source permanent whose effective
 *    types include `Artifact` (`restrictionAllowsAbility`).
 *  - `legendary-spell`: spendable only to cast a spell with the SUPERTYPE
 *    "Legendary" (Delighted Halfling — "Spend this mana only to cast a
 *    legendary spell", issue #1559). The first restriction keyed on a
 *    supertype rather than a card TYPE: `restrictionAllowsSpell` takes a
 *    parallel `spellSupertypes` channel alongside `spellTypes` for exactly
 *    this member (every other member ignores it). Like the type-keyed
 *    restrictions it IS eligible at a spell-cast site (never at an
 *    activation, `restrictionAllowsAbility` returns false). Orthogonal to
 *    the "can't be countered" rider Delighted Halfling's mana ALSO carries
 *    (`RestrictedMana.cantBeCounteredRider`) — the restriction decides WHICH
 *    spells the mana may pay for, the rider decides what happens to the
 *    spell once mana carrying it is actually spent; a unit can carry either,
 *    both, or neither.
 *  - `not-nonartifact-spell`: "This mana can't be spent to cast nonartifact
 *    spells" (The Mightstone and Weakstone). A PROHIBITION rather
 *    than `artifact-spell`'s permission: the two agree on spells and differ on
 *    everything else, because this mana may still pay to activate an ability
 *    (CR 106.6 restricts only what the text names).
 *  - `colorless-eldrazi`: "Spend this mana only to cast colorless Eldrazi
 *    spells or activate abilities of colorless Eldrazi" (Eldrazi Temple). The
 *    first restriction keyed on BOTH paths at once and on colour plus subtype:
 *    eligible at a spell-cast site when the spell is colorless and an Eldrazi,
 *    and at an activation when the source is. Both read a `RestrictionSubject`.
 *  - `chosen-type-creature-spell`: "Spend this mana only to cast a creature
 *    spell of the chosen type" (Cavern of Souls). The first
 *    restriction keyed on a value the SOURCE chose rather than on a fixed
 *    characteristic: the creature type is the producing permanent's as-enters
 *    choice (`CardInstanceState.chosenSubtypes`, CR 614.12a), snapshotted onto
 *    the unit at deposit (`RestrictedMana.chosenCreatureType`) so the mana
 *    keeps its restriction after the source leaves. Eligible at a spell-cast
 *    site when the spell is a creature whose subtypes (a changeling's are
 *    every creature type, CR 702.73a) include that type; never at an
 *    activation. No chosen type → fails CLOSED.
 *  - `chosen-type-creature-spell-or-ability`: "Spend this mana only to cast a
 *    creature spell of the chosen type or activate an ability of a creature
 *    source of the chosen type" (Secluded Courtyard, Unclaimed Territory's
 *    wider sibling). `chosen-type-creature-spell`'s spell half, same snapshot,
 *    plus an activation whose source is a creature of that type.
 *  - `instant-or-sorcery-spell`: "Spend this mana only to cast an instant or
 *    sorcery spell" (Great Hall of the Biblioplex, Hydro-Channeler). A
 *    spell-cast permission keyed on either of two card types (CR 106.6);
 *    never eligible at an activation.
 *  - `creature-spell-mv4-or-x`: "Spend this mana only to cast creature spells
 *    with mana value 4 or greater or creature spells with {X} in their mana
 *    costs" (Helga, Skittish Seer). Keyed on the spell's MANA COST, read off
 *    the `RestrictionSubject`; a spell with {X} qualifies whatever the X, so
 *    the announced value (CR 202.3e) never decides. Never eligible at an
 *    activation. */
export type ManaRestriction =
    | "creature-spell"
    | "artifact-spell"
    | "cumulative-upkeep"
    | "artifact-ability"
    | "legendary-spell"
    | "not-nonartifact-spell"
    | "colorless-eldrazi"
    | "chosen-type-creature-spell"
    | "instant-or-sorcery-spell"
    | "creature-spell-mv4-or-x"
    | "chosen-type-creature-spell-or-ability";
/** CR 106.6 / 614.12a — the restrictions keyed on the creature type their
 *  SOURCE chose, which every deposit must snapshot onto the unit. */
export type ChosenTypeManaRestriction = Extract<
    ManaRestriction,
    `chosen-type-${string}`
>;
/** The characteristics a mana restriction keyed on COLOUR, SUBTYPE or MANA
 *  COST reads off the spell being cast or the source whose ability is being activated
 *  (CR 106.6). Colour and subtype are not on the type line the older
 *  `spellTypes` / `sourceTypes` channels carry. Absent at a site that has no
 *  subject, which fails such a restriction CLOSED. */
export type RestrictionSubject = {
    colors: readonly string[];
    subtypes: readonly string[];
    /** CR 202.3 — a spell's mana value with each {X} counted as 0. Absent for
     *  an ability's source: no restriction reads it there. */
    manaValue?: number;
    /** CR 107.3 — the spell prints {X} in its mana cost. */
    hasVariableCost?: boolean;
};
/** CR 106.6 (issue #9861) — the object a mana payment is FOR, as a spend
 *  restriction judges it: a spell being cast (its card types, supertypes and
 *  colour/subtype subject), an activated ability (its source's types and
 *  subject), or a `may-pay` leg (the one restriction the choice admits).
 *  `restrictedManaMayPay` (`state.ts`) is the one reader. */
export type ManaPaymentSubject =
    | {
          kind: "spell";
          types: readonly string[];
          supertypes: readonly string[];
          subject?: RestrictionSubject;
      }
    | {
          kind: "ability";
          sourceTypes: readonly string[];
          sourceSubject?: RestrictionSubject;
      }
    | { kind: "may-pay"; restriction?: ManaRestriction };
/** Pile-division divide-then-choose family (ADR 0053, CR-generic "separate
 *  into two piles" cycle — Fact or Fiction, Do or Die, …). Two ordered
 *  members driven by ONE `divideIntoPiles` Effect Script Op:
 *  - `divide-piles` — raised for the DIVIDER: a total 2-way partition of the
 *    object set (reuses the `ZonePickKind` "partition" submission shape —
 *    zone + candidateIds + a `{min:0,max:N}` subset pick — so it rides the
 *    existing generic zone-pick validation/enumeration/bot paths with no
 *    special-casing).
 *  - `pick-pile` — raised for the CHOOSER once the divider has submitted: an
 *    abstract "A" or "B" pick over the two now-completed piles (mirrors
 *    `option-pick`'s shape, carrying the actual piles as `pileA`/`pileB` so
 *    the chooser's UI can render pile contents before deciding).
 *  The two decisions are by DISTINCT players and the chooser must see the
 *  completed piles, so they are two separate pending-choice entries, never a
 *  combined submission (ADR 0053 "alternative rejected"). */
export type DividePilesKind = "divide-piles" | "pick-pile";

/** Reflexive Madness cast-choice (CR 702.35a). A yes/no-shaped decision — "cast
 *  the discarded-and-exiled card for its madness cost, or put it into your
 *  graveyard" — raised when the madness reflexive trigger resolves
 *  (`openMadnessCastWindow`). Its own STACKLESS family (like `land-entry-tapped`)
 *  because the trigger has already left the stack, so there is no stack item to
 *  commit an answer into. Unlike every other family the ACCEPT ("Cast") is NOT a
 *  submit mutation: the client fires the ordinary `announceCast` on the exiled
 *  card (`PendingChoice.cardInstanceId`), which consumes this choice and runs the
 *  normal cast flow (targets / mana). Only the DECLINE routes through a dedicated
 *  `submitMadnessDecline` mutation (like `land-entry` → `submitLandEntryChoice`),
 *  binning the card. Holds priority while pending, so the owner can never lose the
 *  cast by accidentally passing priority. */
export type MadnessCastChoiceKind = "madness-cast";

/** Reflexive Rebound cast-choice (CR 702.88a). A yes/no-shaped decision —
 *  "cast this spell again from exile without paying its mana cost, or leave
 *  it exiled" — raised when the rebound reflexive trigger resolves
 *  (`openReboundCastWindow`, gre/rebound.ts). A PARALLEL family to
 *  `MadnessCastChoiceKind` (same stackless shape, same Cast/Decline UI, same
 *  Model A plumbing) — kept as its own kind rather than folded into
 *  `madness-cast` to avoid renaming shipped code (gre-development.md §
 *  DSL-first authoring). Unlike Madness's decline (→ graveyard), Rebound's
 *  decline leaves the card exiled (CR 702.88c) — no zone change. */
export type ReboundCastChoiceKind = "rebound-cast";

/** Draw-replacement pay-choice (CR 614, ADR 0061 — Zur's Weirding). When an
 *  affected player would draw under an interactive draw replacement, the
 *  would-be-drawn card is revealed and any OTHER player may pay life to put it
 *  into its owner's graveyard instead. This is the paying player's yes/no
 *  decision. Its own STACKLESS family (like `land-entry-tapped` / `madness-cast`)
 *  because it is raised by the phase-level DRAW STEP, which has no stack item to
 *  commit an answer into; it flows through its own `submitDrawReplacementPay`
 *  mutation. The paying player is `PendingChoice.playerId` (holds priority); the
 *  drawing player (who draws on decline) rides `zoneOwnerId`; the revealed top
 *  card rides `cardInstanceId` (marked known to the payer so their client can
 *  render it); the life cost rides `cost` (`{ life: N }`). The DSL `draw` Op's
 *  effect-draw interactive path instead uses `requestMayPay` (stack-coupled), so
 *  this family covers only the turn-based draw. */
export type DrawReplacementChoiceKind = "draw-replacement";

/** Replacement-order choice (CR 616.1, ADR 0190). Two or more replacement
 *  and/or prevention effects would modify the same damage event and the order
 *  can change the outcome (CR 616.1e, `isReplacementChoiceOwed`): the affected
 *  player — or the affected object's controller — picks which applies first.
 *  Its own STACKLESS family (like `draw-replacement`, which it generalises):
 *  the choice is raised by a probe of a whole unit of work — a stack
 *  resolution or a combat damage step — before any of it runs, so there is no
 *  half-run item to commit into. The options ride `options` (one per
 *  candidate, labelled by card and clause), the event rides `prompt`, the
 *  ledger key and the unit to resume ride `replacementOrder`; the answer is a
 *  single option id, through its own `submitReplacementOrder` mutation. */
export type ReplacementOrderChoiceKind = "replacement-order";

/** Miracle reveal choice (CR 702.94a). A yes/no decision — "reveal this card
 *  as you draw it" — raised for the drawing player the instant a card with a
 *  miracle cost is drawn as the FIRST card they have drawn this turn, before
 *  the drawing effect proceeds to any further draw (`gre/miracle.ts`). Its
 *  own family because it is raised at TWO kinds of site: by the DSL `draw` Op
 *  mid-resolution (stack-coupled — the answer is committed into the resolving
 *  item's `collectedChoices` and the resolution resumes at the next card) and
 *  by the phase-level turn-based draw or a synchronous engine draw
 *  (STACKLESS, `stackItemId: ""` — the answer is applied directly). Both flow
 *  through the one `submitMiracleReveal` mutation. Always
 *  `privateToChooser`: the prompt exists only when a miracle card was in fact
 *  drawn, so its mere presence would disclose the draw. */
export type MiracleRevealChoiceKind = "miracle-reveal";

/** Numeric-nomination family (CR 107.1b / 107.3f, issue #1701). The chooser
 *  answers with a NUMBER, not a set of instance ids: "choose a number", and —
 *  with `paysMana` set — "pay any amount of mana" / "you may pay {X}", where
 *  the value of X is not defined by the ability's text and the controller
 *  chooses it AS THE ABILITY RESOLVES (CR 107.3f). The nominated amount is
 *  committed into the stack item's `collectedChoices` as a NUMERIC binding a
 *  later Op reads back as an `EffectValue` (`{ ref: "$paid" }`).
 *
 *  ONE family, deliberately, for both the bare nomination and the paying one
 *  (issue #1701 / #1421): the submission shape, the mutation, the client
 *  affordance and the bot's bounded enumeration are identical, and only
 *  `paysMana` decides whether the answer also spends mana. The range the
 *  chooser picks from is never re-derived per consumer — `numberChoiceRange`
 *  (gre/state.ts) is its single authority, because for a paying nomination the
 *  ceiling is the payer's LIVE spendable pool (the chooser may still activate
 *  mana abilities while the prompt is open) rather than anything frozen onto
 *  the entry.
 *
 *  Amount 0 IS the decline (paying {X} with X = 0 and declining are
 *  game-observably identical), so there is no separate accept/decline flag and
 *  no second prompt — one prompt per decision (Arena parity, issue #2244).
 *  Flows through its own `submitNumberChoice` mutation, like `name-card` →
 *  `submitNameCard`: the submission is a scalar, not a list of ids. */
export type NumberChoiceKind = "number-pick";

/** CR 733.2b — the shortcut response: the one prompt the other player gets
 *  when the player with priority proposes a loop (CR 733.2a). Not raised by a
 *  resolving object: the proposal rides on the choice (`PendingChoice.shortcut`)
 *  and the answer — accept, or the repetition at which they will deviate — is
 *  submitted through its own `respondToShortcut` mutation. */
export type ShortcutResponseChoiceKind = "shortcut-response";

/** One of the PROPOSER's game choices in a proposed shortcut (CR 733.2a).
 *  Passes are not steps: accepting the proposal is agreeing to pass, so the
 *  engine passes for whichever player holds priority between two steps while
 *  the stack is non-empty (`gre/shortcut.ts`). Ids name objects that persist
 *  across repetitions; a choice's own identity (`stackItemId`, `choiceId`)
 *  is fresh every repetition and is read off the head choice instead. */
export type ShortcutStep =
    /** CR 602.2 — activate an ability that needs no further input. */
    | { kind: "activate-ability"; cardInstanceId: string; abilityId: string }
    /** CR 608.2d / 603.3c — answer the head pending choice of `choiceKind`
     *  with these ids (an option id, a mode id, a card id). */
    | {
          kind: "resolution-choice";
          choiceKind: PendingChoiceKind;
          cardInstanceIds: string[];
      }
    /** CR 603.3d — the targets of a target selection the engine raised (a
     *  triggered ability put on the stack). */
    | {
          kind: "submit-target";
          targets: {
              type: "permanent" | "player" | "spell" | "graveyard-card";
              id: string;
              playerId?: string;
          }[];
      };

/** A shortcut proposal (CR 733.2a), carried on the `shortcut-response`
 *  choice. Public by CR 733.2a — the proposal is made out loud. */
export type ShortcutProposal = {
    proposerId: string;
    /** The proposer's choices for ONE repetition. */
    steps: ShortcutStep[];
    /** How many repetitions — derived by the server from the loop certificate
     *  (`gre/loopCertificate.ts`), never supplied by a client. */
    repetitions: number;
    /** The certificate's classification (`lethal` / `advantage`). */
    loopKind: "lethal" | "advantage";
};

/** The shortcut on offer to its proposer before they propose it (CR 733.2a):
 *  the proposal `proposeShortcut` would queue from the position saved at
 *  `seq`, certified by the same `certifyShortcut`. Advisory, read by the
 *  proposer's board only: it is stale once the game's `seq` moves past it,
 *  and `proposeShortcut` re-certifies whatever it is sent. */
export type ShortcutOffer = ShortcutProposal & { seq: number };

export type PendingChoiceKind =
    | ZonePickKind
    | YesNoChoiceKind
    | LandEntryChoiceKind
    | OrderChoiceKind
    | OpeningHandChoiceKind
    | OptionChoiceKind
    | TriggerModeChoiceKind
    | NameCardChoiceKind
    | RandomRevealKind
    | DividePilesKind
    | MadnessCastChoiceKind
    | ReboundCastChoiceKind
    | NumberChoiceKind
    | ShortcutResponseChoiceKind
    | DrawReplacementChoiceKind
    | MiracleRevealChoiceKind
    | ReplacementOrderChoiceKind;
