// "You have hexproof." and "You and <group> have hexproof." — a targeting
// keyword a permanent gives its controller (CR 702.11c, CR 702.18a), alone or
// beside the same keyword on their permanents (CR 702.11b).
//
//  1. GOLDEN — real Oracle rows compiled whole.
//  2. REFUSALS — other holders, keywords and qualities stay unparsed.
//  3. ENGINE — the offered set, the accepted set, the resolution re-check and
//     the wire projection read the one guard.

import { describe, expect, it } from "vitest";
import { applyOneTargetSelection } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getLegalTargets, targetingSourceFromCard } from "../../gre/rules";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const LEYLINE = oracleCard({
    oracleId: "492e0e6c-8c27-4376-938b-f8a8b6205810",
    name: "Leyline of Sanctity",
    manaCost: "{2}{W}{W}",
    typeLine: "Enchantment",
    oracleText:
        "If this card is in your opening hand, you may begin the game with it on the battlefield.\nYou have hexproof. (You can't be the target of spells or abilities your opponents control.)",
    power: undefined,
    toughness: undefined,
});
const SHALAI = oracleCard({
    oracleId: "a0c47ab6-dfb4-46ee-a3f7-9e1521b4bb4b",
    name: "Shalai, Voice of Plenty",
    manaCost: "{3}{W}",
    typeLine: "Legendary Creature — Angel",
    oracleText:
        "Flying\nYou, planeswalkers you control, and other creatures you control have hexproof.\n{4}{G}{G}: Put a +1/+1 counter on each creature you control.",
    power: "3",
    toughness: "4",
});

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

function clause(line: string): unknown {
    const parsed = staticSlot.run(line, parseContext());
    expect(parsed.ok, `expected "${line}" to parse`).toBe(true);
    if (!parsed.ok || parsed.value.kind !== "static")
        throw new Error("not a static clause");
    return parsed.value.clause;
}

describe("a keyword on the player — goldens (CR 702.11c)", () => {
    it("Leyline of Sanctity: the player's hexproof", () => {
        expect(sortKeys(compiled(LEYLINE).compiledStaticEffects)).toEqual(
            sortKeys([
                {
                    kind: "player-guard",
                    id: "leyline-of-sanctity-player-hexproof",
                    hexproof: true,
                },
            ])
        );
    });

    it("Sigarda, Heron's Grace's line: the player and one group", () => {
        expect(
            clause("You and Humans you control have hexproof.")
        ).toMatchObject({
            kind: "player-keyword",
            keyword: { ability: "hexproof" },
            groups: [{ subtypes: ["Human"], controllerRelation: "you" }],
        });
    });

    it("Shalai, Voice of Plenty: the player and a printed list of groups", () => {
        expect(sortKeys(compiled(SHALAI).compiledStaticEffects)).toEqual(
            sortKeys([
                {
                    kind: "player-guard",
                    id: "shalai-voice-of-plenty-player-hexproof",
                    hexproof: true,
                },
                {
                    kind: "keyword-grant",
                    filter: {
                        types: ["Planeswalker"],
                        controllerRelation: "you",
                    },
                    keyword: "hexproof",
                },
                {
                    kind: "keyword-grant",
                    filter: {
                        types: ["Creature"],
                        controllerRelation: "you",
                        excludeSource: true,
                    },
                    keyword: "hexproof",
                },
            ])
        );
    });
});

describe("a keyword on the player — refusals (fail-closed neighbours)", () => {
    for (const line of [
        "Players have hexproof.",
        "Your opponents have hexproof.",
        "You have hexproof from black.",
        "You have protection from red.",
        "You have flying.",
        "You and creatures you control have flying.",
        "You and creatures you control have protection from red.",
        "You and target creature have hexproof.",
        "You and creatures you control and Humans you control have hexproof.",
        "You, creatures you control have hexproof.",
        "You and attacking creatures you control have hexproof.",
    ])
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
    it("refuses the condition the player guard has no slot for", () => {
        expect(
            compileCard(
                oracleCard({
                    oracleText:
                        "As long as you control an artifact, you have hexproof.",
                })
            ).state
        ).toBe("unparsed");
    });
});

describe("a compiled player hexproof in the real engine (CR 702.11c)", () => {
    /** p1 controls the compiled Leyline; each player holds a Lightning Bolt. */
    function withLeyline(act: (state: GameState) => void) {
        const def: CardDefinition = {
            ...compiled(LEYLINE),
            id: "test-player-hexproof",
            rarity: "rare",
        };
        const bolt = (seat: string) =>
            makeInstance(lightningBolt().id, {
                id: `${seat}-bolt`,
                controllerId: seat,
                ownerId: seat,
            });
        withTemporaryDefinition(def, () =>
            act(
                makeState({
                    players: [
                        makePlayer("p1", {
                            hand: [bolt("p1")],
                            battlefield: [
                                makeInstance(def.id, {
                                    id: "leyline",
                                    controllerId: "p1",
                                    ownerId: "p1",
                                }),
                            ],
                        }),
                        makePlayer("p2", { hand: [bolt("p2")] }),
                    ],
                })
            )
        );
    }

    function offered(state: GameState, caster: string): string[] {
        const card = makeInstance(lightningBolt().id, {
            id: "probe",
            controllerId: caster,
            ownerId: caster,
        });
        return getLegalTargets(
            state,
            getDefinition(lightningBolt().id).targetRequirement!,
            targetingSourceFromCard(card, true),
            caster
        )
            .filter((t) => t.type === "player")
            .map((t) => t.id);
    }

    function select(state: GameState, caster: string) {
        state.pendingTarget = {
            playerId: caster,
            cardInstanceId: `${caster}-bolt`,
            kind: "cast",
            targetType: "any",
            count: 1,
            selected: [],
        };
        return () =>
            applyOneTargetSelection(state, caster, {
                targetType: "player",
                targetId: "p1",
            });
    }
    const BARRED = "Target can't be the target of spells or abilities";

    it("the offered set drops the player for an opponent, not for themself", () => {
        withLeyline((state) => {
            expect(offered(state, "p2")).toEqual(["p2"]);
            expect(offered(state, "p1")).toEqual(["p1", "p2"]);
        });
    });

    it("the accepted set refuses what the offered set refuses", () => {
        withLeyline((state) => {
            expect(select(state, "p2")).toThrow(BARRED);
        });
        withLeyline((state) => {
            expect(select(state, "p1")).not.toThrow(BARRED);
        });
    });

    it("arriving in response, it leaves the spell no legal target (CR 608.2b)", () => {
        withLeyline((state) => {
            pushSpell(state, lightningBolt().id, "p2", [
                { type: "player", id: "p1" },
            ]);
            resolveTopOfStack(state);
            expect(state.players[0].life).toBe(20);
        });
    });

    it("ends with the permanent (CR 611.3b)", () => {
        withLeyline((state) => {
            state.players[0].battlefield = [];
            expect(offered(state, "p2")).toEqual(["p1", "p2"]);
        });
    });

    it("wire format: the guard survives projectPublicState", () => {
        withLeyline((state) => {
            const wire = projectPublicState(
                state,
                1,
                "p2"
            ) as unknown as GameState;
            expect(offered(wire, "p2")).toEqual(["p2"]);
            expect(offered(wire, "p1")).toEqual(["p1", "p2"]);
        });
    });
});
