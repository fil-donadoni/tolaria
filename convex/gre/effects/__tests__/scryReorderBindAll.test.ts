// `scryReorder.bindAll` — the cards a surveil actually put into the graveyard,
// as a picks binding ("If you put a card … into your graveyard this way, put
// that card into your hand", CR 701.25a + CR 400.7j).
//
// What the binding must NOT hold: a card the chooser kept on top, a card
// already in the graveyard before the surveil, a card a CR 614 replacement
// exiled instead (it was never put into the graveyard).

import { describe, expect, it } from "vitest";
import { preloadDefinitions, registerTokenDefinition } from "../../../cards";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../../gameProjections";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { validateEffectScript } from "../validate";

const THREE = "test-surveil-bind-three";
const ONE = "test-surveil-bind-one";
const SPELL = "test-surveil-bind-spell";
const RETRIEVE = "test-surveil-bind-retrieve";
const GAIN_IF_BOUND = "test-surveil-bind-gain-if-bound";
const REDIRECTOR = "test-surveil-bind-exile-redirector";

const SURVEIL: EffectOp = {
    op: "scryReorder",
    player: "controller",
    count: 2,
    destination: "graveyard",
    bindAll: "$surveiled",
};
const TO_HAND: EffectOp = {
    op: "moveZone",
    cards: { ref: "$surveiled" },
    player: "controller",
    from: "graveyard",
    to: "hand",
};
/** Enlightened Confidant's tail: the surveiled card returns only when its
 *  mana value is at most the life gained this turn. */
const RETRIEVE_IF_CHEAP: EffectOp[] = [
    { ...SURVEIL, count: 1 } as EffectOp,
    {
        op: "if",
        predicate: {
            left: {
                sum: {
                    of: { ref: "$surveiled" },
                    read: "manaValue",
                    zone: "graveyard",
                    player: "controller",
                },
            },
            op: "le",
            right: { lifeGainedThisTurn: { of: "controller" } },
        },
        then: [TO_HAND],
    },
];

preloadDefinitions([
    {
        id: THREE,
        name: "Test Three",
        rarity: "common",
        manaCost: { generic: 3 },
        types: ["Sorcery"],
    },
    {
        id: ONE,
        name: "Test One",
        rarity: "common",
        manaCost: { generic: 1 },
        types: ["Sorcery"],
    },
    {
        id: SPELL,
        name: "Test Surveil Bind",
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects: [SURVEIL, TO_HAND],
    },
    {
        id: GAIN_IF_BOUND,
        name: "Test Surveil Gain If Bound",
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects: [
            SURVEIL,
            {
                op: "if",
                predicate: { picksNonEmpty: { ref: "$surveiled" } },
                then: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    },
    {
        id: RETRIEVE,
        name: "Test Surveil Retrieve",
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects: RETRIEVE_IF_CHEAP,
    },
] as unknown as CardDefinition[]);

registerTokenDefinition({
    id: REDIRECTOR,
    name: "Test Surveil Bind Exile Redirector",
    rarity: "common",
    types: ["Artifact"],
    replacementEffects: [
        {
            id: "test-surveil-bind-own-exile",
            oracleText:
                "If a card would be put into your graveyard from anywhere, exile that card instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event, self) =>
                event.kind === "graveyard-bound" &&
                event.ownerId === self.controllerId,
            replace: (event) => {
                if (event.kind !== "graveyard-bound")
                    throw new Error("unexpected event kind");
                return {
                    kind: "modified",
                    event: { ...event, destination: "exile" },
                };
            },
        },
    ],
});

const host = (effects: EffectOp[]) =>
    ({
        id: "test-surveil-bind-host",
        name: "Test Surveil Host",
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects,
    }) as unknown as CardDefinition;

const own = (
    id: string,
    defId: string,
    zone: CardInstanceState["zone"]
): CardInstanceState =>
    makeInstance(defId, { id, controllerId: "p1", ownerId: "p1", zone });

function board(battlefield: CardInstanceState[] = []): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                library: [
                    own("c1", THREE, "library"),
                    own("c2", ONE, "library"),
                ],
                graveyard: [own("old", ONE, "graveyard")],
                battlefield,
            }),
            makePlayer("p2"),
        ],
    });
}

