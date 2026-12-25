// `destroy.bindAll` — the cards a destroy actually put into a graveyard, as a
// picks binding ("a creature card put into your graveyard this way").
//
// CR 400.7j: an effect that moves an object to a public zone can find it
// there. What the binding must NOT hold is everything the sweep named but did
// not put into a graveyard: an indestructible or regenerated creature, one a
// replacement exiled (CR 614.6), a token (CR 111.7 — no card), a card already
// in the graveyard before the sweep.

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
    meldPermanents,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { validateEffectScript } from "../validate";

const BODY = "test-destroy-bind-all-body";
const LAND = "test-destroy-bind-all-land";
const HOLDER = "test-destroy-bind-all-holder";
const PARTNER = "test-destroy-bind-all-partner";

const combinedBack = {
    kind: "meld" as const,
    name: "Test Melded Body",
    types: ["Creature" as const],
    power: 5,
    toughness: 5,
    colors: [],
    imagePrintId: "test-melded-body-print",
};

preloadDefinitions([
    {
        id: BODY,
        name: "Test Body",
        rarity: "common",
        manaCost: {},
        types: ["Creature"],
        power: 1,
        toughness: 1,
    },
    { id: LAND, name: "Test Land", rarity: "common", types: ["Land"] },
    ...[HOLDER, PARTNER].map((id) => ({
        id,
        name: `Test ${id}`,
        rarity: "common",
        manaCost: {},
        types: ["Creature"],
        power: 2,
        toughness: 2,
        backFace: combinedBack,
    })),
] as unknown as CardDefinition[]);

const SWEEP: EffectOp = {
    op: "forEach",
    select: {
        set: "permanents",
        zone: "battlefield",
        filter: { type: "Creature" },
    },
    effects: [
        { op: "destroy", target: { ref: "$each" }, bindAll: "$destroyed" },
    ],
};
const PICK: EffectOp = {
    op: "choice",
    kind: "choose-graveyard-card",
    player: "controller",
    zone: "graveyard",
    candidates: [{ ref: "$destroyed" }],
    filter: { type: "Creature" },
    count: 1,
    prompt: "Return a creature card.",
    bind: "$picked",
};
const RETURN: EffectOp = {
    op: "moveZone",
    cards: { ref: "$picked" },
    player: "controller",
    from: "graveyard",
    to: "battlefield",
};

const host = (effects: EffectOp[], id = "test-destroy-bind-all") =>
    ({
        id,
        name: "Test Sweep",
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects,
    }) as unknown as CardDefinition;

const SPELL = "test-destroy-bind-all-spell";
registerTokenDefinition(host([SWEEP, PICK, RETURN], SPELL));
const COUNTING_SPELL = "test-destroy-bind-all-counting";
registerTokenDefinition(
    host(
        [
            SWEEP,
            {
                op: "gainLife",
                player: "controller",
                amount: { setSize: { of: { ref: "$destroyed" } } },
            },
        ],
        COUNTING_SPELL
    )
);

const permanent = (
    id: string,
    owner = "p1",
    over: Partial<CardInstanceState> = {},
    defId = BODY
) => makeInstance(defId, { id, controllerId: owner, ownerId: owner, ...over });

/** Resolves the sweep over `mine` and `theirs`, up to the pick. */
function sweep(
    mine: CardInstanceState[],
    theirs: CardInstanceState[] = [],
    graveyard: CardInstanceState[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: mine, graveyard }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
    pushSpell(state, SPELL, "p1");
    resolveTopOfStack(state);
    return state;
}

const candidates = (state: GameState) =>
    state.pendingChoices?.[0]?.candidateIds;

