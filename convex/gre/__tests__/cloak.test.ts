// Cloak (CR 701.58, issue #10530) — the engine half of the keyword action:
//   - CR 701.58a: a cloaked card enters face down as a 2/2 with ward {2}, and
//     the ward is a live CR 702.21a trigger (an opponent's targeting spell is
//     countered unless they pay {2}); a CR 707.2 copy of it keeps the ward.
//   - CR 701.58b: the turn-face-up special action for the real card's mana
//     cost, refused for a noncreature or a land card.
//   - CR 701.58c: a cloaked morph card offers both procedures.
//   - CR 701.58f: a cloak an entry replacement stops leaves the card face up.
//   - CR 701.58g: a cloaked instant or sorcery is revealed and stays face down.
//   - Wire format, DB round-trip and the scenario spec's `cloaked` knob.
// The `cloak` Effect Op is not built yet (its registry row stays `planned`),
// so the entry is driven through `SpellContext.putFromLibraryOntoBattlefield`
// directly by a test spell.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    FACE_DOWN_WARD_CARD_ID,
    getCardByName,
    registerTokenDefinition,
} from "../../cards";
import { containmentPriest } from "../../cards/sets/c14/white.cards";
import { canTurnFaceUp, turnFaceUpPayment } from "../morph";
import { turnFaceDown, turnFaceUpOnBattlefield } from "../faceDown";
import {
    emitBecameTargetEvents,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../state";
import type { CardInstanceState, GameState } from "../state";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { getEffectivePower, NO_BOARD_LAYER_VIEW } from "../layers";
import { applyCopy } from "../copy";
import { applyTurnPermanentFaceUp } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { compactState, expandState } from "../serialize";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";

const BEARS = getCardByName("Grizzly Bears").id; // {1}{G} 2/2
const ANGEL = getCardByName("Exalted Angel").id; // {4}{W}{W}, morph {2}{W}{W}
const COUNTERSPELL = getCardByName("Counterspell").id;
const FOREST = getCardByName("Forest").id;
const PLAINS = getCardByName("Plains").id;
const PRIEST = containmentPriest();
registerTokenDefinition(PRIEST);

/** A test sorcery that cloaks the top card of its caster's library — the
 *  entry the `cloak` Op will make, through the same chokepoint. */
const CLOAK_SPELL = "test-cloak-top-card";
registerTokenDefinition({
    id: CLOAK_SPELL,
    name: CLOAK_SPELL,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    resolve: (ctx) => {
        const top = ctx.peekLibraryTop(ctx.controller, 1)[0];
        if (top === undefined) return;
        ctx.putFromLibraryOntoBattlefield(ctx.controller, top, {
            faceDown: "cloak",
        });
    },
});

/** The opponent's targeted removal — what ward taxes. */
const REMOVAL = "test-cloak-removal";
registerTokenDefinition({
    id: REMOVAL,
    name: REMOVAL,
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [{ op: "destroy", target: { target: 0 } }],
});

function card(
    cardId: string,
    id: string,
    zone: CardInstanceState["zone"],
    owner = "p1"
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone,
    });
}

function lands(cardId: string, n: number): CardInstanceState[] {
    return Array.from({ length: n }, (_, i) =>
        card(cardId, `land${i}`, "battlefield")
    );
}

/** p1 controls a CLOAKED `realId` plus `landCount` untapped `landId`. */
function cloakedBoard(
    realId: string,
    landId: string,
    landCount: number
): { state: GameState; permanent: CardInstanceState } {
    const permanent = card(realId, "cloaked", "battlefield");
    turnFaceDown(NO_BOARD_LAYER_VIEW, permanent, "cloak");
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [permanent, ...lands(landId, landCount)],
            }),
            makePlayer("p2"),
        ],
    });
    return { state, permanent: state.players[0].battlefield[0] };
}

/** p1 casts the cloak spell over a library holding `topId`. */
function cloakFromLibrary(topId: string): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { library: [card(topId, "a", "library")] }),
            makePlayer("p2"),
        ],
    });
    pushSpell(state, CLOAK_SPELL, "p1");
    resolveTopOfStack(state);
    return state;
}

const cloakedIn = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "a")!;

