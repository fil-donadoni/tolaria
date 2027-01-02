// `dealDamage { excessToController }` — the field's permanent test
// (CR 120.4a): what goes beyond lethal damage is dealt to the creature's
// controller instead, both parts as one damage event.
//
// Driven through the real entry point: the spell is pushed and resolved by
// `resolveTopOfStack`, and the outcome is read back through
// `projectPublicState` (the wire format).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { getDefinition } from "../../../cards/index";
import { projectPublicState } from "../../../gameProjections";
import { checkStateBasedActions } from "../../sba";
import { buildSpellContext, resolveTopOfStack } from "../../state";
import type { CardInstanceState, GameState } from "../../state";
import { validateEffectScript } from "../validate";

const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const BURN: EffectOp[] = [
    {
        op: "dealDamage",
        amount: 5,
        to: { target: 0 },
        excessToController: true,
    },
];

/** "Target creature you control deals damage equal to its power to target
 *  creature you don't control. Excess damage …": slot 0 deals, slot 1 is hit. */
const BITE: EffectOp[] = [
    {
        op: "dealDamage",
        amount: { ref: "$target0.power" },
        to: { target: 1 },
        source: { target: 0 },
        excessToController: true,
    },
];

function spellDef(
    effects: EffectOp[],
    extra: Partial<CardDefinition> = {}
): CardDefinition {
    return {
        id: "test-deal-damage-excess",
        name: "Excess Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        targetRequirement: { type: "Creature", count: 1 },
        effects,
        ...extra,
    } as CardDefinition;
}

/** p1's 7-power dealer against p2's 2/2. */
function board(
    bear: Partial<CardInstanceState> = {},
    dealer: Partial<CardInstanceState> = {}
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(grizzlyBears.id, {
                        id: "dealer",
                        controllerId: "p1",
                        ownerId: "p1",
                        power: 7,
                        toughness: 7,
                        ...dealer,
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(grizzlyBears.id, {
                        id: "bear",
                        controllerId: "p2",
                        ownerId: "p2",
                        ...bear,
                    }),
                ],
            }),
        ],
    });
}

function resolve(
    def: CardDefinition,
    targetIds: string[],
    state: GameState
): GameState {
    withTemporaryDefinition(def, () => {
        pushSpell(
            state,
            def.id,
            "p1",
            targetIds.map((id) => ({ type: "permanent" as const, id }))
        );
        resolveTopOfStack(state);
    });
    return state;
}

const life = (state: GameState, id: string) =>
    projectPublicState(state, 1, "p1").players.find((p) => p.id === id)!.life;
const bearOf = (state: GameState) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === "bear");

