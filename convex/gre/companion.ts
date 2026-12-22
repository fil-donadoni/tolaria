// Companion (CR 702.139, ADR 0064) — deck-construction condition predicates,
// the sideboard -> slot selector, and the `summon-companion` special-action
// (CR 116.2) legality predicate.
//
// A companion's condition is a `(deck) => boolean` predicate evaluated ONCE,
// at game init, against the player's MAINDECK — it is deckbuild logic, not an
// on-resolution effect, so DSL-first (ADR 0045) does not govern this module
// (issue #701 / ADR 0064). The `companion` keyword itself is a single
// Mechanics Registry row (`convex/cards/mechanicsRegistry.ts`); the per-card
// condition predicate is separate engine data, kept here.
//
// Companion is modeled as a SINGLE per-player slot (`PlayerState.companion`),
// not a general "outside the game" zone (ADR 0064) — code that enumerates
// GameState zones must not treat it as one.

import type { CardDefinition, CardType } from "../cards/types";
import { PERMANENT_TYPES } from "../cards/types";
import { tryGetDefinition } from "../cards";
import type { GameState, PlayerState } from "./state";
import { grantKnowledgeToAll } from "./state";
import { isSorceryTimingFor } from "./phases";
import { manaValue } from "./constants";
import { specialActionPaymentPlan } from "./specialActionPayment";
import { LAND_SUBTYPE_MANA } from "./manaColors";

/** CR 702.139a — a companion's deck-construction condition: true when `deck`
 *  (the player's maindeck, resolved to full `CardDefinition`s) satisfies it.
 *  Evaluated once at game init (`buildInitialGameState` / `buildPlayerState`
 *  in `convex/game.ts`) against the Match deck's maindeck snapshot; never
 *  re-evaluated mid-game (a Bo3 re-scans per Game, after sideboarding). */
export type CompanionCondition = (deck: readonly CardDefinition[]) => boolean;

/** CR 702.139d — Lutri, the Spellchaser's condition, MODERN Oracle wording
 *  (post-erratum, ADR "modern Scryfall Oracle text" convention): "Each
 *  nonland card in your starting deck has a different name." Unlike the
 *  original printed text ("no duplicate cards, except basic lands"), the
 *  current wording exempts EVERY land (not only basics) — only nonland cards
 *  must be unique by name. */
export const singleton: CompanionCondition = (deck) => {
    const seen = new Set<string>();
    for (let i = 0; i < deck.length; i++) {
        const def = deck[i];
        if (def.types.includes("Land")) continue;
        if (seen.has(def.name)) return false;
        seen.add(def.name);
    }
    return true;
};

/** Shared combinator (ADR 0064) for a companion condition of the shape
 *  "every PERMANENT card in your starting deck satisfies `pred`" — Lurrus,
 *  the Dream-Den's "every permanent card has mana value 2 or less" (CR
 *  702.139a). Non-permanent cards (instants, sorceries) are EXEMPT — only
 *  cards typed as a CR 300.1 permanent type (`PERMANENT_TYPES`, incl. Land)
 *  are constrained, mirroring how `singleton` above exempts lands from its
 *  own uniqueness check. Factored out (rather than inlined once) since a
 *  second companion — Zirda, the Dawnwaker's "every permanent card has an
 *  activated ability" — needs the exact same shape. */
export function everyPermanent(
    pred: (def: CardDefinition) => boolean
): CompanionCondition {
    const permanentTypes: readonly CardType[] = PERMANENT_TYPES;
    return (deck) =>
        deck.every(
            (def) =>
                !def.types.some((t) => permanentTypes.includes(t)) || pred(def)
        );
}

/** CR 702.139a — Lurrus of the Dream-Den's condition: "Each permanent card in
 *  your starting deck has mana value 2 or less." Built on `everyPermanent`
 *  above; the per-card mana value read via `manaValue` (constants.ts) — the
 *  same helper the graveyard-cast permission itself uses
 *  (`graveyardPlayPermissionCovers`, gre/rules.ts) to keep the
 *  deckbuild condition and the battlefield ability's cap textually aligned. */
export const permanentManaValueAtMost2: CompanionCondition = everyPermanent(
    (def) => manaValue(def.manaCost) <= 2
);

/** Does `def` have an activated ability (CR 602.1), for Zirda, the
 *  Dawnwaker's "every permanent card has an activated ability" condition?
 *  Two sources, because not every activated ability is a literal
 *  `activatedAbilities[]` entry: a BASIC land's mana ability is derived at
 *  read time from its basic land subtype (`LAND_SUBTYPE_MANA`,
 *  `getBasicLandMana` in `gre/constants.ts`) rather than declared on the
 *  `CardDefinition` — Forest carries no `activatedAbilities` at all. Missing
 *  that arm would fail every basic land against this condition, which is
 *  wrong: a Forest's "{T}: Add {G}" is exactly the activated ability the
 *  clause is asking about. */
