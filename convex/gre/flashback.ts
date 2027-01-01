// Flashback (CR 702.34) — a keyword-cast capability that lets an instant or
// sorcery card be cast from its owner's graveyard for an alternative mana cost,
// then exiles the card as it resolves or leaves the stack.
//
// 702.34a Flashback appears on some instants and sorceries. It represents two
//         static abilities: one that functions while the card is in a player's
//         graveyard and another that functions while the card is on the stack.
//         "Flashback [cost]" means "You may cast this card from your graveyard
//         if the resulting spell is an instant or sorcery spell by paying
//         [cost] rather than paying its mana cost" and "If the flashback cost
//         was paid, exile this card instead of putting it anywhere else any
//         time it would leave the stack." Casting a spell using its flashback
//         ability follows the rules for paying alternative costs in rules
//         601.2b and 601.2f–h.
//
// Normal cast-timing rules for the card type still apply (a sorcery flashback
// is sorcery-speed, CR 117.1a) — flashback grants a cast PERMISSION from the
// graveyard, not a timing exception.
//
// Flashback is engine/cost-system infrastructure, NOT an Effect Script Op — a
// card's on-resolution effect stays DSL/`resolve()`; only the CAST permission
// and cost live here. The flashback cost is either printed on the card
// (`CardDefinition.flashback`) or granted at the instance level until end of
// turn (`CardInstanceState.grantedFlashback` — Snapcaster Mage).
import type { Color, FlashbackCost, ManaCost } from "../cards/types";
import { tryGetDefinition } from "../cards";
import { isExileCostEligible } from "../cards/exileCostEligibility";
import type { CardInstanceState, PlayerState } from "./state/declarations";
import type { SacrificeRequirement } from "./sacrificeChoice";

/** The flashback-only NON-mana additional cost (sacrifice permanents, tap untapped ones,
 *  exile a card from hand), independent of the mana portion (CR 702.34a). */
export type FlashbackAdditionalCost = Pick<
    FlashbackCost,
    | "sacrifice"
    | "sacrificeCount"
    | "tap"
    | "exileFromHand"
    | "life"
    | "discard"
>;

/** A raw `flashback` value may be a bare {@link ManaCost} (mana-only flashback,
 *  Faithless Looting) or the generalized {@link FlashbackCost} shape carrying a
 *  non-mana component (Lava Dart). This discriminant is exact: a `FlashbackCost`
 *  is the only shape with a `mana`/`sacrifice`/`tap`/`exileFromHand`/`life`/`discard` key, and a
 *  `ManaCost` never has one (its keys are colour/generic/X pips). */
function isFlashbackCostShape(
    raw: ManaCost | FlashbackCost
): raw is FlashbackCost {
    return (
        "mana" in raw ||
        "sacrifice" in raw ||
        "tap" in raw ||
        "exileFromHand" in raw ||
        "life" in raw ||
        "discard" in raw
    );
}

/** Normalize either accepted `flashback` shape to a {@link FlashbackCost}. A
 *  bare mana cost becomes `{ mana }`; a `FlashbackCost` passes through. */
export function normalizeFlashbackCost(
    raw: ManaCost | FlashbackCost
): FlashbackCost {
    return isFlashbackCostShape(raw) ? raw : { mana: raw };
}

/** The raw flashback value in effect for `card` — the instance-level grant
 *  (Snapcaster's `grantedFlashback`) if present, else the printed
 *  `CardDefinition.flashback`. Undefined when the card has no flashback. */
function getRawFlashback(
    card: CardInstanceState
): ManaCost | FlashbackCost | undefined {
    if (card.grantedFlashback) return card.grantedFlashback;
    const id = (card.card as { id?: string }).id;
    return id ? (tryGetDefinition(id)?.flashback ?? undefined) : undefined;
}

/** The full normalized flashback cost for `card`, or `undefined` when it has no
 *  flashback (CR 702.34a). */
export function getNormalizedFlashback(
    card: CardInstanceState
): FlashbackCost | undefined {
    const raw = getRawFlashback(card);
    return raw ? normalizeFlashbackCost(raw) : undefined;
}

/** The MANA portion of a card's flashback cost, or `undefined` when the card
 *  has no flashback OR the flashback cost has no mana component (Lava Dart:
 *  "Sacrifice a Mountain" pays no mana). An instance-level grant (Snapcaster
 *  Mage's `grantedFlashback`) overrides / supplies the printed
 *  `CardDefinition.flashback`. Callers that also need the non-mana component
 *  read {@link getFlashbackAdditionalCost}. */
export function getFlashbackCost(
    card: CardInstanceState
): ManaCost | undefined {
    return getNormalizedFlashback(card)?.mana;
}

