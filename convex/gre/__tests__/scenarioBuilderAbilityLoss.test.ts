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
    addCounterToCard,
    allocStaticTimestamp,
    applyAbilityLossHold,
    pushContinuousEffect,
    putEmblemIntoCommandZone,
    stampGraveyardStaticSources,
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

/** The rebuilt Angel has the live one's abilities, and nothing was refused. */
function expectSameAngel(
    state: GameState,
    angel: CardInstanceState
): GameState {
    const { refused, rebuilt, rebuiltAngel } = lowerAndRebuild(state);
    expect(refused).not.toContain("abilityLossHolds");
    expect(rebuiltAngel.staticAbilities).toEqual(angel.staticAbilities);
    return rebuilt;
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

    it("one gained before it stays lost (CR 613.7)", () => {
        const { state, angel } = board();
        grantReach(state, angel);
        strip(state, angel, "indefinite");
        expect(angel.staticAbilities).toEqual([]);
        expectSameAngel(state, angel);
    });

    it("a static ability that began applying after it keeps its place (CR 613.7)", () => {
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
        const rebuilt = expectSameAngel(state, angel);
        const master = rebuilt.players[0].battlefield[1];
        const loss = rebuilt.players[1].battlefield[0].abilityLossHolds![0];
        expect(master.staticSeq!).toBeGreaterThan(loss.seq);
    });

    // Each stamped on the LIVE state after the loss, so the live permanent keeps
    // what it grants; a rebuild without ranks would stamp all three first.
    it("a keyword counter put on after it is kept (CR 613.7)", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        addCounterToCard(state, angel, "flying", 1);
        syncLayer6(state);
        expect(angel.staticAbilities).toEqual(["flying"]);
        expectSameAngel(state, angel);
    });

    it("a keyword counter it already had stays lost (CR 613.7)", () => {
        const { state, angel } = board();
        addCounterToCard(state, angel, "reach", 1);
        strip(state, angel, "indefinite");
        const { refused, rebuiltAngel } = lowerAndRebuild(state);
        expect(refused).not.toContain("abilityLossHolds");
        expect(rebuiltAngel.staticAbilities).toEqual([]);
    });

    it("an ability that began functioning from a graveyard after it is kept (CR 113.6b)", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        const anger = buildStateFromScenario(
            makeState({ nextInstanceId: 50 }),
            {
                cards: [{ name: "Anger", owner: "me", zone: "graveyard" }],
            }
        ).players[0].graveyard[0];
        delete anger.zoneStaticSeq;
        state.players[0].graveyard.push(anger);
        stampGraveyardStaticSources(state);
        const rebuilt = expectSameAngel(state, angel);
        const loss = rebuilt.players[1].battlefield[0].abilityLossHolds![0];
        expect(rebuilt.players[0].graveyard[0].zoneStaticSeq!).toBeGreaterThan(
            loss.seq
        );
    });

    it("an emblem created after it keeps its place (CR 613.7d)", () => {
        const { state, angel } = board();
        strip(state, angel, "indefinite");
        putEmblemIntoCommandZone(
            state,
            "nissa-who-shakes-the-world-emblem",
            state.players[0].id
        );
        const rebuilt = expectSameAngel(state, angel);
        const loss = rebuilt.players[1].battlefield[0].abilityLossHolds![0];
        expect(rebuilt.emblems![0].staticSeq!).toBeGreaterThan(loss.seq);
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

describe("an as-enters chosen opponent (CR 614.1c)", () => {
    const rack = () =>
        buildStateFromScenario(makeState(), {
            cards: [{ name: "The Rack", owner: "opp" }],
        });

    it("is chosen on a staged board", () => {
        const state = rack();
        expect(state.players[1].battlefield[0].chosenPlayerId).toBe(
            state.players[0].id
        );
    });

    it("keeps its choice when the permanent has changed controllers", () => {
        const state = rack();
        const [me, opp] = state.players;
        // Mine now, and it still hits me.
        const stolen = opp.battlefield.pop()!;
        stolen.controllerId = me.id;
        me.battlefield.push(stolen);
        const rebuilt = lowerAndRebuild(state).rebuilt.players[0];
        expect(rebuilt.battlefield[0].chosenPlayerId).toBe(rebuilt.id);
    });

    it("refuses by name when it names no player of the game", () => {
        const state = rack();
        state.players[1].battlefield[0].chosenPlayerId = "nobody";
        expect(lowerAndRebuild(state).refused).toContain("chosenPlayerId");
    });
});
