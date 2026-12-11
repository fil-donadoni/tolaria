import type { PlayerState } from "@convex/gre/state";
import { ANY_NUMBER_OF_EXTRA_LAND_DROPS } from "@convex/gre/constants";
import { getLandDropLimit } from "@convex/gre/rules";
import type { Player } from "~/types/game";
import type { StaticBoardState } from "~/lib/static-game-context";

/** A seat's land drops this turn: how many lands it has played and how many
 *  it can play — the engine's own limit, extra drops included. */
export type LandDrops = {
    played: number;
    /** `null` for "any number" (Fastbond). */
    limit: number | null;
};

/**
 * The land drops of `player` this turn, read by the same `getLandDropLimit`
 * the engine's land-play legality reads, so the header cannot disagree with
 * what the game allows. The cast to `PlayerState` is the client's usual one:
 * the limit reads only the battlefield's definitions, which the projection
 * keeps as `{ id }`.
 */
export function landDrops(
    state: Pick<StaticBoardState, "extraLandDropsThisTurn">,
    player: Player
): LandDrops {
    const limit = getLandDropLimit(state, player as unknown as PlayerState);
    return {
        played: player.landsPlayedThisTurn ?? 0,
        limit: limit > ANY_NUMBER_OF_EXTRA_LAND_DROPS ? null : limit,
    };
}

/** "Land drops 1/2", or "Land drops 3/any" under an unbounded grant. */
export function landDropsLabel({ played, limit }: LandDrops): string {
    return `Land drops ${played}/${limit === null ? "any" : limit}`;
}
