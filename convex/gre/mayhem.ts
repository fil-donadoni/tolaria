// Mayhem (CR 702.187) — a keyword-cast capability that lets a card its owner
// discarded this turn be cast (or, costless, played) from their graveyard.
//
// 702.187a Mayhem is a static ability that functions while the card with
//          mayhem is in a player's graveyard.
// 702.187b "Mayhem [cost]" means "As long as you discarded this card this
//          turn, you may cast it from your graveyard by paying [cost] rather
//          than paying its mana cost." Casting a spell using its mayhem
//          ability follows the rules for paying alternative costs in rules
//          601.2b and 601.2f–h.
// 702.187c "Mayhem" without a cost means "You may play this card from your
//          graveyard if you discarded it this turn."
//
// Engine/cost-system infrastructure, NOT an Effect Script Op. The memory is a
// TURN STAMP, `CardInstanceState.discardedOnTurn`, written by the one discard
// choke point (`discardToGraveyard`) only when the discarded card lands in its
// owner's graveyard, and deleted by `noteGraveyardDeparture` when it leaves
// (CR 400.7). No cleanup sweep: a card discarded to hand size (CR 514.1) was
// discarded this turn, and CR 514.3a can give priority in that same step.
//
// The permission rides `graveyardCastMechanism` (`"mayhem"`) for a cast and
// `graveyardLandPlayPermitted` for a land play; a mayhem spell resolves like a
// hand cast (no exile rider).
import type { ManaCost } from "../cards/types";
import { tryGetDefinition } from "../cards";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
} from "./state/declarations";

/** The keyword string a costless-mayhem card prints in `staticAbilities[]`
 *  (CR 702.187c). Matches the Mechanics Registry row `mayhem`. */
export const MAYHEM_KEYWORD = "mayhem";

/** CR 702.187b/c — the card's mayhem ability: `{ cost }` for "Mayhem [cost]",
 *  `{}` for the costless form, `undefined` when it has none. */
export function getMayhem(
    card: Pick<CardInstanceState, "card" | "staticAbilities">
): { readonly cost?: ManaCost } | undefined {
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    if (def?.mayhem !== undefined) return { cost: def.mayhem };
    if (
        card.staticAbilities?.includes(MAYHEM_KEYWORD) === true ||
        def?.staticAbilities?.includes(MAYHEM_KEYWORD) === true
    ) {
        return {};
    }
    return undefined;
}

/** CR 702.187b/c — "if you discarded it this turn": the stamp the discard
 *  choke point wrote is this turn's. */
export function discardedThisTurn(
    state: GameState,
    card: CardInstanceState
): boolean {
    return (
        card.discardedOnTurn !== undefined &&
        card.discardedOnTurn === state.turn
    );
}

/** CR 702.187b/c — the live mayhem permission of `card` for `casterId`, read
 *  off the card alone: the ability, when the card has one, `casterId` owns
 *  it ("you discarded", "your graveyard") and it was discarded this turn.
 *  The caller establishes the card is in its owner's graveyard. */
export function liveMayhem(
    state: GameState,
    card: CardInstanceState,
    casterId: string
): { readonly cost?: ManaCost } | undefined {
    if (card.ownerId !== casterId) return undefined;
    if (!discardedThisTurn(state, card)) return undefined;
    return getMayhem(card);
}

/** CR 702.187a/b/c — the live mayhem permission of `card`, a member of
 *  `player`'s graveyard, for `casterId`: the ability, when the card has one,
 *  `casterId` owns it ("you discarded", "your graveyard") and it was discarded
 *  this turn. `undefined` otherwise. The caller establishes membership. */
export function liveMayhemForMember(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState,
    casterId: string
): { readonly cost?: ManaCost } | undefined {
    if (casterId !== player.id) return undefined;
    return liveMayhem(state, card, casterId);
}

/** CR 702.187b/c — the card in `player`'s graveyard with `instanceId` that
 *  mayhem lets `player` cast right now, or undefined. A land is played, never
 *  cast (CR 305.9). */
export function findMayhemCastable(
    state: GameState,
    player: PlayerState,
    instanceId: string
): CardInstanceState | undefined {
    const card = player.graveyard.find((c) => c.id === instanceId);
    if (!card || card.types.includes("Land")) return undefined;
    // CR 601.2b — a cast announced under a graveyard play permission is that
    // permission's, never this one's.
    if (card.castUnderGraveyardPermission === true) return undefined;
    return liveMayhemForMember(state, player, card, player.id)
        ? card
        : undefined;
}

/** CR 702.187c / 305.1 — whether costless mayhem lets `player` play `card`, a
 *  land in their own graveyard, as a land right now as far as the zone
 *  permission goes; the land drop and the sorcery window are the caller's.
 *  "Mayhem [cost]" casts, so only the costless form plays a land. */
export function mayhemLandPlayPermitted(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): boolean {
    const mayhem = liveMayhemForMember(state, player, card, player.id);
    return mayhem !== undefined && mayhem.cost === undefined;
}
