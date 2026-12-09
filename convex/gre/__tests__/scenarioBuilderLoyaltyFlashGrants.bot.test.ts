// CR 606.3 / 601.3b (issue #11504) — two per-turn facts a Verdict lowering
// used to drop: a planeswalker's spent loyalty activation and a "cast sorcery
// spells as though they had flash" grant. Each test captures a LIVE state
// carrying the fact (set directly, never through the builder's own seeding),
// lowers it with `specFromState`, rebuilds, and reads the legal-move list.
//
// It lives in the bot suite because it reads `enumerateMoves`, which
// `bot-suite-boundary.test.ts` classifies as a bot-only module (the
// `scenarioBuilderActivations.bot.test.ts` split).

import { describe, expect, it } from "vitest";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { makeState } from "../../cards/__tests__/setup.helper";
import { enumerateMoves } from "../moves";
import { describeMove } from "../describeMove";
import { teferiTimeRaveler } from "../../cards/sets/war/multicolor.cards";
import { wheelOfFortune } from "../../cards/sets/lea/red.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import {
    buildSetupFreeVerdictState,
    candidateMoves,
} from "../ai/verdicts/candidates";
import { lowerDecision } from "../ai/verdicts/lowering";
import type { CardInstanceState, GameState } from "../state";
import type { ScenarioSpec } from "../../debugScenarioSpec";

const TEFERI_ID = teferiTimeRaveler().id;

function teferiOf(state: GameState): CardInstanceState {
    const card = state.players[0].battlefield.find(
        (c) => (c.card as { id?: string }).id === TEFERI_ID
    );
    expect(card).toBeDefined();
    return card!;
}

function loyaltyActivations(state: GameState): string[] {
    const teferi = teferiOf(state);
    return enumerateMoves(state, state.players[0].id)
        .filter(
            (m) =>
                m.kind === "activate-ability" &&
                (m as { cardInstanceId?: string }).cardInstanceId === teferi.id
        )
        .map((m) => (m as { abilityId?: string }).abilityId ?? "?");
}

const TEFERI_BOARD: ScenarioSpec = {
    cards: [
        {
            name: teferiTimeRaveler().name,
            owner: "me",
            counters: { loyalty: 2 },
        },
    ],
    phase: "PRECOMBAT_MAIN",
    activePlayer: "me",
    priority: "me",
};

describe("specFromState — a spent loyalty activation survives the round trip (CR 606.3)", () => {
    it("lowers loyaltyActivationsThisTurn, and the rebuild offers no loyalty activation", () => {
        const live = buildStateFromScenario(makeState(), TEFERI_BOARD);
        // The control, on the live board before the activation: both loyalty
        // abilities are offered, so the assertion below measures the tally.
        expect(loyaltyActivations(live)).toContain("teferi-time-raveler-plus1");
        teferiOf(live).loyaltyActivationsThisTurn = 1;
        expect(loyaltyActivations(live)).toEqual([]);

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(dropped.join("\n")).not.toContain("loyaltyActivationsThisTurn");

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(teferiOf(rebuilt).loyaltyActivationsThisTurn).toBe(1);
        expect(loyaltyActivations(rebuilt)).toEqual([]);
    });
});

/** "me" holds a sorcery with the mana to cast it, in its own main phase, while
 *  the opponent's Lightning Bolt is on the stack — so only a flash grant can
 *  make the sorcery castable (CR 307.1). */
const FLASH_BOARD: ScenarioSpec = {
    cards: [{ name: wheelOfFortune().name, owner: "me", zone: "hand" }],
    landCount: 4,
    phase: "PRECOMBAT_MAIN",
    activePlayer: "me",
    priority: "me",
    stack: [
        {
            kind: "spell",
            name: lightningBolt().name,
            controller: "opp",
            targets: [{ kind: "player", seat: "me" }],
        },
    ],
};

const WHEEL_ID = wheelOfFortune().id;

function canCastWheel(state: GameState): boolean {
    const me = state.players[0];
    return enumerateMoves(state, me.id).some(
        (m) =>
            m.kind === "cast-spell" &&
            (
                me.hand.find((c) => c.id === m.cardInstanceId)?.card as {
                    id?: string;
                }
            )?.id === WHEEL_ID
    );
}

