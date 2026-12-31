// The verdict lowering declares the stack (issue #3514, PRD #3397, ADR 0127).
//
// Every LIVE position here is built by the ENGINE — the blade builder walks a
// quiet board forward through the real cast / activation pipeline, or a move
// the production enumerator offered is applied through `applyMoveInSearch` —
// never a hand-written stack item. A hand-built stack can describe an object
// no game could have put there, and a round trip asserted against one proves
// nothing about the positions this slice exists to make judgeable.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { applyBladeSetup } from "../blade/setup";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import {
    stackFingerprint,
    stackRebuildMismatch,
    type SeatOf,
} from "../verdicts/stackFingerprint";
import { applyMoveInSearch } from "../../search";
import { tryAutoCommitPendingCast } from "../../../game";
import { getCardByName } from "../../../cards";
import {
    getDefinition,
    withTemporaryDefinition,
} from "../../../cards/registry";
import { isDepartedCombatantId, resolveTopOfStack } from "../../state";
import { COMBAT_DROPPED_PREFIX, specFromState } from "../../scenarioBuilder";
import { combatPartnerIds, findCardInAnyZone } from "../../lookup";
import { normalizeScenarioSpec } from "../../../debugScenarioSpec";
import { getEffectivePower, getEffectiveToughness } from "../../layers";
import { describeMove } from "../../describeMove";
import { projectPublicState } from "../../../gameProjections";
import { compactState, expandState } from "../../serialize";
import { projectedToGameState } from "../stateAdapter";
import type { BladeSetupStep } from "../blade/types";
import type { CardInstanceState, GameState, StackItem } from "../../state";
import type {
    ExpandedCardDefinition,
    EffectOp,
    TriggeredAbility,
} from "../../../cards/types";
import type {
    ScenarioSpec,
    ScenarioTriggerEvent,
} from "../../../debugScenarioSpec";

function engineBuilt(spec: ScenarioSpec, setup: BladeSetupStep[]): GameState {
    return buildBladeState({
        label: "verdict stack lowering fixture",
        spec,
        setup,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

function seatsOf(state: GameState, botId: string): SeatOf {
    return (playerId) =>
        playerId === botId
            ? "me"
            : state.players.some((p) => p.id === playerId)
              ? "opp"
              : null;
}

/** Lower `state` from `botId`'s seat, naming the Bot's pick as the first
 *  candidate — any candidate the live position offers is a legitimate pick. */
function lower(state: GameState, botId: string) {
    withoutUncapturedState(state);
    const [first] = candidateMoves(state, botId);
    return lowerDecision(state, botId, describeMove(first, state));
}

/** The acceptance assertion: a candidate list, not a refusal, AND the rebuilt
 *  stack matches the live one on seat, name, kind, targets and `x`. */
function expectJudgeable(state: GameState, botId: string): void {
    const outcome = lower(state, botId);
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    expect(outcome.lowered.candidates.length).toBeGreaterThan(1);
    expect(outcome.lowered.spec.stack?.length).toBe(state.stack.length);
    const rebuilt = buildVerdictPosition(outcome.lowered.spec);
    const rebuiltBot = rebuilt.players[0].id;
    expect(stackFingerprint(rebuilt, seatsOf(rebuilt, rebuiltBot))).toEqual(
        stackFingerprint(state, seatsOf(state, botId))
    );
}

/** The opponent casts Powder Keg on their own turn; the Bot, holding a Bolt,
 *  decides whether to respond. */
function powderKegPosition(): { state: GameState; botId: string } {
    const state = engineBuilt(
        {
            cards: [
                { name: "Powder Keg", owner: "opp", zone: "hand" },
                { name: "Mountain", owner: "opp", count: 2 },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        },
        [{ kind: "cast", card: "Powder Keg", by: "opp" }]
    );
    return { state, botId: state.players[0].id };
}

describe("the verdict lowering declares the stack (issue #3514)", () => {
    it("judges the Bot's response to the opponent's cast — [opp Powder Keg spell]", () => {
        const { state, botId } = powderKegPosition();
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            "opp Powder Keg spell targets[] x=-",
        ]);
        expectJudgeable(state, botId);
    });

    it("judges a decision over the Bot's own targeted activation and the opponent's answer — [me Rishadan Port ability | opp Impulse spell]", () => {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Rishadan Port", owner: "me" },
                    { name: "Mountain", owner: "me", count: 2 },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    { name: "Island", owner: "opp" },
                    { name: "Swamp", owner: "opp" },
                    { name: "Impulse", owner: "opp", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 0,
                libraryCount: 20,
            },
            [
                {
                    kind: "activate",
                    card: "Rishadan Port",
                    ability: "rishadan-port-ability-2",
                    controller: "me",
                    target: "Swamp",
                },
                { kind: "cast", card: "Impulse", by: "opp" },
            ]
        );
        const botId = state.players[0].id;
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            "me Rishadan Port ability:rishadan-port-ability-2 targets[permanent:opp Swamp {tapped}] x=-",
            "opp Impulse spell targets[] x=-",
        ]);
        expectJudgeable(state, botId);
    });
});

describe("the stack fingerprint sees what the lowering did not write (issue #3514)", () => {
    /** Two Grizzly Bears on the Bot's side — the SECOND one damaged — and the
     *  opponent's Bolt pointed at the damaged one. Cast through the production
     *  enumerator by instance id, so the target is the engine's, not a name
     *  resolved by a builder. The Bot holds a Bolt of its own, so it has a real
     *  decision. */
    function duplicateNameTarget(): { state: GameState; botId: string } {
        const state = buildVerdictPosition({
            cards: [
                { name: "Grizzly Bears", owner: "me" },
                { name: "Grizzly Bears", owner: "me", damageMarked: 1 },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "opp" },
                { name: "Lightning Bolt", owner: "opp", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        });
        const [bot, opp] = state.players;
        const damaged = bot.battlefield.find((c) => c.damageMarked === 1);
        expect(damaged).toBeDefined();
        const cast = candidateMoves(state, opp.id).find(
            (move) =>
                move.kind === "cast-spell" &&
                move.targets.length === 1 &&
                move.targets[0].id === damaged!.id
        );
        expect(cast).toBeDefined();
        applyMoveInSearch(state, opp.id, cast!);
        expect(state.stack).toHaveLength(1);
        return { state, botId: bot.id };
    }

    it("names the target's damage, so the damaged Bear is not the undamaged one", () => {
        const { state, botId } = duplicateNameTarget();
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            "opp Lightning Bolt spell targets[permanent:me Grizzly Bears {damage=1}] x=-",
        ]);
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild whose duplicate-name target resolved to the WRONG instance", () => {
        const { state, botId } = duplicateNameTarget();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltBot = rebuilt.players[0];
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuiltBot.id);
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toBe(null);

        // The builder's failure mode, reproduced: the spell pointed at the
        // other same-named permanent. Seat, name, kind, the candidate list —
        // all identical; only the target's observable facts differ.
        const targeted = rebuiltBot.battlefield.find(
            (c) => c.id === rebuilt.stack[0].targets?.[0]?.id
        );
        expect(targeted?.damageMarked).toBe(1);
        const undamaged = rebuiltBot.battlefield.find(
            (c) =>
                c.id !== targeted!.id &&
                (c.card as { id?: string }).id ===
                    (targeted!.card as { id?: string }).id
        );
        expect(undamaged).toBeDefined();
        (rebuilt.stack[0] as StackItem).targets = [
            { type: "permanent", id: undamaged!.id },
        ];
        const mismatch = stackRebuildMismatch(
            state,
            liveSeats,
            rebuilt,
            rebuiltSeats
        );
        expect(mismatch).not.toBe(null);
        expect(mismatch).toContain("damage=1");
        expect(mismatch).toContain("stack index 0");
    });
});

describe("an impended spell on the stack is judgeable (CR 702.176a, issue #10405)", () => {
    /** The reported position: the opponent casts Overlord of the Balemurk for
     *  its impending cost ({1}{B}) through the production enumerator; the Bot,
     *  holding a Bolt, decides whether to respond. */
    function impendedOverlord(): { state: GameState; botId: string } {
        const state = buildVerdictPosition({
            cards: [
                {
                    name: "Overlord of the Balemurk",
                    owner: "opp",
                    zone: "hand",
                },
                { name: "Swamp", owner: "opp", count: 2 },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        });
        const [bot, opp] = state.players;
        const cast = candidateMoves(state, opp.id).find(
            (move) =>
                move.kind === "cast-spell" &&
                move.alternativeCostId === "impending"
        );
        expect(cast).toBeDefined();
        applyMoveInSearch(state, opp.id, cast!);
        expect(state.stack.map((item) => item.impended)).toEqual([true]);
        return { state, botId: bot.id };
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the mode", () => {
        const { state, botId } = impendedOverlord();
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            "opp Overlord of the Balemurk spell targets[] x=- mode=impended",
        ]);
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild that LOST the cast-mode flag", () => {
        const { state, botId } = impendedOverlord();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toBe(null);

        delete (rebuilt.stack[0] as StackItem).impended;
        const mismatch = stackRebuildMismatch(
            state,
            liveSeats,
            rebuilt,
            rebuiltSeats
        );
        expect(mismatch).toContain("mode=impended");
        expect(mismatch).toContain("stack index 0");
    });
});

