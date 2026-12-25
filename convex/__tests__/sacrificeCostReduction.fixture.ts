// Shared board for the `sacrificeCostReduction` tests: a {5}{B} creature with
// "As an additional cost to cast this spell, you may sacrifice any number of
// nonland permanents. This spell costs {1} less to cast for each permanent
// sacrificed this way.", in p1's hand.

import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getCardByName } from "../cards";
import { TREASURE_TOKEN } from "../cards/sharedTokens";
import type { CardDefinition } from "../cards/types";
import { createTokenPermanents, type GameState } from "../gre/state";

export const REDUCED: CardDefinition = {
    id: "test-sacrifice-reduction",
    name: "Test Sacrifice Reduction",
    rarity: "common",
    manaCost: { X: 5, B: 1 },
    types: ["Creature"],
    power: 6,
    toughness: 6,
    sacrificeCostReduction: {
        filter: { excludeTypes: ["Land"] },
        perPermanent: 1,
    },
};

/** The same spell, each permanent worth {2}. */
export const REDUCED_TWICE: CardDefinition = {
    ...REDUCED,
    id: "test-sacrifice-reduction-twice",
    name: "Test Sacrifice Reduction Twice",
    sacrificeCostReduction: {
        filter: { types: ["Creature"] },
        perPermanent: 2,
    },
};

/** The same spell, with a mandatory "sacrifice a creature" beside it. */
export const REDUCED_AND_TAXED: CardDefinition = {
    ...REDUCED,
    id: "test-sacrifice-reduction-taxed",
    name: "Test Sacrifice Reduction Taxed",
    additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
};

/** p1 with `lands` Swamps, `extras` by name (id `x0`, `x1`, …) and `treasures`
 *  Treasure tokens (`t0`, …); p2 with one creature p1 may not sacrifice. */
export function reductionBoard(opts: {
    lands: number;
    /** The basic the lands are, Swamp by default. */
    land?: string;
    extras?: readonly string[];
    treasures?: number;
    spell?: string;
}): GameState {
    const own = { controllerId: "p1", ownerId: "p1" };
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(opts.spell ?? REDUCED.id, {
                        id: "spell",
                        ...own,
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    ...Array.from({ length: opts.lands }, (_, i) =>
                        makeInstance(getCardByName(opts.land ?? "Swamp").id, {
                            id: `land${i}`,
                            ...own,
                        })
                    ),
                    ...(opts.extras ?? []).map((name, i) =>
                        makeInstance(getCardByName(name).id, {
                            id: `x${i}`,
                            ...own,
                        })
                    ),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(getCardByName("Grizzly Bears").id, {
                        id: "theirs",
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
    createTokenPermanents(state, TREASURE_TOKEN, "p1", opts.treasures ?? 0);
    state.players[0]!.battlefield.filter((c) => c.isToken).forEach((c, i) => {
        c.id = `t${i}`;
    });
    return state;
}
