/**
 * What the Bot-play sweep puts in the libraries for a spell that searches a
 * TARGET player's library (CR 701.23a — "search target player's library for
 * up to seven cards and exile them", "… for up to three cards with flashback
 * and put them into that player's graveyard").
 *
 * On the position's filler libraries (twenty basic lands each) both shapes
 * pay a card and their mana for nothing the evaluator can see: seven lands
 * exiled out of twenty leave a library well above the decking horizon, and a
 * filtered search finds no card at all. Passing over them was right, so they
 * read `never-chosen` — a limit of the harness, not a fact about the Bot. The
 * libraries learn the shape instead, keyed on where the found cards GO:
 *
 *  - **exile** (the cards leave the game): the opponent's library holds
 *    exactly as many cards as the search can take, so taking them all empties
 *    it — CR 704.5b, that player loses at their next draw. Only a filterless
 *    search: every filler land is a card it may take.
 *  - **graveyard** (the cards stay reachable): the holder's library holds the
 *    first candidate the search's filter admits that is castable from a
 *    graveyard on its own (CR 702.34a flashback), so searching the holder's
 *    own library puts a card it can still cast where it can cast it.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import { definitionMatchesFilter } from "../alternativeCost";
import { tryGetCardByName } from "../../cards";
import type { CardDefinition, EffectCardFilter } from "../../cards/types";
import type { ScenarioCard } from "../../debugScenarioSpec";

/** Cards a graveyard-bound search is posed against, in order: each is
 *  castable from a graveyard on its own (CR 702.34a flashback). The first the
 *  search's filter admits is the one the holder's library holds. */
const GRAVEYARD_CANDIDATES = [
    "Deep Analysis",
    "Firebolt",
    "Moment's Peace",
] as const;

/** A search of a target player's library and where its finds go. */
interface TargetLibrarySearch {
    readonly filter: EffectCardFilter | undefined;
    readonly max: number;
    readonly to: unknown;
}

/** True when `owner` names an announced target (`{ target: N }`). */
function aimedAtTarget(owner: unknown): boolean {
    return (
        owner !== null &&
        typeof owner === "object" &&
        typeof (owner as { target?: unknown }).target === "number"
    );
}

/** Where the script moves the cards bound to `bind`, or undefined. */
function destinationOf(node: unknown, bind: string): unknown {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const found = destinationOf(node[i], bind);
            if (found !== undefined) return found;
        }
        return undefined;
    }
    if (node === null || typeof node !== "object") return undefined;
    const rec = node as Record<string, unknown>;
    const cards = rec.cards as { ref?: unknown } | undefined;
    if (rec.op === "moveZone" && rec.from === "library" && cards?.ref === bind)
        return rec.to;
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) {
        const found = destinationOf(childList[i], bind);
        if (found !== undefined) return found;
    }
    return undefined;
}

/** The script's first search of a target player's library, at any depth. */
function findSearch(node: unknown, root: unknown): TargetLibrarySearch | null {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const found = findSearch(node[i], root);
            if (found) return found;
        }
        return null;
    }
    if (node === null || typeof node !== "object") return null;
    const rec = node as Record<string, unknown>;
    if (
        rec.op === "choice" &&
        rec.kind === "search-library" &&
        aimedAtTarget(rec.zoneOwnerId) &&
        rec.categories === undefined &&
        typeof rec.bind === "string"
    ) {
        const count = rec.count as { max?: unknown } | number | undefined;
        const max = typeof count === "number" ? count : count?.max;
        if (typeof max === "number" && max > 0)
            return {
                filter: rec.filter as EffectCardFilter | undefined,
                max,
                to: destinationOf(root, rec.bind),
            };
    }
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) {
        const found = findSearch(childList[i], root);
        if (found) return found;
    }
    return null;
}

/** The libraries the position hands a target-library search. `ownsLibraries`
 *  says the pose fills the opponent's library itself, so the caller must not
 *  fill both with its default filler. */
export interface TargetLibraryPose {
    readonly cards: ScenarioCard[];
    readonly ownsLibraries: boolean;
}

const NO_POSE: TargetLibraryPose = { cards: [], ownsLibraries: false };

/** The library pose for `def`, or {@link NO_POSE}. `filler` is the basic land
 *  the opponent's library is made of when the pose owns it. */
export function targetLibraryPose(
    def: CardDefinition,
    filler: string
): TargetLibraryPose {
    if (!def.types.some((t) => t === "Instant" || t === "Sorcery"))
        return NO_POSE;
    const effects = def.effects ?? [];
    const search = findSearch(effects, effects);
    if (!search) return NO_POSE;
    if (search.to === "exile" && search.filter === undefined)
        return {
            cards: [
                {
                    name: filler,
                    owner: "opp",
                    zone: "library",
                    count: search.max,
                },
            ],
            ownsLibraries: true,
        };
    if (search.to === "graveyard") {
        const name = GRAVEYARD_CANDIDATES.find((n) => {
            const card = tryGetCardByName(n);
            return (
                card !== undefined &&
                card.flashback !== undefined &&
                (search.filter === undefined ||
                    definitionMatchesFilter(card, search.filter, "graveyard"))
            );
        });
        if (name)
            return {
                cards: [
                    {
                        name,
                        owner: "me",
                        zone: "library",
                        count: search.max,
                    },
                ],
                ownsLibraries: false,
            };
    }
    return NO_POSE;
}
