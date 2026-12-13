// Issue #12466 — a Bot decision on a board where cards are tied to where they
// will go, or to what put them where they are, lowers instead of refusing
// `state-not-captured`:
//
//  - an exile-and-return record (`GameState.exileHeld`, CR 610.3 / 603.7a) —
//    a creature exiled by a permanent "until it leaves the battlefield",
//    lowered as `spec.exileHeld`, every object a spec reference;
//  - an exile link (`exiledBySourceId`, CR 607.2a) — a card exiled "with" a
//    permanent whose ability reads that pile, lowered as
//    `ScenarioCard.zoneChange.exiledBy`;
//  - the riders carried verbatim in `ScenarioCard.zoneChange`: the look-back
//    keywords a card left the battlefield with (CR 603.10a) and the two
//    exile-instead replacements (CR 614.1a).
//
// The live position: `me` controls Banishing Light, which exiled the
// opponent's Grizzly Bears through the engine's own exile-and-return
// primitive, and Valgavoth, Terror Eater, with the opponent's Lightning Bolt
// exiled with it — a card `me` may cast from exile during `me`'s turn
// (CR 607.2b), so whether the link survives shows in the candidate list.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import {
    exileWithAttachments,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { clearTurnScopedZoneChange } from "../verdicts/pairDerivation";
import {
    SCENARIO_ZONE_CHANGE_VALUE_KEYS,
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioZoneChange,
} from "../../../debugScenarioSpec";

const LIGHT = "Banishing Light";
const VALGAVOTH = "Valgavoth, Terror Eater";
const BEARS = "Grizzly Bears";
const BOLT = "Lightning Bolt";

/** `me`'s precombat main: Banishing Light holds the opponent's Grizzly Bears
 *  in exile, and the opponent's Lightning Bolt sits in exile linked to `me`'s
 *  Valgavoth. */
function linkedExileBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "zone-change lowering fixture",
        spec: {
            cards: [
                { name: LIGHT, owner: "me" },
                { name: VALGAVOTH, owner: "me" },
                { name: "Plains", owner: "me" },
                { name: BEARS, owner: "opp" },
                { name: BOLT, owner: "opp", zone: "exile" },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const light = named(state, LIGHT);
    // CR 610.3 — the engine's own "exile until this leaves" primitive.
    const bundleId = exileWithAttachments(state, named(state, BEARS).id, {
        sourceId: light.id,
        returnTapped: false,
        includeAttachments: false,
        untilEvent: { kind: "source-leaves" },
    });
    if (bundleId === null) throw new Error("the Bears were not exiled");
    exiled(state, BOLT).exiledBySourceId = named(state, VALGAVOTH).id;
    return { state, botId: state.players[0].id };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the battlefield`);
}

function exiled(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.exile.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} in exile`);
}

