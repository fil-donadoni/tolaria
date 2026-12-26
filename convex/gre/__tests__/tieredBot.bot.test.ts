// Tiered (CR 702.183a) — the Bot side: the chosen mode sets the additional
// cost, so every enumerated cast names exactly one mode, carries that mode's
// payment and a tap plan that covers it, and no mode the mana can't pay is
// offered.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { enumerateMoves, type Move } from "../moves";

type Cast = Extract<Move, { kind: "cast-spell" }>;

const FIRE_MAGIC_ID = "test-tiered-bot-fire-magic";

function registerFireMagic(): void {
    const outcome = compileCard(
        oracleCard({
            name: "Fire Magic",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText: [
                "Tiered (Choose one additional cost.)",
                "• Fire — {0} — Fire Magic deals 1 damage to each creature.",
                "• Fira — {2} — Fire Magic deals 2 damage to each creature.",
                "• Firaga — {5} — Fire Magic deals 3 damage to each creature.",
            ].join("\n"),
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state !== "ready") throw new Error("Fire Magic unparsed");
    registerTokenDefinition({
        ...outcome.definition,
        id: FIRE_MAGIC_ID,
        rarity: "uncommon",
    } as CardDefinition);
}
registerFireMagic();

function casts(mountains: number): Cast[] {
    const mine = (id: string, zone: "hand" | "battlefield" | "library") =>
        makeInstance(
            zone === "hand"
                ? FIRE_MAGIC_ID
                : getCardByName(zone === "library" ? "Plains" : "Mountain").id,
            { id, controllerId: "p1", ownerId: "p1", zone }
        );
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [mine("fire", "hand")],
                battlefield: Array.from({ length: mountains }, (_, i) =>
                    mine(`mountain${i}`, "battlefield")
                ),
                library: Array.from({ length: 5 }, (_, i) =>
                    mine(`lib${i}`, "library")
                ),
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(getCardByName("Hill Giant").id, {
                        id: "giant",
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "battlefield",
                    }),
                ],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    return enumerateMoves(state, "p1").filter(
        (m): m is Cast => m.kind === "cast-spell"
    );
}

/** "mode number → lands tapped", one row per distinct announcement. */
function announcements(mountains: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const m of casts(mountains)) {
        expect(m.chosenModeIds).toHaveLength(1);
        const n = m.chosenModeIds![0].slice(-1);
        expect(m.kickerPayments).toEqual({ [`tiered-${n}`]: 1 });
        out[n] = m.tapPlan.length;
    }
    return out;
}

describe("Tiered — Bot enumeration (CR 702.183a)", () => {
    it.each([
        [0, {}],
        [1, { "1": 1 }],
        [3, { "1": 1, "2": 3 }],
        [6, { "1": 1, "2": 3, "3": 6 }],
    ])("%i Mountains", (mountains, expected) => {
        expect(announcements(mountains)).toEqual(expected);
    });
});
