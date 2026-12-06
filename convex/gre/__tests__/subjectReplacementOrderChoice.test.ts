// CR 616.1 (ADR 0190) — the life-change, discard, lose-game, tap and destroy
// families on the replacement-order seam. Inside a unit of work, when two
// applicable replacements would leave the game in different states, the
// affected player — or the affected permanent's controller — chooses which
// applies first (CR 616.1e), and the rest apply or not as the chosen one
// leaves the event (CR 616.1f). Pairs whose every order ends the same raise
// nothing (`isOutcomeChoiceOwed`). Regeneration (CR 614.8) and umbra armor
// (CR 702.89a) are destroy replacements of the same set.

import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    EffectOp,
    ReplacementEffect,
    ReplacementEventKind,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { dodecapod } from "../../cards/sets/apc/colorless.cards";
import { lich, mindTwist } from "../../cards/sets/lea/black.cards";
import { libraryOfLeng } from "../../cards/sets/lea/colorless.cards";
import { sulfuricVortex } from "../../cards/sets/scg/red.cards";
import { projectPublicState } from "../../gameProjections";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import { buildAutoDamageAssignments, dealCombatDamageStep } from "../phases";
import {
    applyCounterPlacedReplacements,
    applyDestroyReplacements,
    applyDiscardReplacements,
    applyLifeChangeReplacements,
    applyLoseGameReplacements,
    applyTapReplacements,
    applyTokenCreatedReplacements,
    subjectReplacementChoicePossible,
} from "../replacements";
import { withReplacementChoiceSession } from "../replacementOrder";
import {
    addCounterToCard,
    applyEntersWithCounters,
    destroyWithReplacements,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

/** Grizzly Bears — a plain creature, and a plain card to draw. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const GAIN_THREE = "test-616-subject-gain-three";
const DESTROY_ONE = "test-616-subject-destroy-one";
const DESTROY_NO_REGEN = "test-616-subject-destroy-no-regen";
const UMBRA = "test-616-subject-umbra";

beforeAll(() => {
    registerTokenDefinition({
        id: GAIN_THREE,
        name: GAIN_THREE,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Instant"],
        effects: [
            { op: "gainLife", player: "controller", amount: 3 } as EffectOp,
        ],
    });
    registerTokenDefinition({
        id: DESTROY_ONE,
        name: DESTROY_ONE,
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "destroy", target: { target: 0 } } as EffectOp],
    });
    registerTokenDefinition({
        id: DESTROY_NO_REGEN,
        name: DESTROY_NO_REGEN,
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1 },
        effects: [
            {
                op: "destroy",
                target: { target: 0 },
                cantBeRegenerated: true,
            } as EffectOp,
        ],
    });
    registerTokenDefinition({
        id: UMBRA,
        name: "Test Umbra",
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Enchantment"],
        subtypes: ["Aura"],
        staticAbilities: ["umbra armor"],
        targetRequirement: { type: "Creature", count: 1 },
    });
    for (const kind of SUBJECT_KINDS) {
        registerTokenDefinition(pairDef(kind, "CONSUME", "consume"));
        registerTokenDefinition(pairDef(kind, "MARK", "mark"));
    }
    for (const kind of ["token-created", "counter-placed"] as const) {
        registerTokenDefinition(countDef(kind, "DOUBLE", (n) => n * 2));
        registerTokenDefinition(countDef(kind, "PLUS", (n) => n + 1));
    }
});

function permanent(
    defId: string,
    controller: string,
    id: string,
    extra: Partial<CardInstanceState> = {}
) {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        ...extra,
    });
}

const libraryOf = (owner: string, n: number) =>
    Array.from({ length: n }, (_, i) =>
        makeInstance(BEARS, {
            id: `${owner}-lib-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

const player = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!;

const LICH_GAIN = `lich|${lich().replacementEffects![1].id}`;
const VORTEX = (id: string) =>
    `${id}|${sulfuricVortex().replacementEffects![0].id}`;

describe("CR 616.1e — Lich beside Sulfuric Vortex: the player gaining life picks", () => {
    // p1 controls Lich ("If you would gain life, draw that many cards
    // instead") and resolves "gain 3 life" under p2's Sulfuric Vortex ("that
    // player gains no life instead"). Lich first draws three cards; Vortex
    // first leaves Lich nothing to replace.
    function board(): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent(lich().id, "p1", "lich")],
                    library: libraryOf("p1", 5),
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(sulfuricVortex().id, "p2", "vortex"),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        pushSpell(state, GAIN_THREE, "p1");
        return state;
    }

    it("asks the player gaining life before the spell resolves, naming each effect", () => {
        const state = board();
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("stack");
        // APNAP from the active player (p1): Lich, then Vortex.
        expect(head?.options?.map((o) => o.id)).toEqual([
            LICH_GAIN,
            VORTEX("vortex"),
        ]);
        expect(head?.options?.[0].label).toBe(
            "Lich: If you would gain life, draw that many cards instead."
        );
        expect(head?.prompt).toBe(
            "p1 would gain 3 life. Choose which effect applies first."
        );
        // Nothing ran: the spell is on the stack, no card drawn.
        expect(state.stack).toHaveLength(1);
        expect(player(state, "p1").hand).toHaveLength(0);
    });

    it("Lich first draws three cards, and Vortex has nothing left to replace", () => {
        const state = board();
        const life = player(state, "p1").life;
        resolveTopOfStack(state);
        answer(state, LICH_GAIN);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(player(state, "p1").hand).toHaveLength(3);
        expect(player(state, "p1").life).toBe(life);
    });

    it("Vortex first: no life is gained and no card drawn", () => {
        const state = board();
        const life = player(state, "p1").life;
        resolveTopOfStack(state);
        answer(state, VORTEX("vortex"));
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(player(state, "p1").hand).toHaveLength(0);
        expect(player(state, "p1").life).toBe(life);
    });

    it("two Sulfuric Vortexes end the gain the same way under either order: nobody is asked", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent(sulfuricVortex().id, "p1", "v1")],
                }),
                makePlayer("p2", {
                    battlefield: [permanent(sulfuricVortex().id, "p2", "v2")],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        pushSpell(state, GAIN_THREE, "p1");
        const life = player(state, "p1").life;
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(player(state, "p1").life).toBe(life);
    });
});

describe("CR 616.1e — regeneration beside umbra armor (CR 614.8 / 702.89a): the creature's controller picks", () => {
    // p2 resolves "destroy target creature" on p1's Grizzly Bears, which has
    // a regeneration shield and wears p1's umbra armor Aura.
    const REGEN = "regeneration-shield|bears";
    const ARMOR = "umbra-armor|umbra";

    function board(spell = DESTROY_ONE): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(BEARS, "p1", "bears", {
                            regenerationShields: 1,
                            damageMarked: 1,
                        }),
                        permanent(UMBRA, "p1", "umbra", {
                            attachedTo: "bears",
                        }),
                    ],
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        pushSpell(state, spell, "p2", [{ type: "permanent", id: "bears" }]);
        return state;
    }

    const bears = (state: GameState) =>
        player(state, "p1").battlefield.find((c) => c.id === "bears");

    it("asks the creature's controller, not the spell's, before the spell resolves", () => {
        const state = board();
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.options?.map((o) => o.id)).toEqual([REGEN, ARMOR]);
        expect(head?.options?.map((o) => o.label)).toEqual([
            "Regeneration shield on Grizzly Bears: regenerate it",
            "Test Umbra (umbra armor): remove all damage marked on the enchanted permanent and destroy Test Umbra instead",
        ]);
        expect(head?.prompt).toBe(
            "Grizzly Bears would be destroyed. Choose which effect applies first."
        );
        expect(state.stack).toHaveLength(1);
    });

    it("regeneration first spends the shield and taps the creature; the Aura stays", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, REGEN);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(bears(state)?.isTapped).toBe(true);
        expect(bears(state)?.regenerationShields).toBeUndefined();
        expect(player(state, "p1").battlefield.map((c) => c.id)).toContain(
            "umbra"
        );
    });

    it("umbra armor first destroys the Aura; the creature stays untapped and keeps its shield", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, ARMOR);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(bears(state)?.isTapped).toBeFalsy();
        expect(bears(state)?.regenerationShields).toBe(1);
        expect(bears(state)?.damageMarked).toBeUndefined();
        expect(player(state, "p1").graveyard.map((c) => c.id)).toContain(
            "umbra"
        );
    });

    it("a destroy that says the creature can't be regenerated leaves umbra armor alone: nobody is asked", () => {
        const state = board(DESTROY_NO_REGEN);
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(bears(state)?.regenerationShields).toBe(1);
        expect(player(state, "p1").graveyard.map((c) => c.id)).toContain(
            "umbra"
        );
    });

    it("outside a unit of work the conservative order holds: the shield is spent first", () => {
        const state = board();
        state.stack = [];
        expect(
            applyDestroyReplacements(state, {
                kind: "destroy",
                targetInstanceId: "bears",
            })
        ).toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(bears(state)?.isTapped).toBe(true);
        expect(player(state, "p1").battlefield.map((c) => c.id)).toContain(
            "umbra"
        );
    });
});

describe("CR 702.12b — an indestructible permanent meets no destruction replacement", () => {
    it("a Pyramids shield on it is not spent, nor its regeneration shield", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(BEARS, "p1", "bears", {
                            staticAbilities: ["indestructible"],
                            regenerationShields: 1,
                        }),
                    ],
                }),
                makePlayer("p2", {}),
            ],
        });
        state.destroyReplacementShields = [
            {
                targetInstanceId: "bears",
                remaining: 1,
                duration: { phase: "end-of-turn" },
            },
        ] as GameState["destroyReplacementShields"];
        expect(destroyWithReplacements(state, "bears")).toBe(false);
        expect(state.destroyReplacementShields).toHaveLength(1);
        const bears = player(state, "p1").battlefield[0];
        expect(bears.regenerationShields).toBe(1);
        expect(bears.isTapped).toBeFalsy();
    });
});

describe("CR 510.2 / 616.1 — a creature dying in the combat damage step asks before any damage lands", () => {
    // p1's Grizzly Bears attacks, carrying a regeneration shield and p1's
    // umbra armor Aura, and is blocked by p2's Grizzly Bears: both take
    // lethal damage.
    function combatBoard(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(BEARS, "p1", "bears", {
                            regenerationShields: 1,
                            isAttacking: true,
                            isTapped: true,
                        }),
                        permanent(UMBRA, "p1", "umbra", {
                            attachedTo: "bears",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(BEARS, "p2", "blocker", { isBlocking: true }),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "COMBAT_DAMAGE",
            combat: {
                attackerIds: ["bears"],
                confirmed: true,
                blockerAssignments: { blocker: ["bears"] },
                blockersConfirmed: true,
            },
        });
    }

    it("suspends the step on the attacker's controller's choice; umbra armor first keeps the shield", () => {
        const state = combatBoard();
        const dealt = dealCombatDamageStep(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        expect(dealt).toBe(false);
        const head = state.pendingChoices?.[0];
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("combat-damage");
        // No damage dealt yet: the blocker is still alive and unmarked.
        expect(player(state, "p2").battlefield.map((c) => c.id)).toEqual([
            "blocker",
        ]);
        answer(state, "umbra-armor|umbra");
        expect(state.pendingChoices ?? []).toHaveLength(0);
        const bears = player(state, "p1").battlefield.find(
            (c) => c.id === "bears"
        );
        expect(bears?.regenerationShields).toBe(1);
        expect(player(state, "p1").graveyard.map((c) => c.id)).toContain(
            "umbra"
        );
        expect(player(state, "p2").graveyard.map((c) => c.id)).toContain(
            "blocker"
        );
    });
});

describe("CR 616.1e — Library of Leng beside Dodecapod: the discarding player picks", () => {
    it("a probe of the discard records one choice for the card's owner", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent(libraryOfLeng().id, "p1", "leng")],
                    hand: [
                        makeInstance(dodecapod().id, {
                            id: "pod",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        expect(subjectReplacementChoicePossible(state)).toBe(true);
        const requests = withReplacementChoiceSession(state, true, () => {
            applyDiscardReplacements(state, {
                kind: "discard",
                playerId: "p1",
                cardInstanceId: "pod",
                origin: { kind: "effect", controllerId: "p2" },
            });
        });
        expect(requests).toHaveLength(1);
        expect(requests[0].chooserId).toBe("p1");
        expect(requests[0].options.map((o) => o.id)).toEqual([
            `pod|${dodecapod().replacementEffects![0].id}`,
            `leng|${libraryOfLeng().replacementEffects![0].id}`,
        ]);
        // The prompt reaches both seats before the discard: it names no card.
        expect(requests[0].prompt).toBe(
            "p1 would discard a card. Choose which effect applies first."
        );
    });
});

describe("CR 701.9c — Library of Leng asks on every discard, so the pause names no hidden card", () => {
    const LENG = `leng|${libraryOfLeng().replacementEffects![0].id}`;
    const DECLINE = `decline|${LENG}`;

    /** p1 controls `lengs` Libraries of Leng and holds one card, `held`;
     *  p2's Mind Twist for one makes p1 discard it. Resolved up to the first
     *  pause. */
    function twistBoard(heldDefId: string, lengs = 1): GameState {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: ["leng", "leng-2"]
                        .slice(0, lengs)
                        .map((id) => permanent(libraryOfLeng().id, "p1", id)),
                    hand: [
                        makeInstance(heldDefId, {
                            id: "held",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                    library: libraryOf("p1", 3),
                }),
                makePlayer("p2", {}),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        const twist = pushSpell(state, mindTwist().id, "p2", [
            { type: "player", id: "p1" },
        ]);
        twist.id = "twist";
        twist.chosenX = 1;
        resolveTopOfStack(state);
        return state;
    }

    it.each([1, 2])(
        "with %i Leng(s), p2 sees the same window for a discarded Dodecapod as for a discarded Grizzly Bears",
        (lengs) => {
            const pod = twistBoard(dodecapod().id, lengs);
            const bears = twistBoard(BEARS, lengs);
            const podView = projectPublicState(pod, 1, "p2");
            const bearsView = projectPublicState(bears, 1, "p2");
            // Both games wait on p1, the card still in hand.
            expect(bearsView.pendingChoices?.[0]?.kind).toBe(
                "replacement-order"
            );
            expect(bearsView.pendingChoices?.[0]?.playerId).toBe("p1");
            expect(bearsView.players[0].hand).toHaveLength(1);
            expect(podView).toEqual(bearsView);
        }
    );

    it("alone, Leng is offered beside its decline: declining sends the card to the graveyard", () => {
        const state = twistBoard(BEARS);
        expect(
            projectPublicState(
                state,
                1,
                "p1"
            ).pendingChoices?.[0]?.options?.map((o) => o.id)
        ).toEqual([LENG, DECLINE]);
        answer(state, DECLINE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(player(state, "p1").graveyard.map((c) => c.id)).toEqual([
            "held",
        ]);
        expect(player(state, "p1").library).toHaveLength(3);
    });

    it("two Lengs are declined together: one pause, and the card goes to the graveyard", () => {
        const state = twistBoard(BEARS, 2);
        const LENG_2 = `leng-2|${libraryOfLeng().replacementEffects![0].id}`;
        expect(state.pendingChoices?.[0]?.options?.map((o) => o.id)).toEqual([
            LENG,
            LENG_2,
            DECLINE,
        ]);
        answer(state, DECLINE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(player(state, "p1").graveyard.map((c) => c.id)).toEqual([
            "held",
        ]);
    });

    it("alone, applying Leng puts the card on top of the library", () => {
        const state = twistBoard(BEARS);
        answer(state, LENG);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(player(state, "p1").graveyard).toHaveLength(0);
        expect(player(state, "p1").library[0]?.id).toBe("held");
    });
});

// Every family, at its entry point inside a probe session, with synthetic
// replacement pairs: two that consume the event and do nothing else end it
// the same under either order; one that consumes it beside one that also
// leaves a mark on the state diverge.
const SUBJECT_KINDS = [
    "lifegain",
    "lifeloss",
    "discard",
    "lose-game",
    "tap",
    "destroy",
] as const satisfies readonly ReplacementEventKind[];

type SubjectKind = (typeof SUBJECT_KINDS)[number];

const pairId = (kind: string, name: string) =>
    `test-616-subject-${kind}-${name}`;

function pairDef(
    kind: ReplacementEventKind,
    name: string,
    behaviour: "consume" | "mark"
): CardDefinition {
    const effect: ReplacementEffect = {
        id: `subject-${kind}-${name}`,
        oracleText: `Subject pair ${name}.`,
        eventKind: kind,
        appliesTo: () => true,
        replace: (_event, ctx) => {
            if (behaviour === "mark") ctx.adjustLifeRaw("p2", -1);
            return { kind: "consumed" };
        },
    };
    return {
        id: pairId(kind, name),
        name: `Subject Pair ${kind} ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [effect],
    };
}

/** p1 controls the two sources; the event happens to p1 or p1's
 *  `subject` permanent. */
function pairBoard(kind: SubjectKind, names: [string, string]): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    permanent(pairId(kind, names[0]), "p1", `${kind}-a`),
                    permanent(pairId(kind, names[1]), "p1", `${kind}-b`),
                    permanent(BEARS, "p1", "subject"),
                ],
                hand: [
                    makeInstance(BEARS, {
                        id: "in-hand",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {}),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
}

function runEntry(state: GameState, kind: SubjectKind): void {
    switch (kind) {
        case "lifegain":
        case "lifeloss":
            applyLifeChangeReplacements(state, {
                kind,
                playerId: "p1",
                amount: 2,
            });
            return;
        case "discard":
            applyDiscardReplacements(state, {
                kind,
                playerId: "p1",
                cardInstanceId: "in-hand",
                origin: { kind: "effect", controllerId: "p2" },
            });
            return;
        case "lose-game":
            applyLoseGameReplacements(state, {
                kind,
                playerId: "p1",
                reason: "life-zero",
            });
            return;
        case "tap":
            applyTapReplacements(state, { kind, cardInstanceId: "subject" });
            return;
        case "destroy":
            applyDestroyReplacements(state, {
                kind,
                targetInstanceId: "subject",
            });
            return;
    }
}

describe("CR 616.1e — every subject family asks only when the order can change the outcome", () => {
    for (const kind of SUBJECT_KINDS) {
        it(`${kind}: two replacements that end the event alike raise no choice`, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            permanent(pairId(kind, "CONSUME"), "p1", "c1"),
                            permanent(BEARS, "p1", "subject"),
                        ],
                        hand: [
                            makeInstance(BEARS, {
                                id: "in-hand",
                                controllerId: "p1",
                                ownerId: "p1",
                                zone: "hand",
                            }),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            permanent(pairId(kind, "CONSUME"), "p2", "c2"),
                        ],
                    }),
                ],
                activePlayerId: "p2",
                priorityPlayerId: "p2",
            });
            expect(subjectReplacementChoicePossible(state)).toBe(true);
            const requests = withReplacementChoiceSession(state, true, () =>
                runEntry(state, kind)
            );
            expect(requests).toHaveLength(0);
        });

        it(`${kind}: two replacements that leave different states raise one choice for p1`, () => {
            const state = pairBoard(kind, ["CONSUME", "MARK"]);
            const requests = withReplacementChoiceSession(state, true, () =>
                runEntry(state, kind)
            );
            expect(requests).toHaveLength(1);
            expect(requests[0].chooserId).toBe("p1");
            expect(requests[0].options.map((o) => o.id)).toEqual([
                `${kind}-a|subject-${kind}-CONSUME`,
                `${kind}-b|subject-${kind}-MARK`,
            ]);
        });
    }
});

// Token creation and counter placement rewrite a count: two multipliers
// commute (each applies once, as the two doublers of CR 614.5's example do),
// a `+1` beside a multiplier does not.
const countId = (kind: string, name: string) =>
    `test-616-count-${kind}-${name}`;

function countDef(
    kind: "token-created" | "counter-placed",
    name: string,
    rewrite: (n: number) => number
): CardDefinition {
    return {
        id: countId(kind, name),
        name: `Count ${kind} ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            {
                id: `count-${kind}-${name}`,
                oracleText: `Count ${name}.`,
                eventKind: kind,
                appliesTo: () => true,
                replace: (event) =>
                    event.kind === kind
                        ? {
                              kind: "modified",
                              event: { ...event, count: rewrite(event.count) },
                          }
                        : { kind: "modified", event },
            },
        ],
    };
}

/** Two count replacements under `holder` (p1 unless said otherwise) and
 *  p1's Grizzly Bears, the creature counters go on; p2 is active. */
function countBoard(
    kind: "token-created" | "counter-placed",
    names: [string, string],
    holder: "p1" | "p2" = "p1"
): GameState {
    const replacements = [
        permanent(countId(kind, names[0]), holder, "first"),
        permanent(countId(kind, names[1]), holder, "second"),
    ];
    const subject = permanent(BEARS, "p1", "subject");
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield:
                    holder === "p1" ? [...replacements, subject] : [subject],
            }),
            makePlayer("p2", {
                battlefield: holder === "p2" ? replacements : [],
            }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
}