describe("cloaking a card (CR 701.58a)", () => {
    it("puts it onto the battlefield face down as a 2/2 with ward {2}", () => {
        const state = cloakFromLibrary(BEARS);
        const cloaked = cloakedIn(state);
        expect(cloaked.faceDown).toBe(true);
        expect(cloaked.faceDownBy).toBe("cloak");
        expect(cloaked.faceDownOf).toBe(BEARS);
        expect((cloaked.card as { id: string }).id).toBe(
            FACE_DOWN_WARD_CARD_ID
        );
        expect(cloaked.types).toEqual(["Creature"]);
        expect(cloaked.subtypes).toEqual([]);
        expect(cloaked.staticAbilities).toEqual(["ward {2}"]);
        expect(getEffectivePower(state, cloaked)).toBe(2);
    });

    it("its ward counters an opponent's targeting spell unless they pay {2}", () => {
        const state = cloakFromLibrary(BEARS);
        const spell = pushSpell(state, REMOVAL, "p2", [
            { type: "permanent", id: "a" },
        ]);
        emitBecameTargetEvents(state, spell.targets, "p2", spell.id, "spell");
        processPendingActionTriggers(state);
        const top = state.stack[state.stack.length - 1];
        expect(top.triggeredAbilityId).toBe("ward");
        // The ward resolves: p2 declines to pay, the removal is countered.
        expect(resolveTopOfStack(state)).toBeNull();
        const choice = state.pendingChoices![0];
        expect(choice.kind).toBe("may-pay");
        expect(choice.playerId).toBe("p2");
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        expect(state.stack.some((s) => s.id === spell.id)).toBe(false);
        expect(cloakedIn(state).zone).toBe("battlefield");
    });

    it("a manifested 2/2 has no ward — the ward is cloak's alone", () => {
        const { state, permanent } = cloakedBoard(BEARS, FOREST, 0);
        const manifested = card(BEARS, "m", "battlefield");
        turnFaceDown(NO_BOARD_LAYER_VIEW, manifested, "manifest");
        state.players[0].battlefield.push(manifested);
        const spell = pushSpell(state, REMOVAL, "p2", [
            { type: "permanent", id: "m" },
        ]);
        emitBecameTargetEvents(state, spell.targets, "p2", spell.id, "spell");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        expect(permanent.staticAbilities).toEqual(["ward {2}"]);
        expect(manifested.staticAbilities).toEqual([]);
    });

    it("CR 707.2 — a copy of a cloaked permanent is a 2/2 with ward {2}", () => {
        const { permanent } = cloakedBoard(BEARS, FOREST, 0);
        const copier = card(getCardByName("Clone").id, "clone", "battlefield");
        applyCopy(NO_BOARD_LAYER_VIEW, copier, permanent);
        expect((copier.card as { id: string }).id).toBe(FACE_DOWN_WARD_CARD_ID);
        expect(copier.staticAbilities).toEqual(["ward {2}"]);
        expect(copier.faceDown).toBeUndefined();
    });

    it("CR 701.58f — a cloak an entry replacement exiles leaves the card face up where it went", () => {
        // Containment Priest: "If a nontoken creature would enter and it
        // wasn't cast, exile it instead." The cloaked 2/2 is such a creature.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [card(BEARS, "a", "library")],
                    battlefield: [card(PRIEST.id, "priest", "battlefield")],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, CLOAK_SPELL, "p1");
        resolveTopOfStack(state);
        expect(
            state.players[0].battlefield.find((c) => c.id === "a")
        ).toBeUndefined();
        const exiled = state.players[0].exile.find((c) => c.id === "a")!;
        expect(exiled.faceDown).toBeUndefined();
        expect(exiled.faceDownBy).toBeUndefined();
        expect((exiled.card as { id: string }).id).toBe(BEARS);
    });

    it("wire format: the opponent sees the warded sentinel, never the card; the controller may look", () => {
        const state = cloakFromLibrary(BEARS);
        const own = projectPublicState(state, 1, "p1").players[0].battlefield;
        const ownCard = own.find((c) => c.id === "a")!;
        // CR 708.5 — the controller may look at a face-down permanent.
        expect(ownCard.knownCardId).toBe(BEARS);
        expect(ownCard.faceDownBy).toBe("cloak");

        const opp = projectPublicState(state, 1, "p2").players[0].battlefield;
        const oppCard = opp.find((c) => c.id === "a")!;
        expect(oppCard.card.id).toBe(FACE_DOWN_WARD_CARD_ID);
        expect(oppCard.staticAbilities).toEqual(["ward {2}"]);
        expect(oppCard.knownCardId).toBeUndefined();
        expect(JSON.stringify(oppCard)).not.toContain(BEARS);
        expect(oppCard.faceDownBy).toBe("cloak");
    });

    it("survives a DB round-trip with its producer and its ward", () => {
        const { state } = cloakedBoard(BEARS, FOREST, 0);
        const after = expandState(compactState(state)).players[0]
            .battlefield[0];
        expect(after.faceDownBy).toBe("cloak");
        expect(after.faceDownOf).toBe(BEARS);
        expect((after.card as { id: string }).id).toBe(FACE_DOWN_WARD_CARD_ID);
        expect(after.staticAbilities).toEqual(["ward {2}"]);
    });
});

