// The Ring (CR 701.54) — the pure reads of the keyword action, shared by the
// emblem's registration (`cards/emblems.ts`), the engine (`gre/ring.ts`) and
// the board's Ring-bearer badge. No registry, no closures over game state.

import type { EmblemInstance } from "./types";

/** CR 701.54c — the emblem a player gets the first time the Ring tempts them
 *  (`getTheRing`, `gre/ring.ts`). One per player; its abilities are
 *  cumulative, gated on how many times the Ring has tempted its owner
 *  (`EmblemInstance.temptations`). */
export const THE_RING_EMBLEM_ID = "the-ring";

/** CR 701.54c — the Ring's four abilities, in the order the count unlocks
 *  them (the first from the start, the n-th once tempted n or more times). */
export const THE_RING_ABILITY_TEXTS: readonly string[] = [
    "Your Ring-bearer is legendary and can't be blocked by creatures with greater power.",
    "Whenever your Ring-bearer attacks, draw a card, then discard a card.",
    "Whenever your Ring-bearer becomes blocked by a creature, that creature's controller sacrifices it at end of combat.",
    "Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life.",
];

/** The Ring's display text at `temptations`: the abilities it has now
 *  (CR 701.54c — capped at four; the first is there from the start). */
export function theRingText(temptations: number): string {
    const level = Math.min(Math.max(temptations, 1), 4);
    return THE_RING_ABILITY_TEXTS.slice(0, level).join("\n");
}

/** The structural read the Ring's abilities need off a game state: the
 *  emblems and the battlefields. The engine passes its raw `GameState`. */
export interface RingStateView {
    emblems?: ReadonlyArray<EmblemInstance>;
    players: ReadonlyArray<{
        battlefield: ReadonlyArray<{
            id: string;
            controllerId: string;
            ringBearerOf?: string;
        }>;
    }>;
}

/** CR 701.54c — how many times the Ring has tempted `playerId` (0 when it
 *  never has). Read off their Ring emblem. */
export function ringTemptationsOf(
    state: { emblems?: ReadonlyArray<EmblemInstance> } | undefined,
    playerId: string
): number {
    const ring = state?.emblems?.find(
        (e) => e.emblemId === THE_RING_EMBLEM_ID && e.ownerId === playerId
    );
    return ring?.temptations ?? 0;
}

/** CR 701.54e — "is your Ring-bearer": on the battlefield under `playerId`'s
 *  control and wearing their Ring-bearer designation. The caller passes a
 *  battlefield permanent. */
export function isYourRingBearer(
    card: { controllerId: string; ringBearerOf?: string },
    playerId: string
): boolean {
    return card.ringBearerOf === playerId && card.controllerId === playerId;
}
