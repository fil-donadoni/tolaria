// CR 611.2a — an ability a RESOLVING ability granted a permanent with no
// duration (Urza's Saga's chapter I and II, an entry grant rider) lasts as long
// as the permanent does, and nothing on a rebuilt board grants it again. A
// decision on such a board lowers the grant (`overlays.abilityGrants`) instead
// of rebuilding a permanent without it, and a grant the spec cannot carry
// refuses by name.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { canonicalMoveKeyer } from "../../canonicalMoveKey";
import { cardNameOf } from "../../replacementOrder";
import { specFromState } from "../../scenarioBuilder";
import {
    ensureLayer6Base,
    INDEFINITE_SOURCE_ID,
    syncLayer6,
} from "../../layer6";
import {
    allocStaticTimestamp,
    applyAbilityLossHold,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { getCardByName } from "../../../cards";
import { tickChapter } from "../../../cards/sets/mh2/__tests__/urzasSagaFixtures.fixture";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
} from "../../../debugScenarioSpec";

const SAGA = "Urza's Saga";
const MANA = "urzas-saga-mana";
const CONSTRUCT = "urzas-saga-construct";

/** `me`'s precombat main: four Islands, a Dig Through Time and a graveyard
 *  to delve, so the cast is offered with or without a fifth source. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "no-duration ability grants lowering fixture",
        spec: {
            cards: [
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Dig Through Time", owner: "me", zone: "hand" },
                { name: "Island", owner: "me", zone: "graveyard" },
                { name: "Island", owner: "me", zone: "graveyard" },
                { name: "Island", owner: "me", zone: "graveyard" },
                { name: "Island", owner: "me", zone: "graveyard" },
                { name: "Hill Giant", owner: "opp" },
                ...cards,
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
    return { state, botId: state.players[0].id };
}

/** The board with an Urza's Saga whose chapters I and II have resolved
 *  through the engine (CR 715.3c, 715.2b): the two grants on it. */