function hasActivatedAbility(def: CardDefinition): boolean {
    if ((def.activatedAbilities?.length ?? 0) > 0) return true;
    return (
        def.types.includes("Land") &&
        (def.subtypes?.some((subtype) => subtype in LAND_SUBTYPE_MANA) ?? false)
    );
}

/** Zirda, the Dawnwaker's condition (CR 702.139a): "Each permanent card in
 *  your starting deck has an activated ability." Built on `everyPermanent`
 *  above — the same combinator Lurrus's condition uses, factored out for
 *  exactly this second consumer (see its doc comment). */
export const permanentHasActivatedAbility: CompanionCondition =
    everyPermanent(hasActivatedAbility);

/** CR 100.2a — a constructed deck's minimum deck size. The companion
 *  condition below is measured against it ("at least twenty cards more than
 *  the minimum deck size"); every format the engine ships is constructed. */
const MINIMUM_DECK_SIZE = 60;

/** Yorion, Sky Nomad's condition (CR 702.139a): "Your starting deck contains
 *  at least twenty cards more than the minimum deck size." The starting deck
 *  is the maindeck after sideboard cards are set aside (CR 702.139b), so it
 *  is the whole `deck` handed in — lands included, no card exempt. */
export const deckHasTwentyOverMinimum: CompanionCondition = (deck) =>
    deck.length >= MINIMUM_DECK_SIZE + 20;

/** Lutri, the Spellchaser's card id (IKO). NOT imported by the card
 *  definition (`convex/cards/sets/iko/multicolor.cards.ts`) — that would form a
 *  real import CYCLE (multicolor.ts → this module → `../cards` registry →
 *  multicolor.ts, since `selectCompanion` below needs `tryGetDefinition`),
 *  and a circular-load object-literal property snapshot can freeze at
 *  `undefined` depending on import order. The card file keeps its own
 *  literal copy of this SAME id with a cross-reference comment; the pair is
 *  exercised end-to-end by `companion.test.ts`'s `selectCompanion` tests
 *  (which import the real `lutri` CardDefinition and assert it round-trips
 *  through the sideboard→slot selector) — a drift between the two literals
 *  would show up there as Lutri failing to auto-declare. */
export const LUTRI_ID = "fb1189c9-7842-466e-8238-1e02677d8494";

/** Lurrus of the Dream-Den's card id (IKO). Same anti-cycle rationale as
 *  `LUTRI_ID` above — NOT imported by the card definition
 *  (`convex/cards/sets/iko/multicolor.cards.ts`); the card file keeps its own
 *  literal copy of this SAME id, cross-referenced and kept in sync by
 *  `companion.test.ts`'s `selectCompanion` tests (round-tripping the real
 *  `lurrus` `CardDefinition` through the sideboard→slot selector) plus the
 *  Mechanics Registry catalogue sweep. */
export const LURRUS_ID = "5ad36fb2-c44e-4085-ba0d-54277841ad3a";

/** Zirda, the Dawnwaker's card id (IKO). Same anti-cycle rationale as
 *  `LUTRI_ID` above — NOT imported by the card definition
 *  (`convex/cards/sets/iko/multicolor.cards.ts`); the card file keeps its own
 *  literal copy of this SAME id, cross-referenced and kept in sync by
 *  `companion.test.ts`'s `selectCompanion` tests plus the Mechanics Registry
 *  catalogue sweep. */
export const ZIRDA_ID = "1bd8e61c-2ee8-4243-a848-7008810db8a0";

/** Yorion, Sky Nomad's card id (IKO). Same anti-cycle rationale as
 *  `LUTRI_ID` above — the card file keeps its own literal copy, kept in sync
 *  by `companion.test.ts`'s `selectCompanion` tests. */
export const YORION_ID = "275426c4-c14e-47d0-a9d4-24da7f6f6911";

/** Per-card companion condition lookup (CR 702.139a), keyed by
 *  `CardDefinition.id`. Kept separate from the Mechanics Registry — which
 *  only tracks the `companion` KEYWORD name (CR 702) — because the condition
 *  is card-specific deckbuild logic, not part of the keyword's own binding
 *  (ADR 0064). Grows by one entry per shipped companion. */
