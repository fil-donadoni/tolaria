// "<permanents> you control enter with an additional <kind> counter on them"
// (CR 614.1c, CR 614.12, CR 122.6) — a replacement effect of ANOTHER permanent
// on the entry, read at every entry site by `applyEntersWithCounters`.
// Issue #14041.

import { describe, expect, it } from "vitest";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import { titaniasSong } from "../../cards/sets/atq/green.cards";
import { loadingZone } from "../../cards/sets/eoe/green.cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { applyPlayLand } from "../playLand";
import {
    createTokenPermanents,
    getPlayer,
    putReanimatedSetOnBattlefield,
    resolveTopOfStack,
    type GameState,
} from "../state";

const BEAR = getCardByName("Grizzly Bears")!.id;

type Entry = Extract<
    NonNullable<CardDefinition["compiledStaticEffects"]>[number],
    { kind: "additional-entry-counters" }
>;

function lord(id: string, over: Partial<Entry> = {}): CardDefinition {
    return expandCompiledStatics({
        id,
        name: id,
        types: ["Creature"],
        subtypes: ["Lizard"],
        power: 3,
        toughness: 2,
        manaCost: { R: 1 },
        compiledStaticEffects: [
            {
                kind: "additional-entry-counters",
                id: `${id}-entry`,
                oracleText: "probe",
                filter: { types: ["Creature"], controllerRelation: "you" },
                counterType: "+1/+1",
                count: 1,
                ...over,
            },
        ],
    } as unknown as CardDefinition);
}

const LORD = "test-entry-lord";
const lordPermanent = (id = "lord", controllerId = "p1", cardId = LORD) =>
    makeInstance(cardId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        types: ["Creature"],
        subtypes: ["Lizard"],
        power: 3,
        toughness: 2,
    });

function board(
    mine: ReturnType<typeof makeInstance>[],
    over: Partial<GameState> = {},
    theirs: ReturnType<typeof makeInstance>[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: mine }),
            makePlayer("p2", { battlefield: theirs }),
        ],
        ...over,
    });
}

const countersOf = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)
        ?.counters;

/** A bear cast by `playerId`, resolved. */
function castBear(state: GameState, playerId = "p1"): string {
    const { id } = pushSpell(state, BEAR, playerId);
    resolveTopOfStack(state);
    return id;
}

const bearCard = (id: string) =>
    makeInstance(BEAR, { id, ownerId: "p1", zone: "graveyard" });

const TOKEN = {
    name: "Bat",
    types: ["Creature" as const],
    subtypes: ["Bat"],
    power: 1,
    toughness: 1,
};

