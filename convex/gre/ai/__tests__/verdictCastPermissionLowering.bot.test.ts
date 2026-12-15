// Issue #12481 — a Bot decision on a board where a card may be cast or played
// from a zone other than the hand lowers with that permission instead of
// refusing `state-not-captured`. Each one ADDS a legal move or prices it, so
// a rebuild without it offers another candidate list:
//
//  - CR 601.3 / 118.9 / 609.4b — the grant on a card in exile: who holds it,
//    from when and until when, the waived, replaced or raised cost, the mana
//    fixing and the board condition;
//  - the plot (CR 702.170d), foretell (CR 702.143a) and warp (CR 702.185a)
//    designations, open from the turn after the one they were gained in;
//  - CR 601.3 — the per-card graveyard grant, CR 702.34a — a granted
//    flashback, and the player-wide graveyard permissions with their uses;
//  - CR 400.11b — the plays from outside the game left this turn;
//  - CR 722.3a / 722.3b — prepared, where it is not what the card enters as.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import {
    deriveRightHalfPosition,
    type DiscriminantChange,
} from "../verdicts/pairDerivation";
import { pairPositionDefect } from "../verdicts/pairDiff";
import { describeMove } from "../../describeMove";
import { makeForetold } from "../../foretell";
import { becomePrepared, unprepare } from "../../prepare";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import type { CardInstanceState, GameState } from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const BOLT = "Lightning Bolt";
const BEARS = "Grizzly Bears";
const FIREBALL = "Delayed Blast Fireball";
const JADZI = "Jadzi, Steward of Fate";
const PREPARER = "Emeritus of Truce";
const TURN = 5;

/** `me`'s precombat main with six untapped lands and one card in hand, so the
 *  decision has more than one candidate whatever the caller adds. */
