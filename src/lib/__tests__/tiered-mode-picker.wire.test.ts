// Tiered (CR 702.183a) — the client half, off the WIRE view: the cost follows
// the mode the caster picks, so no tiered cost is a cast-cost dialog toggle,
// and the mode picker lets exactly one mode through.

import { NO_MODE_FACTS } from "@convex/gre/modeSelection";
import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { registerTokenDefinition } from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import { compileCard } from "@convex/oracle/compile";
import { oracleCard } from "@convex/oracle/__tests__/oracle.fixture";
import type { Player } from "~/types/game";
import {
    affordableKickersForCard,
    escalateModeCapForCard,
} from "../card-utils";
import {
    canConfirmModePicks,
    modePickerConstraint,
} from "../mode-picker-constraint";

function fireMagic(): CardDefinition {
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
    const def = {
        ...outcome.definition,
        id: "test-tiered-wire-fire-magic",
        rarity: "uncommon",
    } as CardDefinition;
    registerTokenDefinition(def);
    return def;
}

describe("Tiered — the mode picker (CR 702.183a)", () => {
    const def = fireMagic();
    const view = projectPublicState(
        makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(def.id, {
                            id: "fire",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        }),
        1,
        "p1"
    );
    const players = view.players as unknown as Player[];
    const card = players[0].hand[0]!;

    it("no tiered cost is offered as a cast-cost dialog toggle", () => {
        expect(affordableKickersForCard(card, "p1", players, "p1")).toEqual([]);
    });

    it("accepts exactly one mode", () => {
        const constraint = modePickerConstraint({
            modes: def.modes!,
            selection: def.modeSelection,
            facts: NO_MODE_FACTS,
            isModeLegal: () => true,
            affordableModeCap: escalateModeCapForCard(
                card,
                "p1",
                players,
                "p1",
                1
            ),
        });
        const pick = (n: number) =>
            Object.fromEntries(def.modes!.slice(0, n).map((m) => [m.id, 1]));
        expect(
            [0, 1, 2, 3].map((n) => canConfirmModePicks(constraint, pick(n)))
        ).toEqual([false, true, false, false]);
    });
});
