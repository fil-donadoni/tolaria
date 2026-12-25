// "If you would put one or more counters on a permanent or player, put twice
// that many of each of those kinds of counters on that permanent or player
// instead." (Innkeeper's Talent level 3, Vorinclex) — a CR 614.1a replacement
// scoped on WHO PUTS the counters (CR 122.6, 122.6a), never on what gets them.
//
// So every seam that puts counters somewhere must say who does it: an effect's
// controller, an entering permanent's controller (CR 122.6a), the player paying
// a loyalty cost (CR 606.4), an infect/wither source's controller (CR 120.3b,
// 120.3d) — on permanents and on players (CR 122.1).

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition, TokenSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { payLoyaltyCost } from "../loyalty";
import { applyAllCombatDamage } from "../phases";
import {
    addCounterToCard,
    buildSpellContext,
    createTokenPermanents,
    exileWithAttachments,
    resolveTopOfStack,
    returnExiledForSource,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";

const DOUBLER: CardDefinition = {
    id: "test-counter-placer-doubler",
    name: "Test Counter Placer Doubler",
    rarity: "rare",
    types: ["Enchantment"],
    compiledReplacements: [
        {
            kind: "counter-count-you-put",
            id: "test-doubler",
            oracleText:
                "If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.",
            outcome: { kind: "multiply-count", factor: 2 },
        },
    ],
};

/** The same replacement printed in a level-3 section (CR 717.2a). */
const CLASS_DOUBLER: CardDefinition = {
    id: "test-class-counter-placer-doubler",
    name: "Test Class Counter Placer Doubler",
    rarity: "rare",
    types: ["Enchantment"],
    subtypes: ["Class"],
    classLevelBars: [
        { level: 2, cost: { G: 1 }, costLabel: "{G}" },
        {
            level: 3,
            cost: { X: 3, G: 1 },
            costLabel: "{3}{G}",
            compiledReplacements: DOUBLER.compiledReplacements!.slice(),
        },
    ],
};

const WALKER: CardDefinition = {
    id: "test-counter-placer-walker",
    name: "Test Counter Placer Walker",
    rarity: "rare",
    types: ["Planeswalker"],
    loyalty: 3,
};

function creature(
    id: string,
    controllerId: string,
    overrides: Partial<CardInstanceState> = {}
): CardInstanceState {
    return {
        id,
        card: { id: `def-${id}` },
        types: ["Creature"],
        subtypes: [],
        power: 6,
        toughness: 6,
        staticAbilities: [],
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        isTapped: false,
        ...overrides,
    };
}

/** p1 controls the doubler and `mine`; p2 controls `theirs`. */
function withDoubler(
    body: (state: GameState) => void,
    source: CardDefinition = DOUBLER,
    sourceOverrides: Partial<CardInstanceState> = {}
): void {
    withTemporaryDefinition(expandDefinition(source), () =>
        withTemporaryDefinition(WALKER, () =>
            body(
                makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(source.id, {
                                    id: "doubler",
                                    ...sourceOverrides,
                                }),
                                creature("mine", "p1"),
                            ],
                        }),
                        makePlayer("p2", {
                            battlefield: [creature("theirs", "p2")],
                        }),
                    ],
                })
            )
        )
    );
}

function permanent(state: GameState, id: string): CardInstanceState {
    const found = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id);
    if (found === undefined) throw new Error(`no ${id}`);
    return found;
}