describe("an evoked Solitude's cost-payment record lowers (CR 607.2q / 608.2h, issue #10906)", () => {
    /** The reported position: the opponent casts Solitude for its evoke cost,
     *  exiling Swords to Plowshares from hand, through the REAL cast commit
     *  (`tryAutoCommitPendingCast`), which stamps `castExiledCardIds` and the
     *  exiled card's `additionalSacrificeSnapshot`; the Bot, holding a Bolt,
     *  decides whether to respond. */
    function evokedSolitude(): { state: GameState; botId: string } {
        const state = buildVerdictPosition({
            cards: [
                { name: "Solitude", owner: "opp", zone: "hand" },
                { name: "Swords to Plowshares", owner: "opp", zone: "hand" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        });
        const [bot, opp] = state.players;
        const solitude = opp.hand.find(
            (c) => c.card.id === getCardByName("Solitude").id
        )!;
        const swords = opp.hand.find(
            (c) => c.card.id === getCardByName("Swords to Plowshares").id
        )!;
        state.priorityPlayerId = opp.id;
        state.pendingCast = {
            playerId: opp.id,
            cardInstanceId: solitude.id,
            manaCost: {},
            tappedLandIds: [],
            evoked: true,
            alternativeCostHandChoice: {
                action: "exile",
                requirements: [{ filter: { color: "W" }, count: 1 }],
                excludeInstanceId: solitude.id,
                pickedCardIds: [swords.id],
            },
        };
        expect(tryAutoCommitPendingCast(state, opp.id)).not.toBeNull();
        expect(state.stack[0].castExiledCardIds).toEqual([swords.id]);
        expect(state.stack[0].additionalSacrificeSnapshot?.cardInstanceId).toBe(
            swords.id
        );
        // CR 117.3c — the caster holds priority after casting; it passes.
        state.priorityPlayerId = bot.id;
        return { state, botId: bot.id };
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the record", () => {
        const { state, botId } = evokedSolitude();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain("mode=evoked");
        expect(line).toContain("exiled[exile:opp Swords to Plowshares]");
        expect(line).toContain("lki{");
        expectJudgeable(state, botId);
    });

    it("rebuilds the exiled card as the REBUILT instance in exile, and the same snapshot", () => {
        const { state, botId } = evokedSolitude();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltSwords = rebuilt.players[1].exile.find(
            (c) => c.card.id === getCardByName("Swords to Plowshares").id
        );
        expect(rebuiltSwords).toBeDefined();
        const item = rebuilt.stack[0];
        expect(item.castExiledCardIds).toEqual([rebuiltSwords!.id]);
        const { cardInstanceId: liveId, ...liveValues } =
            state.stack[0].additionalSacrificeSnapshot!;
        const { cardInstanceId: rebuiltId, ...rebuiltValues } =
            item.additionalSacrificeSnapshot!;
        expect(liveId).toBeDefined();
        expect(rebuiltId).toBe(rebuiltSwords!.id);
        expect(rebuiltValues).toEqual(liveValues);
    });

    it("refuses a rebuild that LOST the exiled card or the snapshot", () => {
        const { state, botId } = evokedSolitude();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const liveSeats = seatsOf(state, botId);
        for (const key of [
            "castExiledCardIds",
            "additionalSacrificeSnapshot",
        ] as const) {
            const rebuilt = buildVerdictPosition(outcome.lowered.spec);
            const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
            ).toBe(null);
            delete (rebuilt.stack[0] as StackItem)[key];
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats),
                key
            ).toContain("stack index 0");
        }
    });
});

describe("a kicked spell's payment records lower (CR 702.33, issue #12196)", () => {
    /** The Bot casts Thornscape Battlemage kicked with its {R} kicker through
     *  the real cast pipeline; the opponent, holding a Bolt, decides whether
     *  to respond. The cast commit writes the spell's `kickerPayments`. */
    function kickedBattlemageOnTheStack(): { state: GameState; botId: string } {
        const state = engineBuilt(
            {
                cards: [
                    {
                        name: "Thornscape Battlemage",
                        owner: "me",
                        zone: "hand",
                    },
                    { name: "Forest", owner: "me" },
                    { name: "Mountain", owner: "me", count: 3 },
                    { name: "Mountain", owner: "opp" },
                    { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                landCount: 0,
                libraryCount: 20,
            },
            [
                {
                    kind: "cast",
                    card: "Thornscape Battlemage",
                    by: "me",
                    kickers: ["kicker-r"],
                },
            ]
        );
        expect(state.stack[0].kickerPayments).toEqual({ "kicker-r": 1 });
        return { state, botId: state.players[1].id };
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the record", () => {
        const { state, botId } = kickedBattlemageOnTheStack();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain("kicker{kicker-r=1}");
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild that LOST the record", () => {
        const { state, botId } = kickedBattlemageOnTheStack();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toBe(null);
        delete (rebuilt.stack[0] as StackItem).kickerPayments;
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toContain("stack index 0");
    });
});

describe("a spell cast from the graveyard with flashback lowers (CR 702.34a, issue #12197)", () => {
    /** Apply `seat`'s pass through the engine's own move chokepoint. */
    function pass(state: GameState, playerId: string): void {
        applyMoveInSearch(state, playerId, { kind: "pass" });
    }

    /** The opponent casts Think Twice from hand, lets it resolve, then casts
     *  it again from the graveyard with flashback; the Bot, holding a
     *  Counterspell, decides whether to respond. Every flag on the item is the engine's:
     *  the flashback cast's two "exile it instead" records and the card's
     *  record of the earlier resolution (`castSpellInGraveyard`). */
    function flashbackThinkTwice(): { state: GameState; botId: string } {
        const state = buildVerdictPosition({
            cards: [
                { name: "Think Twice", owner: "opp", zone: "hand" },
                { name: "Island", owner: "opp", count: 5 },
                { name: "Island", owner: "me", count: 2 },
                { name: "Counterspell", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        });
        const [bot, opp] = state.players;
        const card = opp.hand.find((c) => c.card.id === thinkTwiceId());
        const fromHand = candidateMoves(state, opp.id).find(
            (move) =>
                move.kind === "cast-spell" && move.cardInstanceId === card!.id
        );
        expect(fromHand).toBeDefined();
        applyMoveInSearch(state, opp.id, fromHand!);
        pass(state, opp.id);
        pass(state, bot.id);
        expect(state.stack).toHaveLength(0);
        const inGraveyard = state.players[1].graveyard.find(
            (c) => c.card.id === thinkTwiceId()
        );
        expect(inGraveyard?.castSpellInGraveyard).toBe(true);
        const flashback = candidateMoves(state, opp.id).find(
            (move) =>
                move.kind === "cast-spell" &&
                move.cardInstanceId === inGraveyard!.id
        );
        expect(flashback).toBeDefined();
        applyMoveInSearch(state, opp.id, flashback!);
        expect(state.stack).toHaveLength(1);
        const [item] = state.stack;
        expect(item.castFromZone).toBe("graveyard");
        expect(item.exileOnResolve).toBe(true);
        expect(item.exileAnyTimeLeavesStack).toBe(true);
        expect(item.castSpellInGraveyard).toBe(true);
        return { state, botId: bot.id };
    }

    function thinkTwiceId(): string {
        return getCardByName("Think Twice").id;
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the records", () => {
        const { state, botId } = flashbackThinkTwice();
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            "opp Think Twice spell targets[] x=- from=graveyard leaves=exileAnyTimeLeavesStack+exileOnResolve+castSpellInGraveyard",
        ]);
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild that LOST any one of the records", () => {
        const { state, botId } = flashbackThinkTwice();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const liveSeats = seatsOf(state, botId);
        for (const key of [
            "castFromZone",
            "exileAnyTimeLeavesStack",
            "exileOnResolve",
            "castSpellInGraveyard",
        ] as const) {
            const rebuilt = buildVerdictPosition(outcome.lowered.spec);
            const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats),
                key
            ).toBe(null);
            delete (rebuilt.stack[0] as StackItem)[key];
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats),
                key
            ).toContain("stack index 0");
        }
    });

    it("countered on the rebuilt board, the spell is exiled as in play", () => {
        const { state, botId } = flashbackThinkTwice();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        // CR 702.34a — "exile it instead of putting it anywhere else any
        // time it would leave the stack": countered, it never reaches the
        // graveyard. The Bot's own Counterspell, offered by the enumerator,
        // does the countering on each board.
        for (const [board, bot] of [
            [state, botId],
            [rebuilt, rebuilt.players[0].id],
        ] as const) {
            const target = board.stack[0];
            const counter = candidateMoves(board, bot).find(
                (move) =>
                    move.kind === "cast-spell" &&
                    move.targets.some((t) => t.id === target.id)
            );
            expect(counter).toBeDefined();
            applyMoveInSearch(board, bot, counter!);
            resolveTopOfStack(board);
            expect(board.stack).toHaveLength(0);
            const thinkTwice = board.players
                .flatMap((p) => [...p.exile, ...p.graveyard])
                .filter((c) => c.card.id === thinkTwiceId());
            expect(thinkTwice.map((c) => c.zone)).toEqual(["exile"]);
        }
    });
});