const COMPANION_CONDITIONS: Record<string, CompanionCondition> = {
    [LUTRI_ID]: singleton,
    [LURRUS_ID]: permanentManaValueAtMost2,
    [ZIRDA_ID]: permanentHasActivatedAbility,
    [YORION_ID]: deckHasTwentyOverMinimum,
};

/** CR 702.139c — the sideboard -> slot selector: scans `sideboardCardIds`
 *  for a Companion-keyword card whose condition `maindeckCardIds` (resolved
 *  to full definitions) satisfies, and returns its `CardDefinition` — or
 *  `undefined` when no companion qualifies (missing keyword, unregistered
 *  condition, or a failing condition). At most one companion is ever legal
 *  per deck (each companion is itself singleton — at most one physical copy
 *  in the 100-card pool), so the first qualifying match wins. */
export function selectCompanion(
    sideboardCardIds: readonly string[],
    maindeckCardIds: readonly string[]
): CardDefinition | undefined {
    const maindeck: CardDefinition[] = [];
    for (let i = 0; i < maindeckCardIds.length; i++) {
        const id = maindeckCardIds[i];
        const def = tryGetDefinition(id);
        if (def) maindeck.push(def);
    }
    for (let i = 0; i < sideboardCardIds.length; i++) {
        const cardId = sideboardCardIds[i];
        const def = tryGetDefinition(cardId);
        if (!def) continue;
        const isCompanion = def.staticAbilities?.some(
            (a) => a.toLowerCase() === "companion"
        );
        if (!isCompanion) continue;
        const condition = COMPANION_CONDITIONS[def.id];
        if (!condition) continue;
        if (condition(maindeck)) return def;
    }
    return undefined;
}

// ---------------------------------------------------------------------------
// Summon special action (CR 116.2 / 702.139a)
// ---------------------------------------------------------------------------

/** The companion summon's fixed cost: generic {3} (CR 702.139a), normalized
 *  the same way every other mana cost in the engine is (`{ X: N }` for the
 *  generic portion) so it can be handed straight to `specialActionPaymentPlan`/
 *  `payManaCost`. */
export const COMPANION_SUMMON_COST: Record<string, number> = { X: 3 };

/** CR 116.2 / 702.139a — true iff `player` may currently take the
 *  `summon-companion` special action: their own main phase, empty stack,
 *  holding priority, with no other action already in progress, an unused
 *  companion in the slot, and {3} affordable from the shared special-action
 *  plan `specialActionPaymentPlan` (ADR 0064) the mutation pays from. Special actions
 *  don't use the stack (CR 116.2a) and may be taken only when a player has
 *  priority AND isn't mid-payment on something else — mirrors the "ordinary
 *  priority window" gate `enumerateMoves` (moves.ts) applies before offering
 *  any other macro-move. Single source of truth shared by the enumerator
 *  (moves.ts), the legal-actions surface (legalActions.ts, via moves.ts),
 *  and the authoritative `summonCompanion` mutation (game.ts). */
export function canSummonCompanion(
    state: GameState,
    player: PlayerState
): boolean {
    if (!player.companion || player.companion.used) return false;
    if (state.priorityPlayerId !== player.id) return false;
    if (!isSorceryTimingFor(state, player.id)) return false;
    if (
        state.pendingCast ||
        state.pendingActivation ||
        state.pendingCompanionPay ||
        state.pendingTarget ||
        (state.pendingChoices && state.pendingChoices.length > 0)
    ) {
        return false;
    }
    // CR 106.6 (issue #3354) — the shared special-action plan counts a
    // bare-rider unit and preserves the payer's Demands (ADR 0034), the same
    // plan the `summonCompanion` mutation pays from.
    return (
        specialActionPaymentPlan(state, player, COMPANION_SUMMON_COST) !== null
    );
}

/** CR 116.2 / 702.139a — the zone move of the companion summon special action:
 *  the slot's card enters its owner's Hand and the slot is spent. Shared by the
 *  authoritative `summonCompanion` mutation (game.ts) and the Bot's
 *  `summonCompanionInSearch` so search and the real game cannot disagree.
 *  The slot's `instance` stays in place (a historical record — `used: true`
 *  alone gates a further summon).
 *
 *  ADR 0026 (issue #8735): the card was public in the Companion Slot and the
 *  move happens in full view, so it is known to every Player. The grant only
 *  stamps cards already in a Hand, so it FOLLOWS the push. CR 702.139a says
 *  nothing about hiding the card again. */
export function moveCompanionToHand(
    state: GameState,
    player: PlayerState
): void {
    const companion = player.companion;
    if (!companion) return;
    player.hand.push({ ...companion.instance, zone: "hand" });
    grantKnowledgeToAll(state, player.id, [companion.instance.id]);
    companion.used = true;
}
