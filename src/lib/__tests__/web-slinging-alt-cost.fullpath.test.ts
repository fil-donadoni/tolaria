// Web-slinging on the client (CR 702.188a, issue #14347): the projected board
// keeps each creature's tapped state, so the cast-option picker offers the cost
// only with a tapped creature to return, and the battlefield highlight and the
// banner name the same creatures the server accepts.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "@convex/cards";
import type { CardDefinition } from "@convex/cards/types";
import {
    affordableAltCostsForCard,
    matchesPermanentFilter,
} from "../card-utils";
import { formatFilterLabel } from "../sacrifice-selection";
import type { CardInstance, Player } from "~/types/game";

const BEARS = getCardByName("Grizzly Bears").id;
const TAPPED_CREATURE = { types: "Creature", tapped: true } as const;

const PROBE_ID = "test:web-slinging-client-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Web-slinging Client Probe",
    manaCost: { X: 1, U: 1 },
    types: ["Instant"],
    alternativeCosts: [
        {
            id: "web-slinging",
            description: "Web-slinging {U}",
            mana: { U: 1 },
            permanent: { action: "return", filter: TAPPED_CREATURE, count: 1 },
        },
    ],
    effects: [{ op: "draw", player: "controller", count: 1 }],
};
registerTokenDefinition(probe);

function wirePlayers(tapped: boolean): Player[] {
    const state = makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PROBE_ID, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bears",
                        controllerId: "p1",
                        ownerId: "p1",
                        isTapped: tapped,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    return projectPublicState(state, 1, "p1").players as unknown as Player[];
}

describe("Web-slinging — wire → client (CR 702.188a)", () => {
    it.each([
        [true, ["web-slinging"]],
        [false, []],
    ])("creature tapped: %s → offered %j", (tapped, offered) => {
        const players = wirePlayers(tapped);
        expect(
            affordableAltCostsForCard(
                players[0]!.hand[0] as CardInstance,
                "p1",
                players,
                "p1"
            ).map((a) => a.id)
        ).toEqual(offered);
        expect(
            matchesPermanentFilter(
                players[0]!.battlefield[0] as CardInstance,
                TAPPED_CREATURE
            )
        ).toBe(tapped);
    });

    it("the banner says the creature must be tapped", () => {
        expect(formatFilterLabel(TAPPED_CREATURE)).toBe("a tapped creature");
        expect(formatFilterLabel({ types: "Creature" })).toBe("a creature");
    });
});