describe("a name-a-card choice under a flashback spell lowers (CR 702.34a / 608.2, issue #12197)", () => {
    /** The Bot casts Cabal Therapy from its graveyard with flashback,
     *  sacrificing a creature, targeting the opponent; both pass, and the
     *  resolution asks the Bot to name a card — the `name-card` decision the
     *  issue counted, raised under the flashback spell's own checkpoint. */
    function therapyNaming(): { state: GameState; botId: string } {
        const state = buildVerdictPosition({
            cards: [
                { name: "Cabal Therapy", owner: "me", zone: "graveyard" },
                { name: "Grizzly Bears", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Island", owner: "opp" },
                { name: "Counterspell", owner: "opp", zone: "hand" },
                { name: "Lightning Bolt", owner: "opp", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        });
        const [bot, opp] = state.players;
        const therapy = bot.graveyard.find(
            (c) => c.card.id === getCardByName("Cabal Therapy").id
        );
        const flashback = candidateMoves(state, bot.id).find(
            (move) =>
                move.kind === "cast-spell" &&
                move.cardInstanceId === therapy!.id &&
                move.targets.some((t) => t.id === opp.id)
        );
        expect(flashback).toBeDefined();
        applyMoveInSearch(state, bot.id, flashback!);
        expect(state.stack[0]?.exileAnyTimeLeavesStack).toBe(true);
        // The opponent has no castable response, so the engine's own
        // auto-pass hands the round back and the spell starts resolving.
        applyMoveInSearch(state, bot.id, { kind: "pass" });
        expect(state.stack).toHaveLength(1);
        expect(state.pendingChoices?.map((c) => c.kind)).toEqual(["name-card"]);
        return { state, botId: bot.id };
    }

    it("judges the naming: the rebuilt flashback spell is suspended at the same step and asks the same choice", () => {
        const { state, botId } = therapyNaming();
        expect(stackFingerprint(state, seatsOf(state, botId))[0]).toContain(
            "from=graveyard leaves=exileAnyTimeLeavesStack+exileOnResolve"
        );
        const outcome = lower(state, botId);
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        // Not a name LOCK: the naming branches, so it is a position.
        expect(outcome.lowered.candidates.length).toBeGreaterThan(1);
        expect(
            new Set(candidateMoves(state, botId).map((m) => m.kind))
        ).toEqual(new Set(["name-card"]));
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(
            stackFingerprint(rebuilt, seatsOf(rebuilt, rebuilt.players[0].id))
        ).toEqual(stackFingerprint(state, seatsOf(state, botId)));
        expect(rebuilt.pendingChoices?.map((c) => c.kind)).toEqual([
            "name-card",
        ]);
    });
});

describe("a kicked permanent's trigger announcing its target lowers (CR 702.33 / 603.4, issue #12196)", () => {
    /** The kicked Battlemage resolves; its "if it was kicked with its {R}
     *  kicker" trigger goes on the stack carrying the permanent's kicker
     *  facts (a spread of it), and the Bot owes the target announcement —
     *  the `submit-target` decision the issue counted. */
    function kickedBattlemageTrigger(): { state: GameState; botId: string } {
        const state = engineBuilt(
            {
                cards: [
                    {
                        name: "Thornscape Battlemage",
                        owner: "me",
                        zone: "hand",
                    },
                    { name: "Forest", owner: "me" },
                    { name: "Mountain", owner: "me", count: 3 },
                    { name: "Grizzly Bears", owner: "opp" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                landCount: 0,
                libraryCount: 20,
            },
            [
                {
                    kind: "cast",
                    card: "Thornscape Battlemage",
                    by: "me",
                    kickers: ["kicker-r"],
                },
                { kind: "pass", seat: "opp" },
            ]
        );
        return { state, botId: state.players[0].id };
    }

    it("the position is a target announcement with the trigger on the stack", () => {
        const { state, botId } = kickedBattlemageTrigger();
        const battlemage = state.players[0].battlefield.find(
            (c) => c.card.id === getCardByName("Thornscape Battlemage").id
        )!;
        expect(battlemage.wasKicked).toBe(true);
        expect(battlemage.kickerPayments).toEqual({ "kicker-r": 1 });
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].wasKicked).toBe(true);
        const kinds = candidateMoves(state, botId).map((m) => m.kind);
        expect(kinds.length).toBeGreaterThan(1);
        expect(new Set(kinds)).toEqual(new Set(["submit-target"]));
    });

    it("lowers the permanent's kicker facts, and the trigger round-trips", () => {
        const { state, botId } = kickedBattlemageTrigger();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain(" kicked kicker{kicker-r=1}");
        expectJudgeable(state, botId);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const entry = outcome.lowered.spec.cards.find(
            (c) => c.name === "Thornscape Battlemage"
        );
        expect(entry?.wasKicked).toBe(true);
        expect(entry?.kickerPayments).toEqual({ "kicker-r": 1 });
    });

    it("declares the announcement, and the rebuild raises the same prompt (CR 603.3d)", () => {
        const { state, botId } = kickedBattlemageTrigger();
        expect(state.pendingTarget?.kind).toBe("trigger");
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        expect(outcome.lowered.spec.triggerTargetAnnouncement).toBe(true);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.pendingTarget?.kind).toBe("trigger");
        expect(rebuilt.pendingTarget?.cardInstanceId).toBe(rebuilt.stack[0].id);
        expect(rebuilt.pendingTarget?.targetType).toBe(
            state.pendingTarget?.targetType
        );
        expect(
            candidateMoves(rebuilt, rebuilt.players[0].id).map((m) => m.kind)
        ).toEqual(candidateMoves(state, botId).map((m) => m.kind));
    });

    it("refuses a rebuild whose trigger LOST the kicked flag", () => {
        const { state, botId } = kickedBattlemageTrigger();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        delete (rebuilt.stack[0] as StackItem).wasKicked;
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toContain("stack index 0");
    });
});

describe("a modal spell's chosen modes lower (CR 700.2a, issue #12196)", () => {
    /** The opponent casts Boros Charm choosing its damage mode; the Bot,
     *  holding a Bolt, decides whether to respond. */
    function borosCharmOnTheStack(): { state: GameState; botId: string } {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Boros Charm", owner: "opp", zone: "hand" },
                    { name: "Mountain", owner: "opp" },
                    { name: "Plains", owner: "opp" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "opp",
                landCount: 0,
                libraryCount: 20,
            },
            [{ kind: "cast", card: "Boros Charm", by: "opp", target: "me" }]
        );
        expect(state.stack[0].chosenModeIds?.length).toBe(1);
        return { state, botId: state.players[0].id };
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the modes", () => {
        const { state, botId } = borosCharmOnTheStack();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain(
            ` modes[${state.stack[0].chosenModeIds!.join("+")}]`
        );
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild that LOST the modes", () => {
        const { state, botId } = borosCharmOnTheStack();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        delete (rebuilt.stack[0] as StackItem).chosenModeIds;
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toContain("stack index 0");
    });
});

describe("a spell's cast-time mana record lowers (CR 601.2h, issue #12196)", () => {
    /** The opponent casts Prismatic Ending (converge reads the colours of
     *  mana spent) at the Bot's Llanowar Elves; the Bot, holding a Bolt,
     *  decides whether to respond. */
    function prismaticEndingOnTheStack(): { state: GameState; botId: string } {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Prismatic Ending", owner: "opp", zone: "hand" },
                    { name: "Plains", owner: "opp", count: 2 },
                    { name: "Llanowar Elves", owner: "me" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "opp",
                landCount: 0,
                libraryCount: 20,
            },
            [
                {
                    kind: "cast",
                    card: "Prismatic Ending",
                    by: "opp",
                    target: "Llanowar Elves",
                    x: 1,
                },
            ]
        );
        expect(state.stack[0].notedManaSpent).toBeDefined();
        return { state, botId: state.players[0].id };
    }

    it("lowers instead of refusing stack-not-lowerable, and fingerprints the record", () => {
        const { state, botId } = prismaticEndingOnTheStack();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain(" mana{");
        expectJudgeable(state, botId);
    });

    it("refuses a rebuild that LOST the record", () => {
        const { state, botId } = prismaticEndingOnTheStack();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const liveSeats = seatsOf(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        delete (rebuilt.stack[0] as StackItem).notedManaSpent;
        expect(
            stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
        ).toContain("stack index 0");
    });
});

describe("a stack the spec cannot declare is refused by item and field (issue #3514)", () => {
    it("names a trigger's field — `opp Powder Keg spell: triggerEvent`", () => {
        const { state, botId } = powderKegPosition();
        // The one field `placeTriggersOnStack` always writes. Stamped on an
        // engine-cast object so the refusal is about exactly this field.
        (state.stack[0] as unknown as Record<string, unknown>).triggerEvent = {
            type: "CAST",
        };
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("opp Powder Keg spell: triggerEvent");
    });

    it("names a payment still mid-flight — `pendingActivation`", () => {
        const { state, botId } = powderKegPosition();
        (state as unknown as Record<string, unknown>).pendingActivation = {
            playerId: botId,
        };
        // Straight to the lowering: a mid-flight payment owes no priority
        // decision, so there is no candidate to name as the Bot's pick — and
        // the refusal fires before any candidate is read.
        const outcome = lowerDecision(state, botId, "pass");
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("pendingActivation");
    });
});

// ---- A triggered ability on the stack (issue #3516, PRD #3397) ----
//
// The position #3513 deliberately left out: `placeTriggersOnStack` always
// stamps `triggerEvent`, and until this slice the residue rule refused every
// trigger because the spec had no vocabulary for a `GameEvent`.

/** Enduring Courage watches the Bot's own board ("whenever ANOTHER creature
 *  you control enters, IT gets +2/+0 and gains haste"), and the clause names
 *  the entering permanent through `$event.instanceId` — so the trigger's
 *  resolution reads the event, and a rebuild that loses it or binds the wrong
 *  same-named copy resolves onto a different board. A SECOND Grizzly Bears is
 *  already on the battlefield precisely so "the one that entered" is a
 *  question with a wrong answer. */
