/**
 * What the Bot-play sweep gives a card whose script counts the holder's OWN
 * permanents or graveyard cards (CR 608.2h, the `count` value): "deals
 * damage to target player equal to the number of Goblins you control", "...
 * equal to the number of artifact cards in your graveyard" — or every
 * player's, the holder's among them: "... equal to the number of Clerics on
 * the battlefield".
 *
 * The generated holder controls no Goblin and has no artifact card in its
 * graveyard, so the count is 0, the cast changes nothing, and the search
 * rightly prunes it as a pass — the card read `never-chosen`, a limit of the
 * harness and not a fact about the Bot. The position learns the shape
 * instead: cards the count's filter matches, in the counted zone on the
 * holder's side, so the counted quantity is positive and the card does what
 * it says.
 *
 * Read off the count's own filter through `sweepPermanentFilter`, the literal
 * mapping the latent hand term reads the board with; a filter it cannot read,
 * or one naming a game-state property (tapped, attacking, a token, entered
 * this turn) no card in a zone can be posed with, poses nothing.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/bot-source-files.ts`).
 */

import { getAllCatalogueCards } from "../../cards/catalogue";
import { getCardColors } from "../../cards/colors";
import { matchesPermanentFilter } from "../../cards/filters";
import type {
    CardDefinition,
    EffectCardFilter,
    EffectCountSpec,
} from "../../cards/types";
import type { ScenarioCard } from "../../debugScenarioSpec";
import { manaValue } from "../constants";
import { sweepPermanentFilter, UNREADABLE_SWEEP_FILTER } from "./latentBoard";

/** Matching cards posed per counted zone: enough for the quantity to pay for
 *  the card. */
export const COUNTED_CARDS = 3;

/** The zones a count can be posed in: a permanent on the battlefield
 *  (CR 110) or a card in the graveyard (CR 404) — public zones the spec
 *  places a named card in. */
type PosedZone = "battlefield" | "graveyard";

/** Filter fields a CARD carries whatever zone it sits in (CR 109.3
 *  characteristics, CR 113 abilities). The rest of the readable set —
 *  `tapped`, `isAttacking`, `isToken`, `enteredThisTurn`,
 *  `controlledSinceTurnStart` — is game state a posed card does not have. */
const CHARACTERISTIC_FILTER_KEYS: ReadonlySet<string> = new Set([
    "type",
    "excludeType",
    "subtype",
    "supertype",
    "excludeSupertype",
    "color",
    "colorCountAtLeast",
    "hasAbility",
    "excludeAbility",
]);

/** CR 109.5 — "you", "your": the count reads the holder's own zone.
 *  An all-players count ("the number of Clerics on the battlefield", "in all
 *  graveyards") SUMS every player's zone, the holder's among them, so cards
 *  posed on the holder's side raise it just the same. The smallest-per-player
 *  scope is a MIN the holder's side alone cannot raise: no claim. */
function countsHolderZone(
    spec: EffectCountSpec
): spec is EffectCountSpec & { zone: PosedZone } {
    const holderScope =
        (spec.controller === "controller" && !spec.acrossAllPlayers) ||
        (spec.acrossAllPlayers === true && spec.controller === undefined);
    return (
        holderScope &&
        !spec.smallestAcrossPlayers &&
        spec.picks === undefined &&
        (spec.zone === "battlefield" || spec.zone === "graveyard")
    );
}

/** Every `count` value under `node` reading the holder's own zone. */
function holderCounts(
    node: unknown,
    found: (EffectCountSpec & { zone: PosedZone })[] = []
): (EffectCountSpec & { zone: PosedZone })[] {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) holderCounts(node[i], found);
        return found;
    }
    if (node === null || typeof node !== "object") return found;
    const rec = node as Record<string, unknown>;
    const count = rec.count as EffectCountSpec | undefined;
    if (
        count !== null &&
        typeof count === "object" &&
        typeof count.zone === "string" &&
        countsHolderZone(count)
    )
        found.push(count);
    const valueList = Object.values(rec);
    for (let i = 0; i < valueList.length; i++)
        holderCounts(valueList[i], found);
    return found;
}

/** The cheapest catalogue card the count's filter matches that can sit in
 *  `zone` — a permanent card for the battlefield (CR 110.4a) — with no
 *  ability of its own to act in the position. Keyword-only cards rank after
 *  vanilla ones; mana value, then name, break ties, so the pick is stable. */
function countedCard(
    zone: PosedZone,
    filter: EffectCardFilter | undefined
): CardDefinition | null {
    if (
        filter !== undefined &&
        !Object.keys(filter).every((k) => CHARACTERISTIC_FILTER_KEYS.has(k))
    )
        return null;
    const permanentFilter = sweepPermanentFilter(filter);
    if (permanentFilter === UNREADABLE_SWEEP_FILTER) return null;
    const candidates = getAllCatalogueCards()
        .filter(
            (c) =>
                (zone === "graveyard" ||
                    !c.types.some((t) => t === "Instant" || t === "Sorcery")) &&
                !c.triggeredAbilities?.length &&
                !c.triggerDescriptors?.length &&
                !c.activatedAbilities?.length &&
                !c.staticEffects?.length &&
                (permanentFilter === undefined ||
                    matchesPermanentFilter(
                        {
                            id: c.id,
                            name: c.name,
                            types: c.types,
                            subtypes: c.subtypes ?? [],
                            supertypes: c.supertypes ?? [],
                            colors: getCardColors(c),
                            staticAbilities: c.staticAbilities ?? [],
                        },
                        permanentFilter
                    ))
        )
        .sort(
            (a, b) =>
                (a.staticAbilities?.length ? 1 : 0) -
                    (b.staticAbilities?.length ? 1 : 0) ||
                manaValue(a.manaCost) - manaValue(b.manaCost) ||
                a.name.localeCompare(b.name)
        );
    return candidates[0] ?? null;
}

/** The cards the position hands a card whose script counts the holder's own
 *  battlefield or graveyard: {@link COUNTED_CARDS} the count matches, in the
 *  counted zone, once per distinct count — or none. */
export function countedAmountPose(def: CardDefinition): ScenarioCard[] {
    const scripts = [
        def.effects ?? [],
        ...(def.modes ?? []).map((m) => m.effects ?? []),
    ];
    const counts = holderCounts(scripts);
    const seen = new Set<string>();
    const cards: ScenarioCard[] = [];
    for (let i = 0; i < counts.length; i++) {
        const { zone, filter } = counts[i];
        const key = JSON.stringify([zone, filter ?? null]);
        if (seen.has(key)) continue;
        seen.add(key);
        const card = countedCard(zone, filter);
        if (!card) continue;
        cards.push({
            name: card.name,
            owner: "me",
            zone,
            count: COUNTED_CARDS,
        });
    }
    return cards;
}
