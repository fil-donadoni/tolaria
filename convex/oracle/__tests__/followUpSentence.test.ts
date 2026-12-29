// "If <condition>, <instruction> [instead]" behind an earlier sentence
// (CR 608.2c, issue #14406). One rule (`followUpSentenceRule`) reads it at
// every site; the condition is the shared `resolutionConditionRule`'s.
//
//  1. GOLDENS — real corpus cards compiled whole, one per accepted form.
//  2. POSITIONS — the same words behind a look, a draw, a sacrifice, a tap.
//  3. REFUSALS — the neighbours the rule does not read.
//  4. BEHAVIOUR — the compiled scripts through the real interpreter.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { tryAutoCommitPendingCast } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { additionalCostHandLeg } from "../../gre/additionalCost";
import { getPlayer, resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function spell(
    name: string,
    manaCost: string,
    oracleText: string,
    typeLine = "Sorcery"
): OracleCard {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const creature = (oracleText: string): OracleCard =>
    oracleCard({ name: "Test Creature", oracleText });

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.oracleText}: ${JSON.stringify(outcome.gaps)}`);
    expect(
        outcome.state === "quarantine"
            ? outcome.reasons.filter((r) => r.kind === "validate-effect-script")
            : []
    ).toEqual([]);
    return outcome.definition;
}

const spellOps = (text: string) =>
    compiled(spell("Test Sorcery", "{2}{G}", text)).effects;

// ── The cards of the issue ─────────────────────────────────────────────────

const FLOW_STATE = spell(
    "Flow State",
    "{1}{U}",
    "Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order. If there is an instant card and a sorcery card in your graveyard, instead put two of them into your hand and the rest on the bottom of your library in any order."
);
const EXTRACT_A_CONFESSION = spell(
    "Extract a Confession",
    "{1}{B}",
    "As an additional cost to cast this spell, you may collect evidence 6. (Exile cards with total mana value 6 or greater from your graveyard.)\nEach opponent sacrifices a creature of their choice. If evidence was collected, instead each opponent sacrifices a creature with the greatest power among creatures they control."
);
const PLUNDER_THE_TROLLSHAWS = spell(
    "Plunder the Trollshaws",
    "{1}{U}",
    "Draw a card. If this spell was cast from a graveyard, draw two cards instead.\nFlashback {3}{U} (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
    "Instant"
);
const GRAB_THE_PRIZE = spell(
    "Grab the Prize",
    "{1}{R}",
    "As an additional cost to cast this spell, discard a card.\nDraw two cards. If the discarded card wasn't a land card, Grab the Prize deals 2 damage to each opponent."
);
const DISPATCH = spell(
    "Dispatch",
    "{W}",
    "Tap target creature.\nMetalcraft — If you control three or more artifacts, exile that creature.",
    "Instant"
);

const last = <T>(items: readonly T[]): T => items[items.length - 1]!;

const draw = (count: number) => ({ op: "draw", player: "controller", count });
const inGraveyard = (type: string) => ({
    left: {
        count: {
            zone: "graveyard",
            controller: "controller",
            filter: { type: [type] },
        },
    },
    op: "ge",
    right: 1,
});
const lookThree = (take: number) => ({
    op: "lookDistribute",
    player: "controller",
    look: 3,
    take,
    destination: "hand",
});

describe("the cards of the issue (CR 608.2c)", () => {
    it("Flow State — an instead behind a look, on two graveyard counts", () => {
        const base = spellOps(
            "Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order."
        );
        const upgraded = spellOps(
            "Look at the top three cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order."
        );
        expect(base).toMatchObject([{ op: lookThree(1).op, look: 3, take: 1 }]);
        expect(upgraded).toMatchObject([{ look: 3, take: 2 }]);
        expect(sortKeys(compiled(FLOW_STATE).effects)).toEqual(
            sortKeys([
                {
                    op: "if",
                    predicate: inGraveyard("Instant"),
                    then: [
                        {
                            op: "if",
                            predicate: inGraveyard("Sorcery"),
                            then: upgraded,
                            else: base,
                        },
                    ],
                    else: base,
                },
            ])
        );
    });

    it("Extract a Confession — an instead behind a sacrifice, on a paid cost", () => {
        const effects = compiled(EXTRACT_A_CONFESSION).effects!;
        expect(effects).toHaveLength(1);
        expect(effects[0]).toMatchObject({
            op: "if",
            predicate: {
                left: { additionalCostPaid: "collect-evidence" },
                op: "ge",
                right: 1,
            },
        });
        const { then, else: otherwise } = effects[0] as unknown as {
            then: unknown;
            else: unknown;
        };
        // Binding names are script-wide unique, so only their numbers differ.
        const unnumbered = (script: unknown) =>
            JSON.parse(
                JSON.stringify(sortKeys(script)).replace(/(\$[a-z]+)\d+/g, "$1")
            );
        expect(unnumbered(then)).toEqual(
            unnumbered(
                spellOps(
                    "Each opponent sacrifices a creature with the greatest power among creatures they control."
                )
            )
        );
        expect(unnumbered(otherwise)).toEqual(
            unnumbered(
                spellOps("Each opponent sacrifices a creature of their choice.")
            )
        );
    });

    it("Plunder the Trollshaws — an instead behind a draw, on the zone it was cast from", () => {
        expect(compiled(PLUNDER_THE_TROLLSHAWS).effects).toEqual([
            {
                op: "if",
                predicate: { castFromZone: "graveyard" },
                then: [draw(2)],
                else: [draw(1)],
            },
        ]);
    });

    it("Grab the Prize — a gate on the card the cost discarded", () => {
        expect(compiled(GRAB_THE_PRIZE).effects).toEqual([
            draw(2),
            {
                op: "if",
                predicate: { costVictimMatchesFilter: { excludeType: "Land" } },
                then: [
                    { op: "dealDamage", to: { player: "opponent" }, amount: 2 },
                ],
            },
        ]);
    });

    it("Dispatch — a gate behind a tap, on the object of the sentence before", () => {
        expect(compiled(DISPATCH).effects).toEqual([
            { op: "tapUntap", action: "tap", target: { target: 0 } },
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Artifact"] },
                        },
                    },
                    op: "ge",
                    right: 3,
                },
                then: [{ op: "exile", target: { target: 0 } }],
            },
        ]);
    });

    it.each([
        FLOW_STATE,
        EXTRACT_A_CONFESSION,
        PLUNDER_THE_TROLLSHAWS,
        GRAB_THE_PRIZE,
        DISPATCH,
    ])("$name is ready", (card) => {
        expect(compileCard(card)).toMatchObject({ state: "ready" });
    });
});

// ── Every condition, every position ────────────────────────────────────────

const mine = (filter: object, atLeast = 1) => ({
    left: {
        count: { zone: "battlefield", controller: "controller", filter },
    },
    op: "ge",
    right: atLeast,
});

describe("the condition is the shared reader's (CR 608.2c)", () => {
    it.each<[string, unknown]>([
        ["you control an artifact", mine({ type: ["Artifact"] })],
        [
            "there are seven or more cards in your graveyard",
            {
                left: {
                    count: { zone: "graveyard", controller: "controller" },
                },
                op: "ge",
                right: 7,
            },
        ],
        [
            "you have 5 or less life",
            {
                left: { lifeTotal: { of: "controller" } },
                op: "le",
                right: 5,
            },
        ],
        ["this spell was cast from your hand", { castFromZone: "hand" }],
        [
            "this spell was cast from anywhere other than your hand",
            { castNotFromZone: "hand" },
        ],
        ["you have the city's blessing", { hasCityBlessing: "controller" }],
        ["it's your turn", { isActivePlayer: "controller" }],
        ["it's not your turn", { isActivePlayer: "opponent" }],
        [
            "you had a land enter the battlefield under your control this turn",
            { landEnteredThisTurn: "controller" },
        ],
    ])("If %s", (condition, predicate) => {
        expect(
            spellOps(`You gain 1 life. If ${condition}, draw a card.`)
        ).toEqual([
            { op: "gainLife", player: "controller", amount: 1 },
            { op: "if", predicate, then: [draw(1)] },
        ]);
        expect(
            spellOps(`Draw a card. If ${condition}, draw two cards instead.`)
        ).toEqual([{ op: "if", predicate, then: [draw(2)], else: [draw(1)] }]);
        expect(
            spellOps(`Draw a card. If ${condition}, instead draw two cards.`)
        ).toEqual([{ op: "if", predicate, then: [draw(2)], else: [draw(1)] }]);
    });

    it("a sacrificed creature is asked about as it was paid (CR 608.2h)", () => {
        expect(
            spellOps(
                "As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards. If the sacrificed creature was legendary, draw three cards instead."
            )
        ).toEqual([
            {
                op: "if",
                predicate: {
                    costVictimMatchesFilter: { supertype: "Legendary" },
                },
                then: [draw(3)],
                else: [draw(2)],
            },
        ]);
    });

    it("two joined conditions nest, the base standing for either failure", () => {
        expect(
            spellOps(
                "Draw a card. If you control a Plains and an Island, draw two cards instead."
            )
        ).toEqual([
            {
                op: "if",
                predicate: mine({ subtype: "Plains" }),
                then: [
                    {
                        op: "if",
                        predicate: mine({ subtype: "Island" }),
                        then: [draw(2)],
                        else: [draw(1)],
                    },
                ],
                else: [draw(1)],
            },
        ]);
    });
});

describe("one sentence behind every instruction and every slot", () => {
    const gated = {
        op: "if",
        predicate: mine({ type: ["Artifact"] }),
        then: [draw(1)],
    };
    it.each([
        [
            "a look",
            "Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.",
        ],
        ["a draw", "Draw two cards."],
        ["a sacrifice", "Each opponent sacrifices a creature of their choice."],
        ["a tap", "Tap target creature."],
        ["a destroy", "Destroy target creature."],
    ])("behind %s", (_what, first) => {
        const ops = spellOps(
            `${first} If you control an artifact, draw a card.`
        )!;
        expect(last(ops)).toEqual(gated);
        expect(ops.slice(0, -1)).toEqual(spellOps(first));
    });

    it("in a trigger, an activated ability and a chapter", () => {
        const text =
            "You gain 1 life. If you control an artifact, draw a card.";
        const trigger = compiled(
            creature(`When this creature enters, ${uncapitalised(text)}`)
        );
        expect(last(trigger.triggerDescriptors![0]!.effects!)).toEqual(gated);
        const activated = compiled(creature(`{T}: ${text}`));
        expect(last(activated.activatedAbilities![0]!.effects!)).toEqual(gated);
        const saga = compiled(
            spell(
                "Test Saga",
                "{1}{W}",
                `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after I.)\nI — ${text}`,
                "Enchantment — Saga"
            )
        );
        expect(JSON.stringify(sortKeys(saga))).toContain(
            JSON.stringify(sortKeys(gated))
        );
    });

    it("on a line of its own, behind an ability word (CR 207.2c)", () => {
        expect(
            spellOps(
                "Draw a card.\nThreshold — If there are seven or more cards in your graveyard, draw two cards instead."
            )
        ).toEqual(
            spellOps(
                "Draw a card. If there are seven or more cards in your graveyard, draw two cards instead."
            )
        );
    });

    it("replaces the instruction it repeats, not the one before", () => {
        const ops = spellOps(
            "Untap target creature. It gets +2/+2 until end of turn. If you control an artifact, that creature gets +4/+4 until end of turn instead."
        )!;
        expect(ops).toHaveLength(2);
        expect(ops[0]).toMatchObject({ op: "tapUntap", action: "untap" });
        expect(ops[1]).toMatchObject({
            op: "if",
            then: [{ op: "pump", power: 4 }],
            else: [{ op: "pump", power: 2 }],
        });
    });
});

function uncapitalised(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1);
}

// ── Refusals ───────────────────────────────────────────────────────────────

describe("refused neighbours (fail-closed)", () => {
    it.each([
        [
            "an instead that fits two instructions, neither of its verb",
            "Draw a card. You gain 2 life. If you control an artifact, draw two cards instead.",
        ],
        [
            "an instead for part of one sentence",
            "Draw two cards and you lose 2 life. If you control an artifact, draw three cards instead.",
        ],
        [
            "an instead for one half of an 'A and B' sentence",
            "{self} deals 2 damage to target creature and you gain 2 life. If it's your turn, you gain 4 life instead.",
        ],
        [
            "an instead for the loss behind a draw and a loss",
            "You draw two cards and you lose 2 life. If it's your turn, you lose 4 life instead.",
        ],
        [
            "an instead behind a conditional effect",
            "Draw a card. If you control an artifact, you gain 2 life. If you control an Island, you gain 4 life instead.",
        ],
        [
            "an instead with nothing in front of it",
            "If you control an artifact, draw two cards instead.",
        ],
        [
            "a replacement that announces a target of its own (CR 601.2c)",
            "Draw a card. If you control an artifact, destroy target creature instead.",
        ],
        [
            "a replacement that announces a second target",
            "Test Sorcery deals 2 damage to any target. If you control an artifact, it deals 4 damage to any target instead.",
        ],
        [
            "a condition no shared reader knows",
            "Draw a card. If you're the monarch, draw two cards instead.",
        ],
        [
            "a designation as the spell was cast, not as it resolves",
            "Draw a card. If you controlled an artifact as you cast this spell, draw a card.",
        ],
        [
            "a discarded card no cost names",
            "Draw two cards. If the discarded card wasn't a land card, draw a card.",
        ],
        [
            "a discarded card out of two",
            "As an additional cost to cast this spell, discard two cards.\nDraw two cards. If the discarded card wasn't a land card, draw a card.",
        ],
        [
            "a discarded card beside an optional cost's own victim",
            "Kicker—Sacrifice a creature.\nAs an additional cost to cast this spell, discard a card.\nDraw two cards. If the discarded card wasn't a land card, draw a card.",
        ],
        [
            "a sacrificed creature the cost may not be",
            "As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards. If the sacrificed creature was a Giant, draw a card.",
        ],
        [
            "three conditions under one verb",
            "Draw a card. If you control a Plains and an Island and a Swamp, draw two cards instead.",
        ],
    ])("%s", (_what, text) => {
        expect(compileCard(spell("Test Sorcery", "{2}{G}", text)).state).toBe(
            "unparsed"
        );
    });

    it("an intervening if stays the trigger's own (CR 603.4)", () => {
        const { triggerDescriptors } = compiled(
            creature(
                "When this creature enters, if you control an artifact, draw a card."
            )
        );
        expect(triggerDescriptors![0]).toHaveProperty("condition");
        expect(triggerDescriptors![0]!.effects).toEqual([draw(1)]);
    });

    it("an ability has no zone it was cast from (CR 601.2a)", () => {
        expect(
            compileCard(
                creature(
                    "When this creature enters, draw a card. If this spell was cast from a graveyard, draw two cards instead."
                )
            ).state
        ).toBe("unparsed");
    });

    it("a permanent's line that says instead is no follow-up of the line above", () => {
        expect(
            compileCard(
                creature(
                    "{T}: Draw a card.\nIf you control an artifact, draw two cards instead."
                )
            ).state
        ).toBe("unparsed");
    });
});

// ── Behaviour ──────────────────────────────────────────────────────────────

describe("the compiled scripts through the real interpreter", () => {
    const id = (name: string) => `follow-up-${name}`;
    for (const [name, types, power] of [
        ["relic", ["Artifact"], 0],
        ["small", ["Creature"], 1],
        ["big", ["Creature"], 4],
        ["shock", ["Instant"], 0],
        ["ritual", ["Sorcery"], 0],
        ["field", ["Land"], 0],
    ] as const)
        registerTokenDefinition({
            id: id(name),
            name: id(name),
            rarity: "common",
            manaCost: types[0] === "Land" ? {} : { X: 1 },
            types: [...types],
            ...(power > 0 ? { power, toughness: power } : {}),
        });

    type Zone = "battlefield" | "hand" | "graveyard" | "library";
    const cards = (owner: string, zone: Zone, names: readonly string[]) =>
        names.map((name, i) =>
            makeInstance(id(name), {
                id: `${owner}-${zone}-${name}-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone,
            })
        );
    const player = (
        owner: string,
        zones: Partial<Record<Zone, readonly string[]>>
    ) =>
        makePlayer(
            owner,
            Object.fromEntries(
                Object.entries(zones).map(([zone, names]) => [
                    zone,
                    cards(owner, zone as Zone, names),
                ])
            )
        );
    const ids = (held: readonly { id: string }[]) =>
        held.map((card) => card.id).sort();

    function withSpell<T>(card: OracleCard, fn: (defId: string) => T): T {
        const defId = id(card.name.toLowerCase().replace(/\W+/g, "-"));
        return withTemporaryDefinition(
            {
                ...compiled(card),
                id: defId,
                rarity: "common",
            } as unknown as CardDefinition,
            () => fn(defId)
        );
    }

    it.each([
        [2, false],
        [3, true],
    ])("Dispatch with %i artifacts exiles: %s", (artifacts, exiled) => {
        withSpell(DISPATCH, (defId) => {
            const state = makeState({
                players: [
                    player("p1", {
                        battlefield: Array<string>(artifacts).fill("relic"),
                    }),
                    player("p2", { battlefield: ["big"] }),
                ],
            });
            pushSpell(state, defId, "p1", [
                { type: "permanent", id: "p2-battlefield-big-0" },
            ]);
            resolveTopOfStack(state);
            const p2 = getPlayer(state, "p2");
            expect(ids(p2.exile)).toEqual(
                exiled ? ["p2-battlefield-big-0"] : []
            );
            if (!exiled) expect(p2.battlefield[0]!.isTapped).toBe(true);
        });
    });

    it.each([
        ["graveyard", 2],
        ["hand", 1],
    ] as const)(
        "Plunder the Trollshaws cast from a %s draws %i",
        (castFromZone, drawn) => {
            withSpell(PLUNDER_THE_TROLLSHAWS, (defId) => {
                const state = makeState({
                    players: [
                        player("p1", { library: ["field", "field", "field"] }),
                        player("p2", {}),
                    ],
                });
                pushSpell(state, defId, "p1").castFromZone = castFromZone;
                resolveTopOfStack(state);
                expect(getPlayer(state, "p1").hand).toHaveLength(drawn);
            });
        }
    );

    it.each([
        ["shock", 18],
        ["field", 20],
    ])("Grab the Prize discarding %s leaves %i life", (discard, life) => {
        withSpell(GRAB_THE_PRIZE, (defId) => {
            const state: GameState = makeState({
                players: [
                    player("p1", {
                        hand: [discard],
                        library: ["field", "field", "field"],
                    }),
                    player("p2", {}),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
            });
            const p1 = getPlayer(state, "p1");
            p1.hand.push(
                makeInstance(defId, {
                    id: "prize",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                })
            );
            p1.manaPool = { ...p1.manaPool, R: 1, C: 1 };
            const leg = additionalCostHandLeg(
                compiled(GRAB_THE_PRIZE).additionalCosts
            )!.hand!;
            state.pendingCast = {
                playerId: "p1",
                cardInstanceId: "prize",
                manaCost: { R: 1, X: 1 },
                tappedLandIds: [],
                alternativeCostHandChoice: {
                    action: "discard",
                    requirements: leg.requirements,
                    excludeInstanceId: "prize",
                    pickedCardIds: [`p1-hand-${discard}-0`],
                },
            };
            expect(tryAutoCommitPendingCast(state, "p1")).not.toBeNull();
            resolveTopOfStack(state);
            expect(getPlayer(state, "p1").hand).toHaveLength(2);
            expect(
                projectPublicState(state, 1, "p2").players.find(
                    (p) => p.id === "p2"
                )!.life
            ).toBe(life);
        });
    });

    it.each([
        [
            "unpaid",
            undefined,
            [
                "p2-battlefield-big-1",
                "p2-battlefield-big-2",
                "p2-battlefield-small-0",
            ],
        ],
        ["paid", 1, ["p2-battlefield-big-1", "p2-battlefield-big-2"]],
    ] as const)(
        "Extract a Confession, evidence %s: the opponent picks among what the branch allows",
        (_what, paid, candidates) => {
            withSpell(EXTRACT_A_CONFESSION, (defId) => {
                const state = makeState({
                    players: [
                        player("p1", { battlefield: ["big"] }),
                        player("p2", { battlefield: ["small", "big", "big"] }),
                    ],
                });
                const item = pushSpell(state, defId, "p1");
                if (paid !== undefined)
                    item.kickerPayments = { "collect-evidence": paid };
                resolveTopOfStack(state);
                const choice = state.pendingChoices![0]!;
                expect(choice.playerId).toBe("p2");
                expect(() =>
                    submitChoice(state, ["p1-battlefield-big-0"])
                ).toThrow();
                if (paid !== undefined)
                    expect(() =>
                        submitChoice(state, ["p2-battlefield-small-0"])
                    ).toThrow();
                submitChoice(state, [last(candidates)]);
                const p2 = getPlayer(state, "p2");
                expect(ids(p2.graveyard)).toEqual([last(candidates)]);
                expect(p2.battlefield).toHaveLength(2);
                expect(getPlayer(state, "p1").battlefield).toHaveLength(1);
            });
        }
    );

    it.each([
        ["an instant and a sorcery", ["shock", "ritual"], 2],
        ["two instants", ["shock", "shock"], 1],
        ["nothing", [], 1],
    ])("Flow State over %s keeps %i", (_what, graveyard, kept) => {
        withSpell(FLOW_STATE, (defId) => {
            const state = makeState({
                players: [
                    player("p1", {
                        graveyard,
                        library: ["field", "relic", "small", "big"],
                    }),
                    player("p2", {}),
                ],
            });
            pushSpell(state, defId, "p1");
            resolveTopOfStack(state);
            const looked = [
                "p1-library-field-0",
                "p1-library-relic-1",
                "p1-library-small-2",
            ];
            expect(() => submitChoice(state, looked)).toThrow();
            submitChoice(state, looked.slice(0, kept));
            while ((state.pendingChoices ?? []).length > 0)
                submitChoice(state, looked.slice(kept));
            const p1 = getPlayer(state, "p1");
            expect(ids(p1.hand)).toEqual(looked.slice(0, kept));
            expect(p1.library[0]!.id).toBe("p1-library-big-3");
            expect(p1.library).toHaveLength(4 - kept);
        });
    });
});
