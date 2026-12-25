// "<player> exiles <quantity> <descriptor> they control" and "<player> exiles
// <count> cards from their hand / graveyard" (CR 701.13a, issue #14049), and
// the gate "If this spell was cast from a graveyard, …" (CR 601.2a).
//
//  1. FORMS — each accepted form, read off the compiled script.
//  2. REFUSALS — the neighbours the frame must not read (fail-closed).
//  3. BEHAVIOUR — the compiled script through the real interpreter, the
//     chooser and the candidates read off the projection the client gets.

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
import { projectPublicState } from "../../gameProjections";
import { getPlayer, resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function sorcery(oracleText: string, name = "Exiling Probe") {
    return oracleCard({
        name,
        manaCost: "{2}{B}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const script = (text: string) => compiled(sorcery(text)).effects as unknown[];

const EACH_EXILED = (bind: string) => ({
    op: "forEach",
    select: { set: "bound", ref: bind },
    effects: [{ op: "exile", target: { ref: "$each" } }],
});

const EARLY_WINTER =
    "Choose one —\n• Exile target creature.\n• Target opponent exiles an enchantment they control.";
const RUTHLESS_NEGOTIATION =
    "Target opponent exiles a card from their hand. If this spell was cast from a graveyard, draw a card.\nFlashback {4}{B} (You may cast this card from your graveyard for its flashback cost. Then exile it.)";
const GREATEST_MANA_VALUE =
    "Target opponent exiles a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control.";

describe("a player exiles of their own — accepted forms (CR 701.13a)", () => {
    it("a permanent they control: the announced opponent picks, the pick is exiled", () => {
        const definition = compiled(sorcery(EARLY_WINTER, "Early Winter"));
        expect(definition.modes![1]).toMatchObject({
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: { target: 0 },
                    zone: "battlefield",
                    filter: { type: "Enchantment" },
                    count: 1,
                    prompt: "Exile an enchantment you control.",
                    bind: "$exiled1",
                },
                EACH_EXILED("$exiled1"),
            ],
        });
    });

    it("several permanents, and the superlative in both word orders", () => {
        expect(
            script("Target player exiles two permanents they control.")[0]
        ).toMatchObject({ count: 2, player: { target: 0 } });
        const ranked = {
            filter: { type: ["Creature", "Planeswalker"] },
            superlative: { stat: "mana-value", extreme: "greatest" },
            count: 1,
            prompt: "Exile a creature or planeswalker with the greatest mana value among creatures and planeswalkers you control.",
        };
        expect(script(GREATEST_MANA_VALUE)[0]).toMatchObject(ranked);
        expect(
            script(
                "Target opponent exiles a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control."
            )[0]
        ).toMatchObject(ranked);
    });

    it("cards from a hand or a graveyard, for a target and for each opponent", () => {
        expect(
            script("Target opponent exiles two cards from their hand.")
        ).toEqual([
            {
                op: "choice",
                kind: "choose-hand-card",
                player: { target: 0 },
                zone: "hand",
                count: 2,
                prompt: "Exile two cards from your hand.",
                bind: "$exiled1",
            },
            {
                op: "moveZone",
                cards: { ref: "$exiled1" },
                player: { target: 0 },
                from: "hand",
                to: "exile",
            },
        ]);
        expect(
            script("Each opponent exiles a creature card from their graveyard.")
        ).toEqual([
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: "opponent",
                zone: "graveyard",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Exile a creature card from your graveyard.",
                bind: "$exiled1",
            },
            {
                op: "moveZone",
                cards: { ref: "$exiled1" },
                player: "opponent",
                from: "graveyard",
                to: "exile",
            },
        ]);
    });

    it("the cast-zone gate reads a graveyard and the caster's hand (CR 601.2a)", () => {
        expect(
            script(
                "You gain 1 life. If this spell was cast from a graveyard, draw a card."
            )[1]
        ).toMatchObject({
            op: "if",
            predicate: { castFromZone: "graveyard" },
        });
        expect(
            script(
                "You gain 1 life. If this spell was cast from your hand, draw a card."
            )[1]
        ).toMatchObject({ op: "if", predicate: { castFromZone: "hand" } });
        expect(
            script(
                "You gain 1 life. Then if this spell was cast from a graveyard, draw a card."
            )[1]
        ).toMatchObject({ predicate: { castFromZone: "graveyard" } });
    });
});

describe("a player exiles of their own — refusals", () => {
    it.each([
        // CR 101.4 — every player chooses before any card moves.
        "Each player exiles two cards from their hand.",
        "Each player exiles a creature they control.",
        "Target opponent exiles a card at random from their hand.",
        "Target opponent exiles a card from their hand face down.",
        "Target opponent exiles a card from their hand until this creature leaves the battlefield.",
        "Target opponent exiles two card from their hand.",
        "Target opponent exiles two creature card from their hand.",
        // "another" sets aside the tapped creature, which no filter names.
        "Tap target creature. Target opponent exiles another creature they control.",
        "Target opponent exiles a cards from their hand.",
        "Target opponent exiles a card from your hand.",
        "Target opponent exiles a creature you control.",
        "Target opponent exiles a creature.",
        "Target opponent exiles a creature with power 2 or less they control.",
        "Target opponent exiles all cards from their hand.",
        "Target opponent exiles the top card of their library.",
        "You exiles a creature they control.",
        // The replacement sentence is another rule's.
        "Draw a card. If this spell was cast from a graveyard, draw two cards instead.",
    ])("%s", (text) => {
        expect(compileCard(sorcery(text)).state).toBe("unparsed");
    });

    it.each([
        "When this creature enters, if this spell was cast from a graveyard, draw a card.",
        "When this creature enters, you gain 1 life. If this spell was cast from a graveyard, draw a card.",
        "{T}: You gain 1 life. If this spell was cast from a graveyard, draw a card.",
    ])("no ability site reads the cast-zone gate: %s", (oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name: "Gate Probe",
                manaCost: "{2}{B}",
                typeLine: "Creature — Bat",
                oracleText,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("a player exiles of their own — behaviour", () => {
    const id = (name: string) => `t14049-${name}`;
    for (const [name, types, mv] of [
        ["bear", ["Creature"], 2],
        ["giant", ["Creature"], 6],
        ["aura", ["Enchantment"], 1],
        ["shrine", ["Enchantment"], 3],
    ] as const)
        registerTokenDefinition({
            id: id(name),
            name: id(name),
            rarity: "common",
            manaCost: { G: mv },
            types: [...types],
            ...(types[0] === "Creature" ? { power: 2, toughness: 2 } : {}),
        });
    const held = (
        owner: string,
        name: string,
        cardId: string,
        zone: "battlefield" | "hand" | "graveyard" | "library" = "battlefield"
    ) =>
        makeInstance(id(name), {
            id: cardId,
            controllerId: owner,
            ownerId: owner,
            zone,
        });

    function withSpell<T>(card: OracleCard, fn: (defId: string) => T): T {
        const defId = `t14049-${card.name.toLowerCase().replace(/\W+/g, "-")}`;
        return withTemporaryDefinition(
            {
                ...compiled(card),
                id: defId,
                rarity: "common",
            } as unknown as CardDefinition,
            () => fn(defId)
        );
    }

    const ids = (cards: readonly { id: string }[]) =>
        cards.map((card) => card.id).sort();

    it("Early Winter: the opponent, not the caster, picks among their own enchantments", () => {
        withSpell(sorcery(EARLY_WINTER, "Early Winter"), (defId) => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [held("p1", "shrine", "mine")],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            held("p2", "bear", "bear"),
                            held("p2", "aura", "aura"),
                            held("p2", "shrine", "shrine"),
                        ],
                    }),
                ],
            });
            const item = pushSpell(state, defId, "p1", [
                { type: "player", id: "p2" },
            ]);
            item.chosenModeIds = ["early-winter-mode-2"];
            resolveTopOfStack(state);
            const wire = projectPublicState(state, 1, "p2").pendingChoices![0]!;
            expect(wire.playerId).toBe("p2");
            expect(wire).toMatchObject({
                kind: "choose-permanents",
                filter: { types: "Enchantment" },
            });
            expect(() => submitChoice(state, ["bear"])).toThrow();
            expect(() => submitChoice(state, ["mine"])).toThrow();
            submitChoice(state, ["aura"]);
            expect(ids(getPlayer(state, "p2").exile)).toEqual(["aura"]);
            expect(ids(getPlayer(state, "p2").battlefield)).toEqual([
                "bear",
                "shrine",
            ]);
            expect(ids(getPlayer(state, "p1").battlefield)).toEqual(["mine"]);
        });
    });

    it("a superlative offers only the permanents tied for it", () => {
        withSpell(sorcery(GREATEST_MANA_VALUE), (defId) => {
            const state = makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: [
                            held("p2", "bear", "bear"),
                            held("p2", "giant", "giant-a"),
                            held("p2", "giant", "giant-b"),
                        ],
                    }),
                ],
            });
            pushSpell(state, defId, "p1", [{ type: "player", id: "p2" }]);
            resolveTopOfStack(state);
            expect([...state.pendingChoices![0]!.candidateIds!].sort()).toEqual(
                ["giant-a", "giant-b"]
            );
            submitChoice(state, ["giant-b"]);
            expect(ids(getPlayer(state, "p2").exile)).toEqual(["giant-b"]);
        });
    });

    it.each([
        ["graveyard", 1],
        ["hand", 0],
    ] as const)(
        "Ruthless Negotiation cast from a %s draws %i",
        (castFromZone, drawn) => {
            withSpell(
                sorcery(RUTHLESS_NEGOTIATION, "Ruthless Negotiation"),
                (defId) => {
                    const state = makeState({
                        players: [
                            makePlayer("p1", {
                                library: [
                                    held("p1", "bear", "top", "library"),
                                    held("p1", "bear", "next", "library"),
                                ],
                            }),
                            makePlayer("p2", {
                                hand: [
                                    held("p2", "bear", "h1", "hand"),
                                    held("p2", "aura", "h2", "hand"),
                                ],
                            }),
                        ],
                    });
                    const item = pushSpell(state, defId, "p1", [
                        { type: "player", id: "p2" },
                    ]);
                    item.castFromZone = castFromZone;
                    resolveTopOfStack(state);
                    expect(state.pendingChoices![0]!.playerId).toBe("p2");
                    submitChoice(state, ["h2"]);
                    expect(ids(getPlayer(state, "p2").exile)).toEqual(["h2"]);
                    expect(ids(getPlayer(state, "p2").hand)).toEqual(["h1"]);
                    expect(getPlayer(state, "p1").hand).toHaveLength(drawn);
                }
            );
        }
    );

    it("a hand of one gives up the one card it has (CR 609.3), an empty one nothing", () => {
        withSpell(
            sorcery("Target opponent exiles two cards from their hand."),
            (defId) => {
                for (const hand of [["h1"], []]) {
                    const state = makeState({
                        players: [
                            makePlayer("p1"),
                            makePlayer("p2", {
                                hand: hand.map((cardId) =>
                                    held("p2", "bear", cardId, "hand")
                                ),
                            }),
                        ],
                    });
                    pushSpell(state, defId, "p1", [
                        { type: "player", id: "p2" },
                    ]);
                    resolveTopOfStack(state);
                    if (state.pendingChoices?.length) submitChoice(state, hand);
                    expect(ids(getPlayer(state, "p2").exile)).toEqual(hand);
                    expect(state.stack).toHaveLength(0);
                }
            }
        );
    });

    it("graveyard cards leave the chooser's own graveyard", () => {
        withSpell(
            sorcery(
                "Each opponent exiles a creature card from their graveyard."
            ),
            (defId) => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            graveyard: [held("p1", "bear", "g0", "graveyard")],
                        }),
                        makePlayer("p2", {
                            graveyard: [
                                held("p2", "bear", "g1", "graveyard"),
                                held("p2", "giant", "g2", "graveyard"),
                                held("p2", "aura", "g3", "graveyard"),
                            ],
                        }),
                    ],
                });
                pushSpell(state, defId, "p1");
                resolveTopOfStack(state);
                expect(state.pendingChoices![0]!.playerId).toBe("p2");
                expect(
                    [...state.pendingChoices![0]!.candidateIds!].sort()
                ).toEqual(["g1", "g2"]);
                submitChoice(state, ["g2"]);
                expect(ids(getPlayer(state, "p2").exile)).toEqual(["g2"]);
                expect(ids(getPlayer(state, "p2").graveyard)).toEqual([
                    "g1",
                    "g3",
                ]);
            }
        );
    });
});