describe("turning a cloaked permanent face up (CR 701.58b / 116.2b)", () => {
    it("a cloaked creature card turns up for its mana cost and loses the ward", () => {
        const { state, permanent } = cloakedBoard(BEARS, FOREST, 2);
        expect(canTurnFaceUp(state, state.players[0], permanent)).toBe(true);
        const projected = projectPublicState(state, 1, "p1").players[0]
            .battlefield[0];
        expect(projected.canTurnFaceUp).toBe(true);

        applyTurnPermanentFaceUp(state, "p1", "cloaked");
        const after = state.players[0].battlefield.find(
            (c) => c.id === "cloaked"
        )!;
        expect(after.faceDown).toBeUndefined();
        expect(after.faceDownBy).toBeUndefined();
        expect((after.card as { id: string }).id).toBe(BEARS);
        expect(after.staticAbilities).toEqual([]);
        // {1}{G} paid: both Forests tapped.
        expect(
            state.players[0].battlefield.filter((c) => c.isTapped)
        ).toHaveLength(2);
    });

    it("refuses when the mana cost is unaffordable", () => {
        const { state, permanent } = cloakedBoard(BEARS, FOREST, 1);
        expect(canTurnFaceUp(state, state.players[0], permanent)).toBe(false);
        expect(() =>
            applyTurnPermanentFaceUp(state, "p1", "cloaked")
        ).toThrow();
    });

    it("a cloaked noncreature card can't be turned up this way", () => {
        const { state, permanent } = cloakedBoard(COUNTERSPELL, FOREST, 6);
        expect(canTurnFaceUp(state, state.players[0], permanent)).toBe(false);
    });

    it("a cloaked land card has no mana cost and can't be turned up", () => {
        const { state, permanent } = cloakedBoard(FOREST, FOREST, 6);
        expect(canTurnFaceUp(state, state.players[0], permanent)).toBe(false);
    });

    it("only its controller may turn it up", () => {
        const { state, permanent } = cloakedBoard(BEARS, FOREST, 2);
        state.priorityPlayerId = "p2";
        expect(canTurnFaceUp(state, state.players[1], permanent)).toBe(false);
    });

    it("CR 701.58c — a cloaked morph card takes the cheaper of its two procedures", () => {
        // Morph {2}{W}{W} (4) beats the mana cost {4}{W}{W} (6).
        const { state, permanent } = cloakedBoard(ANGEL, PLAINS, 6);
        expect(
            turnFaceUpPayment(state, state.players[0], permanent)?.plan
        ).toHaveLength(4);
        applyTurnPermanentFaceUp(state, "p1", "cloaked");
        expect(
            state.players[0].battlefield.filter((c) => c.isTapped)
        ).toHaveLength(4);
    });

    it("CR 701.58c — with only the morph cost payable, the morph procedure still turns it up", () => {
        // Four Plains pay morph {2}{W}{W}, never the mana cost {4}{W}{W}.
        const { state, permanent } = cloakedBoard(ANGEL, PLAINS, 4);
        expect(canTurnFaceUp(state, state.players[0], permanent)).toBe(true);
    });
});

describe("a cloaked instant or sorcery (CR 701.58g)", () => {
    it("is revealed and left face down, and no turned-face-up event fires", () => {
        const { state, permanent } = cloakedBoard(COUNTERSPELL, FOREST, 0);
        turnFaceUpOnBattlefield(state, permanent);
        expect(permanent.faceDown).toBe(true);
        expect(permanent.faceDownBy).toBe("cloak");
        expect((permanent.card as { id: string }).id).toBe(
            FACE_DOWN_WARD_CARD_ID
        );
        expect(
            (state.pendingEvents ?? []).some(
                (e) => e.type === "PERMANENT_TURNED_FACE_UP"
            )
        ).toBe(false);
        // "its controller reveals it" — every player is shown the card.
        const reveal = (state.pendingReveals ?? []).slice(-1)[0];
        expect(reveal?.kind).toBe("reveal");
        expect(reveal?.audience.slice().sort()).toEqual(["p1", "p2"]);
        expect(reveal?.cards).toEqual([
            { instanceId: "cloaked", cardId: COUNTERSPELL },
        ]);
    });

    it("a cloaked creature card IS turned up by the same seam", () => {
        const { state, permanent } = cloakedBoard(BEARS, FOREST, 0);
        turnFaceUpOnBattlefield(state, permanent);
        expect(permanent.faceDown).toBeUndefined();
        expect(state.pendingReveals ?? []).toHaveLength(0);
    });
});

describe("the scenario spec's `cloaked` knob (CR 701.58a)", () => {
    it("stages a cloaked permanent, and lowering the state gives the knob back", () => {
        const spec = {
            cards: [
                {
                    name: "Grizzly Bears",
                    owner: "me" as const,
                    zone: "battlefield" as const,
                    faceDown: true,
                    cloaked: true,
                },
            ],
        };
        const state = buildStateFromScenario(
            makeState({ players: [makePlayer("p1"), makePlayer("p2")] }),
            spec
        );
        const staged = state.players[0].battlefield.find(
            (c) => c.faceDownOf === BEARS
        )!;
        expect(staged.faceDownBy).toBe("cloak");
        expect(staged.staticAbilities).toEqual(["ward {2}"]);
        const lowered = specFromState(state, {
            mySeatId: "p1",
        }).spec.cards.find((c) => c.name === "Grizzly Bears");
        expect(lowered?.cloaked).toBe(true);
    });
});
