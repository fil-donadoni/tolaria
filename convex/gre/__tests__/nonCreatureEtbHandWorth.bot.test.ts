// A non-creature permanent's ETB Ability is part of its hand worth (issue
// #12190, PRD issue #11483, ADR 0151): casting the card fires it (CR 603.6a),
// so the non-creature latent reading prices it undiscounted, on the board lens
// when one is attached (a targeted ETB reads its best legal victim, ADR 0124),
// as the creature branch already does. A priced ETB Ability is a read clause
// of the Complete Script test; a `neutral` Op in it still keeps the card
// incomplete. The board face never credits it: once the permanent is in play
// the ETB has fired and what it did is in the position.
//
// The evaluation assertions go through `evaluateBreakdown`.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    AuthoredTriggerDescriptor,
    CardDefinition,
    EffectOp,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    completeScriptBlockers,
    isCompleteScript,
} from "../ai/cardScriptValue";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../ai/evalWeights";
import { cardValueById } from "../cardValue";
import { nonCreatureBodyRaw } from "../creatureBody";
import { evaluateBreakdown, permanentRealisedValue } from "../evaluate";
import type { CardInstanceState, GameState } from "../state";

const W = DEFAULT_EVAL_WEIGHTS;

/** The committed vector with the hand's deployment schedule off, so the
 *  hand term is the plain sum of its cards' latent worths. */
const FLAT_HAND: EvalWeights = {
    ...W,
    deploymentDelayDecay: 1,
    deploymentLoneDecay: 1,
};

const EXILE_FOE: EffectOp[] = [
    { op: "exileWithAttachments", target: { target: 0 } },
];
const FOE_CREATURE = {
    type: "Creature",
    count: 1,
    controller: "opponent",
} as const;

/** `satisfies`, not an annotation: a variant spreads this descriptor and
 *  replaces its `effects`, which the `AuthoredTriggerDescriptor` union read
 *  back off a `CardDefinition` does not allow. */
const PRISON_ETB = {
    id: "test-12190-etb-prison-exile",
    oracleText:
        "When this enchantment enters, exile target creature an opponent controls.",
    head: { kind: "entered", scope: "self" },
    targetRequirement: FOE_CREATURE,
    effects: EXILE_FOE,
} satisfies AuthoredTriggerDescriptor;

/** An enchantment whose only ability is "When this enchantment enters,
 *  exile target creature an opponent controls." */
const PRISON: CardDefinition = {
    id: "test-12190-etb-prison",
    name: "Test Entry Prison",
    rarity: "common",
    manaCost: { generic: 1, W: 2 },
    types: ["Enchantment"],
    triggerDescriptors: [PRISON_ETB],
};

/** The same script as a sorcery's resolution: the board reading the ETB
 *  must match. */
const SORCERY: CardDefinition = {
    id: "test-12190-exile-sorcery",
    name: "Test Exile Sorcery",
    rarity: "common",
    manaCost: { generic: 1, W: 2 },
    types: ["Sorcery"],
    targetRequirement: FOE_CREATURE,
    effects: EXILE_FOE,
};

/** The prison with an ETB carrying a `neutral` Op beside the exile. */
const NEUTRAL_PRISON: CardDefinition = {
    ...PRISON,
    id: "test-12190-etb-prison-neutral",
    name: "Test Neutral Entry Prison",
    triggerDescriptors: [
        {
            ...PRISON_ETB,
            id: "test-12190-etb-prison-neutral-exile",
            effects: [
                ...EXILE_FOE,
                {
                    op: "moveZone",
                    target: { target: 0 },
                    from: "exile",
                    to: "graveyard",
                },
            ],
        },
    ],
};

function withCards<T>(defs: CardDefinition[], fn: () => T): T {
    if (defs.length === 0) return fn();
    const [first, ...rest] = defs;
    return withTemporaryDefinition(first, () => withCards(rest, fn));
}

function position(
    mine: { id: string; zone: "hand" | "battlefield" },
    foes: string[]
): GameState {
    const card: CardInstanceState = makeInstance(mine.id, {
        id: "mine",
        controllerId: "p1",
        ownerId: "p1",
        zone: mine.zone,
    });
    const opp = foes.map((name, i) =>
        makeInstance(getCardByName(name).id, {
            id: `foe-${i}`,
            controllerId: "p2",
            ownerId: "p2",
            zone: "battlefield",
        })
    );
    return makeState({
        players: [
            makePlayer("p1", {
                hand: mine.zone === "hand" ? [card] : [],
                battlefield: mine.zone === "battlefield" ? [card] : [],
            }),
            makePlayer("p2", { battlefield: opp }),
        ],
    });
}

const handOf = (id: string, foes: string[]) =>
    evaluateBreakdown(position({ id, zone: "hand" }, foes), "p1", FLAT_HAND)
        .self.hand;

describe("a non-creature's ETB Ability is a read clause (CR 603.6a)", () => {
    it("an enchantment whose only ability is an ETB exile is a Complete Script", () => {
        withCards([PRISON], () => {
            const def = getDefinition(PRISON.id);
            expect(completeScriptBlockers(def)).toEqual([]);
            expect(isCompleteScript(def)).toBe(true);
        });
    });

    it("an ETB carrying a neutral Op still leaves the card incomplete, named by the Op", () => {
        withCards([NEUTRAL_PRISON], () => {
            const blockers = completeScriptBlockers(
                getDefinition(NEUTRAL_PRISON.id)
            );
            expect(blockers).toEqual(["op:moveZone"]);
            expect(cardValueById(NEUTRAL_PRISON.id)).toBeGreaterThanOrEqual(
                nonCreatureBodyRaw(3)
            );
        });
    });
});

describe("a non-creature's ETB Ability is read into its hand worth (CR 603.6a)", () => {
    it("in hand it reads the realised loss of its best victim on the board, as the same script on a sorcery does", () => {
        withCards([PRISON, SORCERY], () => {
            const foes = ["Grizzly Bears", "Serra Angel"];
            const prison = handOf(PRISON.id, foes);
            expect(prison).toBeCloseTo(handOf(SORCERY.id, foes), 9);
            // The best victim, not the first or a representative one.
            expect(prison).toBeGreaterThan(
                handOf(PRISON.id, ["Grizzly Bears"])
            );
        });
    });

    it("with no legal victim it reads nothing, never the Latent Floor", () => {
        withCards([PRISON], () => {
            expect(handOf(PRISON.id, [])).toBe(0);
        });
    });

    it("context-free (no board) it reads its ETB above the Latent Floor", () => {
        withCards([PRISON], () => {
            expect(cardValueById(PRISON.id)).toBeGreaterThan(
                nonCreatureBodyRaw(3)
            );
        });
    });
});

describe("the board face never credits a spent ETB Ability (CR 603.6a)", () => {
    it("the permanent in play is worth its presence alone", () => {
        withCards([PRISON], () => {
            const cast = evaluateBreakdown(
                position({ id: PRISON.id, zone: "battlefield" }, []),
                "p1",
                FLAT_HAND
            ).self;
            expect(cast.permanents).toBeCloseTo(FLAT_HAND.permanentWeight, 9);
        });
    });

    it("a body read before it re-enters from exile carries no ETB either: the return's reader credits it once", () => {
        withCards([PRISON], () => {
            const state = position({ id: PRISON.id, zone: "hand" }, [
                "Serra Angel",
            ]);
            const returning: CardInstanceState = {
                ...state.players[0].hand[0],
                zone: "exile",
            };
            expect(permanentRealisedValue(state, returning, W)).toBeCloseTo(
                W.permanentWeight,
                9
            );
        });
    });
});