describe("additional entry counters from another permanent (CR 614.1c)", () => {
    it("a resolving creature spell enters with the counter", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([lordPermanent()]);
            expect(countersOf(state, castBear(state))).toEqual({ "+1/+1": 1 });
            // CR 122.6 — announced like any counter put on as it enters.
            expect(countersOf(state, "lord")).toBeUndefined();
        });
    });

    it("two sources each add theirs", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([lordPermanent(), lordPermanent("lord-2")]);
            expect(countersOf(state, castBear(state))).toEqual({ "+1/+1": 2 });
        });
    });

    it("a token, a returned card and a played land come through the same door, once each", () => {
        withTemporaryDefinition(
            lord(LORD, { filter: { controllerRelation: "you" } }),
            () => {
                const state = board([lordPermanent()]);
                const [token] = createTokenPermanents(state, TOKEN, "p1", 1);
                expect(countersOf(state, token)).toEqual({ "+1/+1": 1 });

                putReanimatedSetOnBattlefield(state, [
                    { card: bearCard("back"), controllerId: "p1" },
                ]);
                expect(countersOf(state, "back")).toEqual({ "+1/+1": 1 });

                const me = getPlayer(state, "p1");
                me.hand = [
                    makeInstance(getCardByName("Forest")!.id, {
                        id: "land",
                        ownerId: "p1",
                        controllerId: "p1",
                        zone: "hand",
                    }),
                ];
                applyPlayLand(state, me, "land");
                expect(countersOf(state, "land")).toEqual({ "+1/+1": 1 });
            }
        );
    });

    it("only what the filter names: an opponent's creature gets none", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([lordPermanent()]);
            expect(countersOf(state, castBear(state, "p2"))).toBeUndefined();
        });
    });

    it("CR 614.12 — the source does not affect its own entry", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([]);
            const { id } = pushSpell(state, LORD, "p1");
            resolveTopOfStack(state);
            const entered = getPlayer(state, "p1").battlefield;
            expect(entered.map((c) => c.id)).toEqual([id]);
            expect(countersOf(state, id)).toBeUndefined();
        });
    });

    it("CR 614.12 — nor when it is already on the battlefield as its counters are placed", () => {
        const land = {
            ...lord(LORD, { filter: { controllerRelation: "you" } }),
            types: ["Land"],
        } as CardDefinition;
        withTemporaryDefinition(land, () => {
            const state = board([]);
            const me = getPlayer(state, "p1");
            me.hand = [
                makeInstance(LORD, {
                    id: "land",
                    ownerId: "p1",
                    controllerId: "p1",
                    zone: "hand",
                    types: ["Land"],
                }),
            ];
            applyPlayLand(state, me, "land");
            expect(me.battlefield.map((c) => c.id)).toEqual(["land"]);
            expect(countersOf(state, "land")).toBeUndefined();
        });
    });

    it("CR 614.12 — nor does it reach what enters at the same time", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([]);
            const source = { ...lordPermanent(), zone: "graveyard" as const };
            putReanimatedSetOnBattlefield(state, [
                { card: source, controllerId: "p1" },
                { card: bearCard("sibling"), controllerId: "p1" },
            ]);
            expect(countersOf(state, "sibling")).toBeUndefined();
            expect(countersOf(state, castBear(state))).toEqual({ "+1/+1": 1 });
        });
    });

    it("a source whose abilities are gone adds nothing", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const state = board([
                {
                    ...lordPermanent(),
                    abilitiesSuppressedBy: [{ sourceId: "humility", seq: 1 }],
                },
            ]);
            expect(countersOf(state, castBear(state))).toBeUndefined();
        });
    });

    it("one counter per opponent who lost life this turn (CR 119.3), read as it enters", () => {
        withTemporaryDefinition(
            lord(LORD, { count: { perOpponentWhoLostLifeThisTurn: 1 } }),
            () => {
                const entered = (lost: Record<string, number>) => {
                    const state = board([lordPermanent()], {
                        lifeLostThisTurn: lost,
                    });
                    return countersOf(state, castBear(state));
                };
                expect(entered({})).toBeUndefined();
                expect(entered({ p1: 4 })).toBeUndefined();
                // Per opponent, not per point of life.
                expect(entered({ p2: 4 })).toEqual({ "+1/+1": 1 });
            }
        );
    });

    it("a condition gates the whole effect (CR 611.3a)", () => {
        withTemporaryDefinition(
            lord(LORD, {
                condition: {
                    kind: "life-changed-this-turn",
                    player: "opponent",
                    directions: ["lost"],
                    combine: "any",
                },
            }),
            () => {
                const off = board([lordPermanent()]);
                expect(countersOf(off, castBear(off))).toBeUndefined();
                const on = board([lordPermanent()], {
                    lifeLostThisTurn: { p2: 1 },
                });
                expect(countersOf(on, castBear(on))).toEqual({ "+1/+1": 1 });
            }
        );
    });

    it("CR 613.1f — a permanent entering without its own abilities still gets another's counter", () => {
        const rock = {
            id: "test-entry-rock",
            name: "test-entry-rock",
            types: ["Artifact"],
            manaCost: { generic: 1 },
            entersWith: { counters: [{ type: "charge", count: 2 }] },
        } as unknown as CardDefinition;
        withTemporaryDefinition(rock, () =>
            withTemporaryDefinition(
                lord(LORD, { filter: { controllerRelation: "you" } }),
                () => {
                    const entered = (
                        more: ReturnType<typeof makeInstance>[]
                    ) => {
                        const state = board([lordPermanent()], {}, more);
                        const { id } = pushSpell(state, rock.id, "p1");
                        resolveTopOfStack(state);
                        return countersOf(state, id);
                    };
                    expect(entered([])).toEqual({ charge: 2, "+1/+1": 1 });
                    // "Each noncreature artifact loses all abilities".
                    const song = makeInstance(titaniasSong().id, {
                        id: "song",
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "battlefield",
                        types: ["Enchantment"],
                    });
                    expect(entered([song])).toEqual({ "+1/+1": 1 });
                }
            )
        );
    });

    it("CR 616.1 — a counter-doubling replacement sees one event with every source's counters", () => {
        withTemporaryDefinition(lord(LORD), () => {
            const doubler = makeInstance(loadingZone().id, {
                id: "doubler",
                controllerId: "p1",
                ownerId: "p1",
                zone: "battlefield",
                types: ["Enchantment"],
            });
            const state = board([
                lordPermanent(),
                lordPermanent("lord-2"),
                doubler,
            ]);
            expect(countersOf(state, castBear(state))).toEqual({ "+1/+1": 4 });
        });
    });

    describe("CR 614.12 — cards one instruction puts onto the battlefield enter at once", () => {
        /** `lord` first in every zone, so a one-by-one entry would hand the
         *  bear its counter. */
        const both = (zone: "library" | "graveyard" | "hand") => [
            { ...lordPermanent(), zone },
            { ...bearCard("sibling"), zone },
        ];
        const move = (from: "library" | "graveyard" | "hand") => [
            {
                op: "choice",
                kind: {
                    library: "search-library",
                    graveyard: "choose-graveyard-card",
                    hand: "choose-hand-card",
                }[from],
                player: "controller",
                zone: from,
                filter: { type: "Creature" },
                count: { min: 0, max: 2 },
                prompt: "probe",
                bind: "$cards",
            },
            {
                op: "moveZone",
                cards: { ref: "$cards" },
                player: "controller",
                from,
                to: "battlefield",
            },
        ];
        it.each([
            ["library", move("library")],
            ["graveyard", move("graveyard")],
            ["hand", move("hand")],
            [
                "library",
                [
                    {
                        op: "revealTopAndRoute",
                        player: "controller",
                        count: 2,
                        routes: [
                            { filter: { type: "Creature" }, to: "battlefield" },
                        ],
                        fallback: "hand",
                    },
                ],
            ],
            [
                "library",
                [
                    {
                        op: "revealUntilMatch",
                        player: "controller",
                        filter: { type: "Creature" },
                        matchCount: 2,
                        match: "battlefield",
                        rest: "libraryBottomRandom",
                    },
                ],
            ],
            [
                "library",
                [
                    {
                        op: "lookDistribute",
                        player: "controller",
                        look: 2,
                        take: 2,
                        keepTo: "battlefield",
                        randomBottom: true,
                    },
                ],
            ],
        ] as const)("from the %s, by %j", (zone, effects) => {
            const spell = {
                id: "test-put-both",
                name: "test-put-both",
                types: ["Sorcery"],
                manaCost: { G: 1 },
                effects,
            } as unknown as CardDefinition;
            withTemporaryDefinition(spell, () =>
                withTemporaryDefinition(lord(LORD), () => {
                    const state = board([]);
                    getPlayer(state, "p1")[zone] = both(zone);
                    pushSpell(state, spell.id, "p1");
                    resolveTopOfStack(state);
                    if (state.pendingChoices?.length)
                        submitChoice(state, ["lord", "sibling"]);
                    const entered = getPlayer(state, "p1").battlefield;
                    expect(entered.map((c) => c.id)).toEqual([
                        "lord",
                        "sibling",
                    ]);
                    expect(countersOf(state, "sibling")).toBeUndefined();
                })
            );
        });
    });
});
