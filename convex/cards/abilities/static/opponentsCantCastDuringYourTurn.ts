import type { StaticCastRestriction } from "../../types";

/** CR 601.3 / 102.1 — "Your opponents can't cast spells during your turn."
 *  The read-time cast gate: every spell cast by an opponent of the source's
 *  controller while that controller is the active player. One authority for the
 *  compiled static (`compiledStatics.ts`), a hand-written face and a back face's
 *  `staticEffectKeys` (The Sensational She-Hulk, issue #8171). A view built
 *  without an active player names no turn, so it imposes no lock. */
export function opponentsCantCastDuringYourTurn(
    id: string
): StaticCastRestriction {
    return {
        kind: "cast-restriction",
        id,
        oracleText: "Your opponents can't cast spells during your turn.",
        forbids: (caster, _spell, source, state) =>
            caster !== source.controllerId &&
            state.activePlayerId !== undefined &&
            state.activePlayerId === source.controllerId,
    };
}
