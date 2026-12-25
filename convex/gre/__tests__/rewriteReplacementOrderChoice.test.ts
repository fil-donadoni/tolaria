// CR 616.1 (ADR 0190) — the graveyard-bound and enters-battlefield families on
// the replacement-order seam. When two replacements would send one object
// somewhere other than a graveyard (or the battlefield) and they disagree on
// where, the affected object's controller — its owner when it has none —
// chooses which applies first; the other then does nothing (CR 616.1f's first
// example). Pairs that end the event the same way raise nothing. For an entry,
// the CR 616.1a–d ladder forces its rungs ahead of the free choice, an "enter
// as a copy" choice included (616.1c), and a token's entry is a contained
// event chosen after its creation (616.1g).

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type {
    CardDefinition,
    EffectOp,
    EntersBattlefieldReplacementEvent,
    ReplacementEffect,
    ReplacementPrecedenceRung,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { restInPeace } from "../../cards/sets/big/white.cards";
import { containmentPriest } from "../../cards/sets/c14/white.cards";
import { dauthiVoidwalker } from "../../cards/sets/mh2/black.cards";
import { phyrexianMetamorph } from "../../cards/sets/nph/blue.cards";
import {
    applyPendingChoiceSubmit,
    applyReplacementOrderSubmit,
} from "../pendingChoiceSubmit";
import {
    applyEnterBattlefieldReplacements,
    graveyardDestinationFor,
    isDestinationRewriteChoiceOwed,
} from "../replacements";
import { withReplacementChoiceSession } from "../replacementOrder";
import {
    createTokenPermanents,
    putReanimatedSetOnBattlefield,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const blightsteelColossus = () =>
    getDefinition("7928bb14-7631-4830-a756-26d1ea832ba2");

/** Grizzly Bears — a plain card to mill. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const MILL_ONE = "test-616-mill-one";
const PLAIN_ARTIFACT = "test-616-plain-artifact";

beforeAll(() => {
    registerTokenDefinition({
        id: MILL_ONE,
        name: MILL_ONE,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "mill", player: "controller", count: 1 } as EffectOp],
    });
    registerTokenDefinition({
        id: PLAIN_ARTIFACT,
        name: "Test Plain Artifact",
        rarity: "common",
        manaCost: { generic: 1 },
        types: ["Artifact"],
    });
});

function permanent(defId: string, controller: string, id: string) {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
    });
}

/** p1 (active) resolves "mill one card" against their own library, whose top
 *  card is `top`; p1 controls `own`, p2 controls `opp`. */
function millBoard(
    top: CardInstanceState,
    opp: CardInstanceState[],
    own: CardInstanceState[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                library: [
                    top,
                    makeInstance(BEARS, {
                        id: "under",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "library",
                    }),
                ],
                battlefield: own,
            }),
            makePlayer("p2", { battlefield: opp }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    pushSpell(state, MILL_ONE, "p1");
    return state;
}

const libraryCard = (defId: string, id: string) =>
    makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "library",
    });

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

const zoneIds = (
    state: GameState,
    zone: "library" | "graveyard" | "exile",
    playerId = "p1"
) => state.players.find((p) => p.id === playerId)![zone].map((c) => c.id);

const BLIGHTSTEEL = `bs|${blightsteelColossus().replacementEffects![0].id}`;
const REST_IN_PEACE = `rip|${restInPeace().replacementEffects![0].id}`;