/** The name of the object an id names, in any zone the spec places. */
function nameOf(state: GameState, id: string | undefined): string {
    for (const player of state.players) {
        const zones = [
            player.battlefield,
            player.graveyard,
            player.exile,
            player.hand,
        ];
        for (const zone of zones) {
            const card = zone.find((c) => c.id === id);
            if (card) return cardNameOf(card);
        }
    }
    return `<unplaced ${id}>`;
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** Banishing Light leaves the battlefield; its return trigger goes on the
 *  stack and resolves. */
function destroyLight(state: GameState): void {
    removePermanentTo(state, named(state, LIGHT).id, "graveyard");
    processPendingActionTriggers(state);
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
}

/** One value per verbatim field, in the engine's own shape, and the card it
 *  is stamped on. */
const VALUE_SAMPLES: {
    [K in (typeof SCENARIO_ZONE_CHANGE_VALUE_KEYS)[number]]: {
        on: string;
        value: NonNullable<ScenarioZoneChange[K]>;
    };
} = {
    keywordsAtLeave: { on: VALGAVOTH, value: ["flying", "lifelink"] },
    exileOnDeath: { on: VALGAVOTH, value: true },
    exileOnLeave: { on: LIGHT, value: true },
};

describe("zone-change riders and linked exile lower (issue #12466)", () => {
    it("a creature exiled by a permanent still on the battlefield lowers instead of refusing, and that permanent leaving returns it on the rebuild as on the live board (CR 610.3 / 603.7a)", () => {
        const { state, botId } = linkedExileBoard();
        const liveMoves = describedMoves(state, botId);

        const outcome = lowerDecision(
            withoutUncapturedState(structuredClone(state)),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(outcome.lowered.spec.exileHeld).toEqual([
            {
                source: { zone: "battlefield", name: LIGHT, seat: "me" },
                host: { zone: "exile", name: BEARS, seat: "opp" },
            },
        ]);

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.exileHeld).toHaveLength(1);
        const [bundle] = rebuilt.exileHeld!;
        expect(nameOf(rebuilt, bundle.sourceId)).toBe(LIGHT);
        expect(nameOf(rebuilt, bundle.hostId)).toBe(BEARS);
        expect(bundle.hostOwnerId).toBe(rebuilt.players[1].id);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        for (const board of [state, rebuilt]) {
            destroyLight(board);
            expect(
                board.players[1].battlefield.map((c) => cardNameOf(c))
            ).toEqual([BEARS]);
            expect(board.players[1].exile.map((c) => cardNameOf(c))).toEqual([
                BOLT,
            ]);
            expect(board.exileHeld).toBeUndefined();
        }
    });

    it("a return trigger waiting on the stack after its source left still returns the creature on the rebuild (CR 603.7a / 608.2h)", () => {
        const { state, botId } = linkedExileBoard();
        removePermanentTo(state, named(state, LIGHT).id, "graveyard");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);

        const { spec, notCaptured, stackBlockers } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(stackBlockers).toEqual([]);
        expect(spec.exileHeld).toEqual([
            {
                source: { zone: "graveyard", name: LIGHT, seat: "me" },
                host: { zone: "exile", name: BEARS, seat: "opp" },
            },
        ]);

        const rebuilt = buildStateFromScenario(state, spec);
        for (const board of [state, rebuilt]) {
            resolveTopOfStack(board);
            expect(
                board.players[1].battlefield.map((c) => cardNameOf(c))
            ).toEqual([BEARS]);
        }
    });

    it("a card exiled with Valgavoth stays castable from exile on the rebuild: the link names the same permanent (CR 607.2a / 607.2b)", () => {
        const { state, botId } = linkedExileBoard();
        const live = describedMoves(state, botId);
        expect(live.some((m) => m.includes(BOLT))).toBe(true);

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured.map((n) => n.field)).not.toContain(
            "exiledBySourceId"
        );
        expect(spec.cards.find((c) => c.name === BOLT)?.zoneChange).toEqual({
            exiledBy: { zone: "battlefield", name: VALGAVOTH, seat: "me" },
        });

        const rebuilt = buildStateFromScenario(state, spec);
        expect(nameOf(rebuilt, exiled(rebuilt, BOLT).exiledBySourceId)).toBe(
            VALGAVOTH
        );
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it.each(SCENARIO_ZONE_CHANGE_VALUE_KEYS)(
        "`%s` survives specFromState → buildStateFromScenario, candidates unchanged",
        (field) => {
            const { state, botId } = linkedExileBoard();
            const { on, value } = VALUE_SAMPLES[field];
            (named(state, on) as Record<string, unknown>)[field] =
                structuredClone(value);
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            const entry = spec.cards.find((c) => c.name === on);
            expect(entry?.zoneChange?.[field]).toEqual(value);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(named(rebuilt, on)[field]).toEqual(value);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("an exile-instead rider still exiles on the rebuild when the permanent leaves (CR 614.1a)", () => {
        const { state, botId } = linkedExileBoard();
        named(state, VALGAVOTH).exileOnLeave = true;
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildStateFromScenario(state, spec);
        for (const board of [state, rebuilt]) {
            removePermanentTo(board, named(board, VALGAVOTH).id, "graveyard");
            expect(board.players[0].exile.map((c) => cardNameOf(c))).toContain(
                VALGAVOTH
            );
        }
    });

    it("an exile link to an object the spec cannot place is reported in dropped, not refused", () => {
        const { state, botId } = linkedExileBoard();
        exiled(state, BOLT).exiledBySourceId = state.players[1].library[0].id;

        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(
            spec.cards.find((c) => c.name === BOLT)?.zoneChange
        ).toBeUndefined();
        expect(dropped.filter((d) => d.includes("exiledBySourceId"))).toEqual([
            `${BOLT} (opp, exile): its exiledBySourceId names an object in no zone the scenario spec can place (a token that ceased to exist, a library card, a face-down or hidden card, a spell still on the stack) — not lowered`,
        ]);
    });

    it("an exile-and-return record naming an object the spec cannot place refuses the position", () => {
        const { state, botId } = linkedExileBoard();
        state.exileHeld![0].hostId = state.players[1].library[0].id;

        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(spec.exileHeld).toBeUndefined();
        expect(notCaptured).toEqual([
            { where: "game state", field: "exileHeld" },
        ]);
        expect(dropped.filter((d) => d.startsWith("exileHeld"))).toHaveLength(
            1
        );
    });

    it("a reference the rebuilt board does not hold throws rather than seeding a record or link that names nothing", () => {
        const { state, botId } = linkedExileBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const held = structuredClone(spec);
        held.exileHeld![0].host = { zone: "exile", name: LIGHT, seat: "opp" };
        expect(() => buildStateFromScenario(state, held)).toThrow(
            /exileHeld\[0\]\.host names "Banishing Light"/
        );
        const linked = structuredClone(spec);
        linked.cards.find((c) => c.name === BOLT)!.zoneChange = {
            exiledBy: { zone: "graveyard", name: VALGAVOTH, seat: "me" },
        };
        expect(() => buildStateFromScenario(state, linked)).toThrow(
            /exiledBy names "Valgavoth, Terror Eater"/
        );
    });

    it("a spec naming no exile-and-return record rebuilds none, even over a loaded game that holds one (CR 610.3)", () => {
        const { state, botId } = linkedExileBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        delete spec.exileHeld;
        expect(state.exileHeld).toHaveLength(1);
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.exileHeld).toBeUndefined();
    });

    it("a new turn clears the turn-scoped rider and keeps what lasts as long as the object (CR 514.2)", () => {
        const card: ScenarioCard = {
            name: VALGAVOTH,
            owner: "me",
            zoneChange: {
                exileOnDeath: true,
                exileOnLeave: true,
                keywordsAtLeave: ["flying"],
            },
        };
        clearTurnScopedZoneChange(card);
        expect(card.zoneChange).toEqual({
            exileOnLeave: true,
            keywordsAtLeave: ["flying"],
        });
        const turnOnly: ScenarioCard = {
            name: VALGAVOTH,
            owner: "me",
            zoneChange: { exileOnDeath: true },
        };
        clearTurnScopedZoneChange(turnOnly);
        expect(turnOnly.zoneChange).toBeUndefined();
    });

    it("a stored row keeps every well-formed field and drops a malformed one (ADR 0044 tolerant load)", () => {
        const ref = { zone: "battlefield", name: LIGHT, seat: "me" };
        const stored = {
            cards: [
                {
                    name: BOLT,
                    owner: "opp",
                    zone: "exile",
                    zoneChange: {
                        exiledBy: { zone: "stack", index: 0 },
                        keywordsAtLeave: ["flying", 3],
                        exileOnDeath: "yes",
                        exileOnLeave: true,
                    },
                },
                {
                    name: BEARS,
                    owner: "opp",
                    zoneChange: { exiledBy: { zone: "library", name: LIGHT } },
                },
            ],
            exileHeld: [
                {
                    source: ref,
                    host: { zone: "exile", name: BEARS, seat: "opp" },
                    attached: [ref, { zone: "stack", index: 1 }],
                    counters: { "+1/+1": 2 },
                    returnTapped: "no",
                },
                { source: ref },
            ],
        };
        const spec = normalizeScenarioSpec(stored);
        const [kept, emptied] = spec.cards;
        expect(kept.zoneChange).toEqual({
            keywordsAtLeave: ["flying"],
            exileOnLeave: true,
        });
        expect(emptied.zoneChange).toBeUndefined();
        expect(spec.exileHeld).toEqual([
            {
                source: ref,
                host: { zone: "exile", name: BEARS, seat: "opp" },
                attached: [ref],
                counters: { "+1/+1": 2 },
            },
        ]);
    });
});
