// The one exit an Effect Script Op handler takes when the script asks for
// something the ENGINE cannot do (issue #11078) — as opposed to a rules
// no-op, where the Comprehensive Rules themselves say nothing happens (a
// vanished target, an empty library, a zero count). Those stay silent and
// carry their CR citation at the exit; this one never stays silent:
//
//  - under vitest it THROWS a typed error, so any test or catalogue sweep
//    that reaches the shape goes red;
//  - anywhere else (a Convex mutation, a bun script, the Brain's worker) a
//    game must never freeze on it, so it emits ONE structured error line and
//    the handler keeps its skip — the effect still does nothing, but the log
//    names the Op, the shape, the card and the game.
//
// Pure apart from that log line: no state is read or written.

import type { SpellContext } from "../../cards/types";

/** What an unsupported-shape exit names: the Op, the shape it cannot
 *  perform, the card definition whose script reached it (empty for a
 *  synthetic stack item) and the resolving object, plus the game when the
 *  running Convex function loaded one. */
export interface UnsupportedShapeRecord {
    op: string;
    shape: string;
    cardId: string;
    sourceInstanceId: string;
    gameId: string | null;
}

/** The typed error an unsupported shape raises under test. */
export class UnsupportedEffectShapeError extends Error {
    readonly record: UnsupportedShapeRecord;
    constructor(record: UnsupportedShapeRecord) {
        super(
            `Effect Script Op "${record.op}" cannot perform ${record.shape} (card "${record.cardId}", object ${record.sourceInstanceId}) — the engine would skip it silently`
        );
        this.name = "UnsupportedEffectShapeError";
        this.record = record;
    }
}

/** The tag every production line starts with, so a log search finds them. */
export const UNSUPPORTED_SHAPE_LOG_TAG = "[effect-script:unsupported-shape]";

// The game the running Convex function last loaded — set by the game-state
// loader (`gameStateStore.ts`), read only by the log line below. The GRE
// carries no game id of its own (it is transport-isolated), and a Convex
// function runs to completion before its isolate takes the next one, so the
// value names the game whose state is being resolved. Outside Convex it
// stays null.
let currentGameId: string | null = null;

/** Records the game whose state the running Convex function just loaded. */
export function noteEngineGameId(gameId: string): void {
    currentGameId = gameId;
}

function underTest(): boolean {
    return (
        typeof process !== "undefined" &&
        typeof process.env === "object" &&
        typeof process.env.VITEST === "string" &&
        process.env.VITEST !== ""
    );
}

/** The fail-closed exit: throws under vitest, logs one structured line
 *  everywhere else. The caller returns right after it, keeping its skip. */
export function unsupportedEffectShape(
    ctx: Pick<SpellContext, "sourceCardId" | "sourceInstanceId">,
    op: string,
    shape: string
): void {
    const record: UnsupportedShapeRecord = {
        op,
        shape,
        cardId: ctx.sourceCardId,
        sourceInstanceId: ctx.sourceInstanceId,
        gameId: currentGameId,
    };
    if (underTest()) throw new UnsupportedEffectShapeError(record);
    console.error(`${UNSUPPORTED_SHAPE_LOG_TAG} ${JSON.stringify(record)}`);
}