describe("CR 616.1f — two diverging graveyard-bound replacements: the card's owner picks, the other does nothing", () => {
    // Blightsteel Colossus is milled from p1's library under p2's Rest in
    // Peace: exile it, or shuffle it back. In the library it has no
    // controller, so its owner chooses (CR 616.1).
    const board = () =>
        millBoard(libraryCard(blightsteelColossus().id, "bs"), [
            permanent(restInPeace().id, "p2", "rip"),
        ]);

    it("asks the owner before anything resolves, naming each effect", () => {
        const state = board();
        expect(resolveTopOfStack(state)).toBeNull();
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.replacementOrder?.resume).toBe("stack");
        expect(head?.options?.map((o) => o.id)).toEqual([
            BLIGHTSTEEL,
            REST_IN_PEACE,
        ]);
        expect(head?.options?.[1].label).toBe(
            "Rest in Peace: If a card or token would be put into a graveyard from anywhere, exile it instead."
        );
        expect(head?.prompt).toBe(
            "Blightsteel Colossus would be put into a graveyard. Choose which effect applies first."
        );
        // Nothing ran: the spell is on the stack, the card still on top.
        expect(state.stack).toHaveLength(1);
        expect(zoneIds(state, "library")[0]).toBe("bs");
    });

    it("Rest in Peace first exiles it, and the shuffle does nothing", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bs");
        expect(zoneIds(state, "library")).not.toContain("bs");
        expect(zoneIds(state, "graveyard")).not.toContain("bs");
    });

    it("the card's own clause first shuffles it into the library, and Rest in Peace does nothing", () => {
        const state = board();
        resolveTopOfStack(state);
        answer(state, BLIGHTSTEEL);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "library")).toContain("bs");
        expect(zoneIds(state, "exile")).not.toContain("bs");
    });

    it("an exile that stamps a counter diverges from a plain exile: Rest in Peace first leaves no void counter", () => {
        // p2's Dauthi Voidwalker exiles p1's card with a void counter; p1's
        // own Rest in Peace exiles it plain.
        const state = millBoard(
            libraryCard(BEARS, "bears"),
            [permanent(dauthiVoidwalker().id, "p2", "dauthi")],
            [permanent(restInPeace().id, "p1", "rip")]
        );
        expect(resolveTopOfStack(state)).toBeNull();
        // Two events ask p1: the milled card and the resolving sorcery,
        // also p1's, bound for p1's graveyard.
        expect(state.pendingChoices?.map((c) => c.playerId)).toEqual([
            "p1",
            "p1",
        ]);
        answer(state, REST_IN_PEACE);
        answer(state, REST_IN_PEACE);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        const exiled = state.players[0].exile.find((c) => c.id === "bears");
        expect(exiled).toBeDefined();
        expect(exiled?.counters?.void ?? 0).toBe(0);
    });

    it("outside a decision session the card's own clause leads and Rest in Peace does nothing", () => {
        const state = board();
        state.stack = [];
        const out = graveyardDestinationFor(state, "bs", "p1", "library");
        expect(out.destination).toBe("library");
    });
});

describe("CR 616.1e — graveyard-bound pairs that end the event alike raise no prompt", () => {
    it("two Rest in Peace exile the milled card without asking", () => {
        const state = millBoard(
            libraryCard(BEARS, "bears"),
            [permanent(restInPeace().id, "p2", "rip2")],
            [permanent(restInPeace().id, "p1", "rip1")]
        );
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
    });

    it("Rest in Peace beside the turn's graveyard redirect grant exiles without asking", () => {
        const state = millBoard(libraryCard(BEARS, "bears"), [
            permanent(restInPeace().id, "p2", "rip"),
        ]);
        state.graveyardBoundRedirectThisTurn = [{ ownerId: "p1" }];
        expect(resolveTopOfStack(state)).not.toBeNull();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("bears");
    });

    it("the predicate: alike rewrites are not owed, a differing or an unsettled one is", () => {
        const base = {
            kind: "graveyard-bound" as const,
            cardInstanceId: "x",
            ownerId: "p1",
            controllerId: "p1",
            fromZone: "library" as const,
            colors: [],
            destination: "graveyard" as const,
        };
        const exile = { ...base, destination: "exile" as const };
        expect(
            isDestinationRewriteChoiceOwed([
                exile,
                { ...exile, tagCounters: undefined },
            ])
        ).toBe(false);
        expect(
            isDestinationRewriteChoiceOwed([
                exile,
                { ...base, destination: "library" as const },
            ])
        ).toBe(true);
        expect(
            isDestinationRewriteChoiceOwed([
                exile,
                { ...exile, tagCounters: { void: 1 } },
            ])
        ).toBe(true);
        expect(isDestinationRewriteChoiceOwed([exile, base])).toBe(true);
        expect(isDestinationRewriteChoiceOwed([exile])).toBe(false);
    });
});

// --- Entry events: the CR 616.1a–d ladder ----------------------------------

const ENTERS: EntersBattlefieldReplacementEvent = {
    kind: "enters-battlefield",
    cardInstanceId: "entering",
    ownerId: "p1",
    controllerId: "p1",
    isToken: false,
    wasCast: true,
    types: ["Creature"],
    destination: "battlefield",
};

const rungDefId = (rung: string) => `test-616-entry-rung-${rung}`;
const FREE_EXILE = "test-616-entry-free-exile";

