import { describe, it, expect } from "vitest";
import { effectivePower, effectiveToughness } from "../effective-stats";
import type { CardInstance, Player } from "~/types/game";
import { preloadDefinitions } from "@convex/cards/registry";
import { resolveCardExport } from "@convex/cards/defineCard";
import { kaitoBaneOfNightmares } from "@convex/cards/sets/dsk/multicolor.cards";

// CR 611.3a — Kaito's "During your turn, as long as ~ has one or more loyalty
// counters on him, he's a 3/4 Ninja creature" reads `activePlayerId` of the
// layer view. The client view used to drop it (issue #12194): Kaito drew 0/0.
const KAITO = "55a14f30-4ff9-4472-90a6-c3139f1c18e5";

function player(id: string, battlefield: CardInstance[] = []): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: [],
        graveyard: [],
        exile: [],
        battlefield,
        manaPool: {},
    };
}

function kaito(creature: boolean): CardInstance {
    // The server projection supplies type line and subtypes per turn.
    return {
        id: "kaito",
        card: { id: KAITO },
        controllerId: "me",
        ownerId: "me",
        zone: "battlefield",
        types: creature ? ["Planeswalker", "Creature"] : ["Planeswalker"],
        subtypes: creature ? ["Kaito", "Ninja"] : ["Kaito"],
        staticAbilities: [],
        isTapped: false,
        counters: { loyalty: 4 },
    } as CardInstance;
}

describe("client P/T honours turn-gated statics (issue #12194)", () => {
    preloadDefinitions([resolveCardExport(kaitoBaneOfNightmares)!]);

    it("Kaito reads 3/4 on its controller's turn", () => {
        const k = kaito(true);
        const players = [player("me", [k]), player("opp")];
        expect(effectivePower(players, k, undefined, undefined, "me")).toBe(3);
        expect(effectiveToughness(players, k, undefined, undefined, "me")).toBe(
            4
        );
    });

    it("Kaito is no creature on the opponent's turn", () => {
        const k = kaito(false);
        const players = [player("me", [k]), player("opp")];
        expect(k.types).not.toContain("Creature");
        expect(effectivePower(players, k, undefined, undefined, "opp")).toBe(0);
    });
});
