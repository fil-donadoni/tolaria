// CR 613.7 (issue #14687): a rebuilt position applies its continuous effects
// in the order the live game did. The rebuild re-mints every timestamp, seat by
// seat, so before `ScenarioCard.timestamps` the `me` side always counted as the
// older whatever had happened.

import { describe, expect, it } from "vitest";
import { makeState } from "../../cards/__tests__/setup.helper";
import {
    normalizeScenarioSpec,
    type ScenarioSpec,
} from "../../debugScenarioSpec";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import {
    addCounterToCard,
    allocStaticTimestamp,
    pushContinuousEffect,
    putEmblemIntoCommandZone,
    recomputeContinuousEffects,
    type CardInstanceState,
    type GameState,
} from "../state";
import { roundTripReport } from "./loweringRoundTrip.helper";

const FIVE_BASICS = ["Forest", "Island", "Mountain", "Plains", "Swamp"];

const permanent = (state: GameState, name: string): CardInstanceState => {
    const placed = buildStateFromScenario(makeState(), {
        cards: [{ name, owner: "me" }],
    }).players[0].battlefield[0];
    const defId = (placed.card as { id?: string }).id;
    return state.players
        .flatMap((p) => p.battlefield)
        .find((c) => (c.card as { id?: string }).id === defId)!;
};

/** A live board whose `names` entered in that order. */
function live(cards: ScenarioSpec["cards"], names: string[]): GameState {
    const state = buildStateFromScenario(makeState({ nextInstanceId: 500 }), {
        cards,
    });
    // CR 613.7d: each takes the next timestamp as it enters.
    for (const name of names) {
        permanent(state, name).staticSeq = allocStaticTimestamp(state);
    }
    recomputeContinuousEffects(state);
    return state;
}

function rebuild(state: GameState, mySeatId = state.players[0].id) {
    const { spec, dropped, notCaptured } = specFromState(
        structuredClone(state),
        { mySeatId }
    );
    const rebuilt = buildStateFromScenario(
        makeState({ nextInstanceId: 9000 }),
        normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)))
    );
    return { spec, dropped, notCaptured, rebuilt };
}

const landTypes = (state: GameState, name: string) =>
    permanent(state, name).subtypes.slice().sort();

describe("the order two seats' permanents entered in survives a rebuild (CR 613.7d)", () => {
    const BOARD: ScenarioSpec["cards"] = [
        { name: "Blood Moon", owner: "me" },
        { name: "Tundra", owner: "opp" },
        { name: "Prismatic Omen", owner: "opp" },
    ];
    describe.each([
        {
            first: "Prismatic Omen",
            order: ["Prismatic Omen", "Blood Moon"],
            types: ["Mountain"],
        },
        {
            first: "Blood Moon",
            order: ["Blood Moon", "Prismatic Omen"],
            types: FIVE_BASICS,
        },
    ])("$first first", ({ order, types }) => {
        it("in the live game", () => {
            expect(landTypes(live(BOARD, order), "Tundra")).toEqual(types);
        });
        it.each([0, 1])("rebuilt with `me` = seat %i", (seat) => {
            const state = live(BOARD, order);
            const { rebuilt } = rebuild(state, state.players[seat].id);
            expect(landTypes(rebuilt, "Tundra")).toEqual(types);
        });
    });
});

describe("two sources of one seat keep their order (CR 613.7d)", () => {
    const BOARD: ScenarioSpec["cards"] = [
        { name: "Tundra", owner: "me" },
        { name: "Prismatic Omen", owner: "me" },
        { name: "Blood Moon", owner: "me" },
    ];
    it.each([
        { order: ["Prismatic Omen", "Blood Moon"], types: ["Mountain"] },
        { order: ["Blood Moon", "Prismatic Omen"], types: FIVE_BASICS },
    ])("$order", ({ order, types }) => {
        const state = live(BOARD, order);
        expect(landTypes(state, "Tundra")).toEqual(types);
        expect(landTypes(rebuild(state).rebuilt, "Tundra")).toEqual(types);
    });
});

