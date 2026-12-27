// Shared fixture: a test-only OMEN card (CR 721), for the engine suite
// (`omen.test.ts`) and the Bot suite (`omen.bot.test.ts`), which run in
// different vitest projects and must drive the same definition.
//
// Built from Brazen Borrower's printed halves with the inset kind switched to
// `omen`, so a suite owns both the parent and its twin and does not depend on
// which compiled Omen cards the catalogue happens to load. Served through
// `withTemporaryDefinition`, never registered for the whole worker.
import { getCardByName } from "../../../cards";
import { insetSpellTwinDefinition } from "../../../cards/insetSpell";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import type { GameState } from "../../state";

const BORROWER = getCardByName("Brazen Borrower");
const ISLAND = getCardByName("Island").id;
const HILL_GIANT = getCardByName("Hill Giant").id;

export const OMEN_ID = "test:omen-probe";

/** Brazen Borrower // Petty Theft, with Petty Theft as an Omen. Exported for
 *  a full-path suite, which registers it in its own fresh module graph. */
export const OMEN: CardDefinition = {
    ...BORROWER,
    id: OMEN_ID,
    insetSpell: {
        ...BORROWER.insetSpell!,
        kind: "omen",
        subtypes: ["Omen"],
    },
};

/** Serves the Omen parent AND its twin for `fn`'s extent, as hydration would. */
export function withOmen<T>(fn: () => T): T {
    return withTemporaryDefinition(OMEN, () =>
        withTemporaryDefinition(insetSpellTwinDefinition(OMEN)!, fn)
    );
}

/** p1, in its precombat main phase, holds the Omen (`"omen"`) with four
 *  Islands and a three-card library; p2 has a Hill Giant (`"giant"`). */
export function omenPosition(p1 = "p1", p2 = "p2"): GameState {
    return makeState({
        players: [
            makePlayer(p1, {
                hand: [
                    makeInstance(OMEN_ID, {
                        id: "omen",
                        controllerId: p1,
                        ownerId: p1,
                        zone: "hand",
                    }),
                ],
                library: [0, 1, 2].map((i) =>
                    makeInstance(ISLAND, {
                        id: `lib${i}`,
                        controllerId: p1,
                        ownerId: p1,
                        zone: "library",
                    })
                ),
                battlefield: [0, 1, 2, 3].map((i) =>
                    makeInstance(ISLAND, {
                        id: `island${i}`,
                        controllerId: p1,
                        ownerId: p1,
                    })
                ),
            }),
            makePlayer(p2, {
                battlefield: [
                    makeInstance(HILL_GIANT, {
                        id: "giant",
                        controllerId: p2,
                        ownerId: p2,
                    }),
                ],
            }),
        ],
        activePlayerId: p1,
        priorityPlayerId: p1,
        phase: "PRECOMBAT_MAIN",
    });
}