function runCount(
    state: GameState,
    kind: "token-created" | "counter-placed"
): number {
    if (kind === "token-created")
        return applyTokenCreatedReplacements(state, {
            kind,
            controllerId: "p1",
            tokenName: "Soldier",
            types: ["Creature"],
            subtypes: ["Soldier"],
            isCopy: false,
            count: 1,
        }).count;
    return applyCounterPlacedReplacements(state, {
        kind,
        cardInstanceId: "subject",
        controllerId: "p1",
        types: ["Creature"],
        subtypes: ["Bear"],
        counterType: "+1/+1",
        count: 1,
    }).count;
}

describe("CR 616.1e — token and counter counts: the order is asked only when it changes the count", () => {
    for (const kind of ["token-created", "counter-placed"] as const) {
        it(`${kind}: two doublers commute — nobody is asked`, () => {
            const state = countBoard(kind, ["DOUBLE", "DOUBLE"]);
            const requests = withReplacementChoiceSession(state, true, () => {
                expect(runCount(state, kind)).toBe(4);
            });
            expect(requests).toHaveLength(0);
        });

        it(`${kind}: a +1 beside a doubler is asked of p1, and the answer decides the count`, () => {
            const state = countBoard(kind, ["DOUBLE", "PLUS"]);
            const requests = withReplacementChoiceSession(state, true, () => {
                runCount(state, kind);
            });
            expect(requests).toHaveLength(1);
            expect(requests[0].chooserId).toBe("p1");
            expect(requests[0].options.map((o) => o.id)).toEqual([
                `first|count-${kind}-DOUBLE`,
                `second|count-${kind}-PLUS`,
            ]);
            // The answer, committed for the event's first round, is read back
            // by the live run: +1 first gives (1 + 1) × 2.
            state.replacementOrderDecisions = [
                {
                    eventKey: requests[0].eventKey,
                    picks: [`second|count-${kind}-PLUS`],
                },
            ];
            withReplacementChoiceSession(state, false, () => {
                expect(runCount(state, kind)).toBe(4);
            });
        });
    }
});

