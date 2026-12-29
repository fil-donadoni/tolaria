// The Ring tempts you (CR 701.54). The keyword action in three steps, split
// where a choice can suspend it:
//
//  1. `getTheRing` — CR 701.54c: a player without a Ring emblem gets one
//     BEFORE choosing a Ring-bearer.
//  2. the choice of a creature they control (`ringBearerCandidates`), asked by
//     the `ringTempts` Op (`gre/effects/interpreter.ts`) as a
//     `choose-permanents` pick when there is more than one;
//  3. `completeRingTemptation` — CR 701.54a/d: the chosen creature becomes the
//     Ring-bearer, the count rises and `RING_TEMPTED` fires, even when there
//     was no creature to choose.
//
// The emblem's abilities are registered with it (`cards/emblems.ts`) and read
// the count off the emblem (`EmblemInstance.temptations`); the designation is
// the instance field `ringBearerOf` (CR 701.54b — not a copiable value).

import {
    isYourRingBearer,
    THE_RING_ABILITY_TEXTS,
    THE_RING_EMBLEM_ID,
    theRingText,
} from "../cards/theRing";
import type {
    EmblemInstance,
    PermanentView,
    StaticBlockRestriction,
} from "../cards/types";
import { isCreature } from "./constants";
import { syncLayer6 } from "./layer6";
import { syncLayers2to5 } from "./layers2to5";
import { getPlayer } from "./lookup";
import type { CardInstanceState, GameState } from "./state/declarations";
import { putEmblemIntoCommandZone } from "./state";

/** CR 701.54c — `playerId`'s Ring emblem, got now if they have none. */
export function getTheRing(state: GameState, playerId: string): EmblemInstance {
    const existing = theRingOf(state, playerId);
    if (existing) return existing;
    const id = putEmblemIntoCommandZone(state, THE_RING_EMBLEM_ID, playerId);
    const ring = state.emblems!.find((e) => e.id === id)!;
    ring.temptations = 0;
    ring.text = theRingText(0);
    return ring;
}

function theRingOf(
    state: GameState,
    playerId: string
): EmblemInstance | undefined {
    return state.emblems?.find(
        (e) => e.emblemId === THE_RING_EMBLEM_ID && e.ownerId === playerId
    );
}

/** CR 701.54a — the creatures `playerId` may choose as their Ring-bearer:
 *  every creature they control. */
export function ringBearerCandidates(
    state: GameState,
    playerId: string
): string[] {
    return getPlayer(state, playerId)
        .battlefield.filter(isCreature)
        .map((c) => c.id);
}

/** CR 701.54a/d — finish a temptation of `playerId`: `chosenId` (when there
 *  was a creature to choose) becomes their Ring-bearer, ending the
 *  designation on any other creature; the Ring's count rises; and the Ring has
 *  tempted them, so `RING_TEMPTED` fires either way. A `chosenId` that is
 *  no longer a creature they control chooses nothing. */
export function completeRingTemptation(
    state: GameState,
    playerId: string,
    chosenId: string | undefined
): void {
    const ring = getTheRing(state, playerId);
    const chosen =
        chosenId === undefined
            ? undefined
            : getPlayer(state, playerId).battlefield.find(
                  (c) => c.id === chosenId && isCreature(c)
              );
    if (chosen) {
        for (let i = 0; i < state.players.length; i++) {
            const perms = state.players[i].battlefield;
            for (let j = 0; j < perms.length; j++) {
                if (perms[j].ringBearerOf === playerId) {
                    delete perms[j].ringBearerOf;
                }
            }
        }
        chosen.ringBearerOf = playerId;
        // CR 613 — the Ring's "is legendary" now names another creature:
        // reapply the continuous effects, as a newly given designation does
        // (`checkStaticDesignationGrants`).
        syncLayers2to5(state);
        syncLayer6(state);
    }
    ring.temptations = (ring.temptations ?? 0) + 1;
    ring.text = theRingText(ring.temptations);
    state.pendingEvents = (state.pendingEvents ?? []).concat([
        {
            type: "RING_TEMPTED",
            playerId,
            ...(chosen ? { ringBearerId: chosen.id } : {}),
        },
    ]);
}

/** CR 701.54c — "can't be blocked by creatures with greater power", the
 *  Ring's first ability. The combat validator hands the predicate effective
 *  powers. */
const RING_BEARER_EVASION: StaticBlockRestriction = {
    kind: "block-restriction",
    id: "the-ring-bearer-evasion",
    side: "attacker",
    oracleText: THE_RING_ABILITY_TEXTS[0],
    predicate: (self: PermanentView, opponent: PermanentView) =>
        (opponent.power ?? 0) <= (self.power ?? 0),
};

/** The Ring's block restriction when `card` is its controller's Ring-bearer
 *  and they have the Ring (CR 701.54c, 701.54e); none otherwise. */
export function ringBearerBlockRestrictions(
    state: GameState,
    card: CardInstanceState
): StaticBlockRestriction[] {
    if (!isYourRingBearer(card, card.controllerId)) return [];
    return theRingOf(state, card.controllerId) ? [RING_BEARER_EVASION] : [];
}
