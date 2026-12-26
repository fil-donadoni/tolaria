// Dredge N (CR 702.52) — a static ability that functions only from its card's
// owner's graveyard (CR 113.6b), and a draw replacement there: "As long as you
// have at least N cards in your library, if you would draw a card, you may
// instead mill N cards and return this card from your graveyard to your hand"
// (CR 702.52a). A card declares only `staticAbilities: ["dredge 3"]`; the draw
// seam (`gre/replacements.ts` `collectDrawCandidates`) reads the keyword off
// the drawing player's own graveyard through `resolveZoneKeywords` and offers
// `dredgeReplacement(n)` beside the battlefield's draw replacements, where the
// drawing player picks it, another one, or "Draw normally" (CR 616.1e).

import type { DrawReplacementEffect } from "../types";

/** Matches the parametrized keyword string, e.g. `"dredge 3"` (N is always a
 *  numeral on the Oracle keyword line). */
const DREDGE_PATTERN = /^dredge (\d+)$/i;

/** The N of the first `dredge N` among `keywords`, or `undefined` when none
 *  is dredge. */
export function dredgeCountOf(keywords: readonly string[]): number | undefined {
    for (let i = 0; i < keywords.length; i++) {
        const m = DREDGE_PATTERN.exec(keywords[i]);
        if (m) return Number(m[1]);
    }
    return undefined;
}

/** The replacement's id, shared by every dredge card: the candidate id adds
 *  the source instance (`<instanceId>|dredge`). */
export const DREDGE_REPLACEMENT_ID = "dredge";

const CACHE = new Map<number, DrawReplacementEffect>();

/** CR 702.52 — the draw replacement a `dredge n` card in its owner's graveyard
 *  carries. It applies to that player's own draws only ("if YOU would draw",
 *  the graveyard's owner, CR 702.52a) and only while their library holds at
 *  least `n` cards: with fewer, they can't mill any of them this way (CR
 *  702.52b), so it is never offered. */
export function dredgeReplacement(n: number): DrawReplacementEffect {
    let effect = CACHE.get(n);
    if (effect === undefined) {
        effect = {
            id: DREDGE_REPLACEMENT_ID,
            oracleText: `Dredge ${n} (If you would draw a card, you may mill ${n} cards instead. If you do, return this card from your graveyard to your hand.)`,
            applies: (event, source, view) =>
                event.drawingPlayer === source.ownerId &&
                (view.players.find((p) => p.id === event.drawingPlayer)
                    ?.librarySize ?? 0) >= n,
            outcome: { kind: "dredge", mill: n },
        };
        CACHE.set(n, effect);
    }
    return effect;
}