describe("CR 616.1 — the token and counter chooser is the affected side, not the replacements' controller", () => {
    for (const kind of ["token-created", "counter-placed"] as const) {
        it(`${kind}: p2's +1 and doubler on p1's event are asked of p1`, () => {
            // p2 is active and controls both replacements: only the player the
            // tokens would be created under, or the controller of the creature
            // getting the counters, is the affected player (CR 616.1).
            const state = countBoard(kind, ["DOUBLE", "PLUS"], "p2");
            const requests = withReplacementChoiceSession(state, true, () => {
                runCount(state, kind);
            });
            expect(requests).toHaveLength(1);
            expect(requests[0].chooserId).toBe("p1");
        });
    }
});

describe("CR 616.1 — both counter-placement seams ask one question for the same pair", () => {
    const kind = "counter-placed";
    const ENTRY: Parameters<typeof applyEntersWithCounters>[1] = {
        entersWith: { counters: [{ type: "+1/+1", count: 1 }] },
    };
    const subjectOf = (state: GameState) =>
        state.players[0].battlefield.find((c) => c.id === "subject")!;

    /** One +1/+1 counter put on p1's Bears through the named seam: the shared
     *  mutator, or the CR 614.1c "enters with" declaration. */
    function place(state: GameState, seam: "mutator" | "entry"): void {
        const subject = subjectOf(state);
        if (seam === "mutator") addCounterToCard(state, subject, "+1/+1", 1);
        else
            applyEntersWithCounters(
                subject,
                ENTRY,
                { manaSpentToCast: {} },
                state
            );
    }

    it("a +1 beside a doubler: the mutator and the entry declaration record the same request", () => {
        const viaMutator = countBoard(kind, ["DOUBLE", "PLUS"]);
        const viaEntry = countBoard(kind, ["DOUBLE", "PLUS"]);
        const fromMutator = withReplacementChoiceSession(viaMutator, true, () =>
            place(viaMutator, "mutator")
        );
        const fromEntry = withReplacementChoiceSession(viaEntry, true, () =>
            place(viaEntry, "entry")
        );
        expect(fromMutator).toHaveLength(1);
        expect(fromMutator[0].chooserId).toBe("p1");
        expect(fromEntry).toEqual(fromMutator);
    });

    for (const [pick, counters] of [
        [`second|count-${kind}-PLUS`, 4],
        [`first|count-${kind}-DOUBLE`, 3],
    ] as const) {
        it(`the answer ${pick.split("-").pop()} first puts ${counters} counters on through either seam`, () => {
            for (const seam of ["mutator", "entry"] as const) {
                // The probe puts counters on its own board; the live run on
                // a fresh one reads the committed pick back by event key.
                const probe = countBoard(kind, ["DOUBLE", "PLUS"]);
                const [request] = withReplacementChoiceSession(
                    probe,
                    true,
                    () => place(probe, seam)
                );
                const state = countBoard(kind, ["DOUBLE", "PLUS"]);
                state.replacementOrderDecisions = [
                    { eventKey: request.eventKey, picks: [pick] },
                ];
                withReplacementChoiceSession(state, false, () =>
                    place(state, seam)
                );
                expect(subjectOf(state).counters?.["+1/+1"]).toBe(counters);
            }
        });
    }
});
