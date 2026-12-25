// "You may reveal a <card> from among them. You may put it onto the
// battlefield if it's your turn. If you don't put it onto the battlefield, put
// it into your hand. Put the rest …": a reveal of ONE card of a looked-at
// window, whose destination is a second choice open on your own turn only
// (CR 608.2c, CR 701.20a), and the `isActivePlayer` predicate it reads
// (CR 102.1).
//
//  1. GOLDEN: the one corpus card that prints it, compiled whole.
//  2. BEHAVIOUR: the compiled script resolved through the real entry points,
//     on your turn and on the opponent's.
//  3. REFUSALS: each sentence without its neighbours, and the variants the
//     rule must not read.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../../gre/effects/validate";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const LOOK = "look at the top five cards of your library.";
const REVEAL =
    "You may reveal a creature card with mana value 3 or less from among them.";
const OFFER = "You may put it onto the battlefield if it's your turn.";
const UNLESS =
    "If you don't put it onto the battlefield, put it into your hand.";
const REST = "Put the rest on the bottom of your library in a random order.";
const FORERUNNER_TEXT = `Valiant — Whenever this creature becomes the target of a spell or ability you control for the first time each turn, ${LOOK} ${REVEAL} ${OFFER} ${UNLESS} ${REST}`;

const SCRIPT: EffectOp[] = [
    {
        op: "libraryLook",
        action: "look",
        player: "controller",
        count: 5,
        bind: "$window1",
    },
    {
        op: "choice",
        kind: "choose-library-card",
        player: "controller",
        zone: "library",
        candidates: [{ ref: "$window1" }],
        filter: { type: "Creature", manaValueAtMost: 3 },
        count: { min: 0, max: 1 },
        prompt: "You may reveal a creature card with mana value 3 or less.",
        bind: "$revealed2",
    },
    { op: "reveal", player: "controller", cards: { ref: "$revealed2" } },
    {
        op: "if",
        predicate: { picksNonEmpty: { ref: "$revealed2" } },
        then: [
            {
                op: "if",
                predicate: { isActivePlayer: "controller" },
                then: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Put the revealed card onto the battlefield?",
                        bind: "$put3",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$put3" },
                        then: [
                            {
                                op: "moveZone",
                                cards: { ref: "$revealed2" },
                                player: "controller",
                                from: "library",
                                to: "battlefield",
                            },
                        ],
                    },
                ],
            },
        ],
    },
    {
        op: "moveZone",
        cards: { ref: "$revealed2" },
        player: "controller",
        from: "library",
        to: "hand",
    },
    {
        op: "moveZone",
        cards: { ref: "$window1" },
        player: "controller",
        from: "library",
        to: "library-bottom-random",
    },
];

describe("a revealed pick offered to the battlefield — golden (CR 608.2c)", () => {
    it("Whiskervale Forerunner", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Whiskervale Forerunner",
                manaCost: "{3}{W}",
                typeLine: "Creature — Mouse Bard",
                oracleText: FORERUNNER_TEXT,
                power: "3",
                toughness: "4",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Whiskervale Forerunner",
                types: ["Creature"],
                subtypes: ["Mouse", "Bard"],
                manaCost: { X: 3, W: 1 },
                power: 3,
                toughness: 4,
                oracleText: FORERUNNER_TEXT,
                triggerDescriptors: [
                    {
                        id: "whiskervale-forerunner-trigger",
                        oracleText: FORERUNNER_TEXT,
                        head: { kind: "became-target", by: "you" },
                        maxTriggersPerTurn: 1,
                        effects: SCRIPT,
                    },
                ],
            })
        );
    });
});

const BEARS = getCardByName("Grizzly Bears").id; // MV 2
const GIANT = getCardByName("Hill Giant").id; // MV 4
const FOREST = getCardByName("Forest").id;
/** Top to bottom: the window is lib0..lib4; lib5 is a Bears below it. */
const LIBRARY = [FOREST, BEARS, GIANT, FOREST, FOREST, BEARS];
const WINDOW = ["lib0", "lib1", "lib2", "lib3", "lib4"];

/** The same body on a sorcery, compiled from its text and resolved for p1. */
function resolving(activePlayerId: string, fn: (state: GameState) => void) {
    const outcome = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{W}",
            typeLine: "Sorcery",
            oracleText: `Look${LOOK.slice(4)} ${REVEAL} ${OFFER} ${UNLESS} ${REST}`,
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    const def = {
        ...outcome.definition,
        id: "test-revealed-pick-offer",
        rarity: "common",
    } as unknown as CardDefinition;
    withTemporaryDefinition(def, () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: LIBRARY.map((cardId, i) =>
                        makeInstance(cardId, {
                            id: `lib${i}`,
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        })
                    ),
                }),
                makePlayer("p2"),
            ],
            activePlayerId,
        });
        pushSpell(state, def.id, "p1", []);
        resolveTopOfStack(state);
        fn(state);
    });
}

const head = (state: GameState) => (state.pendingChoices ?? [])[0];

function answer(state: GameState, ids: string[]): void {
    const h = head(state);
    applyPendingChoiceSubmit(state, {
        playerId: h.playerId,
        stackItemId: h.stackItemId,
        step: h.step,
        choiceId: h.choiceId,
        cardInstanceIds: ids,
    });
}

function answerOffer(state: GameState, accept: boolean): void {
    const h = head(state);
    expect(h.kind).toBe("may-pay");
    applyMayPaySubmit(state, { playerId: h.playerId, accept });
}

const zones = (state: GameState) => {
    const p1 = state.players.find((p) => p.id === "p1")!;
    return {
        hand: p1.hand.map((c) => c.id),
        battlefield: p1.battlefield.map((c) => c.id),
        library: p1.library.map((c) => c.id),
    };
};