describe("specFromState — a cast-timing flash grant survives the round trip (CR 601.3b)", () => {
    it("lowers castTimingFlashGrants, and the rebuild lets the sorcery be cast over a non-empty stack", () => {
        const live = buildStateFromScenario(makeState(), FLASH_BOARD);
        expect(live.stack).toHaveLength(1);
        // The control: no grant, no cast — the stack is not empty.
        expect(canCastWheel(live)).toBe(false);
        live.castTimingFlashGrants = [
            { playerId: live.players[0].id, cardTypes: ["Sorcery"] },
        ];
        expect(canCastWheel(live)).toBe(true);

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(dropped.join("\n")).not.toContain("castTimingFlashGrants");

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.castTimingFlashGrants).toEqual([
            { playerId: rebuilt.players[0].id, cardTypes: ["Sorcery"] },
        ]);
        expect(rebuilt.stack).toHaveLength(1);
        expect(canCastWheel(rebuilt)).toBe(true);
    });

    it("places no grant for a spec that names none, even onto a game holding one", () => {
        const carrier = buildStateFromScenario(makeState(), FLASH_BOARD);
        carrier.castTimingFlashGrants = [
            { playerId: carrier.players[0].id, cardTypes: ["Sorcery"] },
        ];
        const rebuilt = buildStateFromScenario(carrier, FLASH_BOARD);
        expect(rebuilt.castTimingFlashGrants).toBeUndefined();
        expect(canCastWheel(rebuilt)).toBe(false);
    });
});

/** The position the verdict quiz refused (issue #11504): proposal #2 at seq
 *  86, Teferi's +1 already activated this turn. */
const QUIZ_POSITION: ScenarioSpec = {
    cards: [
        { name: "Thundering Falls", owner: "me" },
        { name: "Stomping Ground", owner: "me" },
        {
            name: "Wrenn and Six",
            owner: "me",
            counters: { loyalty: 5 },
            startedTurnUntapped: true,
        },
        { name: "Sacred Foundry", owner: "me" },
        {
            name: "Teferi, Time Raveler",
            owner: "me",
            activations: { "teferi-time-raveler-plus1": 1 },
            counters: { loyalty: 2 },
            startedTurnUntapped: true,
        },
        { name: "Island", owner: "opp", tapped: true, manaCommitted: true },
        {
            name: "Aether Vial",
            owner: "opp",
            counters: { charge: 2 },
            startedTurnUntapped: true,
        },
        {
            name: "Fiery Islet",
            owner: "opp",
            tapped: true,
            manaCommitted: true,
        },
        { name: "Lord of Atlantis", owner: "opp", summoningSick: true },
        {
            name: "Minamo, School at Water's Edge",
            owner: "opp",
            summoningSick: true,
        },
        { name: "Wrath of the Skies", owner: "me", zone: "hand" },
        { name: "Galvanic Discharge", owner: "me", zone: "hand" },
        {
            name: "Wooded Foothills",
            owner: "me",
            zone: "hand",
            activations: { "wooded-foothills-fetch": 1 },
        },
        { name: "Wrenn and Six", owner: "me", zone: "hand" },
        {
            name: "Arid Mesa",
            owner: "me",
            zone: "hand",
            activations: { "arid-mesa-fetch": 1 },
        },
        { name: "Raph & Mikey, Troublemakers", owner: "me", zone: "hand" },
    ],
    turn: 7,
    phase: "PRECOMBAT_MAIN",
    rngSeed: -490028498,
    life: { me: 14, opp: 18 },
    activePlayer: "me",
    priority: "me",
    passCount: 0,
    spellsCastThisTurn: { me: 0, opp: 0 },
    spellsCastThisGame: { me: 2, opp: 3 },
    stormCount: 0,
    turnsTaken: { me: 4, opp: 3 },
    markLastDrawn: true,
    hiddenHand: { opp: 5 },
    qualifyingActionLastTurn: { me: true, opp: true },
};

describe("lowerDecision — the quiz no longer refuses a turn where Teferi already activated (issue #11504)", () => {
    it("rebuilds the same candidate list, with no Teferi activation in it", () => {
        const live = buildSetupFreeVerdictState(QUIZ_POSITION);
        const me = live.players[0];
        teferiOf(live).loyaltyActivationsThisTurn = 1;
        live.castTimingFlashGrants = [
            { playerId: me.id, cardTypes: ["Sorcery"] },
        ];
        const candidates = candidateMoves(live, me.id);
        const pass = candidates.find((m) => m.kind === "pass");
        expect(pass).toBeDefined();

        const outcome = lowerDecision(live, me.id, describeMove(pass!, live));

        expect(outcome.ok ? null : `${outcome.kind}: ${outcome.error}`).toBe(
            null
        );
        if (!outcome.ok) return;
        expect(outcome.lowered.spec.cards).toContainEqual(
            expect.objectContaining({
                name: "Teferi, Time Raveler",
                loyaltyActivations: 1,
            })
        );
        expect(outcome.lowered.spec.castTimingFlashGrants).toEqual([
            { player: "me", cardTypes: ["Sorcery"] },
        ]);
        const dropped = outcome.lowered.dropped.join("\n");
        expect(dropped).not.toContain("loyaltyActivationsThisTurn");
        expect(dropped).not.toContain("castTimingFlashGrants");
    });
});
