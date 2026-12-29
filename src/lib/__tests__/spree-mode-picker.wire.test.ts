// Spree (CR 702.172a) — the client half, off the WIRE view: the costs follow
// the modes the caster ticks, so they are never cast-cost dialog toggles, and
// the mode picker lets one to all modes through.

import { NO_MODE_FACTS } from "@convex/gre/modeSelection";
import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import type { Player } from "~/types/game";
import {
    affordableKickersForCard,
    escalateModeCapForCard,
} from "../card-utils";
import {
    canConfirmModePicks,
    modePickerConstraint,
} from "../mode-picker-constraint";

describe("Spree — the mode picker (CR 702.172a)", () => {
    const def = getCardByName("Three Steps Ahead");
    const view = projectPublicState(
        makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(def.id, {
                            id: "steps",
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

    it("no spree cost is offered as a cast-cost dialog toggle", () => {
        expect(affordableKickersForCard(card, "p1", players, "p1")).toEqual([]);
    });

    it("accepts one to three distinct modes", () => {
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
                3
            ),
        });
        const pick = (n: number) =>
            Object.fromEntries(def.modes!.slice(0, n).map((m) => [m.id, 1]));
        expect(
            [0, 1, 2, 3].map((n) => canConfirmModePicks(constraint, pick(n)))
        ).toEqual([false, true, true, true]);
    });
});
