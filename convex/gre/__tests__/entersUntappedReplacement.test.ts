// "Lands you control enter untapped" (Spelunking) — a battlefield-scanned
// replacement effect on the entering permanent (CR 614.1d), ordered against
// every "enters tapped" replacement by the entering permanent's controller
// (CR 616.1): applied last, it leaves the land untapped, and the engine takes
// that order without asking. Gatherer's Spelunking ruling extends it to a land
// an effect simply "puts onto the battlefield tapped". A land's "pay or enter
// tapped" prompt (CR 614.12, shock lands) buys nothing under it, so it is not
// raised and nothing is paid.

import { describe, it, expect } from "vitest";
import type { CardDefinition } from "../../cards/types";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { withTemporaryDefinition } from "../../cards/registry";
import { kismet } from "../../cards/sets/leg/white.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveActivated,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { applyPlayLand } from "../playLand";
import {
    createTokenPermanents,
    getPlayer,
    putHandCardOntoBattlefield,
    putReanimatedSetOnBattlefield,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { projectPublicState } from "../../gameProjections";
import { getDefinition } from "../../cards/index";

const steamVents = () => getDefinition("054f2276-2dd5-43da-bb26-c57c560861fe");

const SOURCE_ID = "test-lands-enter-untapped";
const TAPLAND_ID = "test-enters-tapped-land";

/** An enchantment printing only "Lands you control enter untapped.", built
 *  through the compiled descriptor the grammar will emit (ADR 0054). */
const source: CardDefinition = expandCompiledStatics({
    id: SOURCE_ID,
    name: "Untapped Entry Source",
    types: ["Enchantment"],
    manaCost: { generic: 0 },
    compiledStaticEffects: [
        {
            kind: "enters-untapped-replacement",
            id: "lands-enter-untapped",
            oracleText: "Lands you control enter untapped.",
            filter: { types: ["Land"], controllerRelation: "you" },
        },
    ],
} as CardDefinition);

/** A land printing "This land enters tapped." (CR 614.1d). */
const tapland: CardDefinition = {
    id: TAPLAND_ID,
    name: "Tapped Entry Land",
    types: ["Land"],
    entersTapped: true,
} as CardDefinition;

function withDefs<T>(fn: () => T): T {
    return withTemporaryDefinition(source, () =>
        withTemporaryDefinition(tapland, fn)
    );
}

function sourceFor(controllerId: "p1" | "p2", id = "untapper") {
    return makeInstance(SOURCE_ID, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        types: ["Enchantment"],
    });
}

function boardWith(
    handCardId: string,
    p1Battlefield: ReturnType<typeof makeInstance>[],
    p2Battlefield: ReturnType<typeof makeInstance>[] = []
) {
    const card = makeInstance(handCardId, { id: "land", zone: "hand" });
    const state = makeState({
        players: [
            makePlayer("p1", { hand: [card], battlefield: p1Battlefield }),
            makePlayer("p2", { battlefield: p2Battlefield }),
        ],
    });
    return { state, player: getPlayer(state, "p1") };
}

function enteredLand(state: ReturnType<typeof makeState>) {
    return getPlayer(state, "p1").battlefield.find((c) => c.id === "land");
}

describe("enters-untapped replacement vs the land's own tapped clause (CR 614.1d / 616.1)", () => {
    it("a land printing 'enters tapped' enters UNTAPPED under the replacement", () => {
        withDefs(() => {
            const { state, player } = boardWith(TAPLAND_ID, [sourceFor("p1")]);
            applyPlayLand(state, player, "land");
            expect(enteredLand(state)?.isTapped).toBe(false);
        });
    });

    it("control: with no source the same land enters TAPPED", () => {
        withDefs(() => {
            const { state, player } = boardWith(TAPLAND_ID, []);
            applyPlayLand(state, player, "land");
            expect(enteredLand(state)?.isTapped).toBe(true);
        });
    });

    it("an OPPONENT's source does not reach lands you control ('you control')", () => {
        withDefs(() => {
            const { state, player } = boardWith(
                TAPLAND_ID,
                [],
                [sourceFor("p2")]
            );
            applyPlayLand(state, player, "land");
            expect(enteredLand(state)?.isTapped).toBe(true);
        });
    });

    it("Kismet's opponent-forced tapped entry is outranked too (CR 616.1, controller orders)", () => {
        withDefs(() => {
            const { state, player } = boardWith(
                TAPLAND_ID,
                [sourceFor("p1")],
                [
                    makeInstance(kismet().id, {
                        id: "kismet",
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "battlefield",
                    }),
                ]
            );
            applyPlayLand(state, player, "land");
            expect(enteredLand(state)?.isTapped).toBe(false);
        });
    });
});