function board(
    cards: ScenarioCard[],
    extra: Partial<ScenarioSpec> = {}
): { state: GameState; botId: string; oppId: string } {
    const state = buildBladeState({
        label: "cast-permission lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me", count: 4 },
                { name: "Plains", owner: "me", count: 2 },
                { name: "Lightning Strike", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
                ...cards,
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: TURN,
            turnsTaken: { me: 3, opp: 2 },
            landCount: 0,
            libraryCount: 20,
            ...extra,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return {
        state,
        botId: state.players[0].id,
        oppId: state.players[1].id,
    };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = [
            ...player.battlefield,
            ...player.exile,
            ...player.graveyard,
        ].find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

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
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** Lower, store, rebuild; the rebuilt position's candidates equal the live
 *  ones. */
function roundTrip(state: GameState, botId: string) {
    const liveMoves = describedMoves(state, botId);
    const spec = lowered(state, botId);
    const rebuilt = buildVerdictPosition(stored(spec));
    const [me, opp] = rebuilt.players;
    expect(describedMoves(rebuilt, me.id)).toEqual(liveMoves);
    return { spec, rebuilt, meId: me.id, oppId: opp.id, liveMoves };
}

const entryOf = (spec: ScenarioSpec, name: string): ScenarioCard =>
    spec.cards.find((c) => c.name === name)!;

/** Whether some candidate names `name`. */
const offers = (moves: string[], name: string): boolean =>
    moves.some((move) => move.includes(name));

/** The candidates of the rebuild once `name`'s `castPermission` is removed:
 *  what the permission decides. */
function movesWithoutPermission(spec: ScenarioSpec, name: string): string[] {
    const bare = structuredClone(spec);
    delete entryOf(bare, name).castPermission;
    const rebuilt = buildVerdictPosition(bare);
    return describedMoves(rebuilt, rebuilt.players[0].id);
}

function exiledBolt(
    grant: Partial<CardInstanceState>,
    owner: "me" | "opp" = "me"
) {
    const fixture = board([{ name: BOLT, owner, zone: "exile" }]);
    Object.assign(named(fixture.state, BOLT), grant);
    return fixture;
}

describe("a permission on a card in exile lowers (issue #12481, CR 601.3)", () => {
    it("castable until end of turn: the rebuilt candidates include the cast", () => {
        const { state, botId } = exiledBolt({});
        Object.assign(named(state, BOLT), {
            castableFromExileBy: botId,
            castableFromExileUntilTurn: TURN,
        });
        const { spec, rebuilt, meId, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(named(rebuilt, BOLT)).toMatchObject({
            castableFromExileBy: meId,
            castableFromExileUntilTurn: TURN,
        });
        // The exact shape the one-turn knob stages keeps that knob.
        expect(entryOf(spec, BOLT).castableFromExile).toBe(true);
        expect(entryOf(spec, BOLT).castPermission).toBeUndefined();
    });

    it("an open-ended grant stays open-ended, never the one-turn knob", () => {
        const { state, botId } = exiledBolt({});
        named(state, BOLT).castableFromExileBy = botId;
        const { spec, rebuilt, meId } = roundTrip(state, botId);
        expect(entryOf(spec, BOLT).castableFromExile).toBeUndefined();
        const bolt = named(rebuilt, BOLT);
        expect(bolt.castableFromExileBy).toBe(meId);
        expect(bolt.castableFromExileUntilTurn).toBeUndefined();
    });

    it("a grant on another player's card names the grantee by seat", () => {
        const { state, botId } = exiledBolt({}, "opp");
        named(state, BOLT).castableFromExileBy = botId;
        const { spec, rebuilt, meId, liveMoves } = roundTrip(state, botId);
        expect(entryOf(spec, BOLT).castPermission).toEqual({
            castableFromExileBy: "me",
        });
        expect(named(rebuilt, BOLT).castableFromExileBy).toBe(meId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(offers(movesWithoutPermission(spec, BOLT), BOLT)).toBe(false);
    });

    // CR 514.2 / 500.4 — the windows, and CR 118.9 / 601.2f
    // / 609.4b / 611.2b — the riders, each in the engine's own shape.
    it.each([
        ["castableFromExileUntilTurn", TURN + 2],
        ["castableFromExileUntilOwnTurn", 4],
        ["castableFromExileUntilOwnUpkeep", 4],
        ["castableFromExileFromTurn", TURN],
        ["castableFromExileFromTurn", TURN + 1],
        ["castableFromExileFromOwnTurn", 4],
        ["castableFromExileIncludesLand", true],
        ["castFromExileNotAsAdventure", true],
        ["castFromExileWithoutPayingManaCost", true],
        ["castFromExileManaSubstitution", "any-color"],
        ["castFromExileCostIncrease", { X: 2 }],
        ["castFromExileAlternativeCost", { X: 2 }],
        ["castableFromExileCondition", { kind: "your-turn" }],
        [
            "castableFromExileCondition",
            { kind: "control", filter: { subtype: ["Wizard"] } },
        ],
    ] as [keyof CardInstanceState, unknown][])(
        "`%s` (%j) comes back identical",
        (field, value) => {
            const { state, botId } = exiledBolt({ [field]: value }, "opp");
            named(state, BOLT).castableFromExileBy = botId;
            const { rebuilt } = roundTrip(state, botId);
            expect(named(rebuilt, BOLT)[field]).toEqual(value);
        }
    );

    it("the waived cost is what makes the cast payable (CR 118.9)", () => {
        const { state, botId } = board([
            { name: "Shivan Dragon", owner: "me", zone: "exile" },
        ]);
        // Seven lands short of nothing: the cast stands on the waiver.
        for (const land of state.players[0].battlefield) land.isTapped = true;
        Object.assign(named(state, "Shivan Dragon"), {
            castableFromExileBy: botId,
            castableFromExileUntilTurn: TURN,
            castFromExileWithoutPayingManaCost: true,
        });
        const { spec, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, "Shivan Dragon")).toBe(true);
        expect(
            offers(
                movesWithoutPermission(spec, "Shivan Dragon"),
                "Shivan Dragon"
            )
        ).toBe(false);
    });

    it("a grantee seated nowhere refuses by name", () => {
        const { state, botId } = exiledBolt({
            castableFromExileBy: "no-such-player",
        });
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(entryOf(spec, BOLT).castPermission).toBeUndefined();
        expect(notCaptured.map((n) => n.field)).toContain(
            "castableFromExileBy"
        );
    });
});

describe("a stored spec's permissions load tolerantly (issue #12481)", () => {
    it("the block's grant replaces a knob's set beside it", () => {
        const rebuilt = buildVerdictPosition({
            ...lowered(board([]).state, board([]).botId),
            cards: [
                {
                    name: BOLT,
                    owner: "me",
                    zone: "exile",
                    castableFromExile: true,
                    castableFromExileIncludesLand: true,
                    castPermission: { castableFromExileBy: "opp" },
                },
            ],
        });
        const bolt = named(rebuilt, BOLT);
        expect(bolt.castableFromExileBy).toBe(rebuilt.players[1].id);
        expect(bolt.castableFromExileUntilTurn).toBeUndefined();
        expect(bolt.castableFromExileIncludesLand).toBeUndefined();
    });

    const load = (castPermission: unknown) =>
        normalizeScenarioSpec({
            cards: [{ name: BOLT, owner: "me", zone: "exile", castPermission }],
        }).cards[0].castPermission;

    it.each([
        ["castableFromExileUntilTurn", "5"],
        ["castableFromExileCondition", "your-turn"],
        ["castFromExileCostIncrease", 2],
        ["castFromExileNotAsAdventure", "yes"],
        ["castableFromExileBy", "nobody"],
    ])("an exile grant whose `%s` does not read goes whole", (key, value) => {
        const grant = {
            castableFromExileBy: "me",
            castFromExileWithoutPayingManaCost: true,
            plottedOnTurn: 2,
        };
        // The designation beside it is another permission.
        expect(load({ ...grant, [key]: value })).toEqual({ plottedOnTurn: 2 });
        expect(load({ ...grant, castFromExileNotAsAdventure: false })).toEqual(
            grant
        );
    });

    it("so do a graveyard grant and a foretold card", () => {
        expect(
            load({
                castableFromGraveyardBy: "me",
                castableFromGraveyardUntilTurn: null,
            })
        ).toBeUndefined();
        expect(load({ foretold: true, foretoldOnTurn: "2" })).toBeUndefined();
    });

    it.each([
        ["cardTypes", 3],
        ["maxManaValue", "2"],
        ["oncePerTurn", "yes"],
        ["yourTurnOnly", 1],
    ])("a graveyard permission whose `%s` does not read goes whole", (k, v) => {
        const permission = { player: "me", actions: ["cast"] };
        const spec = normalizeScenarioSpec({
            cards: [],
            graveyardPlayPermissionThisTurn: [{ ...permission, [k]: v }],
        });
        expect(spec.graveyardPlayPermissionThisTurn).toBeUndefined();
    });

    it("a malformed permission goes whole, and the uses keep naming theirs", () => {
        const spec = normalizeScenarioSpec({
            cards: [
                {
                    name: BOLT,
                    owner: "me",
                    castPermission: {
                        castableFromExileBy: "nobody",
                        castableFromExileUntilTurn: "soon",
                        castFromExileManaSubstitution: "any-mana",
                        castFromExileCostIncrease: 2,
                        foretold: false,
                        unknown: 1,
                    },
                },
            ],
            graveyardPlayPermissionThisTurn: [
                { player: "me", actions: ["cast"], cardTypes: 3 },
                { player: "me", actions: ["steal"] },
                { player: "opp", actions: ["cast"], oncePerTurn: true },
            ],
            graveyardPlayPermissionUsesThisTurn: [
                { player: "me", permission: 0 },
                { player: "opp", permission: 2 },
                { player: "opp" },
            ],
            outsideGamePlaysThisTurn: { me: "many", opp: 2 },
        });
        expect(spec.cards[0].castPermission).toBeUndefined();
        expect(spec.graveyardPlayPermissionThisTurn).toEqual([
            { player: "opp", actions: ["cast"], oncePerTurn: true },
        ]);
        expect(spec.graveyardPlayPermissionUsesThisTurn).toEqual([
            { player: "opp", permission: 0 },
        ]);
        expect(spec.outsideGamePlaysThisTurn).toEqual({ opp: 2 });
    });
});

describe("a designation on a card in exile lowers (issue #12481)", () => {
    it("plotted on an earlier turn: the free cast is offered (CR 702.170d)", () => {
        const { state, botId } = exiledBolt({ plottedOnTurn: TURN - 1 });
        const { spec, rebuilt, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(entryOf(spec, BOLT).plotted).toBe(true);
        expect(named(rebuilt, BOLT).plottedOnTurn).toBe(TURN - 1);
    });

    it.each([TURN, TURN - 3])(
        "plotted on turn %i keeps its own turn (CR 702.170d)",
        (plottedOnTurn) => {
            const { state, botId } = exiledBolt({ plottedOnTurn });
            const { rebuilt, liveMoves } = roundTrip(state, botId);
            // Not castable on the turn it became plotted.
            expect(offers(liveMoves, BOLT)).toBe(plottedOnTurn < TURN);
            expect(named(rebuilt, BOLT).plottedOnTurn).toBe(plottedOnTurn);
        }
    );

    it("warped out this turn is not castable yet (CR 702.185a)", () => {
        const { state, botId } = exiledBolt({ warpExiledOnTurn: TURN });
        const { rebuilt, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(false);
        expect(named(rebuilt, BOLT).warpExiledOnTurn).toBe(TURN);
    });

    it.each([
        [TURN - 1, true],
        [TURN, false],
    ])(
        "foretold on turn %i: the cast for its foretell cost is offered: %s (CR 702.143a)",
        (turn, castable) => {
            const { state, botId } = board([
                {
                    name: FIREBALL,
                    owner: "me",
                    zone: "exile",
                    faceDownExile: true,
                },
            ]);
            makeForetold({ ...state, turn }, named(state, FIREBALL));
            const { spec, rebuilt, liveMoves } = roundTrip(state, botId);
            expect(offers(liveMoves, FIREBALL)).toBe(castable);
            const card = named(rebuilt, FIREBALL);
            expect(card.foretold).toBe(true);
            expect(card.foretoldOnTurn).toBe(turn);
            expect(card.faceDownBy).toBe("face-down-exile");
            expect(
                offers(movesWithoutPermission(spec, FIREBALL), FIREBALL)
            ).toBe(false);
        }
    );

    it("a foretell cost an effect gave comes back with it (CR 702.143d)", () => {
        const { state, botId } = exiledBolt({});
        makeForetold({ ...state, turn: TURN - 1 }, named(state, BOLT), {
            foretellCost: { R: 1 },
        });
        const { rebuilt, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(named(rebuilt, BOLT).grantedForetellCost).toEqual({ R: 1 });
    });

    it("a spell that was a foretold card stays one on the stack (CR 702.143c)", () => {
        const { state, botId } = board([], {
            stack: [{ kind: "spell", name: BOLT, controller: "opp" }],
        });
        state.stack[0].foretold = true;
        state.stack[0].grantedFlashback = { R: 1 };
        const { rebuilt } = roundTrip(state, botId);
        expect(rebuilt.stack[0].foretold).toBe(true);
        expect(rebuilt.stack[0].grantedFlashback).toEqual({ R: 1 });
    });
});

describe("a permission on a card in a graveyard lowers (issue #12481)", () => {
    function graveyardCard(name: string, grant: Partial<CardInstanceState>) {
        const fixture = board([{ name, owner: "me", zone: "graveyard" }]);
        Object.assign(named(fixture.state, name), grant);
        return fixture;
    }

    it("the per-card cast grant (CR 601.3)", () => {
        const { state, botId } = graveyardCard(BOLT, {});
        Object.assign(named(state, BOLT), {
            castableFromGraveyardBy: botId,
            castableFromGraveyardUntilTurn: TURN,
            castFromGraveyardWithoutPayingManaCost: true,
            castFromGraveyardExilesOnResolve: true,
        });
        const { spec, rebuilt, meId, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(named(rebuilt, BOLT)).toMatchObject({
            castableFromGraveyardBy: meId,
            castableFromGraveyardUntilTurn: TURN,
            castFromGraveyardWithoutPayingManaCost: true,
            castFromGraveyardExilesOnResolve: true,
        });
        expect(offers(movesWithoutPermission(spec, BOLT), BOLT)).toBe(false);
    });

    it("the per-card play grant on a land (CR 305.1)", () => {
        const { state, botId } = graveyardCard("Forest", {});
        Object.assign(named(state, "Forest"), {
            castableFromGraveyardBy: botId,
            castableFromGraveyardIncludesLand: true,
        });
        const { spec, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, "Forest")).toBe(true);
        expect(offers(movesWithoutPermission(spec, "Forest"), "Forest")).toBe(
            false
        );
    });

    it.each([
        ["a bare mana cost", { R: 1 }],
        ["a full flashback cost", { mana: { R: 1 }, life: 2 }],
    ])("a granted flashback with %s (CR 702.34a)", (_label, cost) => {
        const { state, botId } = graveyardCard(BOLT, {
            grantedFlashback: cost,
        });
        const { spec, rebuilt, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(named(rebuilt, BOLT).grantedFlashback).toEqual(cost);
        expect(offers(movesWithoutPermission(spec, BOLT), BOLT)).toBe(false);
    });

    it("the player-wide permission of this turn, source and restrictions (CR 601.3 / 514.2)", () => {
        const { state, botId, oppId } = board([
            { name: BOLT, owner: "me", zone: "graveyard" },
            { name: BEARS, owner: "me", zone: "graveyard" },
            { name: "Yawgmoth's Will", owner: "me", zone: "exile" },
        ]);
        const will = named(state, "Yawgmoth's Will");
        state.graveyardPlayPermissionThisTurn = [
            {
                playerId: botId,
                sourceId: will.id,
                actions: ["play-land", "cast"],
                cardTypes: ["Instant"],
                maxManaValue: 1,
                yourTurnOnly: true,
            },
            { playerId: oppId, sourceId: will.id, actions: ["cast"] },
        ];
        const {
            spec,
            rebuilt,
            meId,
            oppId: newOpp,
            liveMoves,
        } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        const newWill = named(rebuilt, "Yawgmoth's Will").id;
        expect(rebuilt.graveyardPlayPermissionThisTurn).toEqual([
            {
                playerId: meId,
                sourceId: newWill,
                actions: ["play-land", "cast"],
                cardTypes: ["Instant"],
                maxManaValue: 1,
                yourTurnOnly: true,
            },
            { playerId: newOpp, sourceId: newWill, actions: ["cast"] },
        ]);
        delete spec.graveyardPlayPermissionThisTurn;
        const bare = buildVerdictPosition(spec);
        expect(bare.graveyardPlayPermissionThisTurn).toBeUndefined();
        expect(offers(describedMoves(bare, bare.players[0].id), BOLT)).toBe(
            false
        );
    });

    it("a spent use of a permanent's once-per-turn permission (CR 601.3)", () => {
        const { state, botId } = board([
            { name: "Lurrus of the Dream-Den", owner: "me" },
            { name: "Savannah Lions", owner: "me", zone: "graveyard" },
        ]);
        const lurrus = named(state, "Lurrus of the Dream-Den");
        expect(offers(describedMoves(state, botId), "Savannah Lions")).toBe(
            true
        );
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: lurrus.id },
        ];
        const { rebuilt, meId, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, "Savannah Lions")).toBe(false);
        expect(rebuilt.graveyardPlayPermissionUsesThisTurn).toEqual([
            {
                playerId: meId,
                sourceId: named(rebuilt, "Lurrus of the Dream-Den").id,
            },
        ]);
    });

    it("a turn-scoped permission whose source is gone keeps its spent use", () => {
        const { state, botId } = board([
            { name: BOLT, owner: "me", zone: "graveyard" },
        ]);
        state.graveyardPlayPermissionThisTurn = [
            {
                playerId: botId,
                sourceId: "gone",
                actions: ["cast"],
                oncePerTurn: true,
            },
        ];
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: "gone" },
        ];
        const { rebuilt, liveMoves } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(false);
        const [permission] = rebuilt.graveyardPlayPermissionThisTurn!;
        expect(permission.oncePerTurn).toBe(true);
        expect(rebuilt.graveyardPlayPermissionUsesThisTurn).toEqual([
            {
                playerId: rebuilt.players[0].id,
                sourceId: permission.sourceId,
            },
        ]);
    });

    it("a use spends every permission of its gone source", () => {
        const { state, botId } = board([]);
        const grant = {
            playerId: botId,
            sourceId: "gone",
            actions: ["cast" as const],
            oncePerTurn: true,
        };
        state.graveyardPlayPermissionThisTurn = [
            { ...grant, cardTypes: ["Instant"] },
            { ...grant, cardTypes: ["Sorcery"] },
        ];
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: "gone" },
        ];
        const { rebuilt } = roundTrip(state, botId);
        const uses = rebuilt.graveyardPlayPermissionUsesThisTurn!;
        expect(
            rebuilt.graveyardPlayPermissionThisTurn!.map((p) =>
                uses.some((use) => use.sourceId === p.sourceId)
            )
        ).toEqual([true, true]);
    });

    it("a use of a face-down source refuses; one of a source gone for good is inert", () => {
        const { state, botId } = board([
            { name: BEARS, owner: "me", faceDown: true },
        ]);
        const morph = state.players[0].battlefield.find((c) => c.faceDown)!;
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: morph.id },
        ];
        const refused = specFromState(state, { mySeatId: botId });
        expect(refused.notCaptured.map((n) => n.field)).toContain(
            "graveyardPlayPermissionUsesThisTurn"
        );
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: "gone" },
        ];
        const inert = specFromState(state, { mySeatId: botId });
        expect(inert.notCaptured).toEqual([]);
        expect(inert.spec.graveyardPlayPermissionUsesThisTurn).toBeUndefined();
        expect(inert.dropped.join("\n")).toContain(
            "graveyardPlayPermissionUsesThisTurn"
        );
    });
});

