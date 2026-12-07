// The `cloak` Effect Op (CR 701.58a, issue #11962) — the keyword action as an
// Effect Script verb, the Op's permanent test:
//   - the top card of the named player's library enters face down as the
//     2/2 ward {2} body, and `bind` names it for a follow-up Op — Cryptic
//     Coat's "cloak the top card of your library, then attach this Equipment
//     to it" (CR 701.3a), the `attach` reading the binding through `ref`;
//   - CR 701.58e: one card per Op, the rest of the library untouched;
//   - CR 608.2b: an empty library is a no-op, the binding never declared;
//   - CR 701.58f: a cloak an entry replacement stops binds nothing, so the
//     follow-up attach skips;
//   - wire format through `projectPublicState`: the Equipment's attachment
//     and the warded sentinel the opponent sees.
// The face-down machinery underneath is `cloak.test.ts`'s (issue #10530).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    FACE_DOWN_WARD_CARD_ID,
    getCardByName,
    registerTokenDefinition,
} from "../../cards";
import { containmentPriest } from "../../cards/sets/c14/white.cards";
import { resolveTopOfStack } from "../state";
import type { CardInstanceState, GameState } from "../state";
import { projectPublicState } from "../../gameProjections";

const BEARS = getCardByName("Grizzly Bears").id;
const FOREST = getCardByName("Forest").id;
const PRIEST = containmentPriest();
registerTokenDefinition(PRIEST);

/** An Equipment whose abilities run the Op: the Cryptic Coat script, and a
 *  cloak of the opponent's library. */
const COAT = "test-op-cloak-equipment";
registerTokenDefinition({
    id: COAT,
    name: COAT,
    rarity: "common",
    manaCost: { generic: 2, U: 1 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    activatedAbilities: [
        {
            id: "cloak-and-attach",
            oracleText:
                "test: cloak the top card of your library, then attach this Equipment to it",
            cost: {},
            useStack: true,
            effects: [
                { op: "cloak", player: "controller", bind: "$cloaked" },
                { op: "attach", target: { ref: "$cloaked" } },
            ],
        },
        {
            id: "cloak-opponent",
            oracleText: "test: target opponent cloaks the top of their library",
            cost: {},
            useStack: true,
            effects: [{ op: "cloak", player: "opponent" }],
        },
    ],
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

function board(
    library: CardInstanceState[],
    extra: CardInstanceState[] = [],
    opponentLibrary: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                library,
                battlefield: [card(COAT, "coat", "battlefield"), ...extra],
            }),
            makePlayer("p2", { library: opponentLibrary }),
        ],
    });
}

function activate(state: GameState, abilityId: string): void {
    const src = state.players[0].battlefield.find((c) => c.id === "coat")!;
    state.stack.push({
        ...src,
        zone: "stack",
        castById: "p1",
        abilityId,
        targets: [],
    });
    resolveTopOfStack(state);
}

const coatOf = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "coat")!;

describe("cloak Op (CR 701.58a, issue #11962)", () => {
    it("cloaks the top card face down as a 2/2 with ward {2}, and the bound permanent takes the attach (CR 701.3a)", () => {
        const state = board([card(BEARS, "a", "library")]);
        activate(state, "cloak-and-attach");
        const cloaked = state.players[0].battlefield.find((c) => c.id === "a")!;
        expect(cloaked.faceDown).toBe(true);
        expect(cloaked.faceDownBy).toBe("cloak");
        expect((cloaked.card as { id: string }).id).toBe(
            FACE_DOWN_WARD_CARD_ID
        );
        expect(cloaked.controllerId).toBe("p1");
        expect(coatOf(state).attachedTo).toBe("a");
    });

    it("CR 701.58e — cloaks ONE card: the next card stays on top of the library", () => {
        const state = board([
            card(BEARS, "a", "library"),
            card(FOREST, "b", "library"),
        ]);
        activate(state, "cloak-and-attach");
        expect(state.players[0].library.map((c) => c.id)).toEqual(["b"]);
        expect(
            state.players[0].battlefield.filter((c) => c.faceDown === true)
        ).toHaveLength(1);
    });

    it("cloaks from the named player's library, under that player's control", () => {
        const state = board([], [], [card(BEARS, "o", "library", "p2")]);
        activate(state, "cloak-opponent");
        const cloaked = state.players[1].battlefield.find((c) => c.id === "o")!;
        expect(cloaked.faceDownBy).toBe("cloak");
        expect(cloaked.controllerId).toBe("p2");
        expect(state.players[1].library).toHaveLength(0);
    });

    it("CR 608.2b — an empty library is a no-op: nothing bound, the Equipment stays unattached", () => {
        const state = board([]);
        activate(state, "cloak-and-attach");
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual(["coat"]);
        expect(coatOf(state).attachedTo).toBeUndefined();
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });

    it("CR 701.58f — a cloak an entry replacement exiles binds nothing, so the attach skips", () => {
        const state = board(
            [card(BEARS, "a", "library")],
            [card(PRIEST.id, "priest", "battlefield")]
        );
        activate(state, "cloak-and-attach");
        const exiled = state.players[0].exile.find((c) => c.id === "a")!;
        expect(exiled.faceDown).toBeUndefined();
        expect(coatOf(state).attachedTo).toBeUndefined();
    });

    it("wire format: the attachment survives projection, and the opponent sees only the warded sentinel", () => {
        const state = board([card(BEARS, "a", "library")]);
        activate(state, "cloak-and-attach");

        const own = projectPublicState(state, 1, "p1").players[0].battlefield;
        expect(own.find((c) => c.id === "coat")!.attachedTo).toBe("a");
        const ownCloaked = own.find((c) => c.id === "a")!;
        // CR 708.5 — the controller may look at a face-down permanent.
        expect(ownCloaked.knownCardId).toBe(BEARS);
        expect(ownCloaked.faceDownBy).toBe("cloak");

        const opp = projectPublicState(state, 1, "p2").players[0].battlefield;
        expect(opp.find((c) => c.id === "coat")!.attachedTo).toBe("a");
        const oppCloaked = opp.find((c) => c.id === "a")!;
        expect(oppCloaked.card.id).toBe(FACE_DOWN_WARD_CARD_ID);
        expect(oppCloaked.staticAbilities).toEqual(["ward {2}"]);
        expect(JSON.stringify(oppCloaked)).not.toContain(BEARS);
    });
});
