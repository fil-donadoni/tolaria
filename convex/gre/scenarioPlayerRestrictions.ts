// The Lowering of the player restrictions (ADR 0189): what a player may not
// do, or what may not be done to them, left behind by a resolved effect with
// no permanent to carry it. `specFromState` lowers each engine field into the
// Scenario Spec's per-seat field of the same name, the player named by seat
// (a rebuild reassigns the ids); `buildStateFromScenario` clears the engine
// fields of the LOADED game and seeds them back from the spec.
//
//  - CR 601.3 / 514.2 — `cannotCastSpellsThisTurn` (Xantid Swarm, Abeyance).
//  - CR 602.5 / 514.2 — `cannotActivateAbilitiesThisTurn` (Abeyance).
//  - CR 611.2c / 101.2 — `spellCounterImmunityThisTurn`.
//  - CR 611.2a — `nextSpellCounterImmunityThisTurn` (a pending next-spell grant).
//  - CR 702.16b / 702.16e — `playerProtectionFromEverything` (The One Ring).
//  - CR 611.2a — `playerRestrictions` (Skullcrack, Screaming Nemesis, epic).
//  - CR 402.2 — `PlayerState.maxHandSizeOverride`.
//
// The cached `landPlayLocked` flag is not here: it is derived from the
// battlefield, so the rebuild re-derives it (`refreshLandPlayLock`).

import type {
    ScenarioCastLock,
    ScenarioPlayerRestriction,
    ScenarioSpec,
} from "../debugScenarioSpec";
import type { GameState, PlayerState } from "./state";

type Seat = "me" | "opp";

/** The engine's player-id lists the spec carries as per-seat flags, under
 *  the same name on both sides. */
const SEAT_FLAG_FIELDS = [
    "cannotActivateAbilitiesThisTurn",
    "spellCounterImmunityThisTurn",
    "nextSpellCounterImmunityThisTurn",
    "playerProtectionFromEverything",
] as const;
type SeatFlags = { me?: boolean; opp?: boolean };

/** The engine fields this module lowers, cleared before the seed so a
 *  rebuild onto a live game never inherits that game's restrictions. */
export function clearPlayerRestrictions(
    state: GameState,
    p1: PlayerState,
    p2: PlayerState
): void {
    state.cannotCastSpellsThisTurn = undefined;
    state.cannotActivateAbilitiesThisTurn = undefined;
    state.spellCounterImmunityThisTurn = undefined;
    state.nextSpellCounterImmunityThisTurn = undefined;
    state.playerProtectionFromEverything = undefined;
    state.playerRestrictions = undefined;
    p1.maxHandSizeOverride = undefined;
    p2.maxHandSizeOverride = undefined;
}

/** The seats among `playerIds`; an id naming neither seated player is
 *  reported in `dropped` under `field`. */
function seatFlagsOf(
    playerIds: readonly string[] | undefined,
    seatOf: (playerId: string) => Seat | undefined,
    field: string,
    dropped: string[]
): SeatFlags | undefined {
    if (!playerIds || playerIds.length === 0) return undefined;
    const flags: SeatFlags = {};
    for (let i = 0; i < playerIds.length; i++) {
        const seat = seatOf(playerIds[i]);
        if (seat) flags[seat] = true;
        else {
            dropped.push(
                `${field}: unseated player ${playerIds[i]} cannot be expressed`
            );
        }
    }
    return flags.me || flags.opp ? flags : undefined;
}

