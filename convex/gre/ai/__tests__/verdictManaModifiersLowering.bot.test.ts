// Issue #12483 — a Bot decision on a board where a resolved effect changed what
// spells cost or what mana pays for them lowers with it instead of refusing
// `state-not-captured`. Each changes which casts a player can afford, so none
// is inert:
//
//  - on the game, `spec.manaModifiers`: the floating cost reductions
//    (CR 601.2f), the permissions to spend mana as though it were another type
//    (CR 609.4b) and the replacements on the mana produced (CR 614.1a), every
//    player by seat;
//  - on the card, `ScenarioCard.notedMana`: the mana a battery noted, the one
//    card it may be spent on by zone reference (CR 106.6).
//
// Every field comes back the same through `specFromState` → stored document →
// `buildStateFromScenario`, with the candidate list equal to the live one.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { pairPositionDefect } from "../verdicts/pairDiff";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { applyLandManaReplacement } from "../../constants";
import { resetBattlefieldTransientState } from "../../state";
import type { CardInstanceState, GameState } from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioManaModifiers,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const GIANT = "Hill Giant";
const BEARS = "Grizzly Bears";
const AMULET = "Jeweled Amulet";
const CAULDRON = "Ice Cauldron";

type Board = { state: GameState; botId: string; oppId: string };

