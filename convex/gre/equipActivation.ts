// Equip activation tally (CR 702.6a) — the read behind "the first equip
// ability you activate each turn" (Kíli the Resourceful).
//
// CR 702.6a — "Equip [cost]" is an activated ability of an Equipment. Every
// Equip ability, printed or granted (Puresteel Paladin's "equip {0}"), carries
// the keyword's own Oracle text `Equip …`, which is what names one here: one
// authority, so the writer (`recordActivation`) and the readers (a static
// `condition`) can never disagree on what counts.
//
// A LEAF module: type-only imports, so a card set may value-import
// `equipActivatedThisTurn` for a static `condition`.

/** The player shape the read needs: the server `GameState`, a
 *  `StaticEffectStateView` and the projected client state all satisfy it. */
export interface EquipActivationPlayersView {
    readonly players: ReadonlyArray<{
        readonly id: string;
        readonly equipActivationsThisTurn?: number;
    }>;
}

/** CR 702.6a — true iff the ability is an Equip ability (its Oracle text is
 *  the keyword line `Equip {cost}`). */
export function isEquipAbility(ability: {
    readonly oracleText?: string;
}): boolean {
    // An optional flavor-word prefix ("Diana — Equip {2}") is not rules text.
    return /^(?:[^—\n]+ — )?Equip\b/.test(ability.oracleText ?? "");
}

/** CR 702.6a — true iff `playerId` has already activated an Equip ability this
 *  turn. Its negation gates "the first equip ability you activate each turn". */
export function equipActivatedThisTurn(
    state: EquipActivationPlayersView,
    playerId: string
): boolean {
    const players = state.players;
    for (let i = 0; i < players.length; i++) {
        if (players[i].id === playerId)
            return (players[i].equipActivationsThisTurn ?? 0) > 0;
    }
    return false;
}
