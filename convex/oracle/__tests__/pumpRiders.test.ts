// Riders and lists on a pumped creature (issue #14047):
//   "Target creature … gains trample until end of turn. It also gets +1/+0
//    until end of turn if you control a Mouse." (Might of the Meek)
//   "… If that creature is a token, it also gains deathtouch until end of
//    turn." (Hazardroot Herbalist)
//   "… gets +3/+3 and gains trample, hexproof, and indestructible until end of
//    turn." (Overprotect)
//   "…, until end of turn, target creature you control gains vigilance and gets
//    +X/+X, where X is the number of creatures you control." (Treeguard Duo)
//   "Put three +1/+1 counters on Baylen. It gains trample until end of turn."
//   "Then if creatures you control have total power 10 or greater, draw a
//    card." (Finneas, Ace Archer)
//
//  1. READING — each form, as what it lowers to.
//  2. REFUSALS — the neighbours the rules do not read.
//  3. ENGINE — the compiled text on a board.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import { getCardByName } from "../../cards/index";
import { getEffectivePT } from "../../gre/layers";
import { getPlayer, resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const sorcery = (...lines: string[]): OracleCard =>
    oracleCard({
        oracleId: "test-sorcery",
        name: "Test Sorcery",
        manaCost: "{2}{G}",
        typeLine: "Sorcery",
        oracleText: lines.join("\n"),
        power: undefined,
        toughness: undefined,
    });

const creature = (...lines: string[]): OracleCard =>
    oracleCard({
        oracleId: "test-creature",
        name: "Test Creature",
        manaCost: "{2}{G}",
        typeLine: "Creature — Rabbit",
        oracleText: lines.join("\n"),
        power: "2",
        toughness: "2",
    });

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const spellOps = (text: string) => compiled(sorcery(text)).effects;
const triggerOps = (text: string) =>
    compiled(creature(text)).triggerDescriptors?.[0]?.effects;
const abilityOps = (text: string) =>
    compiled(creature(text)).activatedAbilities?.[0]?.effects;

const EOT = { phase: "end-of-turn" } as const;
const SLOT = { target: 0 } as const;
const pump = (power: unknown, toughness: unknown, target: object = SLOT) => ({
    op: "pump",
    target,
    power,
    toughness,
    duration: EOT,
});
const grant = (ability: string, target: object = SLOT) => ({
    op: "grantAbility",
    target,
    ability,
    duration: EOT,
});
const whenIs = (filter: object, then: unknown[]) => ({
    op: "if",
    predicate: { objectMatchesFilter: SLOT, filter },
    then,
});
const YOUR_CREATURES = {
    count: {
        zone: "battlefield",
        controller: "controller",
        filter: { type: ["Creature"] },
    },
};

describe("reading — keyword lists on a pump (CR 613.1f)", () => {
    it("grants each keyword of a serial list to the pumped creature", () => {
        expect(
            spellOps(
                "Target creature you control gets +3/+3 and gains trample, hexproof, and indestructible until end of turn."
            )
        ).toEqual([
            pump(3, 3),
            grant("trample"),
            grant("hexproof"),
            grant("indestructible"),
        ]);
    });

    it("grants a pair or a list to a group", () => {
        const each = { ref: "$each" };
        const ops = (keywords: string) =>
            spellOps(
                `Creatures you control gain ${keywords} until end of turn.`
            );
        expect(ops("flying and vigilance")).toMatchObject([
            {
                op: "forEach",
                effects: [grant("flying", each), grant("vigilance", each)],
            },
        ]);
        expect(ops("flying, first strike, and lifelink")).toMatchObject([
            {
                op: "forEach",
                effects: [
                    grant("flying", each),
                    grant("first strike", each),
                    grant("lifelink", each),
                ],
            },
        ]);
    });

    it('reads the grant before the pump ("gains … and gets …")', () => {
        expect(
            spellOps(
                "Target creature gains vigilance and gets +2/+1 until end of turn."
            )
        ).toEqual([pump(2, 1), grant("vigilance")]);
        expect(
            spellOps(
                "Creatures you control gain trample and get +1/+1 until end of turn."
            )
        ).toMatchObject([
            {
                op: "forEach",
                effects: [
                    pump(1, 1, { ref: "$each" }),
                    grant("trample", { ref: "$each" }),
                ],
            },
        ]);
    });
});

describe("reading — X on both stats and the duration printed first (CR 107.3, CR 611.2a)", () => {
    it("scales both stats by the amount the tail defines", () => {
        const text = (stats: string) =>
            `When this creature enters, target creature you control gets ${stats} until end of turn, where X is the number of creatures you control.`;
        expect(triggerOps(text("+X/+X"))).toEqual([
            pump(YOUR_CREATURES, YOUR_CREATURES),
        ]);
        expect(triggerOps(text("-X/-X"))).toEqual([
            pump({ negate: YOUR_CREATURES }, { negate: YOUR_CREATURES }),
        ]);
    });

    it("reads the duration at the head of the instruction", () => {
        expect(
            triggerOps(
                "When this creature enters, until end of turn, target creature you control gains vigilance and gets +X/+X, where X is the number of creatures you control."
            )
        ).toEqual([pump(YOUR_CREATURES, YOUR_CREATURES), grant("vigilance")]);
        expect(
            spellOps("Until end of turn, target creature gets +2/+0.")
        ).toEqual([pump(2, 0)]);
    });

    it("scales a group's pump, one amount for every member (CR 608.2h)", () => {
        expect(
            triggerOps(
                "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control."
            )
        ).toMatchObject([
            {
                op: "forEach",
                effects: [
                    pump(YOUR_CREATURES, YOUR_CREATURES, { ref: "$each" }),
                    grant("trample", { ref: "$each" }),
                ],
            },
        ]);
    });
});

describe('reading — "it also …" on the announced creature (CR 608.2c)', () => {
    const MOUSE = {
        left: {
            count: {
                zone: "battlefield",
                controller: "controller",
                filter: { subtype: "Mouse" },
            },
        },
        op: "ge",
        right: 1,
    };

    it("reads the rider with its own trailing condition", () => {
        expect(
            spellOps(
                "Target creature gains trample until end of turn. It also gets +1/+0 until end of turn if you control a Mouse."
            )
        ).toEqual([
            grant("trample"),
            { op: "if", predicate: MOUSE, then: [pump(1, 0)] },
        ]);
    });

    it.each([
        ["If that creature is a token, it also", { isToken: true }],
        ["If it's legendary, it also", { supertype: "Legendary" }],
        ["If that creature is an Ally, it", { subtype: "Ally" }],
        ["If it's a Goblin or Orc, it also", { subtype: ["Goblin", "Orc"] }],
        [
            "If it's an artifact creature, it",
            { type: "Artifact", any: [{ type: "Creature" }] },
        ],
    ])("gates the rider on what the creature is: %s", (head, filter) => {
        const rider = `${head} gains haste until end of turn.`;
        const expected = [pump(1, 0), whenIs(filter, [grant("haste")])];
        expect(
            spellOps(`Target creature gets +1/+0 until end of turn. ${rider}`)
        ).toEqual(expected);
        expect(
            triggerOps(
                `Whenever you attack, target creature gets +1/+0 until end of turn. ${rider}`
            )
        ).toEqual(expected);
        expect(
            abilityOps(
                `{T}: Target creature gets +1/+0 until end of turn. ${rider}`
            )
        ).toEqual(expected);
    });

    it("asks the same of a target announced as any permanent (Blacksmith's Skill)", () => {
        expect(
            spellOps(
                "Target permanent gains hexproof until end of turn. If it's an artifact creature, it gets +2/+2 until end of turn."
            )
        ).toEqual([
            grant("hexproof"),
            whenIs({ type: "Artifact", any: [{ type: "Creature" }] }, [
                pump(2, 2),
            ]),
        ]);
    });

    it('binds a following "It" to the target in an ability too', () => {
        const text =
            "arget creature you control gets +1/+0 until end of turn. It gains deathtouch until end of turn.";
        const expected = [pump(1, 0), grant("deathtouch")];
        expect(triggerOps(`Whenever you attack, t${text}`)).toEqual(expected);
        expect(abilityOps(`{T}: T${text}`)).toEqual(expected);
    });

    it('binds a following "It" to the source the sentence before acted on', () => {
        const source = { ref: "$source" };
        const counters = {
            op: "counters",
            action: "add",
            counter: "+1/+1",
            target: source,
            count: 1,
        };
        expect(
            abilityOps(
                "{T}: Put a +1/+1 counter on this creature. It gains trample until end of turn."
            )
        ).toEqual([counters, grant("trample", source)]);
        expect(
            triggerOps(
                "Whenever you attack, put a +1/+1 counter on this creature. It gains trample until end of turn."
            )
        ).toEqual([counters, grant("trample", source)]);
        expect(
            triggerOps(
                "Whenever this creature attacks, it gets +1/+0 until end of turn. It also gains trample until end of turn."
            )
        ).toEqual([pump(1, 0, source), grant("trample", source)]);
    });
});

describe("reading — the total power of your creatures (CR 208.1)", () => {
    it("gates the sentence behind it", () => {
        expect(
            triggerOps(
                "Whenever this creature attacks, put a +1/+1 counter on it. Then if creatures you control have total power 10 or greater, draw a card."
            )
        ).toMatchObject([
            { op: "counters" },
            {
                op: "if",
                predicate: {
                    left: { totalPower: { of: "controller" } },
                    op: "ge",
                    right: 10,
                },
                then: [{ op: "draw" }],
            },
        ]);
    });
});

describe("refusals", () => {
    it.each([
        // Not a keyword, or one named twice.
        "Target creature gets +1/+1 and gains flying, haste, and nonsense until end of turn.",
        "Target creature gets +1/+1 and gains flying, haste, and flying until end of turn.",
        // The verbs' numbers disagree.
        "Target creature gains flying and get +1/+1 until end of turn.",
        // No duration.
        "Target creature gains flying and gets +1/+1.",
        "Until end of turn, target creature gets +1/+1 until end of turn.",
        // An amount no tail defines, and a tail that defines none.
        "Until end of turn, target creature gets +1/+1, where X is the number of creatures you control.",
        // No single creature the condition or the pronoun can mean.
        "Draw a card. If that creature is a token, it also gains haste until end of turn.",
        "Two target creatures each get +1/+1 until end of turn. If that creature is a token, it also gains haste until end of turn.",
        "Destroy target creature. If that creature is a token, it also gains haste until end of turn.",
        // A nearer creature or card the pronoun may mean (CR 608.2h).
        "Target creature gets +1/+0 until end of turn. Sacrifice a creature. If it's a Goblin, draw a card.",
        "Target creature gets +1/+0 until end of turn. Discard a card. If it's a Goblin, draw a card.",
        "Target creature gets +1/+0 until end of turn. Mill a card. If it's a Goblin, draw a card.",
        // The article, the type, the noun.
        "Target creature gets +1/+0 until end of turn. If it's an Goblin, it gains haste until end of turn.",
        "Target creature gets +1/+0 until end of turn. If it's a Nonsense, it gains haste until end of turn.",
        // "that creature" is no name for a target announced as a permanent.
        "Target permanent gains hexproof until end of turn. If that creature is a token, it gets +2/+2 until end of turn.",
    ])("refuses a spell reading %s", (text) => {
        expect(compileCard(sorcery(text)).state).toBe("unparsed");
    });

    it.each([
        // Two candidates: the target, and the source acted on after it.
        "{T}: Target creature gets +1/+0 until end of turn. Put a +1/+1 counter on this creature. It gains trample until end of turn.",
        // The sentence before names no object at all.
        "{T}: Draw a card. It gains trample until end of turn.",
        "Whenever another creature you control attacks, target creature gets +1/+0 until end of turn. If that creature is a token, it gains haste until end of turn.",
        // CR 603.4 — an intervening "if" is checked as the ability would trigger.
        "Whenever this creature attacks, if creatures you control have total power 8 or greater, draw a card.",
        // The source's power, after a sentence that changed it.
        "{T}: Put a +1/+1 counter on this creature. Target creature gets +X/+X until end of turn, where X is this creature's power.",
        "Whenever this creature attacks, creatures you control get +1/+1 until end of turn. Target creature gets +X/+X until end of turn, where X is this creature's power.",
        // A power the pump changes as the sweep goes is no single amount.
        "{T}: Creatures you control get +X/+X until end of turn, where X is the number of creatures you control with power 4 or greater.",
    ])("refuses an ability reading %s", (text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

// ── ENGINE ──────────────────────────────────────────────────────────────────

interface Permanent {
    name?: string;
    isToken?: boolean;
}

/** Resolve `text` as a sorcery of p1 aimed at the first of p1's permanents
 *  (Grizzly Bears unless named). */
function cast(text: string, permanents: Permanent[]): GameState {
    const definition = expandDefinition({
        ...compiled(sorcery(text)),
        id: "test-sorcery",
        rarity: "common",
    });
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: permanents.map(
                        ({ name = "Grizzly Bears", ...rest }, i) =>
                            makeInstance(getCardByName(name).id, {
                                ...rest,
                                id: `c${i}`,
                            })
                    ),
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, "test-sorcery", "p1", [
            { type: "permanent", id: "c0" },
        ]);
        resolveTopOfStack(state);
        return state;
    });
}

/** Power / toughness and keywords of p1's creature `id`. */
function read(state: GameState, id: string) {
    const c = getPlayer(state, "p1").battlefield.find((x) => x.id === id)!;
    const { power, toughness } = getEffectivePT(state, c);
    return { stats: `${power}/${toughness}`, keywords: c.staticAbilities };
}

describe("engine — the compiled text on a board", () => {
    it.each([true, false])(
        "gives the rider to a token only (CR 111.1): token = %s",
        (isToken) => {
            const state = cast(
                "Target creature gets +1/+0 until end of turn. If that creature is a token, it also gains deathtouch until end of turn.",
                [{ isToken }]
            );
            expect(read(state, "c0")).toEqual({
                stats: "3/2",
                keywords: isToken ? ["deathtouch"] : [],
            });
        }
    );

    it.each([
        ["Ornithopter", "2/4"],
        ["Mox Emerald", "0/0"],
        ["Grizzly Bears", "2/2"],
    ])(
        "wants both types of an artifact creature (CR 205.2): %s",
        (name, stats) => {
            const state = cast(
                "Target permanent gains hexproof until end of turn. If it's an artifact creature, it gets +2/+2 until end of turn.",
                [{ name }]
            );
            expect(read(state, "c0").stats).toBe(stats);
        }
    );

    it("grants every keyword of the list beside the pump (CR 613.1f)", () => {
        const state = cast(
            "Target creature you control gets +3/+3 and gains trample, hexproof, and indestructible until end of turn.",
            [{}]
        );
        expect(read(state, "c0")).toEqual({
            stats: "5/5",
            keywords: ["trample", "hexproof", "indestructible"],
        });
    });

    it("pumps the whole group by one amount (CR 608.2h)", () => {
        const state = cast(
            "Until end of turn, creatures you control gain trample and get +X/+X, where X is the number of creatures you control.",
            [{}, {}, {}]
        );
        for (const id of ["c0", "c1", "c2"])
            expect(read(state, id)).toEqual({
                stats: "5/5",
                keywords: ["trample"],
            });
    });

    // CR 107.1b — "It remains a -2/4 creature. It doesn't become -4/2."
    it.each([
        ["+X/+X", 0, "4/4"],
        ["+X/+X", 3, "2/2"],
        ["-X/-X", 1, "1/1"],
        ["-X/-X", 3, "2/2"],
    ])(
        "%s by the power of a 2/2 source under %i -1/-0 counters leaves %s",
        (step, counters, stats) => {
            const definition = expandDefinition({
                ...compiled(
                    creature(
                        `{T}: Target creature gets ${step} until end of turn, where X is this creature's power.`
                    )
                ),
                id: "test-creature",
                rarity: "common",
            });
            withTemporaryDefinition(definition, () => {
                const source = makeInstance("test-creature", {
                    id: "source",
                    counters: { "-1/-0": counters },
                });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(
                                    getCardByName("Grizzly Bears").id,
                                    { id: "c0" }
                                ),
                                source,
                            ],
                        }),
                        makePlayer("p2"),
                    ],
                });
                state.stack.push({
                    ...source,
                    zone: "stack",
                    castById: "p1",
                    abilityId: definition.activatedAbilities![0]!.id,
                    targets: [{ type: "permanent", id: "c0" }],
                });
                resolveTopOfStack(state);
                expect(read(state, "c0").stats).toBe(stats);
            });
        }
    );
});
