import { hasMaxSpeed } from "@convex/gre/speed";
import {
    playerHasRestriction,
    playerRestrictionIsGameLong,
} from "@convex/gre/playerRestrictions";
import { liveRemainingMs, type TickClock } from "@convex/matchClock";
import type { PlayerRestriction } from "@convex/gre/state";
import type { Player } from "~/types/game";
import { formatClock } from "~/lib/matchClockFormat";

/** The sentences a seat's counter badges say in their desktop tooltip, read
 *  by the badges themselves (`player-poison-counters.tsx` and siblings) and by
 *  the phone's counters sheet (issue #13112), so a phone, which has no hover,
 *  reads exactly what the desktop tooltip says. */
export function poisonCounterSentence(count: number): string {
    return `${count} poison counter${count === 1 ? "" : "s"} (lose at 10)`;
}

export function energyCounterSentence(count: number): string {
    return `${count} energy counter${count === 1 ? "" : "s"}`;
}

export function experienceCounterSentence(count: number): string {
    return `${count} experience counter${count === 1 ? "" : "s"}`;
}

/** The from-hand-only cast lock (Avatar's Wrath), shared by the desktop badge
 *  and the phone counters sheet. */
export const CAST_OUTSIDE_HAND_LOCK_SENTENCE =
    "Can't cast spells from anywhere other than hand";

/** The speed badge's own text: "Max speed" at the cap, else "Speed N". */
export function speedLabel(speed: number): string {
    return hasMaxSpeed({ speed }) ? "Max speed" : `Speed ${speed}`;
}

export function speedSentence(speed: number): string {
    return `${speedLabel(speed)} (raised once on each of your turns when an opponent loses life)`;
}

export function lifeGainLockSentence(gameLong: boolean): string {
    return gameLong
        ? "Can't gain life for the rest of the game"
        : "Can't gain life this turn";
}

export function castLockSentence(gameLong: boolean): string {
    return gameLong
        ? "Can't cast spells for the rest of the game"
        : "Can't cast spells this turn";
}

export function matchClockSentence(
    remainingMs: number,
    running: boolean
): string {
    return `Match clock: ${formatClock(remainingMs)} left${
        running ? ", running" : ""
    }`;
}

/** Which counter a row is — the sheet draws each kind's own badge. */
export type SeatCounterKind =
    | "poison"
    | "speed"
    | "energy"
    | "experience"
    | "lifeGainLock"
    | "castLock"
    | "matchClock";

export type SeatCounterRow = { kind: SeatCounterKind; sentence: string };

/** Every LIVE counter on one seat, in the order the plaque shows them, each
 *  with its tooltip sentence (issue #13112). Pure: the phone ring's count
 *  badge is this list's length, and the counters sheet renders one row per
 *  entry. A counter at zero, an absent restriction or a seat with no clock
 *  yields no row — exactly when the matching badge renders nothing. */
export function seatCounterRows(
    player: Pick<
        Player,
        | "id"
        | "poisonCounters"
        | "speed"
        | "energyCounters"
        | "experienceCounters"
    >,
    context: {
        playerRestrictions?: ReadonlyArray<PlayerRestriction>;
        matchClock?: TickClock;
    },
    now: number
): SeatCounterRow[] {
    const rows: SeatCounterRow[] = [];
    const poison = player.poisonCounters ?? 0;
    if (poison > 0)
        rows.push({ kind: "poison", sentence: poisonCounterSentence(poison) });
    if (player.speed)
        rows.push({ kind: "speed", sentence: speedSentence(player.speed) });
    const energy = player.energyCounters ?? 0;
    if (energy > 0)
        rows.push({ kind: "energy", sentence: energyCounterSentence(energy) });
    const experience = player.experienceCounters ?? 0;
    if (experience > 0)
        rows.push({
            kind: "experience",
            sentence: experienceCounterSentence(experience),
        });
    if (playerHasRestriction(context, player.id, "cantGainLife"))
        rows.push({
            kind: "lifeGainLock",
            sentence: lifeGainLockSentence(
                playerRestrictionIsGameLong(context, player.id, "cantGainLife")
            ),
        });
    if (playerHasRestriction(context, player.id, "cantCastSpells"))
        rows.push({
            kind: "castLock",
            sentence: castLockSentence(
                playerRestrictionIsGameLong(
                    context,
                    player.id,
                    "cantCastSpells"
                )
            ),
        });
    else if (playerHasRestriction(context, player.id, "cantCastOutsideHand"))
        rows.push({
            kind: "castLock",
            sentence: CAST_OUTSIDE_HAND_LOCK_SENTENCE,
        });
    const clock = context.matchClock;
    if (clock?.players.some((p) => p.playerId === player.id))
        rows.push({
            kind: "matchClock",
            sentence: matchClockSentence(
                liveRemainingMs(clock, player.id, now),
                clock.runningPlayerId === player.id
            ),
        });
    return rows;
}
