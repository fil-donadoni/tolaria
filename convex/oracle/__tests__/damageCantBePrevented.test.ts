// "Damage can't be prevented." as a static clause (CR 615.12, CR 611.3a): a
// permanent's continuous, game-wide lock on damage prevention — every source,
// every recipient — in force exactly while the permanent is on the
// battlefield with its abilities.
//
//  1. GOLDEN — Leyline of Punishment compiled whole; Sunspine Lynx's lock
//     lines read, its entering trigger still a gap of its own.
//  2. REFUSALS — the turn-scoped one-shot ("… this turn", Stomp's spell
//     line) and the source- or recipient-scoped neighbours stay unparsed by
//     the static slot.
//  3. BEHAVIOUR — a compiled Leyline on the battlefield: a prevention shield
//     stops neither a spell's damage nor combat damage through a Fog, and the
//     unspent shield stays unspent; without the permanent, or with its
//     abilities lost (CR 613.1f), the prevention applies. The reader answers
//     the same on the projected wire state.

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards/index";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { applyAllCombatDamage } from "../../gre/phases";
import {
    isDamageUnpreventableThisTurn,
    resolveTopOfStack,
} from "../../gre/state";
import type { GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const LEYLINE_OF_PUNISHMENT = oracleCard({
    oracleId: "2608df54-dfbe-417d-aef5-49afbdfb03da",
    name: "Leyline of Punishment",
    manaCost: "{2}{R}{R}",
    typeLine: "Enchantment",
    oracleText:
        "If this card is in your opening hand, you may begin the game with it on the battlefield.\nPlayers can't gain life.\nDamage can't be prevented.",
});

const SUNSPINE_LYNX = oracleCard({
    oracleId: "479adf64-f42c-4cb6-bf25-648c044bca8b",
    name: "Sunspine Lynx",
    manaCost: "{2}{R}{R}",
    typeLine: "Creature — Elemental Cat",
    oracleText:
        "Players can't gain life.\nDamage can't be prevented.\nWhen this creature enters, it deals damage to each player equal to the number of nonbasic lands that player controls.",
    power: "5",
    toughness: "4",
});

describe("Damage can't be prevented — golden fixtures (CR 615.12, CR 611.3a)", () => {
    it("the static slot reads the line as a game-wide prevention lock", () => {
        const parsed = staticSlot.run(
            "Damage can't be prevented.",
            parseContext(LEYLINE_OF_PUNISHMENT)
        );
        expect(parsed.ok).toBe(true);
        if (!parsed.ok || parsed.value.kind !== "static")
            throw new Error("not a static clause");
        expect(parsed.value.clause).toEqual({
            kind: "damage-cant-be-prevented",
        });
    });

    it("Leyline of Punishment: the opening-hand action beside both locks, whole", () => {
        const outcome = compileCard(LEYLINE_OF_PUNISHMENT);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Leyline of Punishment",
                types: ["Enchantment"],
                manaCost: { X: 2, R: 2 },
                oracleText: LEYLINE_OF_PUNISHMENT.oracleText,
                openingHandAction: "begin-on-battlefield",
                compiledStaticEffects: [
                    {
                        kind: "player-restriction",
                        id: "leyline-of-punishment-players-cant-gain-life",
                        restriction: "cantGainLife",
                        appliesTo: "each-player",
                    },
                    {
                        kind: "damage-unpreventable",
                        id: "leyline-of-punishment-damage-cant-be-prevented",
                    },
                ],
            })
        );
    });

    it("Sunspine Lynx: both locks and the per-player damage trigger, whole (CR 120.1, CR 608.2h)", () => {
        const outcome = compileCard(SUNSPINE_LYNX);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const trigger =
            "When this creature enters, it deals damage to each player equal to the number of nonbasic lands that player controls.";
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Sunspine Lynx",
                types: ["Creature"],
                subtypes: ["Elemental", "Cat"],
                manaCost: { X: 2, R: 2 },
                power: 5,
                toughness: 4,
                oracleText: SUNSPINE_LYNX.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "player-restriction",
                        id: "sunspine-lynx-players-cant-gain-life",
                        restriction: "cantGainLife",
                        appliesTo: "each-player",
                    },
                    {
                        kind: "damage-unpreventable",
                        id: "sunspine-lynx-damage-cant-be-prevented",
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "sunspine-lynx-trigger",
                        oracleText: trigger,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "players" },
                                effects: [
                                    {
                                        op: "dealDamage",
                                        amount: {
                                            count: {
                                                zone: "battlefield",
                                                controller: { ref: "$each" },
                                                filter: {
                                                    type: ["Land"],
                                                    excludeSupertype: "Basic",
                                                },
                                            },
                                        },
                                        to: { player: { ref: "$each" } },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('refuses "it deals damage to each player …" where "it" names a creature other than the source', () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{2}{R}{R}",
                typeLine: "Creature — Elemental Cat",
                oracleText:
                    "Whenever another creature you control dies, it deals damage to each player equal to the number of nonbasic lands that player controls.",
                power: "5",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("Damage can't be prevented — refusals (fail-closed neighbours)", () => {
    const refused = [
        // A duration makes it a one-shot effect (Stomp), not a static ability.
        "Damage can't be prevented this turn.",
        // A scoped lock binds one class of source or recipient: its own clause.
        "Combat damage that would be dealt by creatures you control can't be prevented.",
        "Combat damage can't be prevented.",
        "Damage that would be dealt by red sources can't be prevented.",
        "Damage can't be prevented or redirected.",
    ];
    for (const line of refused)
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("a compiled Damage-can't-be-prevented permanent (CR 615.12, CR 611.3a)", () => {
    const LEYLINE_ID = "compiled-leyline-of-punishment-13459";
    // Registry seam (ADR 0114): Craw Wurm, a vanilla 6/4.
    const crawWurm = () =>
        getDefinition("bfed1a95-bd67-4e16-a781-81866028af2f");

    function leyline(): CardDefinition {
        const outcome = compileCard(LEYLINE_OF_PUNISHMENT);
        if (outcome.state !== "ready") throw new Error(outcome.state);
        return { ...outcome.definition, id: LEYLINE_ID, rarity: "rare" };
    }

    /** "Shock deals 2 damage to any target." */
    const SHOCK_SCRIPT: EffectOp[] = [
        { op: "dealDamage", to: { target: 0 }, amount: 2 },
    ];
    const SHOCK: CardDefinition = {
        id: "test-shock-13459",
        name: "test-shock-13459",
        rarity: "common",
        oracleText: "",
        manaCost: { R: 1 },
        types: ["Instant"],
        targetRequirement: { type: "any", count: 1 },
        effects: SHOCK_SCRIPT,
    } as CardDefinition;

    /** p1 attacks p2 with an unblocked Craw Wurm; p2 holds a 10-point
     *  prevention shield; the Leyline sits on p2's own battlefield. */
    function board(opts: { suppressed?: boolean; present?: boolean }) {
        const source =
            opts.present === false
                ? []
                : [
                      makeInstance(LEYLINE_ID, {
                          id: "leyline",
                          controllerId: "p2",
                          ownerId: "p2",
                          ...(opts.suppressed
                              ? {
                                    abilitiesSuppressedBy: [
                                        { sourceId: "humility", seq: 1 },
                                    ],
                                }
                              : {}),
                      }),
                  ];
        const atk = makeInstance(crawWurm().id, {
            id: "atk",
            controllerId: "p1",
            ownerId: "p1",
            isAttacking: true,
        });
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { life: 20, battlefield: [atk] }),
                makePlayer("p2", { life: 20, battlefield: source }),
            ],
            combat: {
                attackerIds: ["atk"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: true,
            },
        });
        state.targetPreventionShields = [
            {
                targetType: "player",
                targetId: "p2",
                remaining: 10,
                duration: { phase: "end-of-turn" },
            },
        ];
        return state;
    }

    function shock(state: GameState, playerId: string): void {
        pushSpell(state, SHOCK.id, "p1", [{ type: "player", id: playerId }]);
        resolveTopOfStack(state);
    }

    const lifeOf = (state: GameState, id: string) =>
        state.players.find((p) => p.id === id)!.life;

    it("a prevention shield stops nothing, and stays unspent (CR 615.12)", () => {
        withTemporaryDefinition(leyline(), () =>
            withTemporaryDefinition(SHOCK, () => {
                const state = board({});
                shock(state, "p2");
                expect(lifeOf(state, "p2")).toBe(18);
                expect(state.targetPreventionShields?.[0]?.remaining).toBe(10);
            })
        );
    });

    it("a Fog stops no combat damage while the Leyline is out (CR 615.12)", () => {
        withTemporaryDefinition(leyline(), () => {
            const state = board({});
            state.targetPreventionShields = undefined;
            state.preventAllCombatDamageThisTurn = true;
            applyAllCombatDamage(state, {});
            expect(lifeOf(state, "p2")).toBe(14);
        });
    });

    it("control: without the permanent the shield prevents (CR 611.3a)", () => {
        withTemporaryDefinition(leyline(), () =>
            withTemporaryDefinition(SHOCK, () => {
                const state = board({ present: false });
                shock(state, "p2");
                expect(lifeOf(state, "p2")).toBe(20);
            })
        );
    });

    it("a source that lost its abilities locks nothing (CR 613.1f)", () => {
        withTemporaryDefinition(leyline(), () =>
            withTemporaryDefinition(SHOCK, () => {
                const state = board({ suppressed: true });
                shock(state, "p2");
                expect(lifeOf(state, "p2")).toBe(20);
            })
        );
    });

    it("wire format: the projected state answers the same", () => {
        withTemporaryDefinition(leyline(), () => {
            const projected = projectPublicState(board({}), 1, "p1");
            expect(isDamageUnpreventableThisTurn(projected)).toBe(true);
            const bare = projectPublicState(board({ present: false }), 1, "p1");
            expect(isDamageUnpreventableThisTurn(bare)).toBe(false);
        });
    });
});