describe("plays from outside the game lower (issue #12481, CR 400.11b)", () => {
    it("the plays left this turn, per seat", () => {
        const { state, botId, oppId } = board([], {
            outsideGame: [{ name: BOLT, owner: "me" }],
        });
        state.outsideGamePlaysThisTurn = { [botId]: 2, [oppId]: 1 };
        const {
            spec,
            rebuilt,
            meId,
            oppId: newOpp,
            liveMoves,
        } = roundTrip(state, botId);
        expect(offers(liveMoves, BOLT)).toBe(true);
        expect(spec.outsideGamePlaysThisTurn).toEqual({ me: 2, opp: 1 });
        expect(rebuilt.outsideGamePlaysThisTurn).toEqual({
            [meId]: 2,
            [newOpp]: 1,
        });
        delete spec.outsideGamePlaysThisTurn;
        const bare = buildVerdictPosition(spec);
        expect(offers(describedMoves(bare, bare.players[0].id), BOLT)).toBe(
            false
        );
    });

    it("a player seated nowhere refuses each game-level field by name", () => {
        const { state, botId } = board([]);
        state.outsideGamePlaysThisTurn = { nobody: 1 };
        state.graveyardPlayPermissionThisTurn = [
            { playerId: "nobody", sourceId: "x", actions: ["cast"] },
        ];
        state.graveyardPlayPermissionUsesThisTurn = [
            { playerId: "nobody", sourceId: "x" },
        ];
        const { notCaptured } = specFromState(state, { mySeatId: botId });
        expect(notCaptured.map((n) => n.field).sort()).toEqual([
            "graveyardPlayPermissionThisTurn",
            "graveyardPlayPermissionUsesThisTurn",
            "outsideGamePlaysThisTurn",
        ]);
    });

    it("the rebuild clears every one of them from the loaded game", () => {
        const { state, botId } = board([]);
        const { spec } = specFromState(state, { mySeatId: botId });
        const loaded = structuredClone(state);
        loaded.outsideGamePlaysThisTurn = { [botId]: 1 };
        loaded.graveyardPlayPermissionThisTurn = [
            { playerId: botId, sourceId: "x", actions: ["cast"] },
        ];
        loaded.graveyardPlayPermissionUsesThisTurn = [
            { playerId: botId, sourceId: "x" },
        ];
        const rebuilt = buildStateFromScenario(loaded, spec, botId);
        expect(rebuilt.outsideGamePlaysThisTurn).toBeUndefined();
        expect(rebuilt.graveyardPlayPermissionThisTurn).toBeUndefined();
        expect(rebuilt.graveyardPlayPermissionUsesThisTurn).toBeUndefined();
    });
});