/** The flashback-only NON-mana additional cost for `card`, or `undefined` when
 *  the card has no flashback or a purely-mana flashback (CR 702.34a / 118.5).
 *  Applies ONLY on a flashback (graveyard) cast — the caller gates on the cast
 *  zone. */
export function getFlashbackAdditionalCost(
    card: CardInstanceState
): FlashbackAdditionalCost | undefined {
    const fb = getNormalizedFlashback(card);
    if (!fb) return undefined;
    if (
        fb.sacrifice === undefined &&
        fb.tap === undefined &&
        fb.exileFromHand === undefined &&
        fb.life === undefined &&
        fb.discard === undefined
    ) {
        return undefined;
    }
    return {
        ...(fb.sacrifice !== undefined ? { sacrifice: fb.sacrifice } : {}),
        ...(fb.sacrificeCount !== undefined
            ? { sacrificeCount: fb.sacrificeCount }
            : {}),
        // CR 702.34a flashback, CR 701.26a — "Tap N untapped <filter>" (Battle Screech).
        ...(fb.tap !== undefined ? { tap: fb.tap } : {}),
        ...(fb.exileFromHand !== undefined
            ? { exileFromHand: fb.exileFromHand }
            : {}),
        // CR 702.34a / 119.4 — "Pay N life" (Deep Analysis).
        ...(fb.life !== undefined ? { life: fb.life } : {}),
        // CR 702.34a flashback, CR 701.9a discard — "Discard a card" (Twinned Vision).
        ...(fb.discard !== undefined ? { discard: fb.discard } : {}),
    };
}

/** CR 702.34a / 118.8 — the flashback cost's permanent legs as requirements of
 *  the cast's one permanent-cost selection: the sacrifice ("Sacrifice three
 *  creatures") and the tap ("Tap three untapped white creatures you control").
 *  The tap requirement only ever takes an UNTAPPED permanent, whatever its
 *  filter says. The ONE builder the announcement (`game.ts`), the Bot's cast
 *  picks (`castCostPicks.ts`) and the castability gate (`rules.ts`) share, so
 *  the three can never charge different legs. Not snapshot-flagged: no
 *  flashback resolution reads a sacrificed permanent. */
export function flashbackPermanentRequirements(
    add: FlashbackAdditionalCost | undefined
): SacrificeRequirement[] {
    const out: SacrificeRequirement[] = [];
    if (add?.sacrifice) {
        out.push({ filter: add.sacrifice, count: add.sacrificeCount ?? 1 });
    }
    if (add?.tap) {
        out.push({
            filter: { ...add.tap.filter, tapped: false },
            count: add.tap.count,
            action: "tap",
        });
    }
    return out;
}

/** True iff `card` currently has a Flashback cost of any shape — mana-only,
 *  a non-mana cost, or both (printed or granted). Note this is NOT
 *  `getFlashbackCost(card) !== undefined`: a purely non-mana flashback (Lava
 *  Dart) has no mana portion yet is still castable via flashback. */
export function hasFlashback(card: CardInstanceState): boolean {
    return getNormalizedFlashback(card) !== undefined;
}

/** CR 702.34a / 118.5 / 601.2a — the number of cards in `player`'s OWN
 *  graveyard eligible to pay a `flashbackExileFromGraveyard` cost: matching
 *  `color` (undefined = any card), EXCLUDING `excludeInstanceId` (the flashback
 *  card can't pay for its own cost). This is BOTH the affordability bound
 *  (`canPayFlashbackExile` — need `>= chosenX`) AND the maximum X the caster may
 *  legally announce on the flashback cast, since the cost demands EXACTLY
 *  `chosenX` such cards. NOT server-only: `gameProjections.ts` also calls this
 *  to emit `flashbackExileMaxX`, the client's X cap for the same cost — so it
 *  delegates to the shared `isExileCostEligible` (issue #1659) rather than
 *  re-deriving the colour check, keeping the client cap and the server
 *  announce check from ever diverging (`getEffectiveToughness`-style
 *  single-source pattern). */
export function flashbackExileEligibleCount(
    player: PlayerState,
    color: Color | undefined,
    excludeInstanceId: string
): number {
    return player.graveyard.filter((c) =>
        isExileCostEligible(c, excludeInstanceId, color)
    ).length;
}

/** CR 702.34a — the card in `player`'s graveyard with `instanceId` that can be
 *  cast via Flashback right now (it carries a flashback cost), or `undefined`.
 *  Only the graveyard zone is a legal flashback source; a card being flashed
 *  back is located here by the cast path, mirroring `findCastableExileCard`. */
export function findFlashbackCastable(
    player: PlayerState,
    instanceId: string
): CardInstanceState | undefined {
    const card = player.graveyard.find((c) => c.id === instanceId);
    if (!card) return undefined;
    return hasFlashback(card) ? card : undefined;
}