describe("dealDamage { excessToController } (CR 120.4a)", () => {
    it("validates as a field of the Op", () => {
        expect(validateEffectScript(spellDef(BURN))).toEqual([]);
    });

    it("deals lethal damage to the creature and the rest to its controller", () => {
        const state = resolve(spellDef(BURN), ["bear"], board());
        expect(bearOf(state)?.damageMarked).toBe(2);
        expect(life(state, "p2")).toBe(17);
        expect(life(state, "p1")).toBe(20);
        checkStateBasedActions(state);
        expect(bearOf(state)).toBeUndefined();
    });

    it("counts the damage already marked on the creature", () => {
        const state = resolve(
            spellDef(BURN),
            ["bear"],
            board({ damageMarked: 1 })
        );
        expect(bearOf(state)?.damageMarked).toBe(2);
        expect(life(state, "p2")).toBe(16);
    });

    it("deals nothing to the player when the damage is not more than lethal", () => {
        const state = resolve(
            spellDef(BURN),
            ["bear"],
            board({ power: 5, toughness: 5 })
        );
        expect(bearOf(state)?.damageMarked).toBe(5);
        expect(life(state, "p2")).toBe(20);
    });

    it("goes to the CONTROLLER, not the owner", () => {
        const state = resolve(
            spellDef(BURN),
            ["bear"],
            board({ ownerId: "p1" })
        );
        expect(life(state, "p2")).toBe(17);
        expect(life(state, "p1")).toBe(20);
    });

    it("anything above 1 is excess when the source has deathtouch", () => {
        const state = resolve(
            spellDef(BITE),
            ["dealer", "bear"],
            board(
                { power: 6, toughness: 6 },
                { staticAbilities: ["deathtouch"] }
            )
        );
        expect(bearOf(state)?.damageMarked).toBe(1);
        expect(life(state, "p2")).toBe(14);
    });

    it("an animated planeswalker keeps the smaller of lethal damage and its loyalty", () => {
        const state = resolve(
            spellDef(BURN),
            ["bear"],
            board({
                types: ["Creature", "Planeswalker"],
                counters: { loyalty: 1 },
                power: 4,
                toughness: 4,
            })
        );
        expect(bearOf(state)?.counters?.loyalty).toBe(0);
        expect(life(state, "p2")).toBe(16);
    });

    it("prevention on the creature does not raise the excess (CR 120.4b)", () => {
        // The division comes first: the 2 points aimed at the creature are
        // prevented by its shield counter, the 3 points of excess are not.
        const state = resolve(
            spellDef(BURN),
            ["bear"],
            board({ counters: { shield: 1 } })
        );
        expect(bearOf(state)?.damageMarked ?? 0).toBe(0);
        expect(life(state, "p2")).toBe(17);
    });

    it("lifelink on the dealer gains the WHOLE amount (CR 120.3f)", () => {
        const state = resolve(
            spellDef(BITE),
            ["dealer", "bear"],
            board({}, { staticAbilities: ["lifelink"] })
        );
        expect(bearOf(state)?.damageMarked).toBe(2);
        expect(life(state, "p2")).toBe(15);
        expect(life(state, "p1")).toBe(27);
    });

    it("one source is one life gain event, not one per recipient (CR 702.15e)", () => {
        const state = board({}, { staticAbilities: ["lifelink"] });
        const def = spellDef(BITE);
        withTemporaryDefinition(def, () => {
            const item = pushSpell(state, def.id, "p1", []);
            buildSpellContext(state, item).dealDamageFromPermanent(
                "dealer",
                { type: "permanent", id: "bear" },
                7,
                false,
                false,
                true
            );
        });
        const events = state.pendingEvents ?? [];
        expect(events.filter((e) => e.type === "DAMAGE_DEALT")).toHaveLength(2);
        expect(events.filter((e) => e.type === "LIFE_GAINED")).toEqual([
            expect.objectContaining({ playerId: "p1", amount: 7 }),
        ]);
    });

    it.each([
        ["the creature is locked", { damageLockThisTurn: true }, {}],
        ["the Op itself is unredirectable", {}, { unredirectable: true }],
    ])(
        "damage that can't be dealt instead to another player stays whole: %s",
        (_why, bear, flags) => {
            const state = resolve(
                spellDef([{ ...BURN[0]!, ...flags } as EffectOp]),
                ["bear"],
                board(bear)
            );
            expect(bearOf(state)?.damageMarked).toBe(5);
            expect(life(state, "p2")).toBe(20);
        }
    );

    it("without the field the whole amount stays on the creature", () => {
        const plain = [{ op: "dealDamage", amount: 5, to: { target: 0 } }];
        const state = resolve(spellDef(plain as EffectOp[]), ["bear"], board());
        expect(bearOf(state)?.damageMarked).toBe(5);
        expect(life(state, "p2")).toBe(20);
    });

    it("rejects the field on a player recipient, which has no excess", () => {
        const bad = [
            {
                op: "dealDamage",
                amount: 5,
                to: { player: "opponent" },
                excessToController: true,
            },
        ];
        expect(validateEffectScript(spellDef(bad as EffectOp[]))).not.toEqual(
            []
        );
    });
});
