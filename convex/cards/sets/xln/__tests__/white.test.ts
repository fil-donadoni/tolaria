// Settle the Wreckage — "Exile all attacking creatures target player controls.
// That player may search their library for that many basic land cards, put
// those cards onto the battlefield tapped, then shuffle." (CR 701.13 exile,
// CR 701.23a search, CR 205.4a basic supertype.)

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack, type GameState } from "../../../../gre/state";
import { preloadDefinitions } from "../../../index";
import { getDefinition } from "../../../index";
import { settleTheWreckage } from "../white.cards";

preloadDefinitions([settleTheWreckage()]);
const settle = settleTheWreckage();
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const tundra = getDefinition("a03e8c5b-f4ed-4fd7-ba05-db813ccc05eb");
const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function libLand(id: string, defId: string) {
    return makeInstance(defId, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        zone: "library",
    });
}

function state(): GameState {
    const bear = (id: string, attacking: boolean, controllerId = "p2") =>
        makeInstance(bears.id, {
            id,
            controllerId,
            ownerId: controllerId,
            isAttacking: attacking,
        });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [bear("mine", true, "p1")] }),
            makePlayer("p2", {
                battlefield: [
                    bear("a1", true),
                    bear("a2", true),
                    bear("idle", false),
                ],
                library: [
                    libLand("f1", forest.id),
                    libLand("f2", forest.id),
                    libLand("f3", forest.id),
                    libLand("dual", tundra.id),
                ],
            }),
        ],
    });
}

describe("Settle the Wreckage (CR 701.13 / 701.23a)", () => {
    it("exiles only the targeted player's attackers and caps the search at that many basics", () => {
        const s = state();
        pushSpell(s, settle.id, "p1", [{ type: "player", id: "p2" }]);
        expect(resolveTopOfStack(s)).toBeNull();
        const head = s.pendingChoices![0];
        expect(head.kind).toBe("search-library");
        expect(head.playerId).toBe("p2");
        expect(head.count).toMatchObject({ min: 0, max: 2 });
        expect(head.candidateIds).toContain("f1");
        expect(head.candidateIds).not.toContain("dual");
        submitChoice(s, ["f1", "f2"]);
        const p2 = s.players[1];
        expect(p2.exile.map((c) => c.id).sort()).toEqual(["a1", "a2"]);
        expect(p2.battlefield.some((c) => c.id === "idle")).toBe(true);
        const lands = p2.battlefield.filter((c) => c.id.startsWith("f"));
        expect(lands).toHaveLength(2);
        expect(lands.every((c) => c.isTapped)).toBe(true);
        expect(s.players[0].battlefield.some((c) => c.id === "mine")).toBe(
            true
        );
    });
});
