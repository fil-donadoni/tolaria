import type { Id } from "@convex/_generated/dataModel";

/** The two numbers of a match's opening roll. */
export type OpeningRoll = {
    winner: number;
    loser: number;
    /** The number a seat rolled. */
    of: (seatId: string) => number;
};

/** FNV-1a, 32 bit: a small, stable spread of a string over the integers. */
function hash(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    }
    return h >>> 0;
}

/** Pairs of different numbers on a d20: (2,1), (3,1), (3,2) … (20,19). */
const PAIRS = (20 * 19) / 2;

/** The opening roll of a match (issue #11681). The server has already decided
 *  who chooses (`matches.playDrawChooserId`, CR 103.1); the dice only SHOW it,
 *  so the numbers come from the match's identity alone: both players and every
 *  reload see the same two, the chooser holds the higher, and they never tie.
 *  Each pair is equally likely. */
export function openingRoll(
    matchId: Id<"matches"> | string,
    chooserId: string
): OpeningRoll {
    let index = hash(matchId) % PAIRS;
    let winner = 2;
    while (index >= winner - 1) {
        index -= winner - 1;
        winner++;
    }
    const loser = index + 1;
    return {
        winner,
        loser,
        of: (seatId) => (seatId === chooserId ? winner : loser),
    };
}