describe("two control effects on one creature (CR 613.1b / 613.7d)", () => {
    it.each([0, 1])("rebuilt with `me` = seat %i", (seat) => {
        const state = live(
            [
                { name: "Hill Giant", owner: "me" },
                { name: "Control Magic", owner: "opp" },
                { name: "Control Magic", owner: "me" },
            ],
            []
        );
        const [mine, theirs] = state.players.map((p) => p.battlefield);
        const giant = mine.find((c) => c.attachedTo === undefined)!;
        for (const aura of [theirs[0], mine.find((c) => c !== giant)!]) {
            aura.attachedTo = giant.id;
            aura.staticSeq = allocStaticTimestamp(state);
        }
        recomputeContinuousEffects(state);
        giant.isSummoningSick = false;
        expect(permanent(state, "Hill Giant").controllerId).toBe(
            state.players[0].id
        );
        const { rebuilt } = rebuild(state, state.players[seat].id);
        const back = permanent(rebuilt, "Hill Giant");
        expect(back.controllerId).toBe(rebuilt.players[seat].id);
        // Ranking the two only at the end would hand the creature over and
        // back, and a new controller finds it summoning sick (CR 302.6).
        if (seat === 0) expect(back.isSummoningSick).toBe(false);
    });
});

describe("what else takes a timestamp keeps its place against a permanent", () => {
    const HUMILITY: ScenarioSpec["cards"] = [
        { name: "Grizzly Bears", owner: "me" },
        { name: "Humility", owner: "opp" },
    ];
    const grantReach = (state: GameState) =>
        pushContinuousEffect(state, {
            layer: 6,
            affected: {
                kind: "instances",
                instanceIds: [permanent(state, "Grizzly Bears").id],
            },
            expiry: { kind: "indefinite", controllerId: state.players[0].id },
            payload: { kind: "keyword-grant", keyword: "reach" },
            characteristicDefining: false,
        });
    const keywords = (state: GameState) =>
        permanent(state, "Grizzly Bears").staticAbilities;

    it("a resolved spell's effect, older than the permanent (CR 613.7b)", () => {
        const state = live(HUMILITY, []);
        grantReach(state);
        recomputeContinuousEffects(state);
        expect(keywords(state)).toEqual(["reach"]);
        expect(keywords(rebuild(state).rebuilt)).toEqual(["reach"]);

        permanent(state, "Humility").staticSeq = allocStaticTimestamp(state);
        recomputeContinuousEffects(state);
        expect(keywords(state)).toEqual([]);
        expect(keywords(rebuild(state).rebuilt)).toEqual([]);
    });

    it("a keyword counter, older than the permanent (CR 613.7c)", () => {
        const state = live(HUMILITY, []);
        const bears = permanent(state, "Grizzly Bears");
        addCounterToCard(state, bears, "flying", 1);
        permanent(state, "Humility").staticSeq = allocStaticTimestamp(state);
        recomputeContinuousEffects(state);
        expect(keywords(state)).toEqual([]);
        expect(keywords(rebuild(state).rebuilt)).toEqual([]);
    });

    it("a card functioning from a graveyard, younger than the permanent (CR 113.6b)", () => {
        const state = live(
            [
                ...HUMILITY!,
                { name: "Mountain", owner: "me" },
                { name: "Anger", owner: "me", zone: "graveyard" },
            ],
            []
        );
        state.players[0].graveyard[0].zoneStaticSeq =
            allocStaticTimestamp(state);
        recomputeContinuousEffects(state);
        expect(keywords(state)).toEqual(["haste"]);
        expect(keywords(rebuild(state).rebuilt)).toEqual(["haste"]);
    });

    it("an emblem, older than the permanent (CR 613.7d)", () => {
        const state = live(
            [
                { name: "Forest", owner: "me" },
                { name: "Humility", owner: "opp" },
            ],
            []
        );
        putEmblemIntoCommandZone(
            state,
            "nissa-who-shakes-the-world-emblem",
            state.players[0].id
        );
        permanent(state, "Humility").staticSeq = allocStaticTimestamp(state);
        const { rebuilt } = rebuild(state);
        expect(rebuilt.emblems![0].staticSeq!).toBeLessThan(
            permanent(rebuilt, "Humility").staticSeq!
        );
    });

    it("an added land type, older than the permanent (CR 205.1b)", () => {
        const state = live(
            [
                {
                    name: "Tundra",
                    owner: "me",
                    overlays: { subtypeAdds: ["Swamp"] },
                },
                { name: "Blood Moon", owner: "opp" },
            ],
            ["Blood Moon"]
        );
        expect(landTypes(state, "Tundra")).toEqual(["Mountain"]);
        expect(landTypes(rebuild(state).rebuilt, "Tundra")).toEqual([
            "Mountain",
        ]);
    });

    it("an animation, older than the permanent", () => {
        const state = live(
            [
                {
                    name: "Mishra's Factory",
                    owner: "me",
                    animated: {
                        power: 2,
                        toughness: 2,
                        subtype: "Assembly-Worker",
                        additionalTypes: ["Artifact"],
                        colors: ["U"],
                        grantedAbilities: ["flying"],
                        duration: { phase: "end-of-turn" },
                    },
                },
                { name: "Humility", owner: "opp" },
            ],
            ["Humility"]
        );
        const factory = permanent(state, "Mishra's Factory");
        expect(factory.staticAbilities).toEqual([]);
        const { rebuilt } = rebuild(state);
        const back = permanent(rebuilt, "Mishra's Factory");
        expect(back.staticAbilities).toEqual([]);
        expect(back.types).toEqual(factory.types);
        expect(back.colorOverrideSeq).toBe(back.animation!.seq);
    });
});

