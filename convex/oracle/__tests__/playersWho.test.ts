// A group of players narrowed by a condition (issue #14490):
//   "Each player who controls a permanent named {self} draws a card."
//   "Each opponent who has three or more poison counters loses 3 life."
//   "Each opponent discards a card. For each opponent who can't, you draw a
//    card." / "Each opponent who can't discards a card."
//
//  1. GOLDEN fixtures — real corpus cards compiled whole, one per form.
//  2. The shared piece behind several positions (draw, life loss, life gain;
//     "who can't" behind draw and discard).
//  3. REFUSALS — the neighbours the rules do not read.
//  4. ENGINE — the compiled group on a board.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveTriggerOrder,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards/index";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import {
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const REFURBISHED_FAMILIAR: OracleCard = oracleCard({
    oracleId: "009e1638-9055-4872-93e1-85841bce4648",
    name: "Refurbished Familiar",
    manaCost: "{3}{B}",
    typeLine: "Artifact Creature — Zombie Rat",
    oracleText:
        "Affinity for artifacts (This spell costs {1} less to cast for each artifact you control.)\nFlying\nWhen this creature enters, each opponent discards a card. For each opponent who can't, you draw a card.",
    power: "2",
    toughness: "1",
    layout: "normal",
});

const BONDERS_ORNAMENT: OracleCard = oracleCard({
    oracleId: "634a61a1-47a4-4a23-b138-fb487e6a7cba",
    name: "Bonder's Ornament",
    manaCost: "{3}",
    typeLine: "Artifact",
    oracleText:
        "{T}: Add one mana of any color.\n{4}, {T}: Each player who controls a permanent named Bonder's Ornament draws a card.",
    power: undefined,
    toughness: undefined,
    layout: "normal",
});

const FEED_THE_INFECTION: OracleCard = oracleCard({
    oracleId: "405a2cf9-62a0-460c-bf2a-ce4c351b61ce",
    name: "Feed the Infection",
    manaCost: "{3}{B}",
    typeLine: "Sorcery",
    oracleText:
        "You draw three cards and you lose 3 life.\nCorrupted — Each opponent who has three or more poison counters loses 3 life.",
    power: undefined,
    toughness: undefined,
    layout: "normal",
});

const testSorcery = (text: string): OracleCard =>
    oracleCard({
        oracleId: "test-sorcery",
        name: "Test Sorcery",
        manaCost: "{2}{B}",
        typeLine: "Sorcery",
        oracleText: text,
        power: undefined,
        toughness: undefined,
    });

const testCreature = (text: string): OracleCard =>
    oracleCard({
        oracleId: "test-creature",
        name: "Test Creature",
        manaCost: "{2}{B}",
        typeLine: "Creature — Rat",
        oracleText: text,
        power: "2",
        toughness: "2",
    });