function board(cards: ScenarioSpec["cards"]): Board {
    const state = buildBladeState({
        label: "mana-modifier lowering fixture",
        spec: {
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            cards,
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id, oppId: state.players[1].id };
}

/** `me` holds a {3}{R} Giant with `count` untapped lands named `land`. */
const landBoard = (land: string, count: number) => (): Board =>
    board([
        { name: GIANT, owner: "me", zone: "hand" },
        { name: land, owner: "me", count },
        { name: BEARS, owner: "opp" },
    ]);

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield
            .concat(player.hand, player.exile)
            .find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

const castsGiant = ({ state, botId }: Board): boolean =>
    describedMoves(state, botId).some((move) => move.includes(GIANT));

/** The lowering the verdict pipeline runs, refusing loudly. */
function lowered(state: GameState, botId: string): ScenarioSpec {
    const outcome = lowerDecision(
        structuredClone(state),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered.spec;
}

/** The spec through the stored-document normalizer, as a saved scenario is. */
const stored = (spec: ScenarioSpec): ScenarioSpec =>
    normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));

/** Lower, store, rebuild; the rebuilt position's candidates equal the live
 *  ones. */
function roundTrip({ state, botId }: Board): {
    spec: ScenarioSpec;
    rebuilt: GameState;
} {
    const liveMoves = describedMoves(state, botId);
    const spec = lowered(state, botId);
    const rebuilt = buildVerdictPosition(stored(spec));
    expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(liveMoves);
    return { spec, rebuilt };
}

function uncaptured(state: GameState, botId: string): string[] {
    return specFromState(state, { mySeatId: botId }).notCaptured.map(
        (n) => n.field
    );
}

type ModifierField = keyof GameState & keyof ScenarioManaModifiers;

/** Every modifier, armed so that it alone makes the Giant castable. `value` is
 *  the engine's own value for a board's two player ids, read on the live board
 *  and again on the rebuilt one. */
const MODIFIERS: {
    field: ModifierField;
    value: (me: string, opp: string) => unknown;
    spec: ScenarioManaModifiers;
    board: () => Board;
}[] = [
    {
        // CR 601.2f — Urza, Planeswalker: two activations stack.
        field: "spellCostReductionsThisTurn",
        value: (me) => [
            {
                playerId: me,
                costReduction: { X: 1 },
                filter: { types: ["Creature", "Artifact"] },
            },
            { playerId: me, costReduction: { X: 1 } },
        ],
        spec: {
            spellCostReductionsThisTurn: [
                {
                    player: "me",
                    costReduction: { X: 1 },
                    filter: { types: ["Creature", "Artifact"] },
                },
                { player: "me", costReduction: { X: 1 } },
            ],
        },
        board: landBoard("Mountain", 2),
    },
    {
        // CR 611.2a — Ral, Leyline Prodigy, ending with another player's turn
        // than the one whose spells it reduces.
        field: "spellCostReductionsUntilNextTurn",
        value: (me, opp) => [
            {
                playerId: me,
                costReduction: { X: 2 },
                filter: { types: "Creature" },
                expiresAtTurnOf: opp,
            },
        ],
        spec: {
            spellCostReductionsUntilNextTurn: [
                {
                    player: "me",
                    costReduction: { X: 2 },
                    filter: { types: "Creature" },
                    expiresAtTurnOf: "opp",
                },
            ],
        },
        board: landBoard("Mountain", 2),
    },
    {
        // CR 609.4b / 118.14 — North Star, activated twice.
        field: "spellManaSubstitutionGrants",
        value: (me, opp) => ({
            [me]: ["any-type", "any-color"],
            [opp]: ["any-color"],
        }),
        spec: {
            spellManaSubstitutionGrants: {
                me: ["any-type", "any-color"],
                opp: ["any-color"],
            },
        },
        board: landBoard("Island", 4),
    },
    {
        // CR 609.4b — False Dawn's permission.
        field: "manaSubstitutionGrantsThisTurn",
        value: (me) => ({ [me]: [{ from: "U", breadth: "any-color" }] }),
        spec: {
            manaSubstitutionGrantsThisTurn: {
                me: [{ from: "U", breadth: "any-color" }],
            },
        },
        board: landBoard("Island", 4),
    },
    {
        // CR 614.1a / 106.3 — False Dawn's replacement.
        field: "manaProductionColorThisTurn",
        value: (me, opp) => ({ [me]: "R", [opp]: "W" }),
        spec: { manaProductionColorThisTurn: { me: "R", opp: "W" } },
        board: landBoard("Island", 4),
    },
    {
        // CR 614.1a — Deep Water's override beside High Tide's extra mana.
        field: "landManaRidersThisTurn",
        value: (me, opp) => [
            { playerId: me, color: "R", mode: "override", controllerId: me },
            {
                subtype: "Island",
                color: "U",
                mode: "additional",
                controllerId: opp,
            },
        ],
        spec: {
            landManaRidersThisTurn: [
                {
                    player: "me",
                    color: "R",
                    mode: "override",
                    controller: "me",
                },
                {
                    subtype: "Island",
                    color: "U",
                    mode: "additional",
                    controller: "opp",
                },
            ],
        },
        board: landBoard("Island", 4),
    },
];

/** Write `value` on `field` of the live game. */
function arm({ state, botId, oppId }: Board, row: (typeof MODIFIERS)[number]) {
    Object.assign(state, { [row.field]: row.value(botId, oppId) });
}

describe("turn-scoped cost and mana modifiers lower (issue #12483)", () => {
    it.each(MODIFIERS)(
        "$field comes back identical, with the cast it makes affordable",
        (row) => {
            expect(castsGiant(row.board())).toBe(false);
            const live = row.board();
            arm(live, row);
            expect(castsGiant(live)).toBe(true);
            const { spec, rebuilt } = roundTrip(live);
            expect(spec.manaModifiers).toEqual(row.spec);
            const [me, opp] = rebuilt.players;
            expect(rebuilt[row.field]).toEqual(row.value(me.id, opp.id));
        }
    );

    it("the rebuilt riders change what a tapped land produces (CR 614.1a)", () => {
        const live = landBoard("Island", 4)();
        arm(live, MODIFIERS[5]);
        const { rebuilt } = roundTrip(live);
        expect(
            applyLandManaReplacement(
                rebuilt,
                rebuilt.players[0].id,
                named(rebuilt, "Island"),
                { U: 1 }
            )
        ).toEqual({ R: 1, U: 1 });
    });

    it("a board with none standing lowers with no block", () => {
        const { state, botId } = landBoard("Mountain", 4)();
        expect(lowered(state, botId).manaModifiers).toBeUndefined();
    });

    it.each(MODIFIERS)(
        "$field naming an unseated player refuses by name",
        (row) => {
            const { state, botId } = row.board();
            Object.assign(state, {
                [row.field]: row.value("no-such-player", botId),
            });
            expect(uncaptured(state, botId)).toEqual([row.field]);
        }
    );

    it.each(["expiresAtTurnOf", "controllerId"] as const)(
        "an unseated %s refuses by name",
        (key) => {
            const row = MODIFIERS[key === "controllerId" ? 5 : 1];
            const { state, botId } = row.board();
            Object.assign(state, {
                [row.field]: row.value(botId, "no-such-player"),
            });
            expect(uncaptured(state, botId)).toEqual([row.field]);
        }
    );

    it("a reduction counting permanents by instance id refuses by name", () => {
        const { state, botId } = landBoard("Mountain", 2)();
        state.spellCostReductionsThisTurn = [
            {
                playerId: botId,
                costReduction: {
                    perCount: { X: 1 },
                    countFilter: {
                        instanceIds: [named(state, "Mountain").id],
                    },
                },
            },
        ];
        expect(uncaptured(state, botId)).toEqual([
            "spellCostReductionsThisTurn",
        ]);
    });

    it("the rebuild clears every one of them from the loaded game", () => {
        const { state, botId } = landBoard("Mountain", 4)();
        const { spec } = specFromState(state, { mySeatId: botId });
        const loaded = landBoard("Island", 4)();
        for (const row of MODIFIERS) arm(loaded, row);
        const rebuilt = buildStateFromScenario(
            loaded.state,
            spec,
            loaded.botId
        );
        for (const row of MODIFIERS) {
            expect(rebuilt[row.field], row.field).toBeUndefined();
        }
    });

    it("a stored row that does not read is dropped whole, never widened", () => {
        const spec = normalizeScenarioSpec({
            cards: [],
            manaModifiers: {
                spellCostReductionsThisTurn: [
                    { player: "me", costReduction: { X: 2 }, filter: "red" },
                    { player: "nobody", costReduction: { X: 2 } },
                    { player: "opp", costReduction: { X: 1 } },
                ],
                spellCostReductionsUntilNextTurn: [
                    { player: "me", costReduction: { X: 2 } },
                ],
                spellManaSubstitutionGrants: { me: ["any", "any-type"] },
                manaSubstitutionGrantsThisTurn: {
                    opp: [{ from: "purple", breadth: "any-color" }],
                },
                manaProductionColorThisTurn: { me: "purple", opp: "W" },
                landManaRidersThisTurn: [
                    { player: "x", color: "U", mode: "override" },
                    { subtype: 3, color: "U", mode: "additional" },
                    { controller: "x", color: "U", mode: "additional" },
                    { color: "U", mode: "sometimes" },
                    { color: "U", mode: "additional" },
                ],
            },
        });
        expect(spec.manaModifiers).toEqual({
            spellCostReductionsThisTurn: [
                { player: "opp", costReduction: { X: 1 } },
            ],
            spellManaSubstitutionGrants: { me: ["any-type"] },
            manaProductionColorThisTurn: { opp: "W" },
            landManaRidersThisTurn: [{ color: "U", mode: "additional" }],
        });
    });
});

describe("the mana a battery noted lowers (issue #12483)", () => {
    const batteryBoard = (): Board =>
        board([
            { name: AMULET, owner: "me", counters: { charge: 1 } },
            { name: CAULDRON, owner: "me", counters: { charge: 1 } },
            { name: GIANT, owner: "me", zone: "exile" },
            { name: BEARS, owner: "opp" },
        ]);

    it("comes back identical, with no restriction (Jeweled Amulet)", () => {
        const live = batteryBoard();
        named(live.state, AMULET).notedMana = { mana: { G: 1 } };
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.cards.find((c) => c.name === AMULET)?.notedMana).toEqual({
            mana: { G: 1 },
        });
        expect(named(rebuilt, AMULET).notedMana).toEqual({ mana: { G: 1 } });
        expect(named(rebuilt, CAULDRON).notedMana).toBeUndefined();
    });

    it.each([{ U: 2, R: 1 }, {}])(
        "names the one card %j may be spent on (CR 106.6, Ice Cauldron)",
        (mana) => {
            const live = batteryBoard();
            named(live.state, CAULDRON).notedMana = {
                mana: mana as Record<string, number>,
                castableCardId: named(live.state, GIANT).id,
            };
            const { spec, rebuilt } = roundTrip(live);
            expect(
                spec.cards.find((c) => c.name === CAULDRON)?.notedMana
            ).toEqual({
                mana,
                castableCard: { zone: "exile", name: GIANT, seat: "me" },
            });
            expect(named(rebuilt, CAULDRON).notedMana).toEqual({
                mana,
                castableCardId: named(rebuilt, GIANT).id,
            });
        }
    );

    it("a note on a card the spec cannot name refuses by name", () => {
        const { state, botId } = batteryBoard();
        named(state, CAULDRON).notedMana = {
            mana: { U: 2 },
            castableCardId: state.players[0].library[0].id,
        };
        expect(uncaptured(state, botId)).toEqual(["notedMana"]);
    });

    it("a stored note whose card does not read is dropped whole", () => {
        const spec = normalizeScenarioSpec({
            cards: [
                {
                    name: CAULDRON,
                    owner: "me",
                    notedMana: { mana: { U: 2 }, castableCard: "Hill Giant" },
                },
            ],
        });
        expect(spec.cards[0].notedMana).toBeUndefined();
    });

    it("the note ends with the object that leaves the battlefield (CR 400.7)", () => {
        const { state, botId } = batteryBoard();
        const amulet = named(state, AMULET);
        amulet.notedMana = { mana: { G: 1 } };
        const me = state.players[0];
        me.battlefield = me.battlefield.filter((c) => c !== amulet);
        me.graveyard.push(amulet);
        // Last known information on a card that never reads it again.
        expect(uncaptured(state, botId)).toEqual([]);
        resetBattlefieldTransientState(amulet, state);
        expect(amulet.notedMana).toBeUndefined();
    });
});

