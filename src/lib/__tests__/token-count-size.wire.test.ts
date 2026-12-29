// CR 604.3 — a token whose power and toughness are a quoted count (Seize the
// Storm: instant and sorcery cards in your graveyard plus cards with flashback
// you own in exile). The definition is decoded from the token id alone, and the
// count must read the same on the server, after `projectPublicState`, and
// through the client's `effectivePower`.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import {
    getCardByName,
    tokenDefinitionId,
    tryGetDefinition,
} from "@convex/cards";
import {
    ptCountKey,
    tokenRulesTextLines,
} from "@convex/cards/tokenStaticEffects";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getEffectivePower, getEffectiveToughness } from "@convex/gre/layers";
import type { CardInstanceState } from "@convex/gre/state";
import { effectivePower, effectiveToughness } from "../effective-stats";
import type { CardInstance } from "~/types/game";

const TEXT =
    "This token's power and toughness are each equal to a probe count.";
const KEY = ptCountKey(
    {
        kind: "sum",
        of: [
            {
                kind: "controller-graveyard-cards",
                types: ["Instant", "Sorcery"],
            },
            { kind: "owned-exile-flashback-cards" },
        ],
    },
    TEXT
);
// No card creates this name, so only decoding the id can define it.
const TOKEN_ID = tokenDefinitionId({
    name: "Counted Size Probe",
    types: ["Creature"],
    power: 0,
    toughness: 0,
    staticEffectKeys: [KEY],
});

const BEARS = getCardByName("Grizzly Bears").id;
const BOLT = getCardByName("Lightning Bolt").id;
const LOOTING = getCardByName("Faithless Looting").id; // sorcery, flashback

function card(
    defId: string,
    id: string,
    zone: "graveyard" | "exile",
    owner = "p1",
    over: Partial<CardInstanceState> = {}
) {
    return makeInstance(defId, {
        id,
        zone,
        controllerId: owner,
        ownerId: owner,
        ...over,
    });
}

/** p1: 2 instants/sorceries in the graveyard and 1 face-up flashback card in
 *  exile = 3. p2 has one card of its own that would count = 1. */
function board(controllerId: string, exiled: CardInstanceState[] = []) {
    const token = makeInstance(BEARS, {
        id: "token",
        controllerId,
        ownerId: "p1",
    });
    token.card = { id: TOKEN_ID };
    token.isToken = true;
    token.power = 0;
    token.toughness = 0;
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: controllerId === "p1" ? [token] : [],
                graveyard: [
                    card(BOLT, "g-bolt", "graveyard"),
                    card(LOOTING, "g-looting", "graveyard"),
                    card(BEARS, "g-bears", "graveyard"),
                ],
                exile: [
                    card(LOOTING, "x-looting", "exile"),
                    card(BOLT, "x-bolt", "exile"),
                    ...exiled,
                ],
            }),
            makePlayer("p2", {
                battlefield: controllerId === "p2" ? [token] : [],
                exile: [card(LOOTING, "x-theirs", "exile", "p2")],
            }),
        ],
    });
    return { state, token };
}

function sizes(
    { state, token }: ReturnType<typeof board>,
    viewer: string
): string[] {
    const layer = state as unknown as Parameters<typeof getEffectivePower>[0];
    const wire = projectPublicState(state, 1, viewer);
    const slim = wire.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === "token") as unknown as CardInstance;
    const client = [
        wire.players as unknown as Parameters<typeof effectivePower>[0],
        slim,
        wire.emblems,
        wire.continuousEffects,
        undefined,
    ] as const;
    return [
        `${getEffectivePower(layer, token as never)}/${getEffectiveToughness(layer, token as never)}`,
        `${effectivePower(...client)}/${effectiveToughness(...client)}`,
    ];
}

describe("a token sized by a count over two zones (CR 604.3)", () => {
    it("adds the terms, on the server and on the client", () => {
        expect(sizes(board("p1"), "p1")).toEqual(["3/3", "3/3"]);
    });

    it('"your" is its current controller (CR 109.5)', () => {
        expect(sizes(board("p2"), "p1")).toEqual(["1/1", "1/1"]);
    });

    it("skips a card exiled face down, also for the player who may look at it (CR 406.3a)", () => {
        const hidden = card(LOOTING, "x-hidden", "exile", "p1", {
            knownTo: ["p1"],
        });
        expect(sizes(board("p1", [hidden]), "p1")).toEqual(["3/3", "3/3"]);
        expect(sizes(board("p1", [hidden]), "p2")).toEqual(["3/3", "3/3"]);
    });

    it("prints its sentence, and a damaged key builds nothing", () => {
        expect(tryGetDefinition(TOKEN_ID)?.staticEffects).toHaveLength(1);
        expect(tokenRulesTextLines([KEY])).toEqual([TEXT]);
        for (const damaged of [
            KEY.slice(0, -6),
            "self-pt-equals=%",
            `self-pt-equals=${encodeURIComponent('[{"kind":"moons"},"x"]')}`,
        ])
            expect(tokenRulesTextLines([damaged])).toEqual([]);
    });
});