function enteredTriggerPosition(): { state: GameState; botId: string } {
    const state = engineBuilt(
        {
            cards: [
                { name: "Enduring Courage", owner: "me" },
                { name: "Grizzly Bears", owner: "me" },
                { name: "Forest", owner: "me", count: 2 },
                { name: "Mountain", owner: "me" },
                { name: "Grizzly Bears", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 1,
            libraryCount: 20,
        },
        [
            { kind: "cast", card: "Grizzly Bears", by: "me" },
            { kind: "resolve-top" },
        ]
    );
    return { state, botId: state.players[0].id };
}

/** The board as names plus what a resolution can CHANGE about them: effective
 *  P/T (CR 613.4 — where the pump lands), tap state, graveyards and life.
 *  Instance ids never appear; each build allocates its own. */
function boardShape(state: GameState): string[] {
    return state.players.flatMap((player, seat) => [
        ...player.battlefield.map(
            (card) =>
                `p${seat} ${(card.card as { id?: string }).id} ${getEffectivePower(
                    state,
                    card
                )}/${getEffectiveToughness(state, card)}${
                    card.isTapped ? " tapped" : ""
                }`
        ),
        ...player.graveyard.map(
            (card) => `p${seat} gy ${(card.card as { id?: string }).id}`
        ),
        `p${seat} life=${player.life}`,
    ]);
}

describe("the verdict lowering declares a TRIGGER on the stack (issue #3516)", () => {
    it("judges a decision taken with the Bot's own entry trigger in flight", () => {
        const { state, botId } = enteredTriggerPosition();
        expect(state.stack).toHaveLength(1);
        // The definition id is read from the catalogue, never pasted: a
        // re-key would otherwise red this test for no reason of its own.
        const bearsId = getCardByName("Grizzly Bears").id;
        expect(stackFingerprint(state, seatsOf(state, botId))).toEqual([
            `me Enduring Courage trigger:enduring-courage-pump source=bf:me Enduring Courage event=PERMANENT_ENTERED(cardId="${bearsId}" castFromZone="hand" colors=["G"] controllerId=me instanceId=bf:me Grizzly Bears {sick} manaValue=2 power=2 subtypes=["Bear"] toughness=2 types=["Creature"] wasCast=true) targets[] x=-`,
        ]);
        expectJudgeable(state, botId);
    });

    it("declares the event by NAME and SEAT, never by instance id", () => {
        const { state, botId } = enteredTriggerPosition();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const [entry] = outcome.lowered.spec.stack ?? [];
        expect(entry).toMatchObject({
            kind: "trigger",
            name: "Enduring Courage",
            controller: "me",
            abilityId: "enduring-courage-pump",
        });
        // The entering creature is the SECOND Grizzly Bears on that
        // battlefield — `nth`, read exactly as an announced target reads it.
        expect(entry.event?.fields?.instanceId).toEqual({
            kind: "object",
            ref: {
                zone: "battlefield",
                name: "Grizzly Bears",
                seat: "me",
                nth: 1,
            },
        });
        expect(entry.event?.fields?.controllerId).toEqual({
            kind: "player",
            seat: "me",
        });
        expect(entry.event?.fields?.wasCast).toEqual({
            kind: "scalar",
            value: true,
        });
    });

    it("RESOLVES to the board it resolved to in play — the pump lands on the creature that entered", () => {
        const { state, botId } = enteredTriggerPosition();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.stack).toHaveLength(1);

        // Through the resolution, not through field equality (the acceptance
        // criterion): the engine's own `resolveTopOfStack` on both boards.
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(state.stack).toHaveLength(0);
        expect(rebuilt.stack).toHaveLength(0);

        // The pump is +2/+0 until end of turn (CR 613.4c) on the entering
        // copy alone — so exactly one of the two Bears is a 4/2, and the
        // rebuilt board says the same thing the live one does.
        const pumped = state.players[0].battlefield.filter(
            (card) => getEffectivePower(state, card) === 4
        );
        expect(pumped).toHaveLength(1);
        expect(boardShape(rebuilt)).toEqual(boardShape(state));
    });
});

describe("a spell targeting a TRIGGER on the declared stack (issue #3516)", () => {
    /** CR 113.7a — the pairing the issue names: a stack item targeting a
     *  trigger resolves to `triggerSourceId ?? item.id`. An activated
     *  ability's item borrows its source's battlefield id, a trigger's is
     *  fresh with the source kept separately, and `seedDeclaredStack` writes
     *  the ENGINE's rule rather than `referenced.id`. Until this slice no
     *  declared stack could hold a trigger, so that line had no position to
     *  be wrong in. */
    it("rebuilds the CR 113.7a source pairing, and Stifle counters the same trigger", () => {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Enduring Courage", owner: "me" },
                    { name: "Forest", owner: "me", count: 2 },
                    { name: "Mountain", owner: "me" },
                    { name: "Grizzly Bears", owner: "me", zone: "hand" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    { name: "Island", owner: "opp" },
                    { name: "Mountain", owner: "opp" },
                    { name: "Stifle", owner: "opp", zone: "hand" },
                    { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 1,
                libraryCount: 20,
            },
            [
                { kind: "cast", card: "Grizzly Bears", by: "me" },
                { kind: "resolve-top" },
                // CR 117.3b — priority restarts with the ACTIVE player after
                // the trigger is placed, so the opponent has to be passed to
                // before they can answer it.
                { kind: "pass", seat: "me" },
                {
                    kind: "cast",
                    card: "Stifle",
                    by: "opp",
                    target: "Enduring Courage",
                },
            ]
        );
        const botId = state.players[0].id;
        expect(state.stack).toHaveLength(2);
        const [trigger, stifle] = state.stack;
        expect(stifle.targets?.[0]).toMatchObject({
            type: "spell",
            id: trigger.id,
            stackSourceId: trigger.triggerSourceId,
        });

        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        expect(outcome.lowered.spec.stack?.[1].targets).toEqual([
            { kind: "stack", index: 0 },
        ]);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const [rebuiltTrigger, rebuiltStifle] = rebuilt.stack;
        // The pairing, read back: the item's own id, and the SOURCE permanent
        // it is pinned to — never the fresh item id in both slots.
        expect(rebuiltStifle.targets?.[0]).toMatchObject({
            type: "spell",
            id: rebuiltTrigger.id,
            stackSourceId: rebuiltTrigger.triggerSourceId,
        });
        expect(rebuiltTrigger.triggerSourceId).not.toBe(rebuiltTrigger.id);

        // Through the resolution: Stifle counters the trigger, so the entering
        // Bears is NOT pumped — on both boards.
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(state.stack).toHaveLength(0);
        expect(rebuilt.stack).toHaveLength(0);
        expect(
            state.players[0].battlefield.filter(
                (card) => getEffectivePower(state, card) === 4
            )
        ).toHaveLength(0);
        expect(boardShape(rebuilt)).toEqual(boardShape(state));
    });
});

describe("an event that names an object in another zone (issue #3516)", () => {
    /** Standstill watches every cast, and its firing `SPELL_CAST` names the
     *  spell that is STILL ON THE STACK under the trigger — the one event
     *  reference that is a stack INDEX rather than a zone and a name. Its
     *  resolution reads the event too (`$event.caster`, a player ref). */
    it("declares a spell on the stack by INDEX, and the trigger resolves the same way", () => {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Standstill", owner: "me" },
                    { name: "Island", owner: "me" },
                    { name: "Mountain", owner: "opp" },
                    { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                    { name: "Grizzly Bears", owner: "me" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "opp",
                landCount: 0,
                libraryCount: 20,
            },
            [
                {
                    kind: "cast",
                    card: "Lightning Bolt",
                    by: "opp",
                    target: "Grizzly Bears",
                },
            ]
        );
        const botId = state.players[0].id;
        expect(state.stack).toHaveLength(2);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const [, trigger] = outcome.lowered.spec.stack ?? [];
        expect(trigger.kind).toBe("trigger");
        expect(trigger.event?.fields?.spellInstanceId).toEqual({
            kind: "object",
            ref: { zone: "stack", index: 0 },
        });
        expect(trigger.event?.fields?.casterId).toEqual({
            kind: "player",
            seat: "opp",
        });

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        // Standstill sacrificed itself and the CASTER's opponents drew three
        // (CR 603.2) — the seat the event named, on both boards.
        expect(boardShape(rebuilt)).toEqual(boardShape(state));
        expect(state.players[0].hand.length).toBe(
            rebuilt.players[0].hand.length
        );
    });

    /** Soul Net's death trigger on a real card: `CREATURE_DIED` names the dead
     *  creature in a GRAVEYARD and carries `damagedBySources` — the one
     *  `objectList` field a shipped position reaches, whose members are the
     *  Bolt that killed it, now in a graveyard of its own. */
    it("declares a graveyard object and an object LIST", () => {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Soul Net", owner: "me" },
                    { name: "Mountain", owner: "me", count: 3 },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    { name: "Incinerate", owner: "me", zone: "hand" },
                    { name: "Grizzly Bears", owner: "opp" },
                    { name: "Mountain", owner: "opp" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 1,
                libraryCount: 20,
            },
            [
                {
                    kind: "cast",
                    card: "Lightning Bolt",
                    by: "me",
                    target: "Grizzly Bears",
                },
                { kind: "resolve-top" },
            ]
        );
        const botId = state.players[0].id;
        expect(state.stack).toHaveLength(1);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const [entry] = outcome.lowered.spec.stack ?? [];
        expect(entry.event?.fields?.creatureInstanceId).toEqual({
            kind: "object",
            ref: { zone: "graveyard", name: "Grizzly Bears", seat: "opp" },
        });
        expect(entry.event?.fields?.damagedBySources).toEqual({
            kind: "objects",
            refs: [{ zone: "graveyard", name: "Lightning Bolt", seat: "me" }],
        });
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(
            stackFingerprint(rebuilt, seatsOf(rebuilt, rebuilt.players[0].id))
        ).toEqual(stackFingerprint(state, seatsOf(state, botId)));
    });
});

/** Soul Net on the battlefield, its trigger on the stack off an opponent's
 *  Goblin TOKEN dying to Earthquake — the dead creature is in no zone
 *  (CR 111.7). */