describe("the prepared designation lowers (issue #12481, CR 722.3a)", () => {
    const preparedCopies = (state: GameState) =>
        state.players.flatMap((p) =>
            p.exile.filter((c) => c.preparedCopyOf !== undefined)
        );

    it("a permanent that enters prepared needs no field", () => {
        const { state, botId } = board([{ name: JADZI, owner: "me" }]);
        const { spec, rebuilt } = roundTrip(state, botId);
        expect(entryOf(spec, JADZI).prepared).toBeUndefined();
        expect(named(rebuilt, JADZI).prepared).toBe(true);
        expect(preparedCopies(rebuilt)).toHaveLength(1);
    });

    it("one that became unprepared stays unprepared, with no exiled copy (CR 722.3b)", () => {
        const { state, botId } = board([{ name: JADZI, owner: "me" }]);
        unprepare(state, named(state, JADZI));
        const { spec, rebuilt } = roundTrip(state, botId);
        expect(entryOf(spec, JADZI).prepared).toBe(false);
        expect(named(rebuilt, JADZI).prepared).toBeUndefined();
        expect(preparedCopies(rebuilt)).toHaveLength(0);
    });

    it("one an effect made prepared offers its prepare spell (CR 722.3c)", () => {
        const { state, botId } = board([{ name: PREPARER, owner: "me" }]);
        expect(becomePrepared(state, named(state, PREPARER))).toBe(true);
        const { spec, rebuilt } = roundTrip(state, botId);
        expect(entryOf(spec, PREPARER).prepared).toBe(true);
        expect(named(rebuilt, PREPARER).prepared).toBe(true);
        expect(preparedCopies(rebuilt)).toHaveLength(1);
        const bare = structuredClone(spec);
        delete entryOf(bare, PREPARER).prepared;
        const unprepared = buildVerdictPosition(bare);
        expect(
            describedMoves(unprepared, unprepared.players[0].id)
        ).not.toEqual(describedMoves(rebuilt, rebuilt.players[0].id));
    });

    it("a token copy keeps its own, in both directions (CR 707.2 / 722.3b)", () => {
        const { state, botId } = board([
            { name: JADZI, owner: "me", token: true, copyOf: JADZI },
            { name: PREPARER, owner: "me", token: true, copyOf: PREPARER },
        ]);
        unprepare(state, named(state, JADZI));
        expect(becomePrepared(state, named(state, PREPARER))).toBe(true);
        const { rebuilt } = roundTrip(state, botId);
        expect(named(rebuilt, JADZI).prepared).toBeUndefined();
        expect(named(rebuilt, PREPARER).prepared).toBe(true);
        expect(preparedCopies(rebuilt)).toHaveLength(1);
    });

    it("a designation its rebuilt permanent could not hold refuses by name", () => {
        const { state, botId } = board([{ name: BEARS, owner: "me" }]);
        named(state, BEARS).prepared = true;
        const bare = specFromState(state, { mySeatId: botId });
        expect(bare.notCaptured.map((n) => n.field)).toContain("prepared");
        expect(entryOf(bare.spec, BEARS).prepared).toBeUndefined();

        // A token that became a copy lowers as the token it was created as.
        const token = board([
            { name: PREPARER, owner: "me", token: true, copyOf: PREPARER },
        ]);
        const copy = named(token.state, PREPARER);
        expect(becomePrepared(token.state, copy)).toBe(true);
        copy.copiedFrom = named(state, BEARS).card.id as string;
        const { notCaptured } = specFromState(token.state, {
            mySeatId: token.botId,
        });
        expect(notCaptured.map((n) => n.field)).toContain("prepared");
    });

    it("`prepared` on a card with no prepare spell throws (CR 722.3a)", () => {
        expect(() =>
            board([{ name: BEARS, owner: "me", prepared: true }])
        ).toThrow(/prepared/);
    });
});

