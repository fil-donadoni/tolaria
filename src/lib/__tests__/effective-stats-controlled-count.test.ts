// CR 611.3a / 613.4c — buffs over what a player controls, read on the CLIENT:
// GRE state → `projectPublicState` → the board's `effectivePower`. A projection
// that dropped the token status, or a layer view that could not count another
// player's board, would draw the creature without the buff the server applies.
import { describe, it, expect } from "vitest";
import { effectivePower, playersWithLifeTallies } from "../effective-stats";
import type { Player } from "~/types/game";
import type { CardDefinition } from "@convex/cards/types";
import { withTemporaryDefinition } from "@convex/cards/registry";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";

const define = (id: string, compiledStaticEffects: object[]) =>
    ({
        id,
        name: id,
        types: ["Creature"],
        subtypes: ["Rat"],
        manaCost: { B: 1 },
        power: 2,
        toughness: 2,
        compiledStaticEffects,
    }) as unknown as CardDefinition;

const PER_RAT = define("test-14042-client-count", [
    {
        kind: "pt-buff",
        appliesTo: "self",
        power: 1,
        toughness: 0,
        count: {
            kind: "controlled-permanents",
            filter: {
                subtypes: ["Rat"],
                excludeSource: true,
                controllerRelation: "you",
            },
        },
    },
]);
const WITH_TOKEN = define("test-14042-client-token", [
    {
        kind: "pt-buff",
        appliesTo: "self",
        power: 2,
        toughness: 0,
        condition: {
            kind: "controls",
            filter: { isToken: true },
            atLeast: 1,
        },
    },
]);
const BEARS = getCardByName("Grizzly Bears").id;

type Beside = { controllerId: string; subtypes?: string[]; isToken?: true };

/** The first creature's power as `p2`'s client draws it. */
function clientPower(def: CardDefinition, beside: Beside[]): number {
    const cards = beside.map((over, i) =>
        makeInstance(BEARS, {
            id: `beside${i}`,
            ownerId: over.controllerId,
            ...over,
        })
    );
    const mine = (id: string) => cards.filter((c) => c.controllerId === id);
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(def.id, { id: "source" }),
                    ...mine("p1"),
                ],
            }),
            makePlayer("p2", { battlefield: mine("p2") }),
        ],
    });
    const projected = projectPublicState(state, 1, "p2");
    const players = playersWithLifeTallies(
        projected.players as unknown as Player[],
        projected.lifeGainedThisTurn,
        projected.lifeLostThisTurn
    );
    return effectivePower(
        players,
        players[0]!.battlefield[0]!,
        projected.emblems,
        projected.continuousEffects,
        undefined
    );
}

describe("buffs over what a player controls, on the client board (CR 611.3a)", () => {
    it("counts the other Rats the source's controller controls", () => {
        withTemporaryDefinition(PER_RAT, () => {
            const rat = { controllerId: "p1", subtypes: ["Rat"] };
            expect(clientPower(PER_RAT, [])).toBe(2);
            expect(clientPower(PER_RAT, [rat, rat])).toBe(4);
            expect(
                clientPower(PER_RAT, [
                    { controllerId: "p1" },
                    { ...rat, controllerId: "p2" },
                ])
            ).toBe(2);
        });
    });

    it("sees the projected token, and only its controller's", () => {
        withTemporaryDefinition(WITH_TOKEN, () => {
            expect(clientPower(WITH_TOKEN, [{ controllerId: "p1" }])).toBe(2);
            expect(
                clientPower(WITH_TOKEN, [{ controllerId: "p1", isToken: true }])
            ).toBe(4);
            expect(
                clientPower(WITH_TOKEN, [{ controllerId: "p2", isToken: true }])
            ).toBe(2);
        });
    });
});