function soulNetTokenDeathPosition(): GameState {
    return engineBuilt(
        {
            cards: [
                { name: "Soul Net", owner: "me" },
                // Two for the Earthquake; the third leaves the Bot a Bolt to
                // weigh against passing, and the {1} Soul Net asks for.
                { name: "Mountain", owner: "me", count: 3 },
                { name: "Earthquake", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Goblin", owner: "opp", token: true },
                { name: "Mountain", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 1,
            libraryCount: 20,
        },
        [
            // Earthquake for 1, never a targeted Bolt: the blade matcher
            // names cards, and a TOKEN has no card name to name it by.
            { kind: "cast", card: "Earthquake", by: "me", x: 1 },
            { kind: "resolve-top" },
        ]
    );
}

/** `name`'s definition with ONE triggered ability rewritten — the variant a
 *  test registers (`withTemporaryDefinition`) to ask the same position of an
 *  ability that reads its event. */
function withTrigger(
    name: string,
    abilityId: string,
    rewrite: (ability: TriggeredAbility) => TriggeredAbility
): ExpandedCardDefinition {
    // The EXPANDED definition: a compiled card (ADR 0114) keeps its triggers as
    // descriptors until `getDefinition` rebuilds them, so a variant spread from
    // the raw row would lose the rewrite on its way back through the seam.
    const def = getDefinition(getCardByName(name).id);
    return {
        ...def,
        triggeredAbilities: (def.triggeredAbilities ?? []).map((ability) =>
            ability.id === abilityId ? rewrite(ability) : ability
        ),
    };
}

const AJANI = "Ajani, Nacatl Pariah";
const AJANI_CATS_DIE = "ajani-nacatl-pariah-cats-die-transform";

/** The report of issue #9868, decision #25: Ajani's 2/1 Cat Warrior token
 *  attacks, Phelia (2/2) blocks, both die to combat damage, and the Bot holds
 *  priority with Ajani's "one or more other Cats you control die" trigger on
 *  the stack. Ajani is tapped so the token attacks alone; the block is applied
 *  as a move, because a token has no card name for the blade matcher. */
function ajaniTokenBlockedByPheliaPosition(): GameState {
    const state = engineBuilt(
        {
            cards: [
                { name: AJANI, owner: "me", tapped: true },
                { name: "Cat Warrior", owner: "me", token: true },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Phelia, Exuberant Shepherd", owner: "opp" },
                { name: "Plains", owner: "opp" },
            ],
            phase: "DECLARE_ATTACKERS",
            turn: 5,
            activePlayer: "me",
            landCount: 1,
            libraryCount: 20,
        },
        [{ kind: "declare-attackers" }]
    );
    const [me, opp] = state.players;
    const phelia = opp.battlefield.find((c) => c.types.includes("Creature"));
    const [attackerId] = state.combat?.attackerIds ?? [];
    if (!phelia || attackerId === undefined) {
        throw new Error("fixture: no blocker or no declared attacker");
    }
    applyMoveInSearch(state, opp.id, {
        kind: "declare-blockers",
        assignments: [{ blockerId: phelia.id, attackerId }],
    });
    applyMoveInSearch(state, me.id, { kind: "pass" });
    applyMoveInSearch(state, opp.id, { kind: "pass" });
    return state;
}

describe("a trigger that cannot read its event is declared without the fields the spec cannot name (issue #9868)", () => {
    /** CR 603.2 / CR 111.7 — an opponent's Goblin TOKEN dies to an Earthquake
     *  and ceases to exist; Soul Net's script (`mayPay` + `if` + `gainLife`)
     *  holds no `$event` read, no intervening-if and no imperative body, so
     *  nothing can read the dead creature's id. The stack is declared without
     *  it, the decision is judgeable, and both boards resolve the trigger to
     *  the same prompt. */
    it("judges a decision over a died trigger fired by a TOKEN death, and resolves it to the same board", () => {
        const state = soulNetTokenDeathPosition();
        const botId = state.players[0].id;
        expect(state.stack.map((item) => item.triggeredAbilityId)).toEqual([
            "soul-net-trigger",
        ]);
        expectJudgeable(state, botId);

        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const [entry] = outcome.lowered.spec.stack ?? [];
        // The unnameable id is absent; what the spec CAN say still travels.
        expect(entry.event?.type).toBe("CREATURE_DIED");
        expect(entry.event?.fields).not.toHaveProperty("creatureInstanceId");
        expect(entry.event?.fields?.creatureControllerId).toEqual({
            kind: "player",
            seat: "opp",
        });

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(boardShape(rebuilt)).toEqual(boardShape(state));
        // Both suspended on the same "you may pay" (CR 603.5).
        expect(state.pendingChoices).toHaveLength(1);
        expect(rebuilt.pendingChoices?.map((c) => c.prompt)).toEqual(
            state.pendingChoices?.map((c) => c.prompt)
        );
    });

    /** The report itself. Phelia died FIRST in the simultaneous destruction
     *  (CR 704.3), so her slot in the combat record was already retired to a
     *  tombstone (CR 506.4) when the token's last-known partners were read:
     *  `combatPartnerIds` names an id no zone answers to, which is why a card
     *  sitting in a graveyard was "unnameable". Neither field is readable by
     *  Ajani's script, so the stack is declared without both.
     *
     *  Asserted on `specFromState`, the stack's own verdict; the combat record
     *  holding the two tombstones is the suite below (issue #10120). */
    it("declares Ajani's trigger off a Cat Warrior token blocked by Phelia — no stack blocker", () => {
        const state = ajaniTokenBlockedByPheliaPosition();
        const botId = state.players[0].id;
        const [trigger] = state.stack;
        expect(trigger.triggeredAbilityId).toBe(AJANI_CATS_DIE);
        const firing = trigger.triggerEvent;
        if (firing?.type !== "CREATURE_DIED") throw new Error("no death");
        expect(firing.combatPartnerIds?.map(isDepartedCombatantId)).toEqual([
            true,
        ]);

        const { spec, stackBlockers } = specFromState(state, {
            mySeatId: botId,
        });
        expect(stackBlockers).toEqual([]);
        const [entry] = spec.stack ?? [];
        expect(entry.abilityId).toBe(AJANI_CATS_DIE);
        expect(entry.event?.fields).not.toHaveProperty("creatureInstanceId");
        expect(entry.event?.fields).not.toHaveProperty("combatPartnerIds");
        // CR 603.10a — Phelia dealt the damage and is a CARD in a graveyard,
        // named like any other graveyard object.
        expect(entry.event?.fields?.damagedBySources).toEqual({
            kind: "objects",
            refs: [
                {
                    zone: "graveyard",
                    name: "Phelia, Exuberant Shepherd",
                    seat: "opp",
                },
            ],
        });
        const outcome = lower(state, botId);
        expect(outcome.ok ? "ok" : outcome.kind).not.toBe(
            "stack-not-lowerable"
        );
    });

    /** The guard the omission must not weaken: the SAME position, asked of an
     *  ability whose script reads `$event.card` (CR 400.7e — "that card"),
     *  still refuses, per field — and says of the partner list what it is. */
    it("still refuses, per field, when the script reads `$event`", () => {
        const state = ajaniTokenBlockedByPheliaPosition();
        const botId = state.players[0].id;
        const exileThatCard = {
            op: "moveZone",
            target: { ref: "$event.card" },
            to: "exile",
        } as EffectOp;
        withTemporaryDefinition(
            withTrigger(AJANI, AJANI_CATS_DIE, (ability) => ({
                ...ability,
                effects: [...(ability.effects ?? []), exileThatCard],
            })),
            () => {
                const { spec, stackBlockers, dropped } = specFromState(state, {
                    mySeatId: botId,
                });
                expect(spec.stack).toBeUndefined();
                expect(stackBlockers.map((b) => b.field)).toEqual([
                    "triggerEvent:combatPartnerIds",
                    "triggerEvent:creatureInstanceId",
                ]);
                expect(
                    dropped.find((note) => note.includes('"combatPartnerIds"'))
                ).toContain("retired combat-record id (CR 506.4)");
            }
        );
    });
});

function cardName(card: CardInstanceState): string {
    return getDefinition((card.card as { id: string }).id).name;
}

/** What the combat record says to the readers of its HISTORY, in a frame a
 *  live board and its rebuild share: slots by position, cards by name, players
 *  by seat — never an instance id, which a rebuild reassigns. A slot nothing on
 *  a battlefield answers to reads `departed`. */
function combatHistory(state: GameState, botId: string) {
    const combat = state.combat;
    if (!combat) throw new Error("no combat");
    const nameOf = (id: string): string =>
        cardName(findCardInAnyZone(state, id)!);
    const slot = (id: string): string =>
        isDepartedCombatantId(id) ? "departed" : nameOf(id);
    const blockers = Object.keys(combat.blockerAssignments);
    return {
        attackers: combat.attackerIds.map(slot),
        // CR 509.1h — blocked or unblocked, per attacker slot.
        blocked: combat.attackerIds.map(
            (id) => combat.blockedAttackerIds?.includes(id) ?? false
        ),
        // CR 509.1a — who blocks which slot, and who each slot's partners are.
        blockers: blockers
            .map((id) => ({
                blocker: slot(id),
                blocking: combat.blockerAssignments[id].map((attackerId) =>
                    combat.attackerIds.indexOf(attackerId)
                ),
            }))
            .sort((a, b) => a.blocker.localeCompare(b.blocker)),
        partners: combat.attackerIds.map((id) =>
            combatPartnerIds(state, id).map(slot).sort()
        ),
        // CR 508.1b — the players the declaration attacked.
        attackedPlayers: (combat.attackedPlayerIds ?? []).map((id) =>
            id === botId ? "me" : "opp"
        ),
        // CR 608.2h — the last-known lookups: a card still in a zone, and the
        // slot it left behind.
        lookups: Object.entries(combat.departedCombatants ?? {})
            .filter(([original]) => findCardInAnyZone(state, original))
            .map(([original, tombstone]) => ({
                card: nameOf(original),
                attackerSlot: combat.attackerIds.indexOf(tombstone),
                blockerSlot: blockers.includes(tombstone),
            })),
    };
}

/** Savannah Lions attacks and Grizzly Bears blocks, then `response` is cast
 *  on the Lions by `by` and resolves — the attacker leaves the battlefield
 *  mid-combat with the Bot holding priority afterwards. */
function lionsBlockedThenRemovedPosition(
    response: string,
    by: "me" | "opp"
): GameState {
    return engineBuilt(
        {
            cards: [
                { name: "Savannah Lions", owner: "me" },
                { name: "Plains", owner: "me", count: 2 },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me" },
                { name: "Grizzly Bears", owner: "opp" },
                { name: "Plains", owner: "opp", count: 2 },
                { name: response, owner: by, zone: "hand" },
            ],
            phase: "DECLARE_ATTACKERS",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        },
        [
            { kind: "declare-attackers" },
            {
                kind: "declare-blockers",
                blocks: [
                    { blocker: "Grizzly Bears", attacker: "Savannah Lions" },
                ],
            },
            ...(by === "opp"
                ? [{ kind: "pass" as const, seat: "me" as const }]
                : []),
            {
                kind: "cast",
                card: response,
                by,
                target: "Savannah Lions",
                x: 0,
            },
            { kind: "resolve-top" },
        ]
    );
}

describe("a combat record naming departed combatants is declared slot by slot (issue #10120)", () => {
    /** CR 506.4 / CR 509.1h — the report of issue #9868, past the stack: the
     *  Cat Warrior token and Phelia traded, so the record holds an attacker
     *  slot and a blocker slot under tombstones and nothing on a battlefield
     *  is in combat. The decision is judgeable, and the rebuilt record gives
     *  every history reader the answer the live one gives. */
    it("judges the decision over Ajani's died trigger, on a rebuilt record that answers as the live one does", () => {
        const state = ajaniTokenBlockedByPheliaPosition();
        const botId = state.players[0].id;
        expectJudgeable(state, botId);

        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(`refused ${outcome.kind}`);
        const { spec, dropped } = outcome.lowered;
        expect(
            dropped.filter((note) => note.startsWith(COMBAT_DROPPED_PREFIX))
        ).toEqual([]);
        expect(spec.combat?.attackers).toEqual([]);
        expect(spec.combat?.departed).toEqual({
            // CR 111.7 — the token ceased to exist: a slot, and no card.
            attackers: [{ slot: 0 }],
            blockers: [
                {
                    blocking: [0],
                    now: {
                        zone: "graveyard",
                        name: "Phelia, Exuberant Shepherd",
                        seat: "opp",
                    },
                },
            ],
        });
        // The stored row is read back through the tolerant normalizer.
        expect(normalizeScenarioSpec(spec).combat?.departed).toEqual(
            spec.combat?.departed
        );

        const rebuilt = buildVerdictPosition(spec);
        const history = combatHistory(rebuilt, rebuilt.players[0].id);
        expect(history).toEqual(combatHistory(state, botId));
        expect(history).toEqual({
            attackers: ["departed"],
            blocked: [true],
            blockers: [{ blocker: "departed", blocking: [0] }],
            partners: [["departed"]],
            attackedPlayers: ["opp"],
            lookups: [
                {
                    card: "Phelia, Exuberant Shepherd",
                    attackerSlot: -1,
                    blockerSlot: true,
                },
            ],
        });
    });

    /** CR 400.7 — Ephemerate exiles the blocked Lions and returns it: the card
     *  is back on the battlefield, a new object in no combat slot, while the
     *  slot it left stays blocked by the Bears. The rebuilt slot must be the
     *  tombstone, never the returned card's id — that would put the new
     *  object back into the combat it left. */
    it("rebuilds a departed slot that answers no battlefield lookup, even with the card back on the battlefield", () => {
        const state = lionsBlockedThenRemovedPosition("Ephemerate", "me");
        const botId = state.players[0].id;
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(
            dropped.filter((note) => note.startsWith(COMBAT_DROPPED_PREFIX))
        ).toEqual([]);
        expect(spec.combat?.attackers).toEqual([]);
        expect(spec.combat?.departed).toEqual({
            attackers: [
                {
                    slot: 0,
                    now: {
                        zone: "battlefield",
                        name: "Savannah Lions",
                        seat: "me",
                    },
                },
            ],
        });

        const rebuilt = buildVerdictPosition(spec);
        const combat = rebuilt.combat!;
        const battlefieldIds = rebuilt.players.flatMap((p) =>
            p.battlefield.map((c) => c.id)
        );
        const [slot] = combat.attackerIds;
        expect(combat.attackerIds).toHaveLength(1);
        expect(isDepartedCombatantId(slot)).toBe(true);
        expect(battlefieldIds).not.toContain(slot);

        const lions = rebuilt.players[0].battlefield.find(
            (c) => cardName(c) === "Savannah Lions"
        )!;
        expect(lions.isAttacking).toBeFalsy();
        expect(combatPartnerIds(rebuilt, lions.id)).toEqual([]);
        // CR 608.2h — the lookup by the card's id finds the slot it left.
        expect(combat.departedCombatants).toEqual({ [lions.id]: slot });
        expect(combatHistory(rebuilt, rebuilt.players[0].id)).toEqual(
            combatHistory(state, botId)
        );
    });

    /** The guard: Unexpectedly Absent puts the blocked Lions into its owner's
     *  LIBRARY, which the spec fills by count and cannot name a card in. The
     *  slot is still declared — the Bears' attacker stays blocked — but the
     *  lookup by the Lions' id has nothing to be rebuilt from, so the fact is
     *  reported and the decision refused. */
    it("still refuses, with its own note, a departed combatant now in a zone the spec cannot name", () => {
        const state = lionsBlockedThenRemovedPosition(
            "Unexpectedly Absent",
            "opp"
        );
        const botId = state.players[0].id;
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(spec.combat?.departed).toEqual({ attackers: [{ slot: 0 }] });
        expect(
            dropped.filter((note) => note.startsWith(COMBAT_DROPPED_PREFIX))
        ).toEqual([
            expect.stringContaining(
                "an attacker that left the battlefield (CR 506.4) is now a card the spec cannot name"
            ),
        ]);
        const outcome = lower(state, botId);
        expect(outcome.ok ? "ok" : outcome.kind).toBe("combat-not-captured");
    });
});

describe("a trigger the spec cannot declare is refused by field (issue #3516)", () => {
    /** Soul Net watches every death ("whenever a creature dies"); the creature
     *  that died is an opponent's GOBLIN TOKEN, which ceased to exist the
     *  moment it left the battlefield (CR 111.7). The event names an object
     *  that is in no zone at all — and Soul Net's own script never reads it,
     *  so the refusal is asked of a variant that DOES (issue #9868): the
     *  shipped ability with an intervening-if in front of it (CR 603.4). */
    it("names the event field — `me Soul Net trigger:soul-net-trigger: triggerEvent:creatureInstanceId`", () => {
        const state = soulNetTokenDeathPosition();
        const botId = state.players[0].id;
        expect(state.stack).toHaveLength(1);
        withTemporaryDefinition(
            withTrigger("Soul Net", "soul-net-trigger", (ability) => ({
                ...ability,
                interveningIf: () => true,
            })),
            () => {
                const outcome = lower(state, botId);
                expect(outcome.ok).toBe(false);
                if (outcome.ok) return;
                expect(outcome.kind).toBe("stack-not-lowerable");
                expect(outcome.error).toContain(
                    "trigger:soul-net-trigger: triggerEvent:creatureInstanceId"
                );
            }
        );
    });

    /** CR 603.3b — simultaneous triggers parked off-stack while their
     *  controller orders them. Not on the stack, and not a note either: a
     *  rebuild without them is a board those triggers never fired on. */
    it("names triggers awaiting CR 603.3b ordering — `pendingTriggerBatch`", () => {
        const { state, botId } = powderKegPosition();
        state.pendingTriggerBatch = [state.stack[0]];
        const outcome = lowerDecision(state, botId, "pass");
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("pendingTriggerBatch");
    });

    /** CR 603.3b — a `oncePerEventBatch` ability that fired on several events
     *  at once carries the whole set in `triggerEventBatch`. One entry carries
     *  ONE event, so the batch is residue, and the ADR names it as a
     *  deliberate exclusion rather than an oversight. Stamped on an
     *  engine-built trigger so the refusal is about exactly this field. */
    it("names `triggerEventBatch` as residue", () => {
        const { state, botId } = enteredTriggerPosition();
        state.stack[0].triggerEventBatch = [
            state.stack[0].triggerEvent!,
            state.stack[0].triggerEvent!,
        ];
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("triggerEventBatch");
    });

    /** Tarpan's own death trigger, its source moved on into a HIDDEN zone
     *  (a hand) while the trigger waits: CR 603.10a — the spec names a
     *  departed source only face up in a graveyard or in exile. */
    it("names a source that has gone on to a hidden zone", () => {
        const state = tarpanDiedPosition();
        const botId = state.players[0].id;
        const opp = state.players[1];
        const [tarpan] = opp.graveyard.splice(0, 1);
        opp.hand.push({ ...tarpan, zone: "hand" });
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("trigger-source-not-on-battlefield");
        // CR 603.10a — the note names where the source went.
        const { dropped } = specFromState(state, { mySeatId: botId });
        expect(dropped.join(" ")).toContain("its source is in a hand, not on");
    });

    /** …and into exile FACE DOWN (CR 406.3): a card with no characteristics
     *  has no name the spec could find it by. */
    it("names a source exiled face down", () => {
        const state = tarpanDiedPosition();
        const botId = state.players[0].id;
        const opp = state.players[1];
        const [tarpan] = opp.graveyard.splice(0, 1);
        opp.exile.push({
            ...tarpan,
            zone: "exile",
            faceDownBy: "face-down-exile",
        });
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("trigger-source-not-on-battlefield");
        const { dropped } = specFromState(state, { mySeatId: botId });
        expect(dropped.join(" ")).toContain(
            "its source is face down in exile, not on"
        );
    });
});

/** Tarpan ("when this creature dies, you gain 1 life") is destroyed by Terror:
 *  its own death trigger waits on the stack, sourced from the card now in its
 *  owner's graveyard, and the Bot (holding a Bolt) has priority. */
function tarpanDiedPosition(): GameState {
    const state = engineBuilt(
        {
            cards: [
                { name: "Tarpan", owner: "opp" },
                { name: "Swamp", owner: "me", count: 2 },
                { name: "Terror", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        },
        [
            { kind: "cast", card: "Terror", by: "me", target: "Tarpan" },
            { kind: "resolve-top" },
        ]
    );
    expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
        "tarpan-trigger",
    ]);
    return state;
}

/** Zabaz, the Glimmerwasp (modular 1) carrying two +1/+1 counters destroys
 *  itself with its own `{R}` ability; its modular trigger waits on the stack
 *  targeting the Walking Ballista, and the Bot holds priority over it. */
function modularDiedPosition(): { state: GameState; botId: string } {
    const state = engineBuilt(
        {
            cards: [
                {
                    name: "Zabaz, the Glimmerwasp",
                    owner: "me",
                    counters: { "+1/+1": 2 },
                },
                {
                    name: "Walking Ballista",
                    owner: "me",
                    counters: { "+1/+1": 1 },
                },
                { name: "Mountain", owner: "me", count: 2 },
                { name: "Mountain", owner: "opp" },
                { name: "Lightning Bolt", owner: "opp", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        },
        [
            {
                kind: "activate",
                card: "Zabaz, the Glimmerwasp",
                ability: "zabaz-the-glimmerwasp-ability",
                target: "Zabaz, the Glimmerwasp",
            },
            { kind: "resolve-top" },
        ]
    );
    return { state, botId: state.players[0].id };
}

describe("a self dies-trigger whose source left is judgeable (CR 603.10a / 608.2h, issue #12013)", () => {
    it("lowers a modular trigger sourced from its card in the graveyard, and the rebuilt candidate list equals the live one", () => {
        // CR 702.43a — "when this permanent is put into a graveyard from the
        // battlefield, … for each +1/+1 counter on this permanent".
        const { state, botId } = modularDiedPosition();
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "modular",
        ]);
        expect(state.stack[0].countersAtLeave).toEqual({ "+1/+1": 2 });
        expectJudgeable(state, botId);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const { spec } = outcome.lowered;
        expect(spec.stack?.[0]).toMatchObject({
            kind: "trigger",
            name: "Zabaz, the Glimmerwasp",
            abilityId: "modular",
            source: { zone: "graveyard", seat: "me" },
            targets: [{ kind: "permanent", name: "Walking Ballista" }],
        });
        // CR 608.2h — the last known counters ride the CARD's entry.
        expect(
            spec.cards.find((c) => c.name === "Zabaz, the Glimmerwasp")
        ).toMatchObject({ zone: "graveyard", countersAtLeave: { "+1/+1": 2 } });

        const rebuilt = buildVerdictPosition(spec);
        const zabaz = rebuilt.players[0].graveyard.find(
            (c) => cardName(c) === "Zabaz, the Glimmerwasp"
        )!;
        // Restored on the rebuilt card AND on the trigger item spread from it.
        expect(zabaz.countersAtLeave).toEqual({ "+1/+1": 2 });
        expect(rebuilt.stack[0].triggerSourceId).toBe(zabaz.id);
        expect(rebuilt.stack[0].countersAtLeave).toEqual({ "+1/+1": 2 });
        const rebuiltBot = rebuilt.players[0].id;
        expect(
            candidateMoves(rebuilt, rebuiltBot).map((m) =>
                describeMove(m, rebuilt)
            )
        ).toEqual(
            candidateMoves(state, botId).map((m) => describeMove(m, state))
        );
    });

    it("resolves the rebuilt modular trigger to the same counters on the same target as the live game", () => {
        const { state, botId } = modularDiedPosition();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);

        const outcomeOf = (position: GameState) => {
            const after = structuredClone(position);
            resolveTopOfStack(after);
            const head = after.pendingChoices?.[0];
            if (head?.kind !== "may-pay") {
                throw new Error("expected the modular may");
            }
            applyMoveInSearch(after, head.playerId, {
                kind: "may-pay",
                accept: true,
            });
            return after.players[0].battlefield
                .filter((c) => cardName(c) === "Walking Ballista")
                .map((c) => c.counters);
        };
        const live = outcomeOf(state);
        // Two counters it left with, onto the Ballista's one.
        expect(live).toEqual([{ "+1/+1": 3 }]);
        expect(outcomeOf(rebuilt)).toEqual(live);
    });

    it("lowers a plain self dies-trigger whose resolution reads nothing from its source", () => {
        const state = tarpanDiedPosition();
        const botId = state.players[0].id;
        expectJudgeable(state, botId);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        expect(outcome.lowered.spec.stack?.[0]).toMatchObject({
            kind: "trigger",
            name: "Tarpan",
            controller: "opp",
            abilityId: "tarpan-trigger",
            source: { zone: "graveyard", seat: "opp" },
        });
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltBot = rebuilt.players[0].id;
        expect(
            candidateMoves(rebuilt, rebuiltBot).map((m) =>
                describeMove(m, rebuilt)
            )
        ).toEqual(
            candidateMoves(state, botId).map((m) => describeMove(m, state))
        );
        const lifeAfter = (position: GameState) => {
            const after = structuredClone(position);
            resolveTopOfStack(after);
            return after.players.map((p) => p.life);
        };
        expect(lifeAfter(rebuilt)).toEqual(lifeAfter(state));
    });
});

describe("clone-key drift a resolution cannot read is not refused (CR 608.2h, issue #12593)", () => {
    /** Elvish Visionary's enter trigger waits on the stack while Battlegrowth
     *  puts a +1/+1 counter on the Visionary: the trigger's item spread the
     *  source before the counter landed. */
    function counterOnTriggerSourcePosition(): {
        state: GameState;
        botId: string;
    } {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Elvish Visionary", owner: "me", zone: "hand" },
                    { name: "Battlegrowth", owner: "me", zone: "hand" },
                    { name: "Forest", owner: "me", count: 3 },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    { name: "Mountain", owner: "opp" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 0,
                libraryCount: 20,
            },
            [
                { kind: "cast", card: "Elvish Visionary", by: "me" },
                { kind: "resolve-top" },
                {
                    kind: "cast",
                    card: "Battlegrowth",
                    by: "me",
                    target: "Elvish Visionary",
                },
                { kind: "resolve-top" },
            ]
        );
        // CR 117.3b — the active player has priority after the resolution.
        state.priorityPlayerId = state.players[0].id;
        return { state, botId: state.players[0].id };
    }

    /** Tarpan dies to Terror; while its dies trigger waits, Tormod's Crypt
     *  exiles the opponent's graveyard, Tarpan with it. The trigger item
     *  spread the card while it was in the graveyard. */
    function diesTriggerSourceExiledPosition(): {
        state: GameState;
        botId: string;
    } {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Tarpan", owner: "opp" },
                    { name: "Swamp", owner: "me", count: 2 },
                    { name: "Terror", owner: "me", zone: "hand" },
                    { name: "Tormod's Crypt", owner: "me" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 0,
                libraryCount: 20,
            },
            [
                { kind: "cast", card: "Terror", by: "me", target: "Tarpan" },
                { kind: "resolve-top" },
                {
                    kind: "activate",
                    card: "Tormod's Crypt",
                    ability: "tormods-crypt-exile-graveyard",
                    target: "opp",
                },
                { kind: "resolve-top" },
            ]
        );
        state.priorityPlayerId = state.players[0].id;
        return { state, botId: state.players[0].id };
    }

    function expectSameCandidates(state: GameState, botId: string): GameState {
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltBot = rebuilt.players[0].id;
        expect(
            candidateMoves(rebuilt, rebuiltBot).map((m) =>
                describeMove(m, rebuilt)
            )
        ).toEqual(
            candidateMoves(state, botId).map((m) => describeMove(m, state))
        );
        return rebuilt;
    }

    it("lowers a trigger whose battlefield source gained a counter since it went on the stack — `counters`", () => {
        const { state, botId } = counterOnTriggerSourcePosition();
        const visionary = state.players[0].battlefield.find(
            (c) => cardName(c) === "Elvish Visionary"
        )!;
        // The premise: the source and its item disagree on `counters`.
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "elvish-visionary-trigger",
        ]);
        expect(visionary.counters).toEqual({ "+1/+1": 1 });
        expect(state.stack[0].counters ?? {}).toEqual({});
        expectJudgeable(state, botId);
        const rebuilt = expectSameCandidates(state, botId);
        const handAfter = (position: GameState) => {
            const after = structuredClone(position);
            resolveTopOfStack(after);
            return after.players[0].hand.length;
        };
        expect(handAfter(rebuilt)).toBe(handAfter(state));
    });

    it("lowers a dies trigger whose card left the graveyard since — `putIntoGraveyardThisTurn`", () => {
        const { state, botId } = diesTriggerSourceExiledPosition();
        const tarpan = state.players[1].exile.find(
            (c) => cardName(c) === "Tarpan"
        )!;
        // The premise: the item keeps the graveyard stamp its card lost.
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "tarpan-trigger",
        ]);
        expect(state.stack[0].triggerSourceId).toBe(tarpan.id);
        // It died: the stamp names the battlefield as its origin (CR 700.4).
        expect(state.stack[0].putIntoGraveyardThisTurn).toBe("battlefield");
        expect(tarpan.putIntoGraveyardThisTurn).toBeUndefined();
        expectJudgeable(state, botId);
        const rebuilt = expectSameCandidates(state, botId);
        const lifeAfter = (position: GameState) => {
            const after = structuredClone(position);
            resolveTopOfStack(after);
            return after.players.map((p) => p.life);
        };
        expect(lifeAfter(rebuilt)).toEqual(lifeAfter(state));
    });

    it("still refuses `counters` drift from a source that has left the battlefield", () => {
        const { state, botId } = modularDiedPosition();
        state.stack[0].counters = { "+1/+1": 5 };
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("snapshot:counters");
    });
});