const others = (id: string | null) => WINDOW.filter((w) => w !== id).sort();

describe("a revealed pick offered to the battlefield — resolution", () => {
    it("offers only the window's creature cards within the mana value (CR 202.3)", () => {
        resolving("p1", (state) => {
            expect(head(state).kind).toBe("choose-library-card");
            expect(head(state).candidateIds).toEqual(["lib1"]);
        });
    });

    it("on your turn, accepting puts the revealed card onto the battlefield", () => {
        resolving("p1", (state) => {
            answer(state, ["lib1"]);
            answerOffer(state, true);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const after = zones(state);
            expect(after.battlefield).toEqual(["lib1"]);
            expect(after.hand).toEqual([]);
            // The rest goes beneath the card that was never looked at.
            expect(after.library[0]).toBe("lib5");
            expect(after.library.slice(1).sort()).toEqual(others("lib1"));
        });
    });

    it("on your turn, declining puts it into your hand, where the opponent still knows it (CR 701.20a)", () => {
        resolving("p1", (state) => {
            answer(state, ["lib1"]);
            answerOffer(state, false);
            const after = zones(state);
            expect(after.battlefield).toEqual([]);
            expect(after.hand).toEqual(["lib1"]);
            expect(after.library.slice(1).sort()).toEqual(others("lib1"));
            const wire = projectPublicState(state, 1, "p2").players.find(
                (p) => p.id === "p1"
            )!;
            expect(JSON.stringify(wire.hand)).toContain("lib1");
        });
    });

    it("on the opponent's turn the revealed card goes to your hand with no offer (CR 102.1)", () => {
        resolving("p2", (state) => {
            answer(state, ["lib1"]);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const after = zones(state);
            expect(after.battlefield).toEqual([]);
            expect(after.hand).toEqual(["lib1"]);
        });
    });

    it("revealing nothing makes no offer and bottoms the whole window", () => {
        resolving("p1", (state) => {
            answer(state, []);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const after = zones(state);
            expect(after.hand).toEqual([]);
            expect(after.battlefield).toEqual([]);
            expect(after.library[0]).toBe("lib5");
            expect(after.library.slice(1).sort()).toEqual(others(null));
        });
    });
});

describe("isActivePlayer predicate (CR 102.1) — validator", () => {
    const errors = (predicate: unknown) =>
        validateEffectScript({
            id: "test-is-active-player",
            name: "Active Player Probe",
            effects: [
                {
                    op: "if",
                    predicate,
                    then: [{ op: "gainLife", player: "controller", amount: 1 }],
                },
            ],
        } as unknown as Parameters<typeof validateEffectScript>[0]);

    it("accepts a player ref and refuses anything else", () => {
        expect(errors({ isActivePlayer: "controller" })).toEqual([]);
        expect(errors({ isActivePlayer: "everyone" })).not.toEqual([]);
        expect(errors({ isActivePlayer: true })).not.toEqual([]);
    });
});

describe("a revealed pick offered to the battlefield — refusals (ADR 0105 § 2)", () => {
    const L = "Look at the top five cards of your library.";
    const refused: readonly (readonly [string, string])[] = [
        ["the reveal alone", `${L} ${REVEAL}`],
        ["the reveal with no route", `${L} ${REVEAL} ${REST}`],
        [
            "the offer with no fallback (the card's zone is unsaid)",
            `${L} ${REVEAL} ${OFFER} ${REST}`,
        ],
        ["the fallback with no offer", `${L} ${REVEAL} ${UNLESS} ${REST}`],
        [
            "another effect in the offer's place",
            `${L} ${REVEAL} Draw a card. ${UNLESS} ${REST}`,
        ],
        [
            "another effect in the fallback's place",
            `${L} ${REVEAL} ${OFFER} Draw a card. ${REST}`,
        ],
        ["no rest behind it", `${L} ${REVEAL} ${OFFER} ${UNLESS}`],
        [
            "an offer with no turn gate (no card prints it)",
            `${L} ${REVEAL} You may put it onto the battlefield. ${UNLESS} ${REST}`,
        ],
        [
            "the rest anywhere but the bottom in a random order",
            `${L} ${REVEAL} ${OFFER} ${UNLESS} Put the rest into your graveyard.`,
        ],
        [
            "a revealed window, whose cards are already shown",
            `Reveal the top five cards of your library. ${REVEAL} ${OFFER} ${UNLESS} ${REST}`,
        ],
        [
            "a card that cannot be put onto the battlefield (CR 110.4a)",
            `${L} You may reveal an instant card from among them. ${OFFER} ${UNLESS} ${REST}`,
        ],
        ["the offer behind an unrelated effect", `Draw a card. ${OFFER}`],
        ["the fallback behind an unrelated effect", `Draw a card. ${UNLESS}`],
        ["the reveal behind an unrelated effect", `Draw a card. ${REVEAL}`],
        [
            "a gate on the revealed card's own mana value (Break Out)",
            `${L} You may reveal a creature card from among them. If that card has mana value 2 or less, you may put it onto the battlefield and it gains haste until end of turn. If you didn't put the revealed card onto the battlefield this way, put it into your hand. ${REST}`,
        ],
    ];

    for (const [why, oracleText] of refused)
        it(`refuses ${why}`, () => {
            expect(
                compileCard(
                    oracleCard({
                        name: "Refusal Probe",
                        manaCost: "{1}{W}",
                        typeLine: "Sorcery",
                        oracleText,
                        power: undefined,
                        toughness: undefined,
                    })
                ).state
            ).toBe("unparsed");
        });
});
