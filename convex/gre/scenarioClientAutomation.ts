// The Lowering of the client automation and preference fields (ADR 0189):
// how a seat asked the engine to act for it. None is inert — each changes
// what the engine does on the seat's behalf, so a rebuild without it is a
// different position. `specFromState` lowers each engine field into the
// Scenario Spec field of the same name, the player named by seat (a rebuild
// reassigns the ids); `buildStateFromScenario` clears the engine fields of the
// LOADED game and seeds them back from the spec, last, once the stack the
// Pass Until Action baselines index is final.
//
//  - CR 117.3c / 117.4 — `singleShotAutoPass`: the caster's pass the drain
//    (`drainAutoPasses`) takes when the response window comes back to them.
//  - CR 732.1a — `autoPassPlayers` / `queuedEndTurn` (Pass Turn, standing or
//    waiting for the seat's next priority) and `passUntilAction` /
//    `queuedPassUntilAction` (the same, stopping on a new opponent object),
//    the shortcuts the drain takes passes by.
//  - CR 614.1a / 701.9a — `playerPreferences`: the discard-routing opt-out a
//    "may … instead" replacement reads (`replacements.ts`).
//  - ADR 0077 — `seatSkipPrefs`: the Phase Stops the drain skips a seat's
//    empty-stack windows by (`phaseStopSkips`).
//  - CR 603.3b / 404.3 — `autoOrderSeatIds`: the seats whose trigger and
//    graveyard orderings the engine answers itself, raising no prompt. The
//    spec names it `autoOrderSeats`: it holds seats, not ids.

import type {
    ScenarioPassUntilAction,
    ScenarioSpec,
} from "../debugScenarioSpec";
import { baselineMask } from "./passUntilAction";
import type {
    GameState,
    PassUntilActionIntent,
    PlayerPreferences,
} from "./state";
import type { PhaseSkipPrefs } from "../phaseStopPrefs";

type Seat = "me" | "opp";

/** Where an inexpressible field was found — `UncapturedField`'s shape,
 *  restated so this module stays below `scenarioBuilder.ts`. */
type Uncaptured = { where: string; field: string };

/** The engine fields this module lowers, cleared before the seed so a rebuild
 *  onto a live game never inherits that game's intents: `drainAutoPasses`
 *  runs on every priority change, so a Pass Turn pressed before the load
 *  would otherwise pass through the loaded response window unasked. */
export function clearClientAutomation(state: GameState): void {
    state.singleShotAutoPass = undefined;
    state.autoPassPlayers = undefined;
    state.queuedEndTurn = undefined;
    state.passUntilAction = undefined;
    state.queuedPassUntilAction = undefined;
    state.playerPreferences = undefined;
    state.seatSkipPrefs = undefined;
    state.autoOrderSeatIds = undefined;
}

/** Lower the client automation fields into `spec` (header). A player id
 *  naming neither seat, or a Pass Until Action baseline over a stack the spec
 *  did not carry whole, refuses the field by name. */