describe("a spec says the order only where the rebuild would not mint it", () => {
    it("a board that entered in seat order carries nothing", () => {
        const state = live(
            [
                { name: "Blood Moon", owner: "me" },
                { name: "Prismatic Omen", owner: "opp" },
            ],
            ["Blood Moon", "Prismatic Omen"]
        );
        expect(JSON.stringify(rebuild(state).spec)).not.toContain("timestamp");
    });

    it("a spec without it applies `me` first, whichever seat of the loaded game `me` is", () => {
        const spec: ScenarioSpec = {
            cards: [
                { name: "Blood Moon", owner: "me" },
                { name: "Tundra", owner: "opp" },
                { name: "Prismatic Omen", owner: "opp" },
            ],
        };
        for (const seat of [0, 1]) {
            const base = makeState();
            const state = buildStateFromScenario(
                base,
                spec,
                base.players[seat].id
            );
            expect(landTypes(state, "Tundra")).toEqual(FIVE_BASICS);
        }
    });

    it("an unreadable stored order is dropped, never thrown on", () => {
        const { cards } = normalizeScenarioSpec({
            cards: [
                {
                    name: "Blood Moon",
                    owner: "me",
                    timestamps: { static: "first", control: [1, "x"] },
                },
            ],
        });
        expect(cards[0].timestamps).toBeUndefined();
    });
});

describe("the round-trip check reads the order, not only the presence", () => {
    it("reports a source whose place was lost", () => {
        const state = live(
            [
                { name: "Blood Moon", owner: "me" },
                { name: "Prismatic Omen", owner: "opp" },
            ],
            ["Prismatic Omen", "Blood Moon"]
        );
        const lost = (strip: boolean) =>
            roundTripReport(state, (spec) => {
                if (strip) for (const c of spec.cards) delete c.timestamps;
            }).get("card.staticSeq");
        expect(lost(false)).toEqual([]);
        expect(lost(true)).not.toEqual([]);
    });
});
