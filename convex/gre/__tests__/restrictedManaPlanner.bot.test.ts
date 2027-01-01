// CR 106.6 (issue #1733) — `planManaPayment` agrees with the
// castability gate about restricted mana: it counts floating restricted mana
// the cast may spend, and never taps a restricted option the cast cannot use.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { manaCensusFor } from "../manaAvailability";
import { enumerateMoves, planManaPayment } from "../moves";
import type { GameState } from "../state";

const SOL_RING = getDefinition(getCardByName("Sol Ring").id);
const UNSUMMON = getDefinition(getCardByName("Unsummon").id);
const WORKSHOP = getCardByName("Mishra's Workshop").id;
const MACHINIST = getCardByName("Soldevi Machinist").id;
const COURTYARD = getCardByName("Secluded Courtyard").id;
const ELVES = getDefinition(getCardByName("Llanowar Elves").id);
const HALFLING = getCardByName("Delighted Halfling").id;

const castOf = (def: typeof SOL_RING) => ({
    cardInstanceId: "spell",
    cardDef: def,
});

function board(
    sourceIds: string[],
    restrictedMana?: NonNullable<GameState["players"][number]["restrictedMana"]>
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: sourceIds.map((id, i) =>
                    makeInstance(id, { id: `src${i}` })
                ),
                restrictedMana,
            }),
            makePlayer("p2"),
        ],
    });
}

describe("planManaPayment and restricted mana (CR 106.6)", () => {
    it("pays an artifact spell from floating artifact-spell mana", () => {
        const state = board(
            [],
            [{ color: "C", amount: 1, restriction: "artifact-spell" }]
        );
        const plan = planManaPayment(
            state,
            state.players[0],
            { C: 1 },
            castOf(SOL_RING)
        );
        // No permanent taps; the floating unit is recorded against its
        // bucket so the search can debit it (issue #12100).
        expect(plan && [...plan]).toEqual([]);
        expect(plan?.poolDraw).toEqual([{ color: "C", restrictedIndex: 0 }]);
        // ... and not a spell the restriction forbids.
        expect(
            planManaPayment(state, state.players[0], { U: 1 }, castOf(UNSUMMON))
        ).toBeNull();
    });

    it("taps a restricted option only for a spell it permits", () => {
        const state = board([WORKSHOP]);
        expect(
            planManaPayment(state, state.players[0], { C: 1 }, castOf(SOL_RING))
        ).toEqual([{ cardInstanceId: "src0" }]);
        expect(
            planManaPayment(state, state.players[0], { C: 1 }, castOf(UNSUMMON))
        ).toBeNull();
        // No cast named (an activation): never a restricted tap.
        expect(planManaPayment(state, state.players[0], { C: 1 })).toBeNull();
    });

    it("keeps the unrestricted option of a mixed source", () => {
        const state = board([HALFLING]);
        const plan = planManaPayment(
            state,
            state.players[0],
            { C: 1 },
            castOf(SOL_RING)
        );
        expect(plan).toHaveLength(1);
        expect(plan![0].cardInstanceId).toBe("src0");
        // The any-colour option is restricted: {U} for a non-legendary is out.
        expect(
            planManaPayment(state, state.players[0], { U: 1 }, castOf(UNSUMMON))
        ).toBeNull();
    });

    it("lets an artifact-ability option fund an artifact's activation only", () => {
        const state = board([MACHINIST]);
        const ring = makeInstance(SOL_RING.id, { id: "ring" });
        expect(
            planManaPayment(state, state.players[0], { C: 1 }, undefined, ring)
        ).toEqual([{ cardInstanceId: "src0" }]);
        expect(
            planManaPayment(state, state.players[0], { C: 1 }, castOf(UNSUMMON))
        ).toBeNull();
    });

    it("lets a chosen-type option fund that type's spells and creature abilities (issue #14789)", () => {
        const plan = (
            chosen: string,
            cast?: ReturnType<typeof castOf>,
            source?: ReturnType<typeof makeInstance>
        ) => {
            const state = board([COURTYARD]);
            state.players[0].battlefield[0].chosenSubtypes = [chosen];
            return planManaPayment(
                state,
                state.players[0],
                { G: 1 },
                cast,
                source
            );
        };
        const elf = makeInstance(ELVES.id, { id: "elf" });
        const tapped = [
            expect.objectContaining({ cardInstanceId: "src0" }),
        ] as unknown;
        expect(plan("Elf", castOf(ELVES))).toEqual(tapped);
        expect(plan("Elf", undefined, elf)).toEqual(tapped);
        expect(plan("Goblin", castOf(ELVES))).toBeNull();
        expect(plan("Goblin", undefined, elf)).toBeNull();
    });

    it("counts a floating rider unit once", () => {
        const state = board([], [{ color: "C", amount: 1, hasteRider: true }]);
        expect(
            planManaPayment(state, state.players[0], { C: 2 }, castOf(SOL_RING))
        ).toBeNull();
    });

    it("spends a floating rider unit on any spell, with no permanent on the board", () => {
        // A rider restricts nothing, so the unit is pool mana to all three
        // readers: the census, the plan, and the enumeration built on both.
        const patrol = getCardByName("Goblin Ski Patrol");
        const state = board([], [{ color: "R", amount: 2, hasteRider: true }]);
        const me = state.players[0];
        me.hand = [makeInstance(patrol.id, { id: "spell" })];

        expect(manaCensusFor(state, me).now).toHaveLength(2);
        const plan = planManaPayment(
            state,
            me,
            { X: 1, R: 1 },
            castOf(getDefinition(patrol.id))
        );
        expect(plan && [...plan]).toEqual([]);
        expect(plan?.poolDraw).toHaveLength(2);
        const casts = enumerateMoves(state, "p1").filter(
            (m) => m.kind === "cast-spell"
        );
        expect(casts).toHaveLength(1);
        expect(casts[0].tapPlan ?? []).toHaveLength(0);
    });
});