export function lowerClientAutomation(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string,
    dropped: string[],
    notCaptured: Uncaptured[]
): void {
    const oppId = state.players.find((p) => p.id !== mySeatId)?.id;
    const seatOf = (playerId: string): Seat | undefined =>
        playerId === mySeatId ? "me" : playerId === oppId ? "opp" : undefined;
    const refuse = (field: string, why: string): void => {
        dropped.push(`${field}: ${why} — not lowered`);
        notCaptured.push({ where: "game state", field });
    };

    if (state.singleShotAutoPass !== undefined) {
        const seat = seatOf(state.singleShotAutoPass);
        if (seat) spec.singleShotAutoPass = seat;
        else refuse("singleShotAutoPass", "names an unseated player");
    }
    lowerSeatList(state.autoPassPlayers, "autoPassPlayers");
    lowerSeatList(state.queuedEndTurn, "queuedEndTurn");
    lowerSeatList(state.autoOrderSeatIds, "autoOrderSeatIds");
    lowerIntents(state.passUntilAction, "passUntilAction");
    lowerIntents(state.queuedPassUntilAction, "queuedPassUntilAction");
    lowerPerSeat(state.playerPreferences, "playerPreferences");
    lowerPerSeat(state.seatSkipPrefs, "seatSkipPrefs");

    function lowerSeatList(
        ids: readonly string[] | undefined,
        field: "autoPassPlayers" | "queuedEndTurn" | "autoOrderSeatIds"
    ): void {
        if (!ids || ids.length === 0) return;
        const seats = ids.map(seatOf);
        if (seats.some((s) => s === undefined)) {
            refuse(field, "names an unseated player");
            return;
        }
        const key = field === "autoOrderSeatIds" ? "autoOrderSeats" : field;
        spec[key] = seats as Seat[];
    }

    function lowerIntents(
        intents: readonly PassUntilActionIntent[] | undefined,
        field: "passUntilAction" | "queuedPassUntilAction"
    ): void {
        if (!intents || intents.length === 0) return;
        // The baseline indexes `spec.stack`, so it needs the stack carried
        // whole — a stack the lowering withheld refuses the position anyway.
        const stackCarried =
            state.stack.length === 0 ||
            spec.stack?.length === state.stack.length;
        const lowered: ScenarioPassUntilAction[] = [];
        for (let i = 0; i < intents.length; i++) {
            const intent = intents[i];
            const player = seatOf(intent.playerId);
            if (!player) {
                refuse(field, "names an unseated player");
                return;
            }
            const ignoredStack = baselineIndices(state, intent);
            if (ignoredStack.length > 0 && !stackCarried) {
                refuse(field, "its baseline indexes a stack not lowered");
                return;
            }
            lowered.push({ player, ignoredStack });
        }
        spec[field] = lowered;
    }

    function lowerPerSeat(
        record: Record<string, PlayerPreferences | PhaseSkipPrefs> | undefined,
        field: "playerPreferences" | "seatSkipPrefs"
    ): void {
        if (!record) return;
        const ids = Object.keys(record);
        if (ids.length === 0) return;
        const out: Partial<Record<Seat, PlayerPreferences | PhaseSkipPrefs>> =
            {};
        for (let i = 0; i < ids.length; i++) {
            const seat = seatOf(ids[i]);
            if (!seat) {
                refuse(field, "names an unseated player");
                return;
            }
            out[seat] = structuredClone(record[ids[i]]);
        }
        (spec as Record<string, unknown>)[field] = out;
    }
}

/** The stack indices (bottom first) of an intent's baseline objects — the
 *  objects the drain's own matching (`baselineMask`) treats as present when
 *  the intent was armed. */
function baselineIndices(
    state: GameState,
    intent: PassUntilActionIntent
): number[] {
    const mask = baselineMask(state, intent);
    const indices: number[] = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) indices.push(i);
    return indices;
}

/** The inverse of {@link lowerClientAutomation}, run on the finished board:
 *  each seat back to its player id, each baseline index to the id of the
 *  rebuilt stack object at that index. An index past the stack throws — the
 *  spec names an object the board does not hold. */
export function seedClientAutomation(
    state: GameState,
    spec: ScenarioSpec,
    mySeatId: string
): void {
    const oppId = state.players.find((p) => p.id !== mySeatId)!.id;
    const idOf = (seat: Seat): string => (seat === "me" ? mySeatId : oppId);
    const ids = (seats: readonly Seat[] | undefined) =>
        seats && seats.length > 0 ? seats.map(idOf) : undefined;
    const intents = (
        list: readonly ScenarioPassUntilAction[] | undefined,
        field: string
    ): PassUntilActionIntent[] | undefined =>
        list && list.length > 0
            ? list.map((entry, i) => ({
                  playerId: idOf(entry.player),
                  ignoredStackIds: entry.ignoredStack.map((index) => {
                      const item = state.stack[index];
                      if (!item) {
                          throw new Error(
                              `buildStateFromScenario: ${field}[${i}] names stack index ${index}, but the rebuilt stack holds ${state.stack.length} object(s).`
                          );
                      }
                      return item.id;
                  }),
              }))
            : undefined;
    const perSeat = <T>(
        pair: { me?: T; opp?: T } | undefined
    ): Record<string, T> | undefined => {
        if (!pair) return undefined;
        const out: Record<string, T> = {};
        if (pair.me !== undefined) out[mySeatId] = structuredClone(pair.me);
        if (pair.opp !== undefined) out[oppId] = structuredClone(pair.opp);
        return Object.keys(out).length > 0 ? out : undefined;
    };

    if (spec.singleShotAutoPass) {
        state.singleShotAutoPass = idOf(spec.singleShotAutoPass);
    }
    state.autoPassPlayers = ids(spec.autoPassPlayers);
    state.queuedEndTurn = ids(spec.queuedEndTurn);
    state.autoOrderSeatIds = ids(spec.autoOrderSeats);
    state.passUntilAction = intents(spec.passUntilAction, "passUntilAction");
    state.queuedPassUntilAction = intents(
        spec.queuedPassUntilAction,
        "queuedPassUntilAction"
    );
    state.playerPreferences = perSeat(spec.playerPreferences);
    state.seatSkipPrefs = perSeat(spec.seatSkipPrefs);
}