/** A forced-rung entry replacement: the object enters under p2's control
 *  as a noncreature artifact — a rewrite every rung can stand for, since each
 *  only has to be applied ahead of the free effect for the outcome to show. */
function rungDef(rung: ReplacementPrecedenceRung): CardDefinition {
    const effect: ReplacementEffect = {
        id: `rung-${rung}`,
        oracleText: `Rung ${rung}.`,
        eventKind: "enters-battlefield",
        precedenceRung: rung,
        appliesTo: (event) =>
            event.kind === "enters-battlefield" &&
            event.types.includes("Creature"),
        replace: (event) => {
            if (event.kind !== "enters-battlefield")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: { ...event, types: ["Artifact"] },
            };
        },
    };
    return {
        id: rungDefId(rung),
        name: `Rung ${rung}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [effect],
    };
}

const RUNGS: [string, ReplacementPrecedenceRung][] = [
    ["CR 616.1a", "self-replacement"],
    ["CR 616.1b", "enters-control"],
    ["CR 616.1c", "enters-as-copy"],
    ["CR 616.1d", "enters-back-face-up"],
];

beforeAll(() => {
    for (const [, rung] of RUNGS) registerTokenDefinition(rungDef(rung));
    registerTokenDefinition({
        id: FREE_EXILE,
        name: "Free Exile",
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            {
                id: "free-exile",
                oracleText: "If a creature would enter, exile it instead.",
                eventKind: "enters-battlefield",
                appliesTo: (event) =>
                    event.kind === "enters-battlefield" &&
                    event.types.includes("Creature"),
                replace: (event) => ({
                    kind: "modified",
                    event: { ...event, destination: "exile" } as typeof event,
                }),
            },
        ],
    });
});

describe("the entry ladder at the family's seam: a forced rung applies first, unasked (CR 616.1a–d)", () => {
    it.each(RUNGS)(
        "%s — the forced member applies ahead of a diverging free effect the conservative order ranks first, and nobody is asked",
        (_rule, rung) => {
            // p1 is active and controls the free exile, so the conservative
            // order alone would apply it first and exile the creature.
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [permanent(FREE_EXILE, "p1", "free")],
                    }),
                    makePlayer("p2", {
                        battlefield: [permanent(rungDefId(rung), "p2", "rung")],
                    }),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
            });
            let out: EntersBattlefieldReplacementEvent | undefined;
            const requests = withReplacementChoiceSession(state, true, () => {
                out = applyEnterBattlefieldReplacements(state, ENTERS);
            });
            expect(requests).toEqual([]);
            expect(out?.types).toEqual(["Artifact"]);
            expect(out?.destination).toBe("battlefield");
        }
    );

    it("CR 616.1e — with no rung, two entry redirects that diverge are the entering object's controller's choice", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent(FREE_EXILE, "p1", "free")],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(rungDefId("enters-control"), "p2", "rung"),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        // Strip the rung: the same two rewrites now meet at the free choice.
        const def = rungDef("enters-control");
        const free = { ...def.replacementEffects![0] };
        delete free.precedenceRung;
        registerTokenDefinition({
            ...def,
            id: "test-616-entry-unranked",
            replacementEffects: [free],
        });
        state.players[1].battlefield = [
            permanent("test-616-entry-unranked", "p2", "unranked"),
        ];
        const requests = withReplacementChoiceSession(state, true, () => {
            applyEnterBattlefieldReplacements(state, {
                ...ENTERS,
                controllerId: "p2",
            });
        });
        expect(requests).toHaveLength(1);
        expect(requests[0].chooserId).toBe("p2");
        expect(requests[0].options.map((o) => o.id)).toEqual([
            "free|free-exile",
            "unranked|rung-enters-control",
        ]);
    });
});

describe('CR 616.1c — an "enter as a copy" choice is made before Containment Priest is consulted', () => {
    // A reanimated Phyrexian Metamorph (not cast) copying a noncreature
    // artifact is no creature as it would enter (CR 614.12), so Containment
    // Priest's "if a nontoken creature would enter and it wasn't cast" never
    // applies to it.
    function board(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [
                        makeInstance(phyrexianMetamorph().id, {
                            id: "meta",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "graveyard",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(containmentPriest().id, "p2", "priest"),
                        permanent(PLAIN_ARTIFACT, "p2", "relic"),
                    ],
                }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
    }

    function reanimate(state: GameState) {
        const gy = state.players[0].graveyard;
        const [card] = gy.splice(0, 1);
        putReanimatedSetOnBattlefield(state, [{ card, controllerId: "p1" }]);
    }

    function answerHead(state: GameState, ids: string[]) {
        const h = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: h.playerId,
            stackItemId: h.stackItemId,
            step: h.step,
            choiceId: h.choiceId,
            cardInstanceIds: ids,
        });
    }

    it("copying the artifact, it enters", () => {
        const state = board();
        reanimate(state);
        expect(state.pendingChoices?.[0]?.asEntersCardId).toBe("meta");
        answerHead(state, ["relic"]);
        expect(zoneIds(state, "exile")).not.toContain("meta");
        expect(state.players[0].battlefield.map((c) => c.id)).toContain("meta");
    });

    it("declining the copy, it is a creature as it would enter and Priest exiles it", () => {
        const state = board();
        reanimate(state);
        answerHead(state, []);
        expect(zoneIds(state, "exile")).toContain("meta");
    });
});

describe("CR 616.1g — a token's entry is chosen after the creation that contains it", () => {
    const TOKEN_DOUBLER = "test-616g-token-doubler";
    const ENTRY_LOG = "test-616g-entry-log";
    const order: string[] = [];

    beforeAll(() => {
        registerTokenDefinition({
            id: TOKEN_DOUBLER,
            name: "Token Doubler",
            rarity: "common",
            types: ["Enchantment"],
            replacementEffects: [
                {
                    id: "double",
                    oracleText: "Twice that many tokens are created instead.",
                    eventKind: "token-created",
                    appliesTo: (event) => event.kind === "token-created",
                    replace: (event) => {
                        if (event.kind !== "token-created")
                            return { kind: "modified", event };
                        order.push(`create:${event.count}`);
                        return {
                            kind: "modified",
                            event: { ...event, count: event.count * 2 },
                        };
                    },
                },
            ],
        });
        registerTokenDefinition({
            id: ENTRY_LOG,
            name: "Entry Log",
            rarity: "common",
            types: ["Enchantment"],
            replacementEffects: [
                {
                    id: "entry-log",
                    oracleText: "Entry recorder.",
                    eventKind: "enters-battlefield",
                    appliesTo: (event) =>
                        event.kind === "enters-battlefield" && event.isToken,
                    replace: (event) => {
                        if (event.kind === "enters-battlefield")
                            order.push(`enter:${event.cardInstanceId}`);
                        return { kind: "modified", event };
                    },
                },
            ],
        });
    });

    beforeEach(() => {
        order.length = 0;
    });

    it("the creation's replacement applies first, then each created token's entry", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(TOKEN_DOUBLER, "p1", "doubler"),
                        permanent(ENTRY_LOG, "p1", "log"),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        createTokenPermanents(
            state,
            {
                name: "Soldier",
                types: ["Creature"],
                subtypes: ["Soldier"],
                power: 1,
                toughness: 1,
                colors: ["W"],
            },
            "p1",
            1
        );
        expect(order[0]).toBe("create:1");
        expect(order.slice(1)).toHaveLength(2);
        expect(order.slice(1).every((e) => e.startsWith("enter:"))).toBe(true);
    });

    it("two diverging entry redirects ask once per token the doubled creation made", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(TOKEN_DOUBLER, "p1", "doubler"),
                        permanent(FREE_EXILE, "p1", "free"),
                        permanent(rungDefId("enters-control"), "p1", "r"),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        // Unrank the control rewrite so it meets the exile at the free choice.
        const def = rungDef("enters-control");
        const free = { ...def.replacementEffects![0] };
        delete free.precedenceRung;
        registerTokenDefinition({
            ...def,
            id: "test-616g-unranked",
            replacementEffects: [free],
        });
        state.players[0].battlefield[2] = permanent(
            "test-616g-unranked",
            "p1",
            "r"
        );
        const requests = withReplacementChoiceSession(state, true, () => {
            createTokenPermanents(
                state,
                {
                    name: "Soldier",
                    types: ["Creature"],
                    subtypes: ["Soldier"],
                    power: 1,
                    toughness: 1,
                    colors: ["W"],
                },
                "p1",
                1
            );
        });
        expect(order).toEqual(["create:1"]);
        expect(requests).toHaveLength(2);
        expect(new Set(requests.map((r) => r.eventKey)).size).toBe(2);
    });
});
