// Casting ONE HALF of a split card, end to end (CR 709.3, ADR 0121).
//
// The seam this file proves is the one CR 709.3 adds and no other cast mode
// has: the choice happens BEFORE the card is on the stack, so a split card
// offers two half options and NO printed cast. Every other mode in
// `CAST_MODE_CENSUS` is a different price for the printed spell and rides the
// printed conjunction; this one replaces it. A surface that kept offering the
// printed cast would offer a {2}{W}{U} announcement that resolves to neither
// half — and, like the CR 716.3a pre-commit problem before it, nothing
// anywhere would be red.
//
// The assertions walk the path a real cast walks: legality
// (`getLegalActions`) → the option list (`castOptionAlternativeCosts`) → the
// announcement's subject (`castSubjectDefinition`, the decision `announceCast`
// makes) → the stack item (`applyCastModeCharacteristics`, what all four
// commit sites call) → the WIRE (`projectPublicState`, all the client ever
// sees) → the departure from the stack (CR 709.4).

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    registerTestRoom,
    TEST_ROOM,
} from "../../cards/__tests__/permanentSplitCard.fixture";
import { tryGetDefinition } from "../../cards";
import { parentIdOfTwin } from "../../cards/twinId";
import { applyCopy } from "../copy";
import {
    buildSpellContext,
    putHandCardOntoBattlefield,
    removePermanentTo,
    resolveTopOfStack,
} from "../state";
import { projectPublicState } from "../../gameProjections";
import {
    applyCastModeCharacteristics,
    castSubjectDefinition,
    castSubjectView,
    independentCastOptionsFor,
} from "../castMode";
import { castOptionAlternativeCosts } from "../castPermissions";
import { NO_BOARD_LAYER_VIEW } from "../layers";
import { getLegalActions, libraryTopCastLifeCost } from "../rules";
import { castRawManaCost } from "../castCost";
import { castProhibitionReason } from "../../cards/castRestrictions";
import {
    castAsSplitHalf,
    splitCastAltCostId,
    splitCastOptionsFor,
    revertSplitIdentity,
} from "../splitCast";
import { splitHalfDefinitionId } from "../../cards/splitCard";
import type { CardInstanceState, GameState, StackItem } from "../state";

const STAND_DELIVER = getCardByName("Stand // Deliver");
const PLAINS = getCardByName("Plains").id;
const ISLAND = getCardByName("Island").id;
const HILL_GIANT = getCardByName("Hill Giant").id;

const LEFT_ID = splitHalfDefinitionId(STAND_DELIVER.id, "left");
const RIGHT_ID = splitHalfDefinitionId(STAND_DELIVER.id, "right");

/** p1 holds Stand // Deliver with `plains` Plains and `islands` Islands; p2
 *  has a Hill Giant (a legal target for BOTH halves — a creature, and a
 *  permanent). */