describe("each player / opponent who <state> — golden fixtures (CR 102.2, CR 608.2c)", () => {
    it('"For each opponent who can\'t, you draw a card" gates on the discard it follows (Refurbished Familiar)', () => {
        expect(compiled(REFURBISHED_FAMILIAR)).toEqual({
            name: "Refurbished Familiar",
            types: ["Artifact", "Creature"],
            subtypes: ["Zombie", "Rat"],
            manaCost: { X: 3, B: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Affinity for artifacts (This spell costs {1} less to cast for each artifact you control.)\nFlying\nWhen this creature enters, each opponent discards a card. For each opponent who can't, you draw a card.",
            staticAbilities: ["affinity for artifacts", "flying"],
            selfCostReduction: {
                costReduction: {
                    perCount: { X: 1 },
                    countFilter: { types: "Artifact" },
                },
            },
            triggerDescriptors: [
                {
                    id: "refurbished-familiar-trigger",
                    oracleText:
                        "When this creature enters, each opponent discards a card. For each opponent who can't, you draw a card.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "choice",
                            kind: "discard-hand",
                            player: "opponent",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discard1",
                        },
                        {
                            op: "discard",
                            player: "opponent",
                            cards: { ref: "$discard1" },
                        },
                        {
                            op: "if",
                            predicate: { picksNonEmpty: { ref: "$discard1" } },
                            then: [],
                            else: [
                                { op: "draw", player: "controller", count: 1 },
                            ],
                        },
                    ],
                },
            ],
        });
    });

    it('"Each player who controls a permanent named {self} draws a card" gates each player on their own board (Bonder\'s Ornament)', () => {
        expect(compiled(BONDERS_ORNAMENT)).toEqual({
            name: "Bonder's Ornament",
            types: ["Artifact"],
            manaCost: { X: 3 },
            oracleText:
                "{T}: Add one mana of any color.\n{4}, {T}: Each player who controls a permanent named Bonder's Ornament draws a card.",
            activatedAbilities: [
                {
                    id: "bonder-s-ornament-mana",
                    oracleText: "{T}: Add one mana of any color.",
                    cost: { tap: true },
                    useStack: false,
                    manaChoices: [
                        { W: 1 },
                        { U: 1 },
                        { B: 1 },
                        { R: 1 },
                        { G: 1 },
                    ],
                },
                {
                    id: "bonder-s-ornament-ability-2",
                    oracleText:
                        "{4}, {T}: Each player who controls a permanent named Bonder's Ornament draws a card.",
                    cost: { mana: { X: 4 }, tap: true },
                    useStack: true,
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "if",
                                    predicate: {
                                        left: {
                                            count: {
                                                zone: "battlefield",
                                                controller: { ref: "$each" },
                                                filter: {
                                                    name: "Bonder's Ornament",
                                                },
                                            },
                                        },
                                        op: "ge",
                                        right: 1,
                                    },
                                    then: [
                                        {
                                            op: "draw",
                                            player: { ref: "$each" },
                                            count: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        });
    });

    it('"Each opponent who has three or more poison counters loses 3 life" gates the one opponent (Feed the Infection)', () => {
        const definition = compiled(FEED_THE_INFECTION);
        expect(definition.effects?.slice(-1)).toEqual([
            {
                op: "if",
                predicate: {
                    left: {
                        playerCounters: { of: "opponent", type: "poison" },
                    },
                    op: "ge",
                    right: 3,
                },
                then: [{ op: "loseLife", player: "opponent", amount: 3 }],
            },
        ]);
    });

    it("\"Each opponent who can't <verb>\" lowers the opponent's own consequence behind the instruction", () => {
        expect(
            compiled(
                testSorcery(
                    "Each opponent sacrifices a creature of their choice. Each opponent who can't discards a card."
                )
            ).effects
        ).toEqual([
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: "opponent",
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Sacrifice a creature.",
                bind: "$sacrifice1",
            },
            { op: "sacrifice", permanents: { ref: "$sacrifice1" } },
            {
                op: "if",
                predicate: { picksNonEmpty: { ref: "$sacrifice1" } },
                then: [],
                else: [
                    {
                        op: "choice",
                        kind: "discard-hand",
                        player: "opponent",
                        zone: "hand",
                        count: 1,
                        prompt: "Discard a card.",
                        bind: "$discard2",
                    },
                    {
                        op: "discard",
                        player: "opponent",
                        cards: { ref: "$discard2" },
                    },
                ],
            },
        ]);
    });
});

describe("the player group is one piece behind several positions", () => {
    const gateOf = (text: string) => {
        const effects = compiled(testSorcery(text)).effects!;
        expect(effects).toHaveLength(1);
        const sweep = effects[0] as {
            op: string;
            select: unknown;
            effects: { op: string; predicate: unknown; then: unknown[] }[];
        };
        expect(sweep.op).toBe("forEach");
        expect(sweep.select).toEqual({ set: "players" });
        expect(sweep.effects).toHaveLength(1);
        expect(sweep.effects[0]!.op).toBe("if");
        return sweep.effects[0]!;
    };
    const controlsArtifact = {
        left: {
            count: {
                zone: "battlefield",
                controller: { ref: "$each" },
                filter: { type: ["Artifact"] },
            },
        },
        op: "ge",
        right: 1,
    };

    it("draw", () => {
        const gate = gateOf(
            "Each player who controls an artifact draws a card."
        );
        expect(gate.predicate).toEqual(controlsArtifact);
        expect(gate.then).toEqual([
            { op: "draw", player: { ref: "$each" }, count: 1 },
        ]);
    });

    it("life loss", () => {
        const gate = gateOf(
            "Each player who controls an artifact loses 2 life."
        );
        expect(gate.predicate).toEqual(controlsArtifact);
        expect(gate.then).toEqual([
            { op: "loseLife", player: { ref: "$each" }, amount: 2 },
        ]);
    });

    it("life gain", () => {
        const gate = gateOf(
            "Each player who controls an artifact gains 3 life."
        );
        expect(gate.predicate).toEqual(controlsArtifact);
        expect(gate.then).toEqual([
            { op: "gainLife", player: { ref: "$each" }, amount: 3 },
        ]);
    });

    it("each opponent, behind life loss: the one opponent's own board", () => {
        expect(
            compiled(
                testSorcery(
                    "Each opponent who controls an artifact loses 2 life."
                )
            ).effects
        ).toEqual([
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "opponent",
                            filter: { type: ["Artifact"] },
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [{ op: "loseLife", player: "opponent", amount: 2 }],
            },
        ]);
    });
});

describe("each player / opponent who <state> — refusals (fail-closed)", () => {
    const refused = (card: OracleCard) =>
        expect(compileCard(card).state).toBe("unparsed");

    it('"Each player who can\'t" behind a sweep every player performs: no one instruction leaves evidence per player', () => {
        refused(
            testCreature(
                "When this creature enters, each player sacrifices a creature of their choice. Each player who can't discards a card."
            )
        );
    });

    it("a group behind a sweep whose players act together (CR 101.4): not split into gated halves", () => {
        refused(
            testSorcery("Each player who controls an artifact discards a card.")
        );
    });

    it('"For each opponent who can\'t" behind an instruction no opponent performs', () => {
        refused(
            testSorcery(
                "Draw a card. For each opponent who can't, you gain 4 life."
            )
        );
    });

    it('"For each opponent who can\'t" opening the text: nothing before it to carry out', () => {
        refused(testSorcery("For each opponent who can't, you draw a card."));
    });

    it('"who can\'t" behind a discard of more than one card: one card discarded is not "can\'t" (CR 609.3)', () => {
        refused(
            testSorcery(
                "Each opponent discards two cards. For each opponent who can't, you draw a card."
            )
        );
    });

    it("an opponent's state gates no clause about another player", () => {
        refused(
            testSorcery(
                "Each opponent who has three or more poison counters loses 3 life and you gain 3 life."
            )
        );
    });

    it('"If they can\'t" is another frame, not read here', () => {
        refused(
            testSorcery(
                "Each opponent discards a card. If they can't, you draw a card."
            )
        );
    });

    it("a state the group does not read (the most creatures: a comparison across players)", () => {
        refused(
            testSorcery(
                "Each player who controls the most creatures draws a card."
            )
        );
    });

    it("a named permanent other than the card itself", () => {
        refused(
            testSorcery(
                "Each player who controls a permanent named Wedding Ring draws a card."
            )
        );
    });

    it("a poison-counter state with words the form does not print", () => {
        refused(
            testSorcery(
                "Each opponent who has three or more poison counters on them loses 3 life."
            )
        );
    });
});

// ── 4. ENGINE ──────────────────────────────────────────────────────────────

const BEARS = getCardByName("Grizzly Bears").id;
const ARTIFACT = getCardByName("Sol Ring").id;

interface Seat {
    readonly hand?: readonly string[];
    readonly battlefield?: readonly string[];
}

function run<T>(
    card: OracleCard,
    seats: { p1?: Seat; p2?: Seat },
    fn: (state: GameState) => T
): T {
    const definition = expandDefinition({
        ...compiled(card),
        id: `test:${card.name}`,
        rarity: "common",
    });
    const seat = (id: "p1" | "p2", { hand, battlefield }: Seat) => {
        const own = { controllerId: id, ownerId: id };
        return makePlayer(id, {
            hand: (hand ?? []).map((def, i) =>
                makeInstance(def, { id: `${id}-h${i}`, ...own, zone: "hand" })
            ),
            battlefield: (battlefield ?? []).map((def, i) =>
                makeInstance(def, { id: `${id}-b${i}`, ...own })
            ),
            library: Array.from({ length: 5 }, (_, i) =>
                makeInstance(BEARS, {
                    id: `${id}-l${i}`,
                    ...own,
                    zone: "library",
                })
            ),
        });
    };
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [seat("p1", seats.p1 ?? {}), seat("p2", seats.p2 ?? {})],
        });
        pushSpell(state, definition.id, "p1");
        settle(state);
        return fn(state);
    });
}

