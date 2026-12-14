// CR 608.2h / 603.10a — a stack object whose SOURCE left the battlefield after
// the object was put on the stack round-trips through the Scenario Spec: the
// entry names the departed card by seat, zone and `nth`, and carries the
// source's last known information (`StackItem.sourceLki` / `sourceLkiPower`)
// as the facts the card in its new zone no longer keeps. The rebuild derives
// the snapshot from the rebuilt card (`departedSourceImage`), and the
// resolution reads the same last known power on both boards.
//
// Every live position is built by the ENGINE (`buildBladeState`), never by
// hand. A `.bot.test.ts` because `ai/blade/runner` is a bot-only module
// (`scripts/__tests__/bot-suite-boundary.test.ts`).

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import {
    stackFingerprint,
    stackRebuildMismatch,
    type SeatOf,
} from "../verdicts/stackFingerprint";
import { resolveTopOfStack } from "../../state";
import { specFromState } from "../../scenarioBuilder";
import { describeMove } from "../../describeMove";
import { getCardByName } from "../../../cards";
import { normalizeScenarioSpec } from "../../../debugScenarioSpec";
import type { BladeSetupStep } from "../blade/types";
import type { CardInstanceState, GameState, StackItem } from "../../state";
import type { ScenarioSpec } from "../../../debugScenarioSpec";

const YETI = "Karplusan Yeti";
const YETI_FIGHT = "karplusan-yeti-fight";
const WURM = "Craw Wurm";

