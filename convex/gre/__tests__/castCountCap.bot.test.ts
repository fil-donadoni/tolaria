// Bot row of the `cast-count-cap` static (CR 601.3): `enumerateMoves` reaches
// cast legality only through `getLegalActions`, which calls the shared
// `castProhibitionReason` — so the cap must already take the cast move away.
// Proven here rather than assumed: a Bot that enumerates a cast the server
// refuses stalls on the rejected mutation.
//
// Lives in the BOT suite because `convex/gre/moves` is a bot-only module
// (`scripts/__tests__/bot-suite-boundary.test.ts`).

import { describe, expect, it } from "vitest";
import { enumerateMoves } from "../moves";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const CAP = "test:cast-count-cap-bot-source";
const CAP_TEXT = "Test cap: you can't cast more than one spell each turn.";
registerTokenDefinition({
    id: CAP,
    rarity: "rare",
    name: "Test Bot Cap",
    manaCost: {},
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "cast-count-cap",
            id: "bot-cap",
            max: 1,
            players: { relation: "you" },
            oracleText: CAP_TEXT,
        },
    ],
});
const INSTANT = "test:cast-count-cap-bot-instant";
registerTokenDefinition({
    id: INSTANT,
    rarity: "common",
    name: "Test Bot Cap Instant",
    manaCost: {},
    types: ["Instant"],
    resolve: () => {},
});

function castsProbe(spellsCastThisTurn: number): boolean {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(CAP, {
                        id: "cap",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
                hand: [
                    makeInstance(INSTANT, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                spellsCastThisTurn,
            }),
            makePlayer("p2", {}),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    return enumerateMoves(state, "p1").some(
        (m) => m.kind === "cast-spell" && m.cardInstanceId === "probe"
    );
}

describe("Bot move enumeration honours a cast-count-cap (CR 601.3)", () => {
    it("offers the first spell of the turn", () => {
        expect(castsProbe(0)).toBe(true);
    });
    it("does not offer a spell the cap forbids", () => {
        expect(castsProbe(1)).toBe(false);
    });
});