describe("enters-untapped replacement vs a 'pay or enter tapped' prompt (CR 614.12 / 616.1)", () => {
    it("a played shock land raises NO pay-choice, pays nothing, enters untapped", () => {
        withDefs(() => {
            const { state, player } = boardWith(steamVents().id, [
                sourceFor("p1"),
            ]);
            applyPlayLand(state, player, "land");
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(enteredLand(state)?.isTapped).toBe(false);
            expect(getPlayer(state, "p1").life).toBe(20);
            expect(getPlayer(state, "p1").landsPlayedThisTurn).toBe(1);
            // The outcome survives the wire projection the client renders.
            const view = projectPublicState(state, 1, "p1");
            const projected = view.players
                .find((p) => p.id === "p1")
                ?.battlefield.find((c) => c.id === "land");
            expect(projected?.isTapped).toBe(false);
        });
    });

    it("a shock land PUT onto the battlefield by an effect raises no pay-choice either", () => {
        withDefs(() => {
            const { state } = boardWith(steamVents().id, [sourceFor("p1")]);
            expect(putHandCardOntoBattlefield(state, "p1", "land")).toBe(true);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(enteredLand(state)?.isTapped).toBe(false);
            expect(getPlayer(state, "p1").life).toBe(20);
        });
    });

    it("control: with no source the played shock land still asks", () => {
        withDefs(() => {
            const { state, player } = boardWith(steamVents().id, []);
            applyPlayLand(state, player, "land");
            expect(state.pendingChoices?.[0]?.kind).toBe("land-entry-tapped");
        });
    });
});

describe("enters-untapped replacement vs an effect's 'put onto the battlefield tapped' (Spelunking ruling)", () => {
    it("a land token created tapped enters untapped; a nonland one stays tapped", () => {
        withDefs(() => {
            const { state } = boardWith(TAPLAND_ID, [sourceFor("p1")]);
            const [landToken] = createTokenPermanents(
                state,
                {
                    name: "Forest",
                    types: ["Land"],
                    subtypes: ["Forest"],
                    entersTapped: true,
                },
                "p1"
            );
            const [creatureToken] = createTokenPermanents(
                state,
                {
                    name: "Soldier",
                    types: ["Creature"],
                    subtypes: ["Soldier"],
                    power: 1,
                    toughness: 1,
                    entersTapped: true,
                },
                "p1"
            );
            const bf = getPlayer(state, "p1").battlefield;
            expect(bf.find((c) => c.id === landToken)?.isTapped).toBe(false);
            expect(bf.find((c) => c.id === creatureToken)?.isTapped).toBe(true);
        });
    });
});

// ---------------------------------------------------------------------------
// "Put onto the battlefield tapped" is part of the ENTRY on every path (CR
// 110.5b / 614.1d): never a tap after the permanent entered, which would
// ignore the replacement and queue a "becomes tapped" event a permanent
// entering tapped never produces (CR 603.2e).
// ---------------------------------------------------------------------------

const FOREST_ID = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";
const BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const aftermathAnalyst = () =>
    getDefinition("1c1aa6f8-2d34-4f4b-9184-0eab2e4745f7");
const spelunking = () => getDefinition("d3be4257-2316-4a2e-b347-f71c0368a947");
const warpSpeed = () => getDefinition("fdb5b940-9f62-47ad-8e80-5996daad0c9b");
const pathToExile = () => getDefinition("29b7a8b1-b98e-483a-87a4-73bd831c03d4");
const erode = () => getDefinition("32e670da-7563-4f6a-a7db-4c126a440eb8");
const cultivatorColossus = () =>
    getDefinition("62dffe04-c431-440d-a8da-33c74b4bb683");

