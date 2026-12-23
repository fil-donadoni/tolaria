// getExileStackAbilities — the Activate affordance for an ability GRANTED to a
// card in the viewer's own exile zone (CR 113.6b / 602.2; Q, Stacking the
// Deck). The board never sees the GRE, so the button in the Exile reveal dialog
// is driven by this client helper alone; it must agree with the server's
// `activateAbility`: owner's turn only, and only with a hand card to exile.
// The view is built with `buildTriggerStateView`, as the UI does.

import { describe, expect, it } from "vitest";
import { getCardByName, preloadDefinitions } from "@convex/cards";
import { qStackingTheDeck } from "@convex/cards/sets/trk/red.cards";
import { buildTriggerStateView, getExileStackAbilities } from "../card-utils";
import type { CardInstance } from "~/types/game";

const q = qStackingTheDeck();
preloadDefinitions([q]);
const ABILITY = "q-stacking-the-deck-copy";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const card = (id: string, extra: Partial<CardInstance> = {}): CardInstance =>
    ({
        id,
        card: { id: BEARS },
        types: ["Creature"],
        subtypes: [],
        staticAbilities: [],
        controllerId: "p1",
        ownerId: "p1",
        zone: "exile",
        isTapped: false,
        ...extra,
    }) as CardInstance;

const granted = (extra: Partial<CardInstance> = {}) =>
    card("exiled", {
        grantedActivatedAbilities: [
            { sourceCardId: q.id, abilityId: ABILITY, seq: 1 },
        ],
        ...extra,
    });

const view = (activePlayerId: string) =>
    buildTriggerStateView(
        [{ id: "p1", life: 20, hand: [], battlefield: [], graveyard: [] }],
        activePlayerId
    );

const handCard = card("h", { zone: "hand" });

describe("getExileStackAbilities (CR 113.6 — a granted exile ability)", () => {
    it("surfaces the granted ability on the owner's turn with a card in hand", () => {
        const abilities = getExileStackAbilities(
            granted(),
            "PRECOMBAT_MAIN",
            view("p1"),
            [handCard]
        );
        expect(abilities.map((a) => a.id)).toEqual([ABILITY]);
        expect(abilities[0].oracleText).toContain("Create a copy of this card");
    });

    it("hides it on the opponent's turn (controllerTurnOnly)", () => {
        expect(
            getExileStackAbilities(granted(), "PRECOMBAT_MAIN", view("p2"), [
                handCard,
            ])
        ).toHaveLength(0);
    });

    it("hides it with an empty hand: the exile cost is unpayable", () => {
        expect(
            getExileStackAbilities(granted(), "PRECOMBAT_MAIN", view("p1"), [])
        ).toHaveLength(0);
    });

    it("an exiled card with no grant has nothing to activate", () => {
        expect(
            getExileStackAbilities(
                card("plain"),
                "PRECOMBAT_MAIN",
                view("p1"),
                [handCard]
            )
        ).toHaveLength(0);
    });

    it("an ability granted to the exiled card that does not function in exile stays off the menu", () => {
        // Squirrel Nest's granted "{T}: Create a Squirrel" works on a
        // battlefield permanent only (no `activateFromExile`).
        const nest = getCardByName("Squirrel Nest");
        const withBattlefieldGrant = card("exiled", {
            grantedActivatedAbilities: [
                {
                    sourceCardId: nest.id,
                    abilityId: "squirrel-nest-make-squirrel",
                    seq: 1,
                },
            ],
        });
        expect(
            getExileStackAbilities(
                withBattlefieldGrant,
                "PRECOMBAT_MAIN",
                view("p1"),
                [handCard]
            )
        ).toHaveLength(0);
    });
});