/** Resolves the stack until somebody has to choose. */
function settle(state: GameState): void {
    for (let guard = 0; guard < 16; guard++) {
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        if ((state.pendingChoices ?? []).length > 0) return;
        if (state.stack.length === 0) return;
        resolveTopOfStack(state);
    }
}

const handOf = (state: GameState, id: string) => getPlayer(state, id).hand;

describe("the compiled group on a board (CR 101.3, CR 608.2c)", () => {
    const CANT = testSorcery(
        "Each opponent discards a card. For each opponent who can't, you draw a card."
    );

    it("an opponent with no card in hand can't discard: you draw", () => {
        run(CANT, {}, (s) => {
            expect(s.pendingChoices ?? []).toHaveLength(0);
            expect(handOf(s, "p1")).toHaveLength(1);
        });
    });

    it("an opponent who discards: you draw nothing", () => {
        run(CANT, { p2: { hand: [BEARS] } }, (s) => {
            submitChoice(s, ["p2-h0"]);
            settle(s);
            expect(handOf(s, "p2")).toHaveLength(0);
            expect(handOf(s, "p1")).toHaveLength(0);
        });
    });

    it("each player who controls an artifact draws; the other does not", () => {
        const text = testSorcery(
            "Each player who controls an artifact draws a card."
        );
        run(text, { p2: { battlefield: [ARTIFACT] } }, (s) => {
            expect(handOf(s, "p1")).toHaveLength(0);
            expect(handOf(s, "p2")).toHaveLength(1);
        });
    });
});
