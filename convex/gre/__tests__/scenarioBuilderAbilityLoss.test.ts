// CR 613.1f / 613.7 (issue #12485): a permanent a resolved effect left without
// abilities (Oko's Elk, Tishana's Tidebinder) lowers as
// `ScenarioCard.overlays.abilityLosses`. Before, it was rebuilt with its
// printed abilities and nothing reported the difference.

import { describe, expect, it } from "vitest";
import { makeState } from "../../cards/__tests__/setup.helper";
import { normalizeScenarioSpec } from "../../debugScenarioSpec";
import { ensureLayer6Base, syncLayer6 } from "../layer6";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import {
    allocStaticTimestamp,
    applyAbilityLossHold,
    pushContinuousEffect,
    type CardInstanceState,
    type GameState,
} from "../state";

const ANGEL = "Serra Angel";
const BEARS = "Grizzly Bears";

function board(): { state: GameState; angel: CardInstanceState } {
    const state = buildStateFromScenario(makeState(), {
        cards: [
            { name: ANGEL, owner: "opp" },
            { name: BEARS, owner: "me" },
        ],
    });
    return { state, angel: state.players[1].battlefield[0] };
}

function strip(state: GameState, card: CardInstanceState, sourceId: string) {
    ensureLayer6Base(card);
    applyAbilityLossHold(card, sourceId, allocStaticTimestamp(state), {
        restamp: true,
    });
    syncLayer6(state);
}

/** "gains reach", resolved now. */
function grantReach(state: GameState, card: CardInstanceState) {
    pushContinuousEffect(state, {
        layer: 6,
        affected: { kind: "instances", instanceIds: [card.id] },
        expiry: { kind: "indefinite", controllerId: card.controllerId },
        payload: { kind: "keyword-grant", keyword: "reach" },
        characteristicDefining: false,
    });
    syncLayer6(state);
}

function lowerAndRebuild(state: GameState) {
    const { spec, notCaptured } = specFromState(state, {
        mySeatId: state.players[0].id,
    });
    const rebuilt = buildStateFromScenario(
        makeState(),
        normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)))
    );
    return {
        entry: spec.cards.find((c) => c.name === ANGEL)!,
        refused: notCaptured.map((n) => n.field),
        rebuilt,
        rebuiltAngel: rebuilt.players[1].battlefield[0],
    };
}

describe("a permanent that lost its abilities round-trips (CR 613.1f)", () => {
    it("for good: the rebuilt Angel has neither flying nor vigilance", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        const { entry, rebuiltAngel } = lowerAndRebuild(state);
        expect(entry.overlays?.abilityLosses).toEqual([{}]);
        expect(rebuiltAngel.staticAbilities).toEqual([]);
    });

    it("for as long as a permanent remains: the source is named (CR 611.2b)", () => {
        const { state, angel } = board();
        strip(state, angel, state.players[0].battlefield[0].id);
        const { entry, rebuilt, rebuiltAngel } = lowerAndRebuild(state);
        expect(entry.overlays?.abilityLosses).toEqual([
            { source: { zone: "battlefield", name: BEARS, seat: "me" } },
        ]);
        expect(rebuiltAngel.abilityLossHolds?.[0].sourceId).toBe(
            rebuilt.players[0].battlefield[0].id
        );
    });

    it("an ability gained after the loss is kept (CR 613.7)", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        grantReach(state, angel);
        expect(angel.staticAbilities).toEqual(["reach"]);
        const { refused, rebuiltAngel } = lowerAndRebuild(state);
        expect(refused).not.toContain("abilityLossHolds");
        expect(rebuiltAngel.staticAbilities).toEqual(["reach"]);
    });

    it("one gained before it refuses by name, never comes back (CR 613.7)", () => {
        const { state, angel } = board();
        grantReach(state, angel);
        strip(state, angel, "indefinite");
        expect(angel.staticAbilities).toEqual([]);
        expect(lowerAndRebuild(state).refused).toContain("abilityLossHolds");
    });

    it("a static ability that began applying after it refuses by name (CR 613.7)", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        const later = buildStateFromScenario(
            makeState({ nextInstanceId: 50 }),
            {
                cards: [{ name: "Zombie Master", owner: "me" }],
            }
        ).players[0].battlefield[0];
        later.staticSeq = allocStaticTimestamp(state);
        state.players[0].battlefield.push(later);
        expect(lowerAndRebuild(state).refused).toContain("abilityLossHolds");
    });

    it("a source the spec cannot place refuses by name", () => {
        const { state, angel } = board();
        strip(state, angel, "gone-1");
        expect(lowerAndRebuild(state).refused).toContain("abilityLossHolds");
    });

    it("a stored row whose source does not read is dropped, never made endless", () => {
        const { cards } = normalizeScenarioSpec({
            cards: [
                {
                    name: ANGEL,
                    owner: "me",
                    overlays: { abilityLosses: [{ source: "Bears" }] },
                },
            ],
        });
        expect(cards[0].overlays).toBeUndefined();
    });
});

it("an as-enters chosen opponent is chosen on a staged board (CR 614.1c)", () => {
    const state = buildStateFromScenario(makeState(), {
        cards: [{ name: "The Rack", owner: "opp" }],
    });
    expect(state.players[1].battlefield[0].chosenPlayerId).toBe(
        state.players[0].id
    );
});