/** Casts `spell`, answers its `order-top` choice: `keep` on top, `binned` to
 *  the graveyard. */
function surveil(
    state: GameState,
    spell: string,
    keep: string[],
    binned: string[]
): void {
    pushSpell(state, spell, "p1");
    resolveTopOfStack(state);
    const head = state.pendingChoices![0];
    expect(head.kind).toBe("order-top");
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: keep,
        secondZoneIds: binned,
    });
}

/** The ids in a zone, the resolved spell's own instance left out. */
const ids = (cards: { id: string }[]) =>
    cards
        .map((c) => c.id)
        .filter((id) => !id.startsWith("inst-"))
        .sort();

describe("scryReorder bindAll — the cards a surveil put into the graveyard (CR 701.25a, CR 400.7j)", () => {
    it("binds the binned card only: it alone returns to hand, the kept card stays on top", () => {
        const state = board();
        surveil(state, SPELL, ["c2"], ["c1"]);
        const p1 = state.players[0];
        expect(ids(p1.hand)).toEqual(["c1"]);
        expect(ids(p1.graveyard)).toEqual(["old"]);
        expect(p1.library[0]!.id).toBe("c2");
        // The move is visible to the client through the projection.
        const view = projectPublicState(state, 1, "p1");
        expect(ids(view.players[0]!.hand as { id: string }[])).toEqual(["c1"]);
    });

    it("binds nothing when every card is kept: no card in the graveyard moves", () => {
        const state = board();
        surveil(state, SPELL, ["c1", "c2"], []);
        const p1 = state.players[0];
        expect(p1.hand).toHaveLength(0);
        expect(ids(p1.graveyard)).toEqual(["old"]);
    });

    it("CR 614.6 — a card a replacement exiled instead was not put into the graveyard", () => {
        const state = board([own("redirector", REDIRECTOR, "battlefield")]);
        surveil(state, SPELL, [], ["c1", "c2"]);
        const p1 = state.players[0];
        expect(p1.hand).toHaveLength(0);
        expect(ids(p1.exile)).toEqual(["c1", "c2"]);
    });

    it("CR 614.6 — the binding is uncaptured when every binned card was exiled instead", () => {
        const state = board([own("redirector", REDIRECTOR, "battlefield")]);
        const life = state.players[0].life;
        surveil(state, GAIN_IF_BOUND, [], ["c1", "c2"]);
        expect(state.players[0].life).toBe(life);
    });

    it("the binding is captured when a binned card reached the graveyard", () => {
        const state = board();
        const life = state.players[0].life;
        surveil(state, GAIN_IF_BOUND, ["c2"], ["c1"]);
        expect(state.players[0].life).toBe(life + 1);
    });

    it("CR 202.3 + CR 119.3 — the surveiled card returns when its mana value is at most the life gained this turn", () => {
        const state = board();
        state.lifeGainedThisTurn = { p1: 3 };
        surveil(state, RETRIEVE, [], ["c1"]);
        expect(ids(state.players[0].hand)).toEqual(["c1"]);
    });

    it("CR 202.3 + CR 119.3 — a mana value above the life gained this turn leaves the card in the graveyard", () => {
        const state = board();
        state.lifeGainedThisTurn = { p1: 2 };
        surveil(state, RETRIEVE, [], ["c1"]);
        expect(state.players[0].hand).toHaveLength(0);
        expect(ids(state.players[0].graveyard)).toEqual(["c1", "old"]);
    });

    it("the validator takes bindAll on a graveyard surveil only", () => {
        expect(validateEffectScript(host([SURVEIL, TO_HAND]))).toEqual([]);
        expect(validateEffectScript(host(RETRIEVE_IF_CHEAP))).toEqual([]);
        const scry = { ...SURVEIL, destination: "library-bottom" } as EffectOp;
        expect(validateEffectScript(host([scry])).join("\n")).toMatch(
            /"bindAll" is only valid with destination: "graveyard"/
        );
    });
});
