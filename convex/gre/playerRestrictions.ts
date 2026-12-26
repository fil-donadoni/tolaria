// CR 611.2a — player-scoped rules-modifying effects with no object to carry
// them: `GameState.playerRestrictions`, one reader and one writer.
//
// A dependency-free leaf (type-only imports), so the engine's life-gain choke
// point, the Effect Script executor, the bot and the client can all read it
// without pulling the card registry in (see `playerCounters.ts` for why that
// matters).
import type {
    GameState,
    PlayerRestriction,
    PlayerRestrictionDuration,
    PlayerRestrictionKind,
} from "./state/declarations";

/** True when `playerId` is under a `kind` restriction, whatever its duration
 *  (a "this turn" lock prohibits exactly as a game-long one does while it
 *  lasts). Reads a `playerRestrictions` slice only, so a projected wire state
 *  (which carries the field through the `...state` spread) answers the same
 *  as the engine. */
export function playerHasRestriction(
    state: { playerRestrictions?: ReadonlyArray<PlayerRestriction> },
    playerId: string,
    kind: PlayerRestrictionKind
): boolean {
    return (state.playerRestrictions ?? []).some(
        (r) => r.playerId === playerId && r.kind === kind
    );
}

/** True when `playerId`'s `kind` restriction lasts the rest of the game
 *  (CR 611.2a) — false for a player locked only "this turn" (CR 514.2) and
 *  for an unlocked one. The surface reads it to say which boundary ends it. */
export function playerRestrictionIsGameLong(
    state: { playerRestrictions?: ReadonlyArray<PlayerRestriction> },
    playerId: string,
    kind: PlayerRestrictionKind
): boolean {
    return (state.playerRestrictions ?? []).some(
        (r) =>
            r.playerId === playerId &&
            r.kind === kind &&
            r.duration === undefined &&
            r.untilNextTurnOf === undefined
    );
}

/** Puts `playerId` under `kind` for the rest of the game (CR 611.2a), for
 *  this turn only when `duration` is `"turn"` (CR 514.2), or until
 *  `untilNextTurnOf`'s next turn begins (CR 611.2a). Idempotent per
 *  boundary: a lock the player already holds for at least as long adds
 *  nothing, since the effect is the same rule either way — a game-long lock
 *  subsumes a "this turn" one, never the reverse. */
export function addPlayerRestriction(
    state: GameState,
    playerId: string,
    kind: PlayerRestrictionKind,
    duration?: PlayerRestrictionDuration,
    untilNextTurnOf?: string
): void {
    const held = (state.playerRestrictions ?? []).some(
        (r) =>
            r.playerId === playerId &&
            r.kind === kind &&
            ((r.duration === undefined && r.untilNextTurnOf === undefined) ||
                (r.duration === duration &&
                    r.untilNextTurnOf === untilNextTurnOf))
    );
    if (held) return;
    const entry: PlayerRestriction = {
        playerId,
        kind,
        ...(duration === undefined ? {} : { duration }),
        ...(untilNextTurnOf === undefined ? {} : { untilNextTurnOf }),
    };
    state.playerRestrictions = (state.playerRestrictions ?? []).concat([entry]);
}

/** CR 514.2 — "all 'until end of turn' and 'this turn' effects end" at
 *  CLEANUP: drops every `duration: "turn"` entry, keeping the game-long ones
 *  (CR 611.2a). An emptied list goes back to `undefined`, the field's resting
 *  state. */
export function endTurnScopedPlayerRestrictions(state: GameState): void {
    const list = state.playerRestrictions;
    if (list === undefined) return;
    const kept = list.filter((r) => r.duration !== "turn");
    if (kept.length === list.length) return;
    state.playerRestrictions = kept.length === 0 ? undefined : kept;
}

/** CR 611.2a — "until your next turn": drops the entries that end as
 *  `playerId`'s turn begins. An emptied list goes back to `undefined`. */
export function endPlayerRestrictionsAtTurnOf(
    state: GameState,
    playerId: string
): void {
    const list = state.playerRestrictions;
    if (list === undefined) return;
    const kept = list.filter((r) => r.untilNextTurnOf !== playerId);
    if (kept.length === list.length) return;
    state.playerRestrictions = kept.length === 0 ? undefined : kept;
}