describe("a step Discriminant ends the mana modifiers its boundary ends (issue #12483)", () => {
    const lasting = (expiresAtTurnOf: "me" | "opp") => ({
        player: "me" as const,
        costReduction: { X: 1 },
        expiresAtTurnOf,
    });
    const anchor: ScenarioSpec = {
        cards: [{ name: AMULET, owner: "me", notedMana: { mana: { G: 1 } } }],
        turn: 5,
        phase: "PRECOMBAT_MAIN",
        activePlayer: "opp",
        priority: "me",
        manaModifiers: {
            spellCostReductionsThisTurn: [
                { player: "me", costReduction: { X: 2 } },
            ],
            spellCostReductionsUntilNextTurn: [lasting("me"), lasting("opp")],
            manaProductionColorThisTurn: { me: "W" },
        },
    };
    const step = (activePlayer: "me" | "opp") =>
        deriveRightHalfPosition(
            { spec: anchor, seat: "me" },
            { kind: "step", detail: "another step" },
            { kind: "step", phase: "POSTCOMBAT_MAIN", activePlayer }
        );

    it("a later step of the same turn keeps them all", () => {
        expect(step("opp").spec.manaModifiers).toEqual(anchor.manaModifiers);
    });

    it("the next turn keeps only what outlives it (CR 514.2 / 611.2a)", () => {
        const half = step("me");
        expect(half.spec.manaModifiers).toEqual({
            spellCostReductionsUntilNextTurn: [lasting("opp")],
        });
        // The note has no duration.
        expect(half.spec.cards[0].notedMana).toEqual({ mana: { G: 1 } });
        expect(
            pairPositionDefect({ spec: anchor, seat: "me" }, half, {
                kind: "step",
                detail: "another step",
            })
        ).toBeNull();
    });
});