function realSource(defId: string, controllerId: "p1" | "p2") {
    return makeInstance(defId, {
        id: `src-${controllerId}`,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
    });
}

function cardIn(
    defId: string,
    id: string,
    zone: "graveyard" | "library" | "hand",
    ownerId: "p1" | "p2" = "p1"
) {
    return makeInstance(defId, { id, controllerId: ownerId, ownerId, zone });
}

/** "Whenever a permanent becomes tapped" (Freyalise's Winds, CR 701.26a):
 *  the watcher that hears a PERMANENT_TAPPED event, if one is queued. */
const winds = () =>
    makeInstance("b11cd2e0-9419-4267-807e-5b73915c748a", {
        id: "winds",
        controllerId: "p2",
        ownerId: "p2",
        zone: "battlefield",
    });

/** Whether the watcher triggered: its ability is waiting anywhere in the
 *  state (on the stack, or held for ordering). */
function becameTapped(state: GameState): boolean {
    return JSON.stringify(state).includes("freyalises-winds-tapped");
}

function permanent(state: GameState, playerId: string, id: string) {
    return getPlayer(state, playerId).battlefield.find((c) => c.id === id);
}

/** Aftermath Analyst on p1's battlefield, two Forests (and whatever else is
 *  given) in p1's graveyard; resolves "Return all land cards from your
 *  graveyard to the battlefield tapped." */
function analystReturns(
    p1Sources: ReturnType<typeof makeInstance>[],
    p2Sources: ReturnType<typeof makeInstance>[] = [],
    extraGraveyard: ReturnType<typeof makeInstance>[] = []
): GameState {
    const analyst = makeInstance(aftermathAnalyst().id, {
        id: "analyst",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [analyst, ...p1Sources],
                graveyard: [
                    cardIn(FOREST_ID, "gy-forest-1", "graveyard"),
                    cardIn(FOREST_ID, "gy-forest-2", "graveyard"),
                    ...extraGraveyard,
                ],
            }),
            makePlayer("p2", { battlefield: p2Sources }),
        ],
    });
    state.pendingEvents = [];
    resolveActivated(state, analyst, "aftermath-analyst-return-lands");
    return state;
}

describe("a batch returned 'to the battlefield tapped' (Aftermath Analyst, CR 110.5b / 614.1d)", () => {
    it("Spelunking: every land enters untapped, on the wire too", () => {
        const state = analystReturns([realSource(spelunking().id, "p1")]);
        expect(permanent(state, "p1", "gy-forest-1")?.isTapped).toBe(false);
        expect(permanent(state, "p1", "gy-forest-2")?.isTapped).toBe(false);
        const projected = projectPublicState(state, 1, "p1")
            .players.find((p) => p.id === "p1")
            ?.battlefield.find((c) => c.id === "gy-forest-1");
        expect(projected?.isTapped).toBe(false);
    });

    it("Warp Speed: every land enters untapped", () => {
        const state = analystReturns([realSource(warpSpeed().id, "p1")]);
        expect(permanent(state, "p1", "gy-forest-1")?.isTapped).toBe(false);
        expect(permanent(state, "p1", "gy-forest-2")?.isTapped).toBe(false);
    });

    it("control: with neither, every land enters tapped and none BECOMES tapped (CR 603.2e)", () => {
        const state = analystReturns([], [winds()]);
        expect(permanent(state, "p1", "gy-forest-1")?.isTapped).toBe(true);
        expect(permanent(state, "p1", "gy-forest-2")?.isTapped).toBe(true);
        expect(becameTapped(state)).toBe(false);
    });

    it("an OPPONENT's Spelunking does not reach the returned lands", () => {
        const state = analystReturns([], [realSource(spelunking().id, "p2")]);
        expect(permanent(state, "p1", "gy-forest-1")?.isTapped).toBe(true);
    });

    it("a pay-or-enter-tapped land in the batch enters untapped: no prompt, no life paid", () => {
        const state = analystReturns(
            [realSource(spelunking().id, "p1")],
            [],
            [cardIn(steamVents().id, "gy-vents", "graveyard")]
        );
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(permanent(state, "p1", "gy-vents")?.isTapped).toBe(false);
        expect(getPlayer(state, "p1").life).toBe(20);
    });

    it("an 'enter untapped' source entering AT THE SAME TIME does not untap a land beside it", () => {
        withDefs(() => {
            const untapper = cardIn(SOURCE_ID, "gy-untapper", "graveyard");
            untapper.types = ["Enchantment"];
            const land = cardIn(FOREST_ID, "gy-forest", "graveyard");
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2")],
            });
            // The source is staged FIRST, so a scan after its staging would
            // see it on the battlefield.
            putReanimatedSetOnBattlefield(
                state,
                [
                    { card: untapper, controllerId: "p1" },
                    { card: land, controllerId: "p1" },
                ],
                true,
                { entersTapped: true }
            );
            expect(permanent(state, "p1", "gy-forest")?.isTapped).toBe(true);
        });
    });
});