describe("a derived step half ends a lapsed permission (issue #12481, CR 514.2)", () => {
    const nextTurn: DiscriminantChange = {
        kind: "step",
        phase: "PRECOMBAT_MAIN",
        activePlayer: "opp",
    };
    const discriminant = { kind: "step" } as Parameters<
        typeof deriveRightHalfPosition
    >[1];

    function halfOf(spec: ScenarioSpec) {
        const anchor = { spec, seat: "me" as const };
        const half = deriveRightHalfPosition(anchor, discriminant, nextTurn);
        expect(pairPositionDefect(anchor, half, discriminant)).toBeNull();
        return half.spec;
    }

    function specWith(
        zone: "exile" | "graveyard",
        fields: Partial<ScenarioCard>
    ): ScenarioSpec {
        return {
            cards: [{ name: BOLT, owner: "me", zone, ...fields }],
            phase: "POSTCOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: TURN,
            turnsTaken: { me: 3, opp: 2 },
        };
    }

    it("the one-turn knob and a bound this turn reaches", () => {
        const knob = halfOf(
            specWith("exile", {
                castableFromExile: true,
                castableFromExileIncludesLand: true,
            })
        );
        expect(knob.cards[0]).toEqual({
            name: BOLT,
            owner: "me",
            zone: "exile",
        });
        const bounded = halfOf(
            specWith("exile", {
                castPermission: {
                    castableFromExileBy: "opp",
                    castableFromExileUntilTurn: TURN,
                    castFromExileWithoutPayingManaCost: true,
                    plottedOnTurn: TURN,
                },
            })
        );
        // CR 702.170d — the designation is no part of the grant.
        expect(bounded.cards[0].castPermission).toEqual({
            plottedOnTurn: TURN,
        });
    });

    it("a bound on the grantee's own turns, counted on the ended turn", () => {
        const lapsed = halfOf(
            specWith("exile", {
                castPermission: {
                    castableFromExileBy: "me",
                    castableFromExileUntilOwnTurn: 3,
                },
            })
        );
        expect(lapsed.cards[0].castPermission).toBeUndefined();
        const standing = {
            castableFromExileBy: "me" as const,
            castableFromExileUntilOwnTurn: 4,
        };
        expect(
            halfOf(specWith("exile", { castPermission: standing })).cards[0]
                .castPermission
        ).toEqual(standing);
    });

    it("a bound on the grantee's next upkeep, as that upkeep begins (CR 500.4)", () => {
        const granted = (by: "me" | "opp") =>
            halfOf(
                specWith("exile", {
                    castPermission: {
                        castableFromExileBy: by,
                        castableFromExileUntilOwnUpkeep: by === "me" ? 4 : 3,
                    },
                })
            ).cards[0].castPermission;
        expect(granted("opp")).toBeUndefined();
        expect(granted("me")).toBeDefined();
    });

    it("the graveyard grant, the granted flashback and the turn-scoped ledgers", () => {
        const half = halfOf({
            ...specWith("graveyard", {
                castPermission: {
                    castableFromGraveyardBy: "me",
                    castableFromGraveyardUntilTurn: TURN,
                    castFromGraveyardWithoutPayingManaCost: true,
                    grantedFlashback: { R: 1 },
                },
            }),
            graveyardPlayPermissionThisTurn: [
                { player: "me", actions: ["cast"] },
            ],
            graveyardPlayPermissionUsesThisTurn: [
                { player: "me", permission: 0 },
            ],
            outsideGamePlaysThisTurn: { me: 1 },
        });
        expect(half.cards[0].castPermission).toBeUndefined();
        expect(half.graveyardPlayPermissionThisTurn).toBeUndefined();
        expect(half.graveyardPlayPermissionUsesThisTurn).toBeUndefined();
        expect(half.outsideGamePlaysThisTurn).toBeUndefined();
    });

    it("a knob counting from its own turn is written as the turn it names", () => {
        const half = halfOf(
            specWith("exile", { plotted: true, warpExiled: true })
        );
        expect(half.cards[0]).toEqual({
            name: BOLT,
            owner: "me",
            zone: "exile",
            castPermission: {
                plottedOnTurn: TURN - 1,
                warpExiledOnTurn: TURN - 1,
            },
        });
    });

    it("two captured halves agree on a grant one writes as a knob", () => {
        const anchor = {
            seat: "me" as const,
            spec: specWith("exile", {
                castPermission: {
                    castableFromExileBy: "me",
                    castableFromExileUntilTurn: TURN + 1,
                },
            }),
        };
        const derived = deriveRightHalfPosition(anchor, discriminant, nextTurn);
        const captured = structuredClone(derived);
        delete captured.spec.cards[0].castPermission;
        // A grant the later half alone holds still differs.
        expect(
            pairPositionDefect(anchor, captured, discriminant)
        ).not.toBeNull();
        captured.spec.cards[0].castableFromExile = true;
        expect(pairPositionDefect(anchor, captured, discriminant)).toBeNull();
    });

    it("an open-ended grant stands", () => {
        const castPermission = { castableFromExileBy: "me" as const };
        expect(
            halfOf(specWith("exile", { castPermission })).cards[0]
                .castPermission
        ).toEqual(castPermission);
    });
});