describe("a cascade trigger sourced from its spell is judgeable (CR 702.85a, issue #12012)", () => {
    /** The opponent casts Violent Outburst; its cascade trigger sits above it,
     *  sourced from the SPELL. The Bot, holding a Bolt, decides whether to
     *  respond. */
    function cascadePosition(): { state: GameState; botId: string } {
        const state = engineBuilt(
            {
                cards: [
                    { name: "Violent Outburst", owner: "opp", zone: "hand" },
                    { name: "Mountain", owner: "opp", count: 2 },
                    { name: "Forest", owner: "opp" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "opp",
                landCount: 0,
                libraryCount: 20,
            },
            [{ kind: "cast", card: "Violent Outburst", by: "opp" }]
        );
        return { state, botId: state.players[0].id };
    }

    it("lowers instead of refusing stack-not-lowerable, and the rebuilt candidate list equals the live one", () => {
        const { state, botId } = cascadePosition();
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            undefined,
            "cascade",
        ]);
        expectJudgeable(state, botId);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        expect(outcome.lowered.spec.stack?.[1].source).toEqual({
            zone: "stack",
            index: 0,
        });
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.stack[1].triggerSourceId).toBe(rebuilt.stack[0].id);
        const rebuiltBot = rebuilt.players[0].id;
        expect(
            candidateMoves(rebuilt, rebuiltBot).map((m) =>
                describeMove(m, rebuilt)
            )
        ).toEqual(
            candidateMoves(state, botId).map((m) => describeMove(m, state))
        );
    });

    it("resolves the rebuilt cascade trigger at its stack source's mana value, as in play", () => {
        // A Bolt BELOW the cascading spell, so a trigger reading any other
        // stack object's mana value (1, not 3) walks a different library.
        const library = [
            { name: "Shardless Agent", owner: "opp" as const, position: 1 },
            { name: "Grizzly Bears", owner: "opp" as const, position: 2 },
        ].map((c) => ({ ...c, zone: "library" as const }));
        const state = engineBuilt(
            {
                cards: [
                    { name: "Violent Outburst", owner: "opp", zone: "hand" },
                    { name: "Mountain", owner: "opp", count: 2 },
                    { name: "Forest", owner: "opp" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
                    ...library,
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                activePlayer: "me",
                landCount: 0,
            },
            [
                {
                    kind: "cast",
                    card: "Lightning Bolt",
                    by: "me",
                    target: "opp",
                },
                { kind: "cast", card: "Violent Outburst", by: "opp" },
            ]
        );
        const botId = state.players[0].id;
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            undefined,
            undefined,
            "cascade",
        ]);
        const { spec, stackBlockers } = specFromState(state, {
            mySeatId: botId,
        });
        expect(stackBlockers).toEqual([]);
        expect(spec.stack?.[2].source).toEqual({ zone: "stack", index: 1 });
        // The library is hidden, so the spec counts it as filler; the rebuild
        // places the live game's own top cards instead.
        const placed: ScenarioSpec = {
            ...spec,
            cards: [...spec.cards, ...library],
        };
        delete placed.libraryCount;
        const rebuilt = buildVerdictPosition(placed);

        const outcomeOf = (position: GameState) => {
            const after = structuredClone(position);
            resolveTopOfStack(after);
            return {
                exile: after.players[1].exile.map(
                    (c) => (c.card as { id?: string }).id
                ),
                offers: (after.pendingChoices ?? []).map((c) => c.kind),
            };
        };
        // CR 702.85a — Violent Outburst's mana value is 3: the walk passes the
        // 3-drop and stops on the 2-drop, which is offered as a free cast.
        const live = outcomeOf(state);
        expect(live.exile).toEqual([
            getCardByName("Shardless Agent").id,
            getCardByName("Grizzly Bears").id,
        ]);
        expect(live.offers).toHaveLength(1);
        expect(outcomeOf(rebuilt)).toEqual(live);
    });
});