function position(plains: number, islands: number): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(STAND_DELIVER.id, {
                        id: "split",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    ...Array.from({ length: plains }, (_, i) =>
                        makeInstance(PLAINS, {
                            id: `plains${i}`,
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    ),
                    ...Array.from({ length: islands }, (_, i) =>
                        makeInstance(ISLAND, {
                            id: `island${i}`,
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    ),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(HILL_GIANT, {
                        id: "giant",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

const handCard = (state: GameState): CardInstanceState =>
    state.players[0].hand.find((c) => c.id === "split")!;

/** The stack item a committed half cast produces — built the way every commit
 *  site in `game.ts` builds one (spread the card out of its zone, stamp,
 *  push), so this is the real object and not a hand-written stand-in. */
function pushHalf(state: GameState, side: "left" | "right"): StackItem {
    const player = state.players[0];
    const card = player.hand.splice(
        player.hand.findIndex((c) => c.id === "split"),
        1
    )[0];
    const item: StackItem = {
        ...card,
        zone: "stack",
        castById: "p1",
        targets: [{ type: "permanent", id: "giant" }],
    };
    applyCastModeCharacteristics(
        NO_BOARD_LAYER_VIEW,
        item,
        splitCastAltCostId(STAND_DELIVER, side)
    );
    state.stack.push(item);
    return item;
}

describe("CR 709.3 — two half options, and NO printed cast", () => {
    it("the option list is exactly the two halves", () => {
        const state = position(1, 3);
        const options = castOptionAlternativeCosts(
            state,
            state.players[0],
            handCard(state)
        );
        expect(options.map((o) => o.id)).toEqual([
            splitCastAltCostId(STAND_DELIVER, "left"),
            splitCastAltCostId(STAND_DELIVER, "right"),
        ]);
        // Each row names the half being cast — `alt-cost-picker.tsx` renders
        // `description` verbatim, so this IS what the player reads.
        expect(options[0].description).toContain("Stand");
        expect(options[1].description).toContain("Deliver");
        expect(options[0].mana).toEqual({ W: 1 });
        expect(options[1].mana).toEqual({ X: 2, U: 1 });
    });

    it("the halves are the card's INDEPENDENT options, judged on their own", () => {
        const state = position(1, 3);
        expect(
            independentCastOptionsFor(handCard(state)).map((o) => o.id)
        ).toEqual([
            splitCastAltCostId(STAND_DELIVER, "left"),
            splitCastAltCostId(STAND_DELIVER, "right"),
        ]);
        // An ordinary card contributes none — the list is not "every alt cost".
        const bears = makeInstance(getCardByName("Grizzly Bears").id, {
            id: "bears",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        expect(independentCastOptionsFor(bears)).toEqual([]);
        expect(splitCastOptionsFor(bears)).toEqual([]);
    });

    it("the client is told the printed row does not exist (CR 709.3)", () => {
        // SURFACE, through the real projection: the picker's "Pay mana cost"
        // row is driven by `printedCostCastUnavailable` and nothing else.
        const state = position(1, 3);
        const projected = projectPublicState(state, 1, "p1");
        const inHand = projected.players[0].hand.find(
            (c) => c !== null && c.id === "split"
        )!;
        expect(inHand.legalActions).toContain("cast");
        expect(inHand.printedCostCastUnavailable).toBe(true);
    });
});

describe("CR 709.3a — only the CHOSEN half is evaluated", () => {
    it("each half's own cost decides legality, and neither lends it to the other", () => {
        // One Plains: Stand ({W}) is payable, Deliver ({2}{U}) is not — and
        // the card is castable, because ONE half is.
        const onePlains = position(1, 0);
        expect(
            getLegalActions(
                onePlains,
                onePlains.players[0],
                handCard(onePlains)
            )
        ).toContain("cast");
        // No land at all: neither half is payable, so the card is not
        // castable. Without the CR 709.3 leg the printed conjunction would
        // still be asking about a {2}{W}{U} cast nobody can announce.
        const noLand = position(0, 0);
        expect(
            getLegalActions(noLand, noLand.players[0], handCard(noLand))
        ).not.toContain("cast");
    });

    it("the announced SUBJECT is the twin, before any stack item exists", () => {
        const state = position(1, 3);
        const left = castSubjectDefinition(
            STAND_DELIVER,
            splitCastAltCostId(STAND_DELIVER, "left")
        );
        const right = castSubjectDefinition(
            STAND_DELIVER,
            splitCastAltCostId(STAND_DELIVER, "right")
        );
        expect(left?.id).toBe(LEFT_ID);
        expect(right?.id).toBe(RIGHT_ID);
        // And the two are NOT the same object — a census that resolved both
        // ids to one twin would pass every single-half assertion.
        expect(left?.id).not.toBe(right?.id);
        expect(left?.targetRequirement?.type).toBe("Creature");
        expect(right?.targetRequirement?.type).toContain("Enchantment");
        // The instance view every cost/timing consumer prices against.
        expect(
            (
                castSubjectView(
                    handCard(state),
                    splitCastAltCostId(STAND_DELIVER, "right")
                ).card as { id?: string }
            ).id
        ).toBe(RIGHT_ID);
    });

    it("a printed-cost announcement resolves to the CARD, not to a half", () => {
        // The fail-closed half of the same seam: with no alternative cost id
        // the subject is the combined card, which is precisely why
        // `announceCast` refuses that announcement for a split card.
        expect(castSubjectDefinition(STAND_DELIVER, undefined)?.id).toBe(
            STAND_DELIVER.id
        );
    });
});

describe("CR 709.3b — on the stack only the chosen half exists", () => {
    it("the stack item IS the half, and the other half is unreachable", () => {
        const state = position(1, 3);
        const item = pushHalf(state, "right");
        expect((item.card as { id?: string }).id).toBe(RIGHT_ID);
        expect(item.splitHalfOf).toBe(STAND_DELIVER.id);
        expect(item.types).toEqual(["Instant"]);
        // "The other half's characteristics are treated as though they didn't
        // exist" — and neither does the COMBINATION: nothing on the stack
        // costs {2}{W}{U} or is named "Stand // Deliver".
        const projected = projectPublicState(state, 1, "p1");
        const onStack = projected.stack[0];
        const shown = (onStack.card as { id?: string }).id;
        expect(shown).toBe(RIGHT_ID);
        expect(shown).not.toBe(LEFT_ID);
        expect(shown).not.toBe(STAND_DELIVER.id);
    });

    it("the LEFT half is its own object, not the right one", () => {
        const state = position(1, 3);
        const item = pushHalf(state, "left");
        expect((item.card as { id?: string }).id).toBe(LEFT_ID);
        const projected = projectPublicState(state, 1, "p1");
        expect((projected.stack[0].card as { id?: string }).id).toBe(LEFT_ID);
    });

    it("the stamp is idempotent — a re-walked commit cannot re-swap", () => {
        // Reaching the guard takes the state it exists FOR: the mark set with
        // the id NOT yet swapped. On an already-swapped item every route into
        // the stamper dead-ends earlier — the census resolves a twin with no
        // `splitHalves` and picks no mode, and the stamper's own
        // `splitTwin(twinDef, side)` is `undefined` — so an assertion made
        // there passes with the guard deleted (it did, until this rewrite).
        const state = position(1, 3);
        const player = state.players[0];
        const item: StackItem = {
            ...player.hand.splice(0, 1)[0],
            zone: "stack",
            castById: "p1",
            splitHalfOf: STAND_DELIVER.id,
        };
        castAsSplitHalf(item, "right");
        // Unchanged: the mark says a half was already announced, and a second
        // stamp must not overwrite which one.
        expect((item.card as { id?: string }).id).toBe(STAND_DELIVER.id);
        expect(item.splitHalfOf).toBe(STAND_DELIVER.id);
    });
});

describe("CR 709.4 — off the stack the card is its halves combined again", () => {
    it("the revert restores the COMBINED identity", () => {
        const state = position(1, 3);
        const item = pushHalf(state, "right");
        revertSplitIdentity(item);
        expect((item.card as { id?: string }).id).toBe(STAND_DELIVER.id);
        expect(item.splitHalfOf).toBeUndefined();
        expect(item.types).toEqual([...STAND_DELIVER.types]);
    });

    it("the revert is a no-op on an object never cast as a half", () => {
        const state = position(1, 3);
        const card = handCard(state);
        const before = (card.card as { id?: string }).id;
        revertSplitIdentity(card);
        expect((card.card as { id?: string }).id).toBe(before);
    });
});

describe("CR 709.3 outside the HAND — the halves are offered there too (issue #3344)", () => {
    /** The same board, with the split card in `zone` instead of the hand and
     *  `permission` on p1's battlefield — the shipped permissions that make a
     *  non-hand card castable at all. */
    function inZone(
        zone: "graveyard" | "library",
        permission: string | "yawgmoths-will",
        plains = 1,
        islands = 3
    ) {
        const state = position(plains, islands);
        const p1 = state.players[0];
        const card = p1.hand.splice(0, 1)[0];
        card.zone = zone;
        if (zone === "graveyard") p1.graveyard.push(card);
        else p1.library.unshift(card);
        if (permission === "yawgmoths-will") {
            // CR 305.1-analog / 601 (issue #1149) — the BROAD permission is
            // turn-scoped STATE written by the `grantGraveyardPlay` Op when
            // Yawgmoth's Will resolves, not a battlefield-derived scan. A
            // Yawgmoth's Will sitting on the battlefield grants nothing, so
            // the state is what the fixture has to set — otherwise the card
            // reaches `getLegalActions`'s zone-BLIND final branch instead and
            // the graveyard branch under test is never entered.
            state.graveyardPlayPermissionThisTurn = [
                {
                    playerId: "p1",
                    sourceId: "yawgmoths-will",
                    actions: ["cast", "play-land"],
                },
            ];
        } else {
            p1.battlefield.push(
                makeInstance(permission, {
                    id: "permission",
                    controllerId: "p1",
                    ownerId: "p1",
                })
            );
        }
        return { state, card };
    }

    const YAWGMOTHS_WILL = "yawgmoths-will" as const;
    const CITADEL = getCardByName("Bolas's Citadel").id;

    it("Yawgmoth's Will offers a graveyard cast of a split card", () => {
        const { state, card } = inZone("graveyard", YAWGMOTHS_WILL);
        expect(getLegalActions(state, state.players[0], card)).toContain(
            "cast"
        );
    });

    it("each half is priced as ITSELF from the graveyard, not as the summed card (CR 709.3a)", () => {
        // Stand is {W}, Deliver is {2}{U}; the card in the graveyard is
        // {2}{U}{W} (CR 709.4b). ONE Plains and no Islands pays for Stand and
        // for nothing else — so the summed cost would refuse the whole card.
        const { state, card } = inZone("graveyard", YAWGMOTHS_WILL, 1, 0);
        expect(getLegalActions(state, state.players[0], card)).toContain(
            "cast"
        );
        expect(
            castRawManaCost(
                state,
                card,
                "graveyard",
                splitCastAltCostId(STAND_DELIVER, "left")
            )
        ).toEqual({ W: 1 });
        expect(
            castRawManaCost(
                state,
                card,
                "graveyard",
                splitCastAltCostId(STAND_DELIVER, "right")
            )
        ).toEqual({ X: 2, U: 1 });
        // The premise: neither half's cost is the card's own, which is what
        // every non-hand branch used to price.
        expect(castRawManaCost(state, card, "graveyard")).toEqual(
            STAND_DELIVER.manaCost
        );
    });

    it("a graveyard cast with NO affordable half is still refused", () => {
        const { state, card } = inZone("graveyard", YAWGMOTHS_WILL, 0, 0);
        expect(getLegalActions(state, state.players[0], card)).not.toContain(
            "cast"
        );
    });

    it("Bolas's Citadel charges the HALF's mana value, never the combined one (CR 709.4b)", () => {
        const { state, card } = inZone("library", CITADEL);
        const p1 = state.players[0];
        expect(getLegalActions(state, p1, card)).toContain("cast");
        // Stand's mana value is 1, Deliver's is 3; the CARD's is 4 — "if you
        // cast Assault, the resulting spell is a red spell with a mana value
        // of 1" (CR 709.4b), and that spell is what pays.
        expect(
            libraryTopCastLifeCost(
                state,
                p1,
                card,
                splitCastAltCostId(STAND_DELIVER, "left")
            )
        ).toBe(1);
        expect(
            libraryTopCastLifeCost(
                state,
                p1,
                card,
                splitCastAltCostId(STAND_DELIVER, "right")
            )
        ).toBe(3);
        expect(libraryTopCastLifeCost(state, p1, card)).toBe(4);
    });

    it("a life total that covers only ONE half still licenses the cast (CR 119.4)", () => {
        const { state, card } = inZone("library", CITADEL);
        const p1 = state.players[0];
        p1.life = 2;
        // Stand costs 1 life, Deliver 3 — and the card's own summed 4 would
        // have refused both.
        expect(getLegalActions(state, p1, card)).toContain("cast");
        p1.life = 0;
        expect(getLegalActions(state, p1, card)).not.toContain("cast");
    });

    it("the escape cost stays the COMBINED cost, whichever half is announced (CR 702.138a / 709.4b)", () => {
        // Underworld Breach's escape is "equal to that card's mana cost", and
        // escape "functions while the card is in a graveyard" — where CR 709.4
        // makes the characteristics those of the two halves combined. So this
        // is the one family the announcement does NOT re-price.
        const { state, card } = inZone(
            "graveyard",
            getCardByName("Underworld Breach").id
        );
        for (const side of ["left", "right"] as const) {
            expect(
                castRawManaCost(
                    state,
                    card,
                    "graveyard",
                    splitCastAltCostId(STAND_DELIVER, side)
                )
            ).toEqual(STAND_DELIVER.manaCost);
        }
        // And the cast is genuinely offered once its CARD-level legs are
        // payable — the escape cost CR 702.138a states, plus the {2}{U}{W}
        // the board's four lands cover — so this is the escape BRANCH walking
        // the halves, not an inert cost read. Underworld Breach's non-mana leg
        // is three other cards moved out of the graveyard.
        for (const i of [0, 1, 2]) {
            state.players[0].graveyard.push(
                makeInstance(HILL_GIANT, {
                    id: `fodder${i}`,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "graveyard",
                })
            );
        }
        expect(getLegalActions(state, state.players[0], card)).toContain(
            "cast"
        );
    });

    it("the client is told the printed row does not exist in EVERY zone (CR 709.3)", () => {
        // SURFACE, through the real reducer: without the flag the cast picker
        // renders a "Pay mana cost" row whose click `announceCast` refuses
        // outright ("A split card is cast one half at a time").
        const gy = inZone("graveyard", YAWGMOTHS_WILL);
        const gyView = projectPublicState(gy.state, 1, "p1");
        expect(
            gyView.players[0].graveyard.find((c) => c.id === gy.card.id)
                ?.printedCostCastUnavailable
        ).toBe(true);

        const lib = inZone("library", CITADEL);
        const libView = projectPublicState(lib.state, 1, "p1");
        const top = libView.players[0].library.known.find(
            (k) => k.index === 0
        )?.card;
        expect(top?.printedCostCastUnavailable).toBe(true);
    });
});

describe("a cast PROHIBITION is asked of the HALF (CR 601.3a / 709.3b)", () => {
    /** p2's Meddling Mage, having named `named`. */
    function withMage(named: string): GameState {
        const state = position(1, 3);
        const mage = makeInstance(getCardByName("Meddling Mage").id, {
            id: "mage",
            controllerId: "p2",
            ownerId: "p2",
        });
        mage.chosenName = named;
        state.players[1].battlefield.push(mage);
        return state;
    }

    const optionsLegalUnder = (state: GameState): string[] =>
        independentCastOptionsFor(handCard(state))
            .filter(
                (alt) =>
                    castProhibitionReason(
                        "p1",
                        castSubjectView(handCard(state), alt.id),
                        state
                    ) === undefined
            )
            .map((alt) => alt.id);

    it("naming ONE half locks that half and leaves the other castable", () => {
        // CR 709.4a — the two half names are the only ones a player may
        // choose, so if naming one locked neither (or both) the card would be
        // unlockable (or unplayable) by Meddling Mage entirely.
        const named = withMage("Deliver");
        expect(optionsLegalUnder(named)).toEqual([
            splitCastAltCostId(STAND_DELIVER, "left"),
        ]);
        expect(
            getLegalActions(named, named.players[0], handCard(named))
        ).toContain("cast");
    });

    it("naming the OTHER half locks the other one — the discriminating pair", () => {
        const named = withMage("Stand");
        expect(optionsLegalUnder(named)).toEqual([
            splitCastAltCostId(STAND_DELIVER, "right"),
        ]);
    });

    it("naming the COMBINED string locks nothing (CR 709.4a)", () => {
        // Not a name a player may choose at all — `getChooseableCardNames`
        // never offers it and the submit gate refuses it — so a board that
        // somehow carried it must not lock a half either.
        const named = withMage("Stand // Deliver");
        expect(optionsLegalUnder(named)).toHaveLength(2);
    });
});

// CR 709.5 — a PERMANENT split card (ADR 0123 §§1–3). Its lock state rides
// the presented definition id, so every assertion reads `card.id` and the
// definition the registry hands back for it.
registerTestRoom();
const P = TEST_ROOM.id;
const BEARS = getCardByName("Grizzly Bears").id;
const BOOMERANG = getCardByName("Boomerang").id;

const idOf = (c: { card: unknown }): string | undefined =>
    (c.card as { id?: string }).id;

/** p1 holds the test Room; p2 controls Grizzly Bears. */
function roomPosition(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(P, {
                        id: "room",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bears",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

/** A committed cast of one door, built the way `pushHalf` builds one. */
function pushRoomHalf(state: GameState, side: "left" | "right"): StackItem {
    const player = state.players[0];
    const card = player.hand.splice(
        player.hand.findIndex((c) => c.id === "room"),
        1
    )[0];
    const item: StackItem = {
        ...card,
        zone: "stack",
        castById: "p1",
        targets: [],
    };
    applyCastModeCharacteristics(
        NO_BOARD_LAYER_VIEW,
        item,
        splitCastAltCostId(TEST_ROOM, side)
    );
    state.stack.push(item);
    return item;
}

const roomOnBattlefield = (state: GameState): CardInstanceState =>
    state.players[0].battlefield.find((c) => c.id === "room")!;

describe("CR 709.5d — a permanent split card ENTERS with the door that was cast", () => {
    it("a cast left door resolves into a permanent presenting `#room:left`", () => {
        const state = roomPosition();
        const item = pushRoomHalf(state, "left");
        // CR 709.3b / 709.5b — on the stack it is still the half's twin.
        expect(idOf(item)).toBe(splitHalfDefinitionId(P, "left"));
        resolveTopOfStack(state);
        const room = roomOnBattlefield(state);
        expect(idOf(room)).toBe(`${P}#room:left`);
        expect(room.splitHalfOf).toBeUndefined();
        // Only the unlocked door's rules text functions (CR 709.5).
        expect(room.staticAbilities).toEqual(["hexproof"]);
        // CR 709.5a — the shared type line.
        expect(room.types).toEqual(["Enchantment"]);
        expect(room.subtypes).toEqual(["Room"]);
    });

    it("a cast RIGHT door presents `#room:right` — the discriminating pair", () => {
        const state = roomPosition();
        pushRoomHalf(state, "right");
        resolveTopOfStack(state);
        const room = roomOnBattlefield(state);
        expect(idOf(room)).toBe(`${P}#room:right`);
        expect(room.staticAbilities).toEqual(["indestructible"]);
    });

    it("the client sees the lock state through `projectPublicState` (SURFACE)", () => {
        const state = roomPosition();
        pushRoomHalf(state, "left");
        resolveTopOfStack(state);
        const projected = projectPublicState(state, 1, "p1");
        const wire = projected.players[0].battlefield.find(
            (c) => c.id === "room"
        )!;
        const presented = idOf(wire)!;
        expect(presented).toBe(`${P}#room:left`);
        // The definition the client resolves from the wire id: one door's
        // name and cost, the parent's print.
        const def = tryGetDefinition(presented)!;
        expect(def.name).toBe("Test Vestibule");
        expect(def.manaCost).toEqual({ X: 1, W: 1 });
        expect(def.imagePrintId).toBe(P);
    });

    it("put onto the battlefield WITHOUT being cast, it enters `#room:` — no name, cost or text", () => {
        const state = roomPosition();
        expect(putHandCardOntoBattlefield(state, "p1", "room")).toBe(true);
        const room = roomOnBattlefield(state);
        expect(idOf(room)).toBe(`${P}#room:`);
        expect(room.staticAbilities).toEqual([]);
        expect(room.types).toEqual(["Enchantment"]);
        expect(room.subtypes).toEqual(["Room"]);
        const def = tryGetDefinition(idOf(room)!)!;
        expect(def.name).toBe("");
        expect(def.manaCost).toBeUndefined();
        expect(def.oracleText).toBe("");
    });

    it("leaving the battlefield, it is the printed card again (CR 709.4)", () => {
        const state = roomPosition();
        pushRoomHalf(state, "left");
        resolveTopOfStack(state);
        removePermanentTo(state, "room", "graveyard");
        const card = state.players[0].graveyard.find((c) => c.id === "room")!;
        expect(idOf(card)).toBe(P);
        expect(card.staticAbilities).toEqual(["hexproof", "indestructible"]);
    });

    it("a Room spell leaving the stack for any other zone reverts to the printed card", () => {
        // Countered, or moved off the stack: CR 709.4, never a lock state —
        // designations exist only on the battlefield (CR 709.5c).
        const state = roomPosition();
        const item = pushRoomHalf(state, "left");
        revertSplitIdentity(item);
        expect(idOf(item)).toBe(P);
    });
});

describe("CR 709.5 / 707.2 — copies of a permanent split card", () => {
    it("a copy of a Room SPELL is still a two-doored Room, and its token enters with the cast door (CR 709.5b)", () => {
        const state = roomPosition();
        const original = pushRoomHalf(state, "left");
        const fork = pushSpell(state, BOOMERANG, "p1");
        const copyId = buildSpellContext(state, fork).copyStackItem(
            original.id
        );
        state.stack = state.stack.filter((s) => s.id !== fork.id);
        const copy = state.stack.find((s) => s.id === copyId)!;
        // The twin id carries the parent, and `card.id` is copiable.
        expect(idOf(copy)).toBe(splitHalfDefinitionId(P, "left"));
        expect(parentIdOfTwin(idOf(copy)!)).toBe(P);
        resolveTopOfStack(state);
        const token = state.players[0].battlefield.find(
            (c) => c.id === copyId
        )!;
        expect(idOf(token)).toBe(`${P}#room:left`);
    });

    it("a permanent becoming a copy of a half-unlocked Room keeps ITS OWN designations — none", () => {
        // CR 707.2 copies the values derived from printed text, and CR 709.5c's
        // designations are not among them: a Clone of a Room with its left
        // door unlocked is a Room with both doors locked.
        const state = roomPosition();
        pushRoomHalf(state, "left");
        resolveTopOfStack(state);
        const room = roomOnBattlefield(state);
        const bears = state.players[1].battlefield.find(
            (c) => c.id === "bears"
        )!;
        applyCopy(state, bears, room);
        expect(idOf(bears)).toBe(`${P}#room:`);
        expect(bears.types).toEqual(["Enchantment"]);
        expect(bears.subtypes).toEqual(["Room"]);
    });

    it("a fully unlocked Room becoming a copy of a half-unlocked one keeps BOTH designations", () => {
        const state = roomPosition();
        pushRoomHalf(state, "right");
        resolveTopOfStack(state);
        const source = roomOnBattlefield(state);
        const unlocked = makeInstance(P, {
            id: "open-room",
            controllerId: "p2",
            ownerId: "p2",
        });
        state.players[1].battlefield.push(unlocked);
        applyCopy(state, unlocked, source);
        expect(idOf(unlocked)).toBe(P);
    });
});

describe("ADR 0121 unchanged — two instant/sorcery halves cast and resolve as before", () => {
    it("Stand resolves and reaches the graveyard as the COMBINED card, never a lock state", () => {
        const state = position(1, 3);
        pushHalf(state, "left");
        resolveTopOfStack(state);
        const card = state.players[0].graveyard.find((c) => c.id === "split")!;
        expect(idOf(card)).toBe(STAND_DELIVER.id);
        expect(card.splitHalfOf).toBeUndefined();
        expect(card.types).toEqual([...STAND_DELIVER.types]);
    });
});
