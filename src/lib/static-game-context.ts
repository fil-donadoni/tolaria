// The GameContext a read-only board provides (issue #11452), from a GRE
// position's public projection.
//
// What the board DRAWS is kept — turn, phase, the stack, combat, the players,
// emblems, phased-out permanents — and what it would ACT on is left out: no
// pending cast, activation, target or choice, so no picker or banner mounts
// (they live outside `BoardSurface` anyway, and every one submits a mutation).
// `actingLocked` (CR 724.5's "watched, not played") turns every priority and
// declaration predicate off for the seat the board is drawn for.
//
// Pure: no Convex, no React, no DOM.

import type { Id } from "@convex/_generated/dataModel";
import type { Phase } from "@convex/gre/types";
import type { GameContextValue } from "~/hooks/useGameContext";
import type { CardInstance, Player, StackItem } from "~/types/game";
import { playersWithLifeTallies } from "~/lib/effective-stats";
import { readPositionTurn, type PositionTurn } from "~/lib/position-turn";

/** The slice of the public projection the read-only board reads. */
export type StaticBoardState = {
    players: Player[];
    activePlayerId: string;
    /** CR 103.1 — the seat that took the game's first turn, when recorded. */
    startingPlayerId?: string;
    priorityPlayerId?: string;
    phase?: Phase;
    turn?: number;
    stack?: StackItem[];
    combat?: GameContextValue["combat"];
    emblems?: GameContextValue["emblems"];
    continuousEffects?: GameContextValue["continuousEffects"];
    phasedOut?: readonly { cards: CardInstance[] }[];
    monarchId?: string;
    cityBlessingIds?: string[];
    dayNight?: "day" | "night";
    /** CR 119.3 — life gained / lost this turn, by player id. */
    lifeGainedThisTurn?: Record<string, number>;
    lifeLostThisTurn?: Record<string, number>;
    /** Turn-scoped extra land drops a resolved effect granted. */
    extraLandDropsThisTurn?: { playerId: string; count: number }[];
};

/** A read-only board is no game: the id only satisfies the context type and
 *  is never sent anywhere — every seam that would send it is inert. */
export const STATIC_BOARD_GAME_ID = "static-board" as Id<"games">;

const NO_SWITCH_GAME = () => {};

/** The position's turn as a player says it (`readPositionTurn`): the active
 *  seat's own count and whether that seat is on the play. */
export function staticPositionTurn(state: StaticBoardState): PositionTurn {
    const active = state.players.find((p) => p.id === state.activePlayerId);
    const other = state.players.find((p) => p.id !== state.activePlayerId);
    return readPositionTurn({
        turn: state.turn ?? 1,
        activeTurnsTaken: active?.turnsTaken,
        otherTurnsTaken: other?.turnsTaken,
        activeIsStartingPlayer:
            state.startingPlayerId === undefined
                ? undefined
                : state.startingPlayerId === state.activePlayerId,
    });
}

export function makeStaticGameContext(
    state: StaticBoardState,
    deciderId: string
): GameContextValue {
    const stackItems = state.stack ?? [];
    const engineTurn = state.turn ?? 1;
    return {
        gameId: STATIC_BOARD_GAME_ID,
        playerId: deciderId,
        actingLocked: true,
        activePlayerId: state.activePlayerId,
        priorityPlayerId: state.priorityPlayerId ?? state.activePlayerId,
        phase: state.phase ?? "PRECOMBAT_MAIN",
        // The active seat's own turn count, as the live board shows.
        turn: staticPositionTurn(state).activeSeatTurn,
        engineTurn,
        stackCount: stackItems.length,
        stackItems,
        combat: state.combat,
        allPlayers: playersWithLifeTallies(
            state.players,
            state.lifeGainedThisTurn,
            state.lifeLostThisTurn
        ),
        emblems: state.emblems,
        continuousEffects: state.continuousEffects,
        phasedOutCards: (state.phasedOut ?? []).flatMap((b) => b.cards),
        monarchId: state.monarchId,
        cityBlessingIds: state.cityBlessingIds,
        dayNight: state.dayNight,
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: NO_SWITCH_GAME,
    };
}