/** p2's Grizzly Bears targeted by `spellId`; p2 searches a Forest out. */
function searchedLand(
    spellId: string,
    p2Sources: ReturnType<typeof makeInstance>[]
) {
    const victim = makeInstance(BEARS_ID, {
        id: "victim",
        controllerId: "p2",
        ownerId: "p2",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [victim, ...p2Sources],
                library: [cardIn(FOREST_ID, "lib-forest", "library", "p2")],
            }),
        ],
    });
    pushSpell(state, spellId, "p1", [{ type: "permanent", id: "victim" }]);
    resolveTopOfStack(state);
    state.pendingEvents = [];
    submitChoice(state, ["lib-forest"]);
    return state;
}

describe("a searched land put 'onto the battlefield tapped' (CR 110.5b / 614.1d)", () => {
    const cases: [string, () => CardDefinition][] = [
        ["Path to Exile", pathToExile],
        ["Erode", erode],
    ];
    for (const [name, def] of cases) {
        it(`${name}: untapped under Spelunking`, () => {
            const state = searchedLand(def().id, [
                realSource(spelunking().id, "p2"),
            ]);
            expect(permanent(state, "p2", "lib-forest")?.isTapped).toBe(false);
        });

        it(`${name}: tapped without it, with no PERMANENT_TAPPED (CR 603.2e)`, () => {
            const state = searchedLand(def().id, [winds()]);
            expect(permanent(state, "p2", "lib-forest")?.isTapped).toBe(true);
            expect(becameTapped(state)).toBe(false);
        });
    }
});

/** Cultivator Colossus's ETB trigger on the stack; p1 puts the hand Forest in. */
function colossusPutsLand(
    p1Sources: ReturnType<typeof makeInstance>[],
    p2Sources: ReturnType<typeof makeInstance>[] = []
) {
    const colossus = makeInstance(cultivatorColossus().id, {
        id: "colossus",
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [colossus, ...p1Sources],
                hand: [cardIn(FOREST_ID, "hand-forest", "hand")],
            }),
            makePlayer("p2", { battlefield: p2Sources }),
        ],
    });
    state.stack.push({
        ...colossus,
        id: "colossus-trigger",
        zone: "stack",
        castById: "p1",
        triggeredAbilityId: "cultivator-colossus-land-loop",
        triggerSourceId: colossus.id,
        triggerEvent: {
            type: "PERMANENT_ENTERED",
            permanentId: colossus.id,
            controllerId: "p1",
            types: ["Creature"],
        } as never,
        targets: [],
    });
    resolveTopOfStack(state);
    state.pendingEvents = [];
    submitChoice(state, ["hand-forest"]);
    return state;
}

describe("Cultivator Colossus's 'onto the battlefield tapped' (CR 110.5b / 614.1d)", () => {
    it("untapped under Spelunking", () => {
        const state = colossusPutsLand([realSource(spelunking().id, "p1")]);
        expect(permanent(state, "p1", "hand-forest")?.isTapped).toBe(false);
    });

    it("tapped without it, with no PERMANENT_TAPPED (CR 603.2e)", () => {
        const state = colossusPutsLand([], [winds()]);
        expect(permanent(state, "p1", "hand-forest")?.isTapped).toBe(true);
        expect(becameTapped(state)).toBe(false);
    });
});