function engineBuilt(spec: ScenarioSpec, setup: BladeSetupStep[]): GameState {
    return buildBladeState({
        label: "departed source lowering fixture",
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

function named(
    pool: CardInstanceState[],
    name: string
): CardInstanceState | undefined {
    const id = getCardByName(name).id;
    return pool.find((c) => (c.card as { id?: string }).id === id);
}

/**
 * Karplusan Yeti (3/3) carrying a +1/+1 counter activates its fight at the
 * opponent's Craw Wurm (6/4); in response the opponent's Diabolic Edict makes
 * the Bot sacrifice it — the Yeti is its only creature. The ability waits on
 * the stack sourced from the card in the graveyard, and its resolution deals
 * damage equal to the Yeti's LAST KNOWN power, 4 (CR 608.2h): exactly the
 * Wurm's toughness, where the printed 3 would not kill it. The Bot holds
 * priority with a Bolt in hand, so the decision has a real choice.
 */
function sacrificedInResponse(): { state: GameState; botId: string } {
    const state = engineBuilt(
        {
            cards: [
                { name: YETI, owner: "me", counters: { "+1/+1": 1 } },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: WURM, owner: "opp" },
                { name: "Swamp", owner: "opp", count: 2 },
                { name: "Diabolic Edict", owner: "opp", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            activePlayer: "me",
            landCount: 0,
            libraryCount: 20,
        },
        [
            { kind: "activate", card: YETI, ability: YETI_FIGHT, target: WURM },
            { kind: "cast", card: "Diabolic Edict", by: "opp", target: "me" },
            { kind: "resolve-top" },
            { kind: "choose", cards: [YETI] },
        ]
    );
    withoutUncapturedState(state);
    return { state, botId: state.players[0].id };
}

describe("an ability whose source was sacrificed in response round-trips (CR 608.2h, issue #12468)", () => {
    it("lowers instead of refusing: the departed card names the source, the last known information rides the entry, and the candidate list equals the live one", () => {
        const { state, botId } = sacrificedInResponse();
        // The position is the one described: the Yeti is gone, its ability
        // waits with a departure-time snapshot carrying the counter.
        expect(named(state.players[0].battlefield, YETI)).toBeUndefined();
        expect(state.stack.map((s) => s.abilityId)).toEqual([YETI_FIGHT]);
        expect(state.stack[0].sourceLkiPower).toBe(4);
        expect(state.stack[0].sourceLki?.counters).toEqual({ "+1/+1": 1 });

        const live = candidateMoves(state, botId);
        const outcome = lowerDecision(
            state,
            botId,
            describeMove(live[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(outcome.lowered.spec.stack).toEqual([
            {
                kind: "ability",
                name: YETI,
                controller: "me",
                abilityId: YETI_FIGHT,
                source: { zone: "graveyard", seat: "me" },
                sourceLki: { power: 4, tapped: true },
                targets: [{ kind: "permanent", seat: "opp", name: WURM }],
            },
        ]);
        // `lowerDecision` refuses `different-decision` on any other list, so
        // an `ok` outcome IS the equality; the count pins it is not vacuous.
        expect(outcome.lowered.candidates).toHaveLength(live.length);
        expect(live.length).toBeGreaterThan(1);
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(
            stackFingerprint(rebuilt, seatsOf(rebuilt, rebuilt.players[0].id))
        ).toEqual(stackFingerprint(state, seatsOf(state, botId)));
    });

    it("resolves on the rebuilt position reading the same last known power", () => {
        const { state, botId } = sacrificedInResponse();
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildVerdictPosition(spec);
        const yetiCard = named(rebuilt.players[0].graveyard, YETI)!;
        // The rebuilt item is sourced from the rebuilt card, and carries the
        // snapshot the departure funnel would have stamped.
        expect(rebuilt.stack[0].id).toBe(yetiCard.id);
        expect(rebuilt.stack[0].sourceLkiPower).toBe(4);
        expect(rebuilt.stack[0].sourceLki).toMatchObject({
            id: yetiCard.id,
            zone: "battlefield",
            counters: { "+1/+1": 1 },
            isTapped: true,
        });
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        // 4 damage — the last known power, not the printed 3 — is marked on
        // the 6/4 on both boards (lethal at the next SBA check, CR 704.5g).
        expect(named(state.players[1].battlefield, WURM)?.damageMarked).toBe(4);
        expect(named(rebuilt.players[1].battlefield, WURM)?.damageMarked).toBe(
            4
        );
    });

    it("refuses a rebuild that lost the last known information", () => {
        const { state, botId } = sacrificedInResponse();
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildVerdictPosition(spec);
        delete (rebuilt.stack[0] as StackItem).sourceLkiPower;
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                seatsOf(rebuilt, rebuilt.players[0].id)
            )
        ).toContain("stack index 0");
    });

    it("refuses, by name, a last-known fact the card and the declared facts cannot rebuild", () => {
        const { state, botId } = sacrificedInResponse();
        // CR 701.37b — monstrous goes with the object on departure: the card
        // in the graveyard no longer shows it, and the entry declares no such
        // fact, so the snapshot would rebuild without it.
        (state.stack[0].sourceLki as CardInstanceState).monstrous = true;
        const outcome = lowerDecision(
            state,
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.kind).toBe("stack-not-lowerable");
        expect(outcome.blockers?.map((b) => b.field)).toEqual([
            "sourceLki:monstrous",
        ]);
    });

    it("refuses a source that is in no zone the spec can name it in", () => {
        const { state, botId } = sacrificedInResponse();
        // The card moves on into its owner's HAND (CR 603.10a): a hidden zone.
        const me = state.players[0];
        const at = me.graveyard.findIndex((c) => c.id === state.stack[0].id);
        const [card] = me.graveyard.splice(at, 1);
        me.hand.push({ ...card, zone: "hand" });
        const { stackBlockers, dropped } = specFromState(state, {
            mySeatId: botId,
        });
        expect(stackBlockers.map((b) => b.field)).toEqual([
            "ability-source-not-on-battlefield",
        ]);
        expect(dropped.join(" ")).toContain("its source is in a hand, not on");
    });
});

describe("a trigger whose source left after it went on the stack round-trips (CR 608.2h, issue #12468)", () => {
    it("lowers an enter trigger whose source was Bolted in response, by its card in the graveyard and its last known information", () => {
        const VISIONARY = "Elvish Visionary";
        const state = engineBuilt(
            {
                cards: [
                    { name: VISIONARY, owner: "me" },
                    { name: "Mountain", owner: "me" },
                    { name: "Lightning Bolt", owner: "me", zone: "hand" },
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
                { kind: "etb-trigger", card: VISIONARY },
                { kind: "pass" },
                {
                    kind: "cast",
                    card: "Lightning Bolt",
                    by: "opp",
                    target: VISIONARY,
                },
                { kind: "resolve-top" },
            ]
        );
        withoutUncapturedState(state);
        const botId = state.players[0].id;
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].sourceLki).toBeDefined();
        const outcome = lowerDecision(
            state,
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        expect(outcome.lowered.spec.stack?.[0]).toMatchObject({
            kind: "trigger",
            name: VISIONARY,
            source: { zone: "graveyard", seat: "me" },
            sourceLki: { power: 1 },
        });
        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(rebuilt.stack[0].sourceLki).toBeDefined();
        expect(rebuilt.stack[0].triggerSourceId).toBe(
            named(rebuilt.players[0].graveyard, VISIONARY)!.id
        );
        expect(
            stackFingerprint(rebuilt, seatsOf(rebuilt, rebuilt.players[0].id))
        ).toEqual(stackFingerprint(state, seatsOf(state, botId)));
    });
});

describe("the departed-source fields are tolerated only where the builder has a branch for them", () => {
    const ability = {
        kind: "ability" as const,
        name: YETI,
        controller: "me" as const,
        abilityId: YETI_FIGHT,
        source: { zone: "graveyard" as const, seat: "me" as const },
        sourceLki: { power: 4, tapped: true },
    };
    const board: ScenarioSpec = {
        cards: [{ name: YETI, owner: "me", zone: "graveyard" }],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "me",
        landCount: 0,
        libraryCount: 20,
    };

    it("keeps a well-formed departed ability and drops each malformed shape", () => {
        expect(
            normalizeScenarioSpec({ ...board, stack: [ability] }).stack
        ).toEqual([ability]);
        const { sourceLki: _lki, ...withoutLki } = ability;
        expect(
            normalizeScenarioSpec({ ...board, stack: [withoutLki] }).stack
        ).toEqual([withoutLki]);
        const { source: _source, ...withoutSource } = ability;
        for (const entry of [
            // Last known information without a departed source.
            withoutSource,
            // An ability sourced from the stack.
            { ...withoutLki, source: { zone: "stack", index: 0 } },
            // A malformed fact.
            { ...ability, sourceLki: { power: "4" } },
            { ...ability, sourceLki: { tapped: 1 } },
        ]) {
            expect(
                normalizeScenarioSpec({ ...board, stack: [entry] }).stack
            ).toBeUndefined();
        }
    });

    it("the builder refuses last known information with no departed source", () => {
        const { source: _source, ...withoutSource } = ability;
        expect(() =>
            buildVerdictPosition({
                ...board,
                cards: [{ name: YETI, owner: "me" }],
                stack: [withoutSource],
            })
        ).toThrow(/sourceLki without a departed source/);
    });
});