describe("destroy.bindAll over a sweep (CR 701.8a, CR 400.7j)", () => {
    it("offers every creature card the sweep put into the chooser's graveyard, and no older one", () => {
        const old = permanent("old", "p1", { zone: "graveyard" });
        const state = sweep(
            [permanent("a"), permanent("b")],
            [permanent("theirs", "p2")],
            [old]
        );
        expect(candidates(state)).toEqual(["a", "b"]);
        // The picker renders from the projected choice.
        expect(
            projectPublicState(state, 1, "p1").pendingChoices![0].candidateIds
        ).toEqual(["a", "b"]);
    });

    it("reads the graveyard the card went to, not who controlled it (CR 400.3)", () => {
        const stolen = permanent("stolen", "p1", { ownerId: "p2" });
        const lent = permanent("lent", "p2", { ownerId: "p1" });
        expect(candidates(sweep([stolen], [lent]))).toEqual(["lent"]);
    });

    it("leaves out what was not destroyed, was exiled instead, or is no card", () => {
        const state = sweep([
            permanent("dead"),
            permanent("indestructible", "p1", {
                staticAbilities: ["indestructible"],
            }),
            permanent("exiled", "p1", { counters: { finality: 1 } }),
            permanent("token", "p1", { isToken: true }),
        ]);
        expect(candidates(state)).toEqual(["dead"]);
    });

    // A graveyard pick re-checks the zone, so it would hide a binding that
    // also held the survivors: the count of the set reads it bare.
    it("counts only the cards that arrived, in any graveyard", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent("dead"),
                        permanent("indestructible", "p1", {
                            staticAbilities: ["indestructible"],
                        }),
                        permanent("exiled", "p1", {
                            counters: { finality: 1 },
                        }),
                        permanent("token", "p1", { isToken: true }),
                    ],
                }),
                makePlayer("p2", { battlefield: [permanent("theirs", "p2")] }),
            ],
        });
        pushSpell(state, COUNTING_SPELL, "p1");
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(22);
    });

    it("leaves out a noncreature card that was a creature on the battlefield", () => {
        const animated = permanent(
            "animated",
            "p1",
            { types: ["Land", "Creature"], power: 1, toughness: 1 },
            LAND
        );
        expect(candidates(sweep([animated, permanent("a")]))).toEqual(["a"]);
    });

    it("asks nothing when the sweep put none of the chooser's cards there", () => {
        const old = permanent("old", "p1", { zone: "graveyard" });
        const state = sweep(
            [permanent("token", "p1", { isToken: true })],
            [permanent("theirs", "p2")],
            [old]
        );
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(state.players[0].battlefield).toEqual([]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("old");
    });

    it("offers both cards of a melded permanent (CR 713.8c)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent("holder", "p1", {}, HOLDER),
                        permanent("partner", "p1", {}, PARTNER),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        expect(meldPermanents(state, "holder", "partner", "p1")).not.toBeNull();
        pushSpell(state, SPELL, "p1");
        resolveTopOfStack(state);
        const pick = state.pendingChoices!.find(
            (c) => c.kind === "choose-graveyard-card"
        );
        expect([...(pick?.candidateIds ?? [])].sort()).toEqual([
            "holder",
            "partner",
        ]);
    });

    it("returns the picked card, once, across the suspension (CR 608.2c)", () => {
        const state = sweep([permanent("a"), permanent("b")]);
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["b"],
        });
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual(["b"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("a");
    });
});

describe("destroy.bindAll — validation", () => {
    it("accepts a graveyard pick over the swept set, at top level and behind an if", () => {
        expect(validateEffectScript(host([SWEEP, PICK, RETURN]))).toEqual([]);
        expect(
            validateEffectScript(
                host([
                    SWEEP,
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: "gift" },
                            op: "ge",
                            right: 1,
                        },
                        then: [PICK, RETURN],
                    } as unknown as EffectOp,
                ])
            )
        ).toEqual([]);
    });

    it("rejects an exile pick over it: the set is in graveyards", () => {
        const errors = validateEffectScript(
            host([
                SWEEP,
                {
                    ...PICK,
                    kind: "choose-exile-card",
                    zone: "exile",
                } as EffectOp,
            ])
        );
        expect(errors.join("\n")).toContain(
            "holds cards in the graveyard, not the exile"
        );
    });
});
