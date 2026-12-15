// Issue #12482 — a Bot decision on a board where a resolved effect left a rule
// about who must or cannot attack or block lowers with it instead of refusing
// `state-not-captured`. Each changes the legal declarations (CR 508.1c /
// 508.1d / 509.1b / 509.1c), so none is inert:
//
//  - on the card, `ScenarioCard.combatRules`: the attack and block
//    requirements, the "can't" restrictions, the evasion granted to an
//    attacker and the extra blocks, an attacker it must block by zone
//    reference;
//  - on the game, `spec.combatRules`: the mass requirement and restrictions,
//    the pile restrictions and who declares this combat's blocks, every player
//    by seat.
//
// Every field comes back the same through `specFromState` → stored document →
// `buildStateFromScenario`, with the candidate list equal to the live one.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import {
    getBlockDeclarerId,
    getMaxBlockTargets,
    getRequiredBlockerAssignments,
    isRequiredAttacker,
    pinnedAttackDefenderOf,
} from "../../combat";
import type { CardInstanceState, GameState } from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioCardCombatRules,
    type ScenarioCombatRules,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";
const WALL = "Wall of Stone";
const LIONS = "Savannah Lions";
const OGRE = "Gray Ogre";

type Board = { state: GameState; botId: string; oppId: string };