/** Lower the player restrictions into `spec` (header). */
export function lowerPlayerRestrictions(
    state: GameState,
    spec: ScenarioSpec,
    dropped: string[],
    me: PlayerState,
    opp: PlayerState
): void {
    const seatOf = (playerId: string): Seat | undefined =>
        playerId === me.id ? "me" : playerId === opp.id ? "opp" : undefined;

    const locks: ScenarioCastLock[] = [];
    const castLocks = state.cannotCastSpellsThisTurn ?? [];
    for (let i = 0; i < castLocks.length; i++) {
        const lock = castLocks[i];
        const player = seatOf(lock.playerId);
        if (!player) {
            dropped.push(
                `cannotCastSpellsThisTurn: a lock on unseated player ${lock.playerId} cannot be expressed`
            );
            continue;
        }
        // An empty filter is the engine's "no filter" (every spell), so it
        // lowers as an omitted one, the shape the spec's reader accepts.
        const lowered: ScenarioCastLock = { player };
        if (lock.cardTypes?.length) lowered.cardTypes = [...lock.cardTypes];
        if (lock.excludeCardTypes?.length) {
            lowered.excludeCardTypes = [...lock.excludeCardTypes];
        }
        locks.push(lowered);
    }
    if (locks.length > 0) spec.cannotCastSpellsThisTurn = locks;

    for (let i = 0; i < SEAT_FLAG_FIELDS.length; i++) {
        const field = SEAT_FLAG_FIELDS[i];
        const flags = seatFlagsOf(state[field], seatOf, field, dropped);
        if (flags) spec[field] = flags;
    }

    const restrictions: ScenarioPlayerRestriction[] = [];
    const entries = state.playerRestrictions ?? [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const player = seatOf(entry.playerId);
        if (!player) {
            dropped.push(
                `playerRestrictions: a restriction on unseated player ${entry.playerId} cannot be expressed`
            );
            continue;
        }
        const lowered: ScenarioPlayerRestriction = {
            player,
            kind: entry.kind,
        };
        if (entry.duration) lowered.duration = entry.duration;
        if (entry.untilNextTurnOf !== undefined) {
            const until = seatOf(entry.untilNextTurnOf);
            if (!until) {
                dropped.push(
                    `playerRestrictions: a boundary on unseated player ${entry.untilNextTurnOf} cannot be expressed`
                );
                continue;
            }
            lowered.untilNextTurnOf = until;
        }
        restrictions.push(lowered);
    }
    if (restrictions.length > 0) spec.playerRestrictions = restrictions;

    if (
        me.maxHandSizeOverride !== undefined ||
        opp.maxHandSizeOverride !== undefined
    ) {
        spec.maxHandSizeOverride = {};
        if (me.maxHandSizeOverride !== undefined) {
            spec.maxHandSizeOverride.me = me.maxHandSizeOverride;
        }
        if (opp.maxHandSizeOverride !== undefined) {
            spec.maxHandSizeOverride.opp = opp.maxHandSizeOverride;
        }
    }
}

/** The ids of the seats `flags` names, `me` first. */
function idsOf(
    flags: SeatFlags | undefined,
    p1: PlayerState,
    p2: PlayerState
): string[] | undefined {
    const ids: string[] = [];
    if (flags?.me) ids.push(p1.id);
    if (flags?.opp) ids.push(p2.id);
    return ids.length > 0 ? ids : undefined;
}

/** Seed the player restrictions from `spec` onto the rebuilt game (header),
 *  in the engine's own shapes. Each entry gets its own array copies, so a
 *  later edit of the live state never writes back into the spec. */
export function seedPlayerRestrictions(
    state: GameState,
    p1: PlayerState,
    p2: PlayerState,
    spec: ScenarioSpec
): void {
    const playerIdOf = (seat: Seat) => (seat === "me" ? p1.id : p2.id);
    const locks = spec.cannotCastSpellsThisTurn ?? [];
    if (locks.length > 0) {
        state.cannotCastSpellsThisTurn = locks.map((lock) => ({
            playerId: playerIdOf(lock.player),
            ...(lock.cardTypes ? { cardTypes: [...lock.cardTypes] } : {}),
            ...(lock.excludeCardTypes
                ? { excludeCardTypes: [...lock.excludeCardTypes] }
                : {}),
        }));
    }
    for (let i = 0; i < SEAT_FLAG_FIELDS.length; i++) {
        const field = SEAT_FLAG_FIELDS[i];
        const ids = idsOf(spec[field], p1, p2);
        if (ids) state[field] = ids;
    }
    const restrictions = spec.playerRestrictions ?? [];
    if (restrictions.length > 0) {
        state.playerRestrictions = restrictions.map((entry) => ({
            playerId: playerIdOf(entry.player),
            kind: entry.kind,
            ...(entry.duration ? { duration: entry.duration } : {}),
            ...(entry.untilNextTurnOf
                ? { untilNextTurnOf: playerIdOf(entry.untilNextTurnOf) }
                : {}),
        }));
    }
    if (spec.maxHandSizeOverride?.me !== undefined) {
        p1.maxHandSizeOverride = spec.maxHandSizeOverride.me;
    }
    if (spec.maxHandSizeOverride?.opp !== undefined) {
        p2.maxHandSizeOverride = spec.maxHandSizeOverride.opp;
    }
}