describe("an AUTHORED trigger event is checked against the vocabulary (issue #3516)", () => {
    /** A declared stack is hand-edited as often as it is lowered (ADR 0044 —
     *  the DB is the source of truth for preset scenarios), and
     *  `resolveTopOfStack` gates the trigger branch on the item carrying an
     *  event AT ALL, never on its shape. So an event naming no member of the
     *  union would resolve with every read `undefined`: a different board,
     *  silently. The rebuild throws instead, the way every other unresolvable
     *  name in a declared stack throws. */
    const authored = (event: ScenarioTriggerEvent): ScenarioSpec => ({
        cards: [
            { name: "Enduring Courage", owner: "me" },
            { name: "Grizzly Bears", owner: "me" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        stack: [
            {
                kind: "trigger",
                name: "Enduring Courage",
                controller: "me",
                abilityId: "enduring-courage-pump",
                event,
            },
        ],
    });

    it("throws on an event type that is no `GameEvent` member", () => {
        expect(() =>
            buildVerdictPosition(authored({ type: "PERMANENT_ENTER" }))
        ).toThrow(/not a GameEvent type/);
    });

    it("throws when a field is declared as the wrong kind", () => {
        expect(() =>
            buildVerdictPosition(
                authored({
                    type: "PERMANENT_ENTERED",
                    fields: {
                        // A player id declared as a scalar would rebuild as a
                        // stale id from the game it was captured in.
                        controllerId: { kind: "scalar", value: "p1" },
                    },
                })
            )
        ).toThrow(/declared as "scalar"/);
    });
});

/** CR 715.3a — Urza's Saga enters with a lore counter, so its chapter I
 *  ability triggers on the way in; Yavimaya's CR 613.1d (layer 4) static makes
 *  every land, the Saga included, a Forest. The position is read the way the
 *  verdict quiz reads it: through the wire projection and back, so the Saga on
 *  the battlefield carries the layer-derived `grantedSubtypesAdd` row its
 *  stack clone never does. */
function sagaUnderYavimayaPosition(): { state: GameState; botId: string } {
    const live = engineBuilt(
        {
            cards: [
                { name: "Yavimaya, Cradle of Growth", owner: "me" },
                { name: "Urza's Saga", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me" },
                { name: "Mountain", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        },
        [{ kind: "play-land", card: "Urza's Saga", by: "me" }]
    );
    const botId = live.players[0].id;
    const state = projectedToGameState(
        projectPublicState(live, 1, botId),
        undefined,
        botId
    );
    return { state, botId };
}

function sagaSource(state: GameState): CardInstanceState {
    const saga = state.players[0].battlefield.find(
        (card) => card.id === state.stack[0]?.triggerSourceId
    );
    if (!saga)
        throw new Error("the Saga's chapter trigger is not on the stack");
    return saga;
}

describe("a land-sourced trigger under a type-granting static (issue #10221)", () => {
    it("declares the trigger: layer-derived grant drift on the source is not snapshot drift", () => {
        const { state, botId } = sagaUnderYavimayaPosition();
        expect(state.stack).toHaveLength(1);
        // The premise: the projected source carries the layer-4 grant, the
        // stack item does not — exactly the difference the quiz refused on.
        const saga = sagaSource(state) as CardInstanceState & {
            grantedSubtypesAdd?: unknown[];
        };
        expect(saga.grantedSubtypesAdd?.length ?? 0).toBeGreaterThan(0);
        expect(
            (state.stack[0] as { grantedSubtypesAdd?: unknown[] })
                .grantedSubtypesAdd
        ).toBeUndefined();
        expectJudgeable(state, botId);
    });

    it("still refuses drift on real instance state — `damageMarked`", () => {
        const { state, botId } = sagaUnderYavimayaPosition();
        sagaSource(state).damageMarked = 1;
        const outcome = lower(state, botId);
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.error).toContain("snapshot:damageMarked");
    });
});

describe("an evoked permanent's enter triggers lower (CR 702.74a / 608.2h, issue #12014)", () => {
    /** The opponent casts an evoke Incarnation for its evoke cost through the
     *  REAL cast commit (`tryAutoCommitPendingCast`, the one that stamps the
     *  exiled card's cost snapshot), it resolves, and its two enter triggers
     *  — the evoke sacrifice and its own enter trigger — go on the stack in
     *  the order given. The position is then SAVED and loaded, as every
     *  production position is: the save codec keeps the snapshot on the
     *  trigger items and drops it from the permanent, which is the shape the
     *  quiz refused. */
    function evokedOnEntry(
        name: string,
        pitch: string,
        color: "B" | "U",
        resolveFirst: string[]
    ): { state: GameState; botId: string } {
        const built = buildVerdictPosition({
            cards: [
                { name, owner: "opp", zone: "hand" },
                { name: pitch, owner: "opp", zone: "hand" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Grizzly Bears", owner: "me", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "opp",
            landCount: 0,
            libraryCount: 20,
        });
        const opp = built.players[1];
        const incarnation = opp.hand.find(
            (c) => c.card.id === getCardByName(name).id
        )!;
        const pitched = opp.hand.find(
            (c) => c.card.id === getCardByName(pitch).id
        )!;
        built.priorityPlayerId = opp.id;
        built.pendingCast = {
            playerId: opp.id,
            cardInstanceId: incarnation.id,
            manaCost: {},
            tappedLandIds: [],
            evoked: true,
            alternativeCostHandChoice: {
                action: "exile",
                requirements: [{ filter: { color }, count: 1 }],
                excludeInstanceId: incarnation.id,
                pickedCardIds: [pitched.id],
            },
        };
        expect(tryAutoCommitPendingCast(built, opp.id)).not.toBeNull();
        applyBladeSetup(built, {
            label: "evoked entry",
            setup: [
                { kind: "resolve-top" },
                { kind: "order-triggers", resolveFirst },
            ],
        });
        const state = expandState(compactState(built));
        // CR 117.3b — the active player, who has priority after the
        // resolution, passes; the Bot decides.
        state.priorityPlayerId = state.players[0].id;
        return { state, botId: state.players[0].id };
    }

    const evokedGrief = () =>
        evokedOnEntry("Grief", "Dark Ritual", "B", ["Grief", "Grief"]);

    function griefOf(state: GameState): CardInstanceState | undefined {
        return state.players[1].battlefield.find(
            (c) => c.card.id === getCardByName("Grief").id
        );
    }

    it("the saved position: the items carry the snapshot the permanent lost, and the evoke marker both carry", () => {
        const { state } = evokedGrief();
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "evoke-sacrifice",
            "grief-etb",
        ]);
        const grief = griefOf(state)!;
        expect(grief.evoked).toBe(true);
        expect(
            (grief as Partial<StackItem>).additionalSacrificeSnapshot
        ).toBeUndefined();
        for (const item of state.stack) {
            expect(item.evoked).toBe(true);
            expect(item.additionalSacrificeSnapshot?.mv).toBe(1);
        }
    });

    it("lowers instead of refusing stack-not-lowerable; the rebuilt stack and candidate list equal the live ones", () => {
        const { state, botId } = evokedGrief();
        const lines = stackFingerprint(state, seatsOf(state, botId));
        expect(lines.every((l) => l.includes("mode=evoked"))).toBe(true);
        expect(lines.every((l) => l.includes("lki{"))).toBe(true);
        expectJudgeable(state, botId);
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        expect(
            outcome.lowered.spec.cards.find((c) => c.name === "Grief")?.evoked
        ).toBe(true);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(griefOf(rebuilt)?.evoked).toBe(true);
        expect(
            candidateMoves(rebuilt, rebuilt.players[0].id).map((m) =>
                describeMove(m, rebuilt)
            )
        ).toEqual(
            candidateMoves(state, botId).map((m) => describeMove(m, state))
        );
    });

    it("the rebuild resolves both triggers to the same board: the discard, then the sacrifice", () => {
        const { state, botId } = evokedGrief();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const board = (s: GameState) =>
            s.players.map((p) =>
                [p.battlefield, p.hand, p.graveyard, p.exile].map((zone) =>
                    zone
                        .map(
                            (c) =>
                                getDefinition((c.card as { id: string }).id)
                                    ?.name
                        )
                        .sort()
                )
            );
        for (const s of [state, rebuilt]) {
            applyBladeSetup(s, {
                label: "resolve",
                setup: [
                    { kind: "resolve-top" },
                    { kind: "choose", cards: ["Grizzly Bears"] },
                    { kind: "resolve-top" },
                ],
            });
            expect(s.stack).toEqual([]);
            expect(griefOf(s)).toBeUndefined();
        }
        expect(board(rebuilt)).toEqual(board(state));
        expect(board(state)[1][2]).toEqual(["Grief"]);
    });

    it("refuses a rebuild whose triggers LOST the evoke marker or the snapshot", () => {
        const { state, botId } = evokedGrief();
        const outcome = lower(state, botId);
        if (!outcome.ok) throw new Error(outcome.error);
        const liveSeats = seatsOf(state, botId);
        for (const key of ["evoked", "additionalSacrificeSnapshot"] as const) {
            const rebuilt = buildVerdictPosition(outcome.lowered.spec);
            const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats)
            ).toBe(null);
            delete (rebuilt.stack[1] as StackItem)[key];
            expect(
                stackRebuildMismatch(state, liveSeats, rebuilt, rebuiltSeats),
                key
            ).toContain("stack index 1");
        }
    });

    it("the reported shape — an evoked Subtlety — carries no evoke or snapshot blocker", () => {
        const { state, botId } = evokedOnEntry("Subtlety", "Opt", "U", [
            "Subtlety",
            "Subtlety",
        ]);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "evoke-sacrifice",
            "subtlety-etb",
        ]);
        const outcome = lower(state, botId);
        const blocked = outcome.ok
            ? []
            : (outcome.blockers ?? []).map((b) => b.field);
        expect(
            blocked.filter((field) =>
                [
                    "evoked",
                    "additionalSacrificeSnapshot",
                    "snapshot:additionalSacrificeSnapshot",
                ].includes(field)
            )
        ).toEqual([]);
        if (!outcome.ok) throw new Error(outcome.error);
        expect(
            outcome.lowered.spec.cards.find((c) => c.name === "Subtlety")
                ?.evoked
        ).toBe(true);
    });
});
