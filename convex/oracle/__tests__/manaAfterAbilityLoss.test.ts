/**
 * The mana a permanent makes once an effect has taken its abilities (issue
 * #14044). An ability granted by that effect, or after it, works (CR 613.7);
 * a land's intrinsic one is an ability like any other and goes (CR 305.6,
 * 613.1f), unless the effect is the one that set the land's type (CR 305.7).
 */
import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { tapSourceIntoPayment } from "../../game";
import {
    getManaTapOptionsDetailed,
    getProducibleColors,
} from "../../gre/constants";
import {
    beginApplyingStaticEffects,
    type CardInstanceState,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function aura(id: string, line: string): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            oracleId: id,
            name: `Test Aura ${id}`,
            manaCost: "{2}{U}",
            typeLine: "Enchantment — Aura",
            oracleText: `Enchant permanent\n${line}`,
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
    return expandDefinition({
        ...outcome.definition,
        id,
        rarity: "rare",
    } as CardDefinition);
}

const MOON_PRISON = aura(
    "test-mana-prison",
    'Enchanted permanent is a colorless land with "{T}: Add {C}" and loses all other card types and abilities.'
);
const CONTAINMENT = aura(
    "test-mana-treasure",
    'Enchanted permanent is a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color," and it loses all other abilities.'
);
const DRYAD_SONG = aura(
    "test-mana-song",
    "Enchanted permanent is a colorless Forest land."
);

const BLOOD_MOON = getDefinition("78373616-e2d6-4ccf-998f-09f02bea45b4");

function body(
    id: string,
    types: CardDefinition["types"],
    subtypes: string[],
    extra: Partial<CardDefinition> = {}
): CardDefinition {
    return expandDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: {},
        types,
        subtypes,
        ...extra,
    } as CardDefinition);
}
const GOBLIN = body("test-mana-goblin", ["Creature"], ["Goblin"], {
    power: 1,
    toughness: 1,
    activatedAbilities: [
        {
            id: "test-mana-goblin-red",
            oracleText: "{T}: Add {R}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { R: 1 },
        },
    ],
});
const BASIC = body("test-mana-forest", ["Land"], ["Forest"], {
    supertypes: ["Basic"],
});
const DUAL = body("test-mana-dual", ["Land"], ["Swamp", "Island"]);

/** `sources` start applying in order; an Aura is attached to "host". */
function withHost(
    host: CardDefinition,
    sources: readonly CardDefinition[],
    run: (state: GameState, host: CardInstanceState) => void
): void {
    const go = (rest: readonly CardDefinition[]): void => {
        const [def, ...others] = rest;
        if (def) return withTemporaryDefinition(def, () => go(others));
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(host.id, {
                            id: "host",
                            controllerId: "p1",
                        }),
                        ...sources.map((source, i) =>
                            makeInstance(source.id, {
                                id: `s${i}`,
                                controllerId: "p1",
                                ...(source.subtypes?.includes("Aura")
                                    ? { attachedTo: "host" }
                                    : {}),
                            })
                        ),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const field = state.players[0]!.battlefield;
        for (const source of field.slice(1))
            beginApplyingStaticEffects(state, source);
        run(state, field[0]!);
    };
    go([host, ...sources]);
}

/** What tapping "host" can add, as the server offers it and as the client
 *  reads it off the projected board. */
function offered(state: GameState, host: CardInstanceState) {
    const list = (card: CardInstanceState) =>
        getManaTapOptionsDetailed(card, "p1").map((option) => option.mana);
    const wire = projectPublicState(
        state,
        1,
        "p1"
    ).players[0]!.battlefield.find(
        (c) => c.id === "host"
    ) as unknown as CardInstanceState;
    expect(list(wire)).toEqual(list(host));
    return list(host);
}

function pool(state: GameState, host: CardInstanceState, choice?: number) {
    tapSourceIntoPayment(state, state.players[0]!, host, choice, []);
    return Object.fromEntries(
        Object.entries(state.players[0]!.manaPool).filter(([, n]) => n > 0)
    );
}

describe("mana after a loss of all abilities", () => {
    it("the ability the same sentence gives makes mana; the printed one is gone", () => {
        withHost(GOBLIN, [MOON_PRISON], (state, host) => {
            expect(offered(state, host)).toEqual([{ C: 1 }]);
            expect(pool(state, host)).toEqual({ C: 1 });
        });
    });

    it("a chosen colour, with the sacrifice in the cost", () => {
        withHost(GOBLIN, [CONTAINMENT], (state, host) => {
            expect(offered(state, host)).toHaveLength(5);
            expect(pool(state, host, 1)).toEqual({ U: 1 });
            expect(state.players[0]!.battlefield.map((c) => c.id)).toEqual([
                "s0",
            ]);
        });
    });

    it("a basic land loses its intrinsic mana ability (CR 305.6, 613.1f)", () => {
        withHost(BASIC, [MOON_PRISON], (state, host) => {
            expect(host.subtypes).toEqual(["Forest"]);
            expect(offered(state, host)).toEqual([{ C: 1 }]);
            expect(getProducibleColors(host)).toEqual(new Set());
            expect(pool(state, host)).toEqual({ C: 1 });
        });
    });

    it("the effect that sets the land type leaves the new type's mana (CR 305.7)", () => {
        withHost(GOBLIN, [DRYAD_SONG], (state, host) => {
            expect(offered(state, host)).toEqual([{ G: 1 }]);
            expect(getProducibleColors(host)).toEqual(new Set(["G"]));
            expect(pool(state, host)).toEqual({ G: 1 });
        });
        withHost(DUAL, [BLOOD_MOON], (state, host) => {
            expect(offered(state, host)).toEqual([{ R: 1 }]);
            expect(pool(state, host)).toEqual({ R: 1 });
        });
    });

    it("a second effect takes what the land type gave", () => {
        withHost(DUAL, [BLOOD_MOON, MOON_PRISON], (state, host) => {
            expect(host.subtypes).toEqual(["Mountain"]);
            expect(offered(state, host)).toEqual([{ C: 1 }]);
        });
    });
});
