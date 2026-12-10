// ADR 0189 — the residue allowlists `specFromState` reads are DERIVED from the
// Lowering Disposition tables (`gre/loweringDispositions.ts`): each is its
// table's lowered + inert keys plus the type's named wire-only tail, so a field
// moved to `lowered` changes in one place. The tables' exhaustiveness is `tsc`'s
// job (a total record per state type), not this file's.

import { describe, expect, it } from "vitest";
import {
    CARD_STATE_ALLOWLIST,
    GAME_STATE_ALLOWLIST,
    PLAYER_STATE_ALLOWLIST,
} from "../scenarioBuilder";
import {
    CARD_STATE_DISPOSITIONS,
    CARD_STATE_WIRE_ONLY_KEYS,
    GAME_STATE_DISPOSITIONS,
    GAME_STATE_WIRE_ONLY_KEYS,
    PLAYER_STATE_DISPOSITIONS,
    PLAYER_STATE_WIRE_ONLY_KEYS,
    type LoweringDisposition,
} from "../loweringDispositions";

function capturedByTable(
    table: Readonly<Record<string, LoweringDisposition>>,
    wireOnly: readonly string[]
): string[] {
    const captured = Object.keys(table).filter(
        (key) => table[key].kind === "lowered" || table[key].kind === "inert"
    );
    return [...captured, ...wireOnly].sort();
}

describe("Lowering Dispositions — the allowlists are derived (ADR 0189)", () => {
    it.each([
        [
            "card",
            CARD_STATE_ALLOWLIST,
            CARD_STATE_DISPOSITIONS,
            CARD_STATE_WIRE_ONLY_KEYS,
        ],
        [
            "player",
            PLAYER_STATE_ALLOWLIST,
            PLAYER_STATE_DISPOSITIONS,
            PLAYER_STATE_WIRE_ONLY_KEYS,
        ],
        [
            "game",
            GAME_STATE_ALLOWLIST,
            GAME_STATE_DISPOSITIONS,
            GAME_STATE_WIRE_ONLY_KEYS,
        ],
    ] as const)(
        "the %s allowlist is its table's lowered + inert keys plus the wire-only tail",
        (_scope, allowlist, table, wireOnly) => {
            expect([...allowlist].sort()).toEqual(
                capturedByTable(table, wireOnly)
            );
        }
    );

    it.each([
        ["card", CARD_STATE_DISPOSITIONS, CARD_STATE_WIRE_ONLY_KEYS],
        ["player", PLAYER_STATE_DISPOSITIONS, PLAYER_STATE_WIRE_ONLY_KEYS],
        ["game", GAME_STATE_DISPOSITIONS, GAME_STATE_WIRE_ONLY_KEYS],
    ] as const)(
        "no %s wire-only key shadows a state field",
        (_scope, table, wireOnly) => {
            expect(wireOnly.filter((key) => key in table)).toEqual([]);
        }
    );
});
