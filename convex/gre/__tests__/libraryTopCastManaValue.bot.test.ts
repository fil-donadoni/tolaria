// The Bot announces only an X its library-top permission covers (CR 202.3e):
// a smaller one is a Move `announceCast` refuses.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { enumerateMoves } from "../moves";

const PERMISSION = "test-top-mv-bot-permission";
registerTokenDefinition({
    id: PERMISSION,
    name: PERMISSION,
    rarity: "common",
    types: ["Enchantment"],
    castsSpellsFromTopOfLibrary: { spellFilter: { manaValueAtLeast: 4 } },
} satisfies CardDefinition);

const X_SPELL = "test-top-mv-bot-x";
registerTokenDefinition({
    id: X_SPELL,
    name: X_SPELL,
    rarity: "common",
    types: ["Sorcery"],
    manaCost: { X: "X", G: 1 },
    effects: [{ op: "gainLife", player: "controller", amount: { ref: "$x" } }],
} as unknown as CardDefinition);

const mine = { ownerId: "p1", controllerId: "p1" } as const;

describe("Bot — library-top permission bounded by mana value", () => {
    it("enumerates X = 3 and 4 off five lands, never less", () => {
        const forest = getCardByName("Forest").id;
        const state = makeState({
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(PERMISSION, { id: "source", ...mine }),
                        ...[0, 1, 2, 3, 4].map((i) =>
                            makeInstance(forest, { id: `forest-${i}`, ...mine })
                        ),
                    ],
                    library: [
                        makeInstance(X_SPELL, {
                            id: "top",
                            zone: "library",
                            ...mine,
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const xs = enumerateMoves(state, "p1").flatMap((m) =>
            m.kind === "cast-spell" ? [m.chosenX] : []
        );
        expect([...new Set(xs)].sort()).toEqual([3, 4]);
    });
});