describe("counters doubled by who puts them (CR 614.1a, 122.6)", () => {
    it("counters I put are doubled on any permanent and of any kind; an opponent's are not", () => {
        withDoubler((state) => {
            const put = (id: string, type: string, by: string | undefined) =>
                addCounterToCard(state, permanent(state, id), type, 2, by);
            expect(put("mine", "+1/+1", "p1")).toBe(4);
            expect(put("theirs", "-1/-1", "p1")).toBe(4);
            expect(put("doubler", "charge", "p1")).toBe(4);
            expect(put("mine", "charge", "p2")).toBe(2);
            // Nobody recorded as the placer is not "you".
            expect(put("mine", "lore", undefined)).toBe(2);
        });
    });

    it("a permanent entering with counters: its controller puts them on (CR 122.6a)", () => {
        const spec: TokenSpec = {
            name: "Soldier",
            types: ["Creature"],
            subtypes: ["Soldier"],
            colors: ["W"],
            power: 1,
            toughness: 1,
            entersWith: { counters: [{ type: "+1/+1", count: 2 }] },
        };
        withDoubler((state) => {
            const [mine] = createTokenPermanents(state, spec, "p1", 1);
            const [theirs] = createTokenPermanents(state, spec, "p2", 1);
            expect(permanent(state, mine!).counters).toEqual({ "+1/+1": 4 });
            expect(permanent(state, theirs!).counters).toEqual({ "+1/+1": 2 });
        });
    });

    it("a planeswalker enters with twice its loyalty (CR 306.5b), and a +N cost puts on twice N (CR 606.4)", () => {
        withDoubler((state) => {
            pushSpell(state, WALKER.id, "p1");
            resolveTopOfStack(state);
            const walker = state.players[0].battlefield.find(
                (c) => (c.card as { id: string }).id === WALKER.id
            )!;
            expect(walker.counters?.loyalty).toBe(6);
            payLoyaltyCost(state, walker, { cost: { loyalty: 1 } });
            expect(walker.counters?.loyalty).toBe(8);
            payLoyaltyCost(state, walker, { cost: { loyalty: -2 } });
            expect(walker.counters?.loyalty).toBe(6);
        });
    });

    it("counters an effect makes a permanent enter with are put by its controller too (CR 122.6a)", () => {
        withDoubler((state) => {
            // Stamped on the spell by the permission it was cast with.
            pushSpell(state, WALKER.id, "p1").entryCounterRiders = ["charge"];
            resolveTopOfStack(state);
            const walker = state.players[0].battlefield.find(
                (c) => (c.card as { id: string }).id === WALKER.id
            )!;
            expect(walker.counters?.charge).toBe(2);
            // Exiled with its counters noted, and returned with them.
            exileWithAttachments(state, walker.id, {
                sourceId: "doubler",
                returnTapped: false,
                noteCounters: true,
            });
            returnExiledForSource(state, "doubler");
            expect(permanent(state, walker.id).counters?.charge).toBe(4);
        });
    });
});

describe("counters given to a player (CR 122.1)", () => {
    it("my effect gives a player twice the counters, an opponent's effect does not", () => {
        withDoubler((state) => {
            const ctxOf = (casterId: string) =>
                buildSpellContext(state, {
                    ...creature(`spell-${casterId}`, casterId),
                    castById: casterId,
                    targets: [],
                } as unknown as StackItem);
            ctxOf("p1").addPlayerCounters("p1", "energy", 2);
            ctxOf("p1").addPlayerCounters("p2", "poison", 1);
            expect(state.players[0].energyCounters).toBe(4);
            expect(state.players[1].poisonCounters).toBe(2);
            ctxOf("p2").addPlayerCounters("p2", "energy", 2);
            expect(state.players[1].energyCounters).toBe(2);
            // The number the clients read is the doubled one.
            expect(
                projectPublicState(state, 1, "p2").players[1].poisonCounters
            ).toBe(2);
        });
    });
});

describe("infect and wither damage: the source's controller puts the counters on (CR 120.3b, 120.3d)", () => {
    function attack(
        state: GameState,
        attackerId: string,
        blockerId?: string
    ): void {
        const attacker = permanent(state, attackerId);
        state.phase = "COMBAT_DAMAGE";
        state.activePlayerId = attacker.controllerId;
        state.combat = {
            confirmed: true,
            attackerIds: [attackerId],
            blockerAssignments:
                blockerId === undefined ? {} : { [blockerId]: [attackerId] },
            blockedAttackerIds: blockerId === undefined ? [] : [attackerId],
            blockersConfirmed: true,
            damageConfirmed: false,
        } as GameState["combat"];
    }

    it("my unblocked infect attacker gives twice the poison", () => {
        withDoubler((state) => {
            permanent(state, "mine").staticAbilities = ["infect"];
            permanent(state, "mine").power = 3;
            attack(state, "mine");
            applyAllCombatDamage(state, { mine: { p2: 3 } });
            expect(state.players[1].poisonCounters).toBe(6);
            expect(state.players[1].life).toBe(20);
        });
    });

    it("in a fight of two wither creatures only my counters are doubled", () => {
        withDoubler((state) => {
            for (const id of ["mine", "theirs"]) {
                permanent(state, id).staticAbilities = ["wither"];
                permanent(state, id).power = 2;
            }
            attack(state, "mine", "theirs");
            applyAllCombatDamage(state, { mine: { theirs: 2 } });
            expect(permanent(state, "theirs").counters).toEqual({
                "-1/-1": 4,
            });
            expect(permanent(state, "mine").counters).toEqual({ "-1/-1": 2 });
        });
    });
});

describe("the replacement printed in a Class section (CR 717.2a)", () => {
    for (const [level, placed] of [
        [undefined, 1],
        [2, 1],
        [3, 2],
    ] as const)
        it(`level ${level ?? 1}: one counter becomes ${placed}`, () => {
            withDoubler(
                (state) =>
                    expect(
                        addCounterToCard(
                            state,
                            permanent(state, "mine"),
                            "+1/+1",
                            1,
                            "p1"
                        )
                    ).toBe(placed),
                CLASS_DOUBLER,
                level === undefined ? {} : { classLevel: level }
            );
        });
});
