// "Creature tokens you control get +1/+1" / "Creature tokens get -1/-1" — a
// CR 613.4c anthem over the token permanents (CR 111.1), read as the static
// filter's `isToken`.
//
// GOLDEN (real corpus cards compiled whole), REFUSALS (the neighbours the
// subject does not license) and BEHAVIOUR (the compiled definition,
// registered as-is, read through the layer system on the engine board and on
// the projected one).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import type { CardInstanceState, GameState } from "../../gre/state";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const YOUR_TOKENS = "Creature tokens you control get +1/+1.";

const PHANTOM_GENERAL = oracleCard({
    oracleId: "b800c3e5-4ed9-4603-a987-d830e90cf25e",
    name: "Phantom General",
    manaCost: "{3}{W}",
    typeLine: "Creature — Spirit Soldier",
    oracleText: YOUR_TOKENS,
    power: "2",
    toughness: "3",
});

const ALL_TOKENS = "Creature tokens get -1/-1.";

const ILLNESS_IN_THE_RANKS = oracleCard({
    oracleId: "51abc95c-bd92-46f7-a0a1-6e9f8e0dda87",
    name: "Illness in the Ranks",
    manaCost: "{B}",
    typeLine: "Enchantment",
    oracleText: ALL_TOKENS,
    power: undefined,
    toughness: undefined,
});

function compiled(card: ReturnType<typeof oracleCard>): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${outcome.state}`);
    return outcome.definition as CardDefinition;
}

describe("creature-token anthem — golden (CR 613.4c, CR 111.1)", () => {
    it("Phantom General: your creature tokens, the whole compiled definition", () => {
        expect(sortKeys(compiled(PHANTOM_GENERAL))).toEqual(
            sortKeys({
                name: "Phantom General",
                types: ["Creature"],
                subtypes: ["Spirit", "Soldier"],
                manaCost: { X: 3, W: 1 },
                power: 2,
                toughness: 3,
                oracleText: YOUR_TOKENS,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                            isToken: true,
                        },
                        power: 1,
                        toughness: 1,
                    },
                ],
            })
        );
    });

    it("Illness in the Ranks: every creature token, the whole compiled definition", () => {
        expect(sortKeys(compiled(ILLNESS_IN_THE_RANKS))).toEqual(
            sortKeys({
                name: "Illness in the Ranks",
                types: ["Enchantment"],
                manaCost: { B: 1 },
                oracleText: ALL_TOKENS,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        filter: { types: ["Creature"], isToken: true },
                        power: -1,
                        toughness: -1,
                    },
                ],
            })
        );
    });

    for (const line of [
        // "nontoken" has no golden as a static's subject
        "Nontoken creatures you control get +1/+1.",
        // a materialised grant over tokens has no golden either
        "Creature tokens you control have flying.",
        "Creature tokens you control get +1/+1 and have lifelink.",
    ])
        it(`REFUSES "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("creature-token anthem — behaviour (CR 613.4c)", () => {
    const GENERAL = "compiled-phantom-general";
    const BEAR = "compiled-bear";

    const withCreatures = <T>(fn: () => T): T =>
        withTemporaryDefinition(
            {
                ...compiled(PHANTOM_GENERAL),
                id: GENERAL,
                rarity: "common",
            } as CardDefinition,
            () =>
                withTemporaryDefinition(
                    {
                        ...compiled(
                            oracleCard({
                                name: "Bear",
                                manaCost: "{1}{G}",
                                power: "2",
                                toughness: "2",
                            })
                        ),
                        id: BEAR,
                        rarity: "common",
                    } as CardDefinition,
                    fn
                )
        );

    function bear(
        id: string,
        controllerId: string,
        isToken: boolean
    ): CardInstanceState {
        return makeInstance(BEAR, {
            id,
            controllerId,
            ownerId: controllerId,
            ...(isToken ? { isToken: true } : {}),
        });
    }

    function board(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(GENERAL, {
                            id: "general",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        bear("my-token", "p1", true),
                        bear("my-card", "p1", false),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [bear("their-token", "p2", true)],
                }),
            ],
        });
    }

    it("pumps the controller's creature tokens only, and survives the projection", () => {
        withCreatures(() => {
            const state = board();
            const projected = projectPublicState(state, 1, "p1");
            const find = (s: GameState, id: string) =>
                s.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === id)!;
            for (const [id, power, toughness] of [
                ["my-token", 3, 3],
                ["my-card", 2, 2],
                ["their-token", 2, 2],
                ["general", 2, 3],
            ] as const) {
                expect(getEffectivePower(state, find(state, id))).toBe(power);
                expect(getEffectiveToughness(state, find(state, id))).toBe(
                    toughness
                );
                const slim = projected.players
                    .flatMap((p) => p.battlefield)
                    .find((c) => c.id === id)!;
                expect(getEffectivePower(projected, slim)).toBe(power);
            }
        });
    });
});