function board(spec: Partial<ScenarioSpec> & Pick<ScenarioSpec, "cards">) {
    const state = buildBladeState({
        label: "combat-rule lowering fixture",
        spec: { turn: 5, landCount: 0, libraryCount: 20, ...spec },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id, oppId: state.players[1].id };
}

/** `me` declares attackers with Bears, a Giant and a defender Wall. */
const attackBoard = (): Board =>
    board({
        cards: [
            { name: BEARS, owner: "me" },
            { name: GIANT, owner: "me" },
            { name: WALL, owner: "me" },
            { name: LIONS, owner: "opp" },
        ],
        phase: "DECLARE_ATTACKERS",
        activePlayer: "me",
        priority: "me",
        combat: { attackers: [], confirmed: false },
    });

/** `me` declares blockers with Bears and a Giant against Lions and an Ogre. */
const blockBoard = (): Board =>
    board({
        cards: [
            { name: BEARS, owner: "me" },
            { name: GIANT, owner: "me" },
            { name: LIONS, owner: "opp" },
            { name: OGRE, owner: "opp" },
        ],
        phase: "DECLARE_BLOCKERS",
        activePlayer: "opp",
        priority: "opp",
        combat: {
            attackers: [LIONS, OGRE],
            confirmed: true,
            blockersConfirmed: false,
        },
    });

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The lowering the verdict pipeline runs, refusing loudly. A rule that leaves
 *  one legal declaration ("creatures can't attack") poses no decision, which
 *  the pipeline refuses on its own ground: the spec is read off the same
 *  `specFromState`, with nothing uncaptured. */
function lowered(state: GameState, botId: string): ScenarioSpec {
    if (candidateMoves(state, botId).length === 1) {
        const { spec, notCaptured } = specFromState(structuredClone(state), {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        return spec;
    }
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

const cardRules = (
    spec: ScenarioSpec,
    name: string
): ScenarioCardCombatRules | undefined =>
    spec.cards.find((c) => c.name === name)?.combatRules;

/** The card fields whose value names no other object, so the live value comes
 *  back verbatim. `moves` is how the field changes the Bot's candidates:
 *  `false` where the engine folds it in at confirmation instead. */
const CARD_RULES: {
    field: keyof CardInstanceState & keyof ScenarioCardCombatRules;
    on: string;
    value: unknown;
    board: () => Board;
    moves: boolean;
}[] = [
    // CR 508.1d — Nettling Imp.
    {
        field: "mustAttackThisTurn",
        on: BEARS,
        value: true,
        board: attackBoard,
        moves: true,
    },
    // CR 702.3b — "can attack as though it didn't have defender".
    {
        field: "canAttackDespiteDefenderThisTurn",
        on: WALL,
        value: true,
        board: attackBoard,
        moves: true,
    },
    // CR 508.1c — Fight or Flight's unchosen pile.
    {
        field: "cantAttackThisTurn",
        on: BEARS,
        value: true,
        board: attackBoard,
        moves: true,
    },
    // CR 509.1b — Ydwen Efreet's lost flip.
    {
        field: "cantBlockThisTurn",
        on: BEARS,
        value: true,
        board: blockBoard,
        moves: true,
    },
    // CR 509.1a — a multi-block grant.
    {
        field: "canBlockAdditional",
        on: BEARS,
        value: 999,
        board: blockBoard,
        moves: false,
    },
    // CR 509.1c — Blaze of Glory.
    {
        field: "mustBlockAllThisTurn",
        on: BEARS,
        value: true,
        board: blockBoard,
        moves: false,
    },
    // CR 509.1b — Tawnos's Wand.
    {
        field: "cantBeBlockedThisTurn",
        on: LIONS,
        value: true,
        board: blockBoard,
        moves: true,
    },
    // CR 509.1b — Tower of Coireall's shape.
    {
        field: "cantBeBlockedBySubtypesThisTurn",
        on: LIONS,
        value: ["Wall", "Bear"],
        board: blockBoard,
        moves: true,
    },
    // CR 509.1b — Gingerbrute's shape, two cumulative filters.
    {
        field: "cantBeBlockedExceptByThisTurn",
        on: LIONS,
        value: [
            { subtypes: "Giant" },
            { types: ["Creature"], powerAtLeast: 2 },
        ],
        board: blockBoard,
        moves: true,
    },
];

describe("combat requirements and restrictions on a creature lower (issue #12482)", () => {
    it.each(CARD_RULES)(
        "$field on $on comes back identical",
        ({ field, on, value, board: make, moves }) => {
            const bare = make();
            const live = make();
            (named(live.state, on) as Record<string, unknown>)[field] = value;
            const { spec, rebuilt } = roundTrip(live);
            expect(cardRules(spec, on)).toEqual({ [field]: value });
            expect(named(rebuilt, on)[field]).toEqual(value);
            // The field is what the candidates differ by, not decoration.
            const differs =
                JSON.stringify(describedMoves(live.state, live.botId)) !==
                JSON.stringify(describedMoves(bare.state, bare.botId));
            expect(differs).toBe(moves);
        }
    );

    it("a creature that can't block this turn is left out of the rebuilt block candidates (CR 509.1b)", () => {
        const live = blockBoard();
        named(live.state, BEARS).cantBlockThisTurn = true;
        const { rebuilt } = roundTrip(live);
        const blocks = describedMoves(rebuilt, rebuilt.players[0].id);
        expect(blocks.some((m) => m.includes(GIANT))).toBe(true);
        expect(blocks.some((m) => m.includes(BEARS))).toBe(false);
    });

    it("the extra blocks reach the rebuilt creature's block limit (CR 509.1a)", () => {
        const live = blockBoard();
        named(live.state, BEARS).canBlockAdditional = 1;
        const { rebuilt } = roundTrip(live);
        expect(getMaxBlockTargets(named(rebuilt, BEARS))).toBe(2);
    });

    it.each([
        "mustBlockAttackersThisTurn",
        "mustBlockAttackersThisCombat",
    ] as const)(
        "%s lowers the attacker as a zone reference (CR 509.1c / 702.39a)",
        (field) => {
            const live = blockBoard();
            named(live.state, BEARS)[field] = [named(live.state, OGRE).id];
            const { spec, rebuilt } = roundTrip(live);
            expect(cardRules(spec, BEARS)).toEqual({
                [field]: [{ zone: "battlefield", name: OGRE, seat: "opp" }],
            });
            const ogre = named(rebuilt, OGRE);
            expect(named(rebuilt, BEARS)[field]).toEqual([ogre.id]);
            expect(
                getRequiredBlockerAssignments(
                    rebuilt.players[1].battlefield,
                    rebuilt.players[0].battlefield,
                    rebuilt.combat!.attackerIds,
                    {},
                    rebuilt
                )
            ).toEqual({ [named(rebuilt, BEARS).id]: [ogre.id] });
        }
    );

    it("a required attacker in no zone of the game binds nothing and is left out (CR 111.7)", () => {
        const live = blockBoard();
        named(live.state, BEARS).mustBlockAttackersThisTurn = [
            "inst-ceased",
            named(live.state, OGRE).id,
        ];
        const { spec } = roundTrip(live);
        expect(cardRules(spec, BEARS)?.mustBlockAttackersThisTurn).toEqual([
            { zone: "battlefield", name: OGRE, seat: "opp" },
        ]);
    });

    it("a required attacker the spec cannot name refuses by name", () => {
        const { state, botId, oppId } = blockBoard();
        const library = state.players.find((p) => p.id === oppId)!.library;
        named(state, BEARS).mustBlockAttackersThisTurn = [library[0].id];
        expect(uncaptured(state, botId)).toContain(
            "mustBlockAttackersThisTurn"
        );
    });

    it("the granted attack requirements lower in order, with duration and pinned player by seat (CR 508.1d / 611.2a)", () => {
        const live = attackBoard();
        named(live.state, BEARS).grantedAttackRequirements = [
            { seq: 40 },
            {
                seq: 41,
                duration: { phase: "end-of-turn", playerId: live.botId },
                defenderId: live.oppId,
            },
        ];
        const { spec, rebuilt } = roundTrip(live);
        expect(cardRules(spec, BEARS)).toEqual({
            grantedAttackRequirements: [
                {},
                {
                    duration: { phase: "end-of-turn", player: "me" },
                    defender: "opp",
                },
            ],
        });
        const [meId, oppId] = rebuilt.players.map((p) => p.id);
        const bears = named(rebuilt, BEARS);
        const grants = bears.grantedAttackRequirements!;
        expect(grants.map(({ seq: _seq, ...rest }) => rest)).toEqual([
            {},
            {
                duration: { phase: "end-of-turn", playerId: meId },
                defenderId: oppId,
            },
        ]);
        expect(isRequiredAttacker(bears, rebuilt)).toBe(true);
        expect(pinnedAttackDefenderOf(bears, rebuilt)).toBe(oppId);
    });

    it("an attack requirement pinned to an unseated player refuses by name", () => {
        const { state, botId } = attackBoard();
        named(state, BEARS).grantedAttackRequirements = [
            { seq: 1, defenderId: "no-such-player" },
        ];
        expect(uncaptured(state, botId)).toContain("grantedAttackRequirements");
    });

    it("a token's combat rules come back on the token (CR 111.1)", () => {
        const live = board({
            cards: [
                { name: "Goblin", owner: "me", token: true },
                { name: GIANT, owner: "me" },
                { name: LIONS, owner: "opp" },
            ],
            phase: "DECLARE_BLOCKERS",
            activePlayer: "opp",
            priority: "opp",
            combat: {
                attackers: [LIONS],
                confirmed: true,
                blockersConfirmed: false,
            },
        });
        const token = (s: GameState) =>
            s.players[0].battlefield.find((c) => c.isToken)!;
        token(live.state).cantBlockThisTurn = true;
        const { rebuilt } = roundTrip(live);
        expect(token(rebuilt).cantBlockThisTurn).toBe(true);
    });

    it("a stored grant or filter list with an unreadable row is dropped whole, never widened", () => {
        const spec = normalizeScenarioSpec({
            cards: [
                {
                    name: BEARS,
                    owner: "me",
                    combatRules: {
                        grantedAttackRequirements: [
                            { duration: { phase: "no-such-step" } },
                        ],
                        cantBeBlockedExceptByThisTurn: [
                            { subtypes: "Giant" },
                            "flying",
                        ],
                    },
                },
            ],
        });
        expect(spec.cards[0].combatRules).toBeUndefined();
    });

    it("an evasion filter naming an instance id refuses by name", () => {
        const { state, botId } = blockBoard();
        named(state, LIONS).cantBeBlockedExceptByThisTurn = [
            { any: [{ instanceIds: [named(state, GIANT).id] }] },
        ];
        expect(uncaptured(state, botId)).toContain(
            "cantBeBlockedExceptByThisTurn"
        );
    });
});

/** The game fields, each with what the spec says and what the engine reads
 *  back on the rebuilt board. */
const GAME_RULES: {
    field: keyof GameState & keyof ScenarioCombatRules;
    arm: (b: Board) => void;
    spec: ScenarioCombatRules;
    back: (rebuilt: GameState) => unknown;
    board: () => Board;
    moves: boolean;
}[] = [
    {
        // CR 508.1d — Siren's Call.
        field: "allCreaturesMustAttack",
        arm: ({ state, botId }) => {
            state.allCreaturesMustAttack = botId;
        },
        spec: { allCreaturesMustAttack: "me" },
        back: (s) => s.players[0].id,
        board: attackBoard,
        moves: false,
    },
    {
        // CR 508.1c / 611.2c — Orim's Chant.
        field: "cantAttackThisTurn",
        arm: ({ state }) => {
            state.cantAttackThisTurn = true;
        },
        spec: { cantAttackThisTurn: true },
        back: () => true,
        board: attackBoard,
        moves: true,
    },
    {
        // CR 508.1c — Island Sanctuary.
        field: "playerAttackRequirements",
        arm: ({ state, oppId }) => {
            state.playerAttackRequirements = oppId;
        },
        spec: { playerAttackRequirements: "opp" },
        back: (s) => s.players[1].id,
        board: attackBoard,
        moves: true,
    },
    {
        // CR 509.1b / 611.2c — Chaos.
        field: "allCreaturesCantBlockThisTurn",
        arm: ({ state }) => {
            state.allCreaturesCantBlockThisTurn = true;
        },
        spec: { allCreaturesCantBlockThisTurn: true },
        back: () => true,
        board: blockBoard,
        moves: true,
    },
    {
        // CR 509.1b — Raging River's piles.
        field: "combatBlockRestrictions",
        arm: ({ state }) => {
            state.combatBlockRestrictions = [
                {
                    attackerId: named(state, LIONS).id,
                    allowedPileLabel: "left",
                },
            ];
        },
        spec: {
            combatBlockRestrictions: [
                {
                    attacker: { zone: "battlefield", name: LIONS, seat: "opp" },
                    allowedPileLabel: "left",
                },
            ],
        },
        back: (s) => [
            { attackerId: named(s, LIONS).id, allowedPileLabel: "left" },
        ],
        board: blockBoard,
        moves: true,
    },
    {
        // CR 509.1 — Melee.
        field: "blocksDeclaredByAttacker",
        arm: ({ state }) => {
            state.blocksDeclaredByAttacker = true;
        },
        spec: { blocksDeclaredByAttacker: true },
        back: () => true,
        board: blockBoard,
        moves: false,
    },
    {
        // CR 509.1 — Camouflage.
        field: "blocksPredeterminedThisCombat",
        arm: ({ state }) => {
            state.blocksPredeterminedThisCombat = true;
        },
        spec: { blocksPredeterminedThisCombat: true },
        back: () => true,
        board: blockBoard,
        moves: false,
    },
];

describe("combat requirements and restrictions on the game lower (issue #12482)", () => {
    it.each(GAME_RULES)(
        "$field comes back identical",
        ({ field, arm, spec: expected, back, board: make, moves }) => {
            const bare = make();
            const live = make();
            arm(live);
            const { spec, rebuilt } = roundTrip(live);
            expect(spec.combatRules).toEqual(expected);
            expect(rebuilt[field]).toEqual(back(rebuilt));
            const differs =
                JSON.stringify(describedMoves(live.state, live.botId)) !==
                JSON.stringify(describedMoves(bare.state, bare.botId));
            expect(differs).toBe(moves);
        }
    );

    it("the mass attack requirement binds the rebuilt creatures (CR 508.1d)", () => {
        const live = attackBoard();
        live.state.allCreaturesMustAttack = live.botId;
        const { rebuilt } = roundTrip(live);
        expect(isRequiredAttacker(named(rebuilt, BEARS), rebuilt)).toBe(true);
    });

    it("the attacking player declares the rebuilt combat's blocks (CR 509.1)", () => {
        const live = blockBoard();
        live.state.blocksDeclaredByAttacker = true;
        const { rebuilt } = roundTrip(live);
        expect(getBlockDeclarerId(rebuilt)).toBe(rebuilt.players[1].id);
    });

    it("a pile restriction on an attacker gone from the game is left out (CR 111.7)", () => {
        const live = blockBoard();
        live.state.combatBlockRestrictions = [
            { attackerId: "inst-ceased", allowedPileLabel: "right" },
        ];
        const { spec } = roundTrip(live);
        expect(spec.combatRules).toBeUndefined();
    });

    it("a pile restriction on an attacker the spec cannot name refuses by name", () => {
        const { state, botId, oppId } = blockBoard();
        const library = state.players.find((p) => p.id === oppId)!.library;
        state.combatBlockRestrictions = [
            { attackerId: library[0].id, allowedPileLabel: "right" },
        ];
        expect(uncaptured(state, botId)).toContain("combatBlockRestrictions");
    });

    it.each(["allCreaturesMustAttack", "playerAttackRequirements"] as const)(
        "%s naming an unseated player refuses by name",
        (field) => {
            const { state, botId } = attackBoard();
            state[field] = "no-such-player";
            expect(uncaptured(state, botId)).toContain(field);
        }
    );

    it("the rebuild clears every one of them from the loaded game", () => {
        const { state, botId } = attackBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const loaded = blockBoard();
        for (const row of GAME_RULES) row.arm(loaded);
        const rebuilt = buildStateFromScenario(
            loaded.state,
            spec,
            loaded.botId
        );
        for (const row of GAME_RULES) {
            expect(rebuilt[row.field], row.field).toBeUndefined();
        }
    });
});

describe("a step Discriminant ends the combat rules its boundary ends (issue #12482)", () => {
    const anchor = (): ScenarioSpec => ({
        cards: [
            {
                name: BEARS,
                owner: "me",
                combatRules: {
                    cantBlockThisTurn: true,
                    mustBlockAttackersThisCombat: [
                        { zone: "battlefield", name: LIONS, seat: "opp" },
                    ],
                    grantedAttackRequirements: [
                        {},
                        { duration: { phase: "end-of-turn" } },
                        { duration: { phase: "end-of-turn", skip: 1 } },
                        { duration: { phase: "end-of-combat" } },
                        { duration: { phase: "end-of-turn", player: "me" } },
                    ],
                },
            },
            {
                name: GIANT,
                owner: "me",
                combatRules: { mustAttackThisTurn: true },
            },
            { name: LIONS, owner: "opp" },
        ],
        phase: "DECLARE_BLOCKERS",
        activePlayer: "opp",
        priority: "me",
        combatRules: {
            allCreaturesCantBlockThisTurn: true,
            blocksDeclaredByAttacker: true,
            playerAttackRequirements: "me",
        },
    });
    const step = (phase: "POSTCOMBAT_MAIN", activePlayer: "me" | "opp") =>
        deriveRightHalfPosition(
            { spec: anchor(), seat: "me" },
            { kind: "step", detail: "another step" },
            { kind: "step", phase, activePlayer }
        ).spec;

    it("a later step of the same turn ends only the combat's own rules (CR 511.3)", () => {
        const spec = step("POSTCOMBAT_MAIN", "opp");
        expect(spec.combatRules).toEqual({
            allCreaturesCantBlockThisTurn: true,
            playerAttackRequirements: "me",
        });
        const bears = cardRules(spec, BEARS)!;
        expect(bears.mustBlockAttackersThisCombat).toBeUndefined();
        expect(bears.cantBlockThisTurn).toBe(true);
        // CR 511.2 — the requirement granted until end of combat ends too.
        expect(bears.grantedAttackRequirements).toEqual([
            {},
            { duration: { phase: "end-of-turn" } },
            { duration: { phase: "end-of-turn", skip: 1 } },
            { duration: { phase: "end-of-turn", player: "me" } },
        ]);
    });

    it("the next turn ends every this-turn rule and the new holder's own protection (CR 514.2)", () => {
        const spec = step("POSTCOMBAT_MAIN", "me");
        expect(spec.combatRules).toBeUndefined();
        expect(cardRules(spec, GIANT)).toBeUndefined();
        // An indefinite grant stays, one that skips this boundary counts it
        // down, and one waiting for the other player's turn is untouched.
        expect(cardRules(spec, BEARS)).toEqual({
            grantedAttackRequirements: [
                {},
                { duration: { phase: "end-of-turn" } },
                { duration: { phase: "end-of-turn", player: "me" } },
            ],
        });
    });
});
