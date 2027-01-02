// The WRITING half of Limited Origin (`limitedOrigin.ts` holds the contract and
// the labels). Apart because a label needs the set names under `convex/cards/`,
// and the card-free modules that record a Match (`gameManual.ts`, issue #4855)
// need only the key.
import { CUBE_ORIGIN_SEGMENT, isCubeSource } from "./cubeSource";
import type { LimitedEventType } from "./eventTypes";

/** The event fields a Limited Origin is derived from. */
export interface LimitedOriginSource {
    type: LimitedEventType;
    packSlots: readonly string[];
}

export const SOURCE_SEPARATOR = "+";

/** One Pack Source's key segment: the cube's `cube:<slug>`, else the set
 *  code, lower-cased. */
function originSegment(source: string): string {
    return isCubeSource(source) ? CUBE_ORIGIN_SEGMENT : source.toLowerCase();
}

/** The canonical Limited Origin key of an event: `draft:cube:vintage`,
 *  `sealed:lea`, `draft:inv+pls+apc`. */
export function limitedOriginKey(event: LimitedOriginSource): string {
    const segments = [...new Set(event.packSlots.map(originSegment))];
    return `${event.type}:${segments.join(SOURCE_SEPARATOR)}`;
}
