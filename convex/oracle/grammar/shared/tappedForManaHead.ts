/**
 * Shared sub-grammar: TAPPED FOR MANA — "whenever <a permanent> is tapped for
 * mana" (CR 106.12), its tapped permanent read ONCE and offered to every
 * position a card prints it in:
 *
 *   "whenever enchanted <noun> is tapped for mana"   the Aura's host
 *   "whenever a <noun> is tapped for mana"           any permanent, passive
 *   "whenever a player taps a <noun> for mana"       any permanent, active
 *   "whenever you tap a <noun> for mana"             one you control
 *   "whenever you tap this <noun> for mana"          the source itself
 *
 * Each position names which nouns it takes; the noun's narrowing is one
 * reader's. A snow land, a land creature, a token, an "opponent" tapping and a
 * mana color in the head are refused: no fixture reads them.
 */

import type { PermanentFilter } from "../../../cards/filters";
import { BASIC_LAND_TYPES } from "../../typeLine";
import { readSubtypeList } from "./subtypeList";
import { isSelfPhrase } from "./targetFilter";

/** The tapped permanent a head names. */
export interface TappedPermanentIR {
    /** What the noun guarantees the permanent is: what "that land | that
     *  permanent produced" may call it (CR 106.1b). */
    readonly noun: "land" | "nonland-permanent" | "creature";
    /** The noun as the filter the engine head narrows by. */
    readonly filter: Pick<
        PermanentFilter,
        | "types"
        | "excludeTypes"
        | "subtypes"
        | "supertypes"
        | "excludeSupertypes"
    >;
}

export interface TappedForManaHeadIR {
    readonly kind: "tapped-for-mana";
    /** `host` — the Aura's host (CR 303.4b); `any` — whoever controls it;
     *  `yours` — a permanent the ability's controller tapped; `self` — the
     *  source itself. */
    readonly scope: "host" | "any" | "yours" | "self";
    /** Absent on `self`, whose object is the source. */
    readonly tapped?: TappedPermanentIR;
    /** How an `any` head names the player who tapped (CR 602.2: the
     *  permanent's controller): "a player taps" names "that player", "is
     *  tapped" names a permanent and so "its controller". Only on `any`. */
    readonly names?: "player" | "permanent";
}

const LAND: TappedPermanentIR = { noun: "land", filter: { types: "Land" } };

const TAPPED_NOUNS: ReadonlyMap<string, TappedPermanentIR> = new Map<
    string,
    TappedPermanentIR
>([
    ["land", LAND],
    // CR 205.4a — "basic" is a supertype, never a land type.
    [
        "basic land",
        { noun: "land", filter: { types: "Land", supertypes: "Basic" } },
    ],
    [
        "nonbasic land",
        { noun: "land", filter: { types: "Land", excludeSupertypes: "Basic" } },
    ],
    [
        "nonland permanent",
        { noun: "nonland-permanent", filter: { excludeTypes: "Land" } },
    ],
    ["creature", { noun: "creature", filter: { types: "Creature" } }],
]);

/** The one reader of the tapped permanent's noun: a row above, one basic land
 *  type, or an "or" list of them (CR 205.3i). */
export function readTappedPermanent(noun: string): TappedPermanentIR | null {
    const row = TAPPED_NOUNS.get(noun);
    if (row !== undefined) return row;
    if (BASIC_LAND_TYPES.has(noun))
        return { noun: "land", filter: { subtypes: noun } };
    const list = readSubtypeList(noun);
    return list !== null &&
        list.conjunction === "or" &&
        list.number === "singular" &&
        list.subtypes.every((s) => BASIC_LAND_TYPES.has(s))
        ? { noun: "land", filter: { subtypes: [...list.subtypes] } }
        : null;
}

/** True when the noun names land types alone ("a Mountain"). */
function namesLandTypes(tapped: TappedPermanentIR): boolean {
    return tapped.filter.subtypes !== undefined;
}

const IS_TAPPED = /^whenever (enchanted|an?) (.+) is tapped for mana$/i;
const PLAYER_TAPS = /^whenever a player taps an? (.+) for mana$/i;
const YOU_TAP = /^whenever you tap (.+) for mana$/i;
const ARTICLE = /^an? (.+)$/;

/** The whole head, or `null` when no position reads the span. */
export function matchTappedForManaHead(
    span: string
): TappedForManaHeadIR | null {
    const passive = IS_TAPPED.exec(span);
    if (passive !== null) {
        const tapped = readTappedPermanent(passive[2]!);
        if (tapped === null) return null;
        if (passive[1]!.toLowerCase() === "enchanted")
            // CR 303.4a — the enchant ability guarantees the noun: "land", or
            // one basic land type.
            return tapped === LAND || typeof tapped.filter.subtypes === "string"
                ? { kind: "tapped-for-mana", scope: "host", tapped }
                : null;
        return namesLandTypes(tapped)
            ? {
                  kind: "tapped-for-mana",
                  scope: "any",
                  tapped,
                  names: "permanent",
              }
            : null;
    }
    const active = PLAYER_TAPS.exec(span);
    if (active !== null) {
        const tapped = readTappedPermanent(active[1]!);
        return tapped?.noun === "land"
            ? { kind: "tapped-for-mana", scope: "any", tapped, names: "player" }
            : null;
    }
    const yours = YOU_TAP.exec(span);
    if (yours === null) return null;
    // CR 201.5 — "this land", "this creature": the source.
    if (isSelfPhrase(yours[1]!))
        return { kind: "tapped-for-mana", scope: "self" };
    const article = ARTICLE.exec(yours[1]!);
    const tapped = article === null ? null : readTappedPermanent(article[1]!);
    return tapped === null
        ? null
        : { kind: "tapped-for-mana", scope: "yours", tapped };
}
