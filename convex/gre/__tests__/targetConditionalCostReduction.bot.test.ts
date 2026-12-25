// CR 601.2f — the Bot's move list must price a target-conditional self cost
// reduction per target: a target that does not earn it is offered at the FULL
// cost (never the reduced one, which would park unpayable at the commit), and
// never dropped while the full cost is affordable (issue #10514).
// Mystical Dispute: "This spell costs {2} less to cast if it targets a blue spell."

import { describe, it, expect } from "vitest";
import { enumerateMoves } from "../moves";
import { mysticalDispute } from "../../cards/sets/eld/blue.cards";
import { counterspell } from "../../cards/sets/lea/blue.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import {
    preloadDefinitions,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const island = () => getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");

preloadDefinitions([mysticalDispute()]);

function disputeState(islands: number) {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(mysticalDispute().id, {
                        id: "dispute",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from({ length: islands }, (_, i) =>
                    makeInstance(island().id, {
                        id: `island-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p1",
    });
}

/** Each offered Dispute cast as `target → lands tapped`. */
function disputeCasts(state: ReturnType<typeof makeState>) {
    return enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "cast-spell" && m.cardInstanceId === "dispute"
            ? [`${m.targets[0]?.id} → ${m.tapPlan.length}`]
            : []
    );
}

describe("Mystical Dispute — Bot enumeration with a target-conditional reduction (CR 601.2f)", () => {
    it("with one Island, offers Dispute only against the blue spell", () => {
        const state = disputeState(1);
        pushSpell(state, counterspell().id, "p2").id = "blue-spell";
        pushSpell(state, lightningBolt().id, "p2").id = "red-spell";

        expect(disputeCasts(state)).toEqual(["blue-spell → 1"]);
    });

    it("with no blue spell on the stack, offers Dispute at its full cost", () => {
        const state = disputeState(3);
        pushSpell(state, lightningBolt().id, "p2").id = "red-spell";

        expect(disputeCasts(state)).toEqual(["red-spell → 3"]);
    });

    it("with a blue and a red spell, prices each target at its own total", () => {
        const state = disputeState(3);
        pushSpell(state, counterspell().id, "p2").id = "blue-spell";
        pushSpell(state, lightningBolt().id, "p2").id = "red-spell";

        expect(disputeCasts(state).sort()).toEqual([
            "blue-spell → 1",
            "red-spell → 3",
        ]);
    });
});

describe("a permanent the spell targets — Bot enumeration (CR 601.2f)", () => {
    /** {3}{U} instant, "{1} less to cast if it targets an attacking or tapped
     *  creature". */
    const def: CardDefinition = {
        id: "test-downdraft",
        rarity: "common",
        name: "Test Downdraft",
        types: ["Instant"],
        manaCost: { X: 3, U: 1 },
        selfCostReduction: {
            costReduction: { X: 1 },
            ifTargets: {
                type: "Creature",
                count: 1,
                combatRoleFilter: ["attacking", "tapped"],
            },
        },
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "destroy", target: { target: 0 } }],
    };

    /** Each offered cast as `target → lands tapped`. */
    function casts(
        islands: number,
        creatures: Record<string, boolean>,
        spell: CardDefinition = def,
        life = 20
    ) {
        return withTemporaryDefinition(spell, () => {
            const state = disputeState(islands);
            state.players[0].life = life;
            state.players[0].hand = [
                makeInstance(def.id, {
                    id: "dispute",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                }),
            ];
            state.players[1].battlefield = Object.keys(creatures).map((id) =>
                makeInstance(getCardByName("Grizzly Bears").id, {
                    id,
                    controllerId: "p2",
                    ownerId: "p2",
                    isTapped: creatures[id],
                })
            );
            return disputeCasts(state).sort();
        });
    }

    it("with one Island short of the full cost, offers only the tapped creature", () => {
        expect(casts(3, { idle: false, tapped: true })).toEqual(["tapped → 3"]);
    });

    it("prices each creature at its own total", () => {
        expect(casts(4, { idle: false, tapped: true })).toEqual([
            "idle → 4",
            "tapped → 3",
        ]);
    });

    it("a coloured reduction takes the mana-paid Phyrexian pip: nothing is tapped (CR 107.4f)", () => {
        const probe: CardDefinition = {
            ...def,
            manaCost: { phyrexian: { U: 1 } },
            selfCostReduction: { costReduction: { U: 1 } },
        };
        // At one life the pip cannot be paid with life (CR 119.4).
        expect(casts(1, { idle: false }, probe, 1)).toEqual(["idle → 0"]);
    });

    it("with no tapped creature, offers the full cost", () => {
        expect(casts(4, { idle: false })).toEqual(["idle → 4"]);
    });
});