function sagaBoard(): { state: GameState; botId: string } {
    const built = board([{ name: SAGA, owner: "me" }]);
    tickChapter(built.state);
    tickChapter(built.state);
    expect(grantIds(named(built.state, SAGA))).toEqual([MANA, CONSTRUCT]);
    return built;
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function grantIds(card: CardInstanceState): string[] {
    return (card.grantedActivatedAbilities ?? []).map((g) => g.abilityId);
}

function keys(state: GameState, playerId: string): string[] {
    const key = canonicalMoveKeyer(state, playerId);
    return candidateMoves(state, playerId).map(key).sort();
}

function castDescription(state: GameState, botId: string): string {
    const cast = candidateMoves(state, botId)
        .map((move) => describeMove(move, state))
        .find((d) => d.includes("Dig Through Time"));
    if (!cast) throw new Error("the board offers no Dig Through Time");
    return cast;
}

function uncaptured(state: GameState, botId: string): string[] {
    return specFromState(state, { mySeatId: botId }).notCaptured.map(
        (n) => n.field
    );
}

describe("no-duration ability grants lower (CR 611.2a)", () => {
    it("a Saga whose chapters granted its mana and Construct abilities lowers both, and the delve cast it pays for lowers ok", () => {
        const { state, botId } = sagaBoard();
        const outcome = lowerDecision(
            structuredClone(state),
            botId,
            castDescription(state, botId)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const { spec } = outcome.lowered;
        const entry = spec.cards.find((c) => c.name === SAGA);
        expect(entry?.overlays?.abilityGrants).toEqual([
            { kind: "activated", card: SAGA, abilityId: MANA },
            { kind: "activated", card: SAGA, abilityId: CONSTRUCT },
        ]);

        const rebuilt = buildVerdictPosition(spec);
        expect(grantIds(named(rebuilt, SAGA))).toEqual([MANA, CONSTRUCT]);
        // CR 602.1 — the Construct activation is offered on both boards.
        const live = keys(state, botId);
        expect(live.some((k) => k.includes(CONSTRUCT))).toBe(true);
        expect(keys(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("a Saga without its grants in the spec rebuilds without them: the grant is what the round trip carries", () => {
        const { state, botId } = sagaBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        const entry = spec.cards.find((c) => c.name === SAGA)!;
        delete entry.overlays;
        const bare = buildVerdictPosition(spec);
        expect(grantIds(named(bare, SAGA))).toEqual([]);
        expect(keys(bare, bare.players[0].id)).not.toEqual(keys(state, botId));
    });

    it("a no-duration triggered grant comes back with the same template and ability id", () => {
        const { state, botId } = board([{ name: "Hill Giant", owner: "me" }]);
        const giant = state.players[0].battlefield.find(
            (c) => cardNameOf(c) === "Hill Giant"
        )!;
        // Energy Flux's upkeep trigger, granted as a resolving ability would.
        const template = "energy-flux-upkeep";
        const flux = getCardByName("Energy Flux").id;
        giant.grantedTriggeredAbilities = [
            {
                sourceCardId: flux,
                abilityId: template,
                seq: allocStaticTimestamp(state),
            },
        ];
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const entry = spec.cards.find(
            (c) => c.name === "Hill Giant" && c.owner === "me"
        );
        expect(entry?.overlays?.abilityGrants).toEqual([
            { kind: "triggered", card: "Energy Flux", abilityId: template },
        ]);
        const rebuilt = buildVerdictPosition(spec);
        const rows = rebuilt.players[0].battlefield.find(
            (c) => cardNameOf(c) === "Hill Giant"
        )!.grantedTriggeredAbilities;
        expect(rows?.map((g) => [g.sourceCardId, g.abilityId])).toEqual([
            [flux, template],
        ]);
    });

    it("a grant an aura on the battlefield derives is not written, and the rebuild holds exactly one copy", () => {
        // Zombie Master: "Other Zombies have '{B}: Regenerate this creature.'"
        const { state, botId } = board([
            { name: "Zombie Master", owner: "me" },
            { name: "Scavenging Ghoul", owner: "me" },
        ]);
        const zombie = named(state, "Scavenging Ghoul");
        expect(zombie.grantedActivatedAbilities?.length).toBe(1);
        expect(zombie.grantedActivatedAbilities?.[0].auraId).toBeDefined();
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(
            spec.cards.find((c) => c.name === "Scavenging Ghoul")?.overlays
        ).toBeUndefined();
        const rebuilt = named(buildVerdictPosition(spec), "Scavenging Ghoul");
        expect(rebuilt.grantedActivatedAbilities?.length).toBe(1);
    });

    it("a no-duration triggered grant carrying a frozen payload refuses state-not-captured (CR 611.2c)", () => {
        const { state, botId } = sagaBoard();
        const saga = named(state, SAGA);
        saga.grantedTriggeredAbilities = [
            {
                sourceCardId: getCardByName("Energy Flux").id,
                abilityId: "energy-flux-upkeep",
                seq: allocStaticTimestamp(state),
                payload: { chosen: botId },
            },
        ];
        expect(uncaptured(state, botId)).toContain("grantedTriggeredAbilities");
        const outcome = lowerDecision(
            structuredClone(state),
            botId,
            castDescription(state, botId)
        );
        expect(outcome.ok).toBe(false);
        if (!outcome.ok) expect(outcome.kind).toBe("state-not-captured");
    });

    it("a grant naming a template its card does not hold refuses by name", () => {
        const { state, botId } = sagaBoard();
        const saga = named(state, SAGA);
        saga.grantedActivatedAbilities![0].abilityId = "no-such-ability";
        expect(uncaptured(state, botId)).toContain("grantedActivatedAbilities");
    });

    it("a grant whose template card the spec cannot name back refuses by name", () => {
        const { state, botId } = sagaBoard();
        const saga = named(state, SAGA);
        saga.grantedActivatedAbilities![0].sourceCardId = "no-such-card";
        expect(uncaptured(state, botId)).toContain("grantedActivatedAbilities");
    });

    it("a grant older than a 'loses all abilities' keeps its place below it across the round trip (CR 613.7)", () => {
        const { state, botId } = sagaBoard();
        const saga = named(state, SAGA);
        // The grants predate the loss: the loss strips them (CR 613.1f).
        ensureLayer6Base(saga);
        applyAbilityLossHold(
            saga,
            INDEFINITE_SOURCE_ID,
            allocStaticTimestamp(state)
        );
        syncLayer6(state);
        const liveKeys = keys(state, botId);
        expect(liveKeys.some((k) => k.includes(CONSTRUCT))).toBe(false);

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const rebuilt = buildVerdictPosition(spec);
        expect(keys(rebuilt, rebuilt.players[0].id)).toEqual(liveKeys);
        const rebuiltSaga = named(rebuilt, SAGA);
        const lossSeq = rebuiltSaga.abilityLossHolds![0].seq;
        for (const g of rebuiltSaga.grantedActivatedAbilities ?? []) {
            expect(g.seq!).toBeLessThan(lossSeq);
        }
    });

    it("a grant newer than a 'loses all abilities' keeps its place above it across the round trip (CR 613.7)", () => {
        const { state, botId } = sagaBoard();
        const saga = named(state, SAGA);
        ensureLayer6Base(saga);
        applyAbilityLossHold(
            saga,
            INDEFINITE_SOURCE_ID,
            allocStaticTimestamp(state)
        );
        // The grants resolve after the loss: each takes a later stamp.
        for (const g of saga.grantedActivatedAbilities ?? []) {
            g.seq = allocStaticTimestamp(state);
        }
        syncLayer6(state);
        const liveKeys = keys(state, botId);
        expect(liveKeys.some((k) => k.includes(CONSTRUCT))).toBe(true);

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const rebuilt = buildVerdictPosition(spec);
        expect(keys(rebuilt, rebuilt.players[0].id)).toEqual(liveKeys);
    });

    it("a grant on a card in exile refuses by name: the spec places grants on the battlefield only", () => {
        const { state, botId } = board([
            { name: "Lightning Bolt", owner: "me", zone: "exile" },
        ]);
        const bolt = state.players[0].exile.find(
            (c) => cardNameOf(c) === "Lightning Bolt"
        )!;
        bolt.grantedActivatedAbilities = [
            {
                sourceCardId: getCardByName(SAGA).id,
                abilityId: MANA,
                seq: allocStaticTimestamp(state),
            },
        ];
        expect(uncaptured(state, botId)).toContain("grantedActivatedAbilities");
    });

    it("a stored spec without the field normalizes and rebuilds unchanged", () => {
        const { state, botId } = board([{ name: SAGA, owner: "me" }]);
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(
            spec.cards.some((c) => c.overlays?.abilityGrants !== undefined)
        ).toBe(false);
        const normalized = normalizeScenarioSpec(structuredClone(spec));
        expect(normalized).toEqual(spec);
        const rebuilt = buildVerdictPosition(normalized!);
        expect(grantIds(named(rebuilt, SAGA))).toEqual([]);
        expect(keys(rebuilt, rebuilt.players[0].id)).toEqual(
            keys(state, botId)
        );
    });
});
