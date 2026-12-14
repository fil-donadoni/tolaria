// Per-card tests for c14/green.cards.ts. Titania's two triggered abilities each use
// a DSL Op combination (`choice(zone: "graveyard", filter)` + `moveZone`
// cards-shape; `createToken`) that the catalogue-wide auto-generated smoke
// test (`effectScriptSmoke.test.ts`) explicitly SKIPS — "Op 'choice' suspends
// for player input — covered by the card's own suspension/resume tests" — so
// per `.claude/rules/gre-development.md` § DSL-first authoring, this card
// earns a hand-written test.
import { describe, it, expect } from "vitest";
import { resolveTopOfStack } from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";

const titaniaProtectorOfArgoth = getDefinition(
    "224d904a-5972-4152-878a-9a922e7a55b6"
);
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");

describe("Titania, Protector of Argoth (CR 603.6a ETB reanimation + CR 603.6e LTB elemental token)", () => {
    it("ETB: returns the targeted LAND card from the controller's graveyard; a non-land card is no legal target", () => {
        const titania = makeInstance(titaniaProtectorOfArgoth.id, {
            id: "titania",
            controllerId: "p1",
            ownerId: "p1",
        });
        const land = makeInstance(swamp.id, {
            id: "landGY",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const bear = makeInstance(grizzlyBears.id, {
            id: "bearGY",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [titania],
                    graveyard: [land, bear],
                }),
                makePlayer("p2"),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "titania",
                controllerId: "p1",
                cardId: titaniaProtectorOfArgoth.id,
                types: ["Creature"],
            },
        ]);
        expect(triggers).toHaveLength(1);
        // CR 603.3d — the land is a TARGET, announced as the ability goes on
        // the stack. Only the land is legal — the Bear is filtered out (CR 205).
        const requirement = titaniaProtectorOfArgoth.triggeredAbilities!.find(
            (a) => a.id === "titania-etb-return-land"
        )!.targetRequirement!;
        const legal = getLegalTargets(
            state,
            requirement,
            NO_TARGETING_SOURCE,
            "p1"
        );
        expect(legal.map((t) => t.id)).toEqual(["landGY"]);
        triggers[0].targets = [legal[0]!];
        state.stack.push(...triggers);
        resolveTopOfStack(state);
        const p1 = state.players[0];
        expect(p1.battlefield.some((c) => c.id === "landGY")).toBe(true);
        expect(p1.graveyard.some((c) => c.id === "landGY")).toBe(false);
    });

    it("LTB: creates a 5/3 green Elemental token when a controlled land is put into a graveyard from the battlefield", () => {
        const titania = makeInstance(titaniaProtectorOfArgoth.id, {
            id: "titania",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [titania] }),
                makePlayer("p2"),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_LEFT",
                instanceId: "landX",
                controllerId: "p1",
                ownerId: "p1",
                cardId: swamp.id,
                types: ["Land"],
                wasAura: false,
                toZone: "graveyard",
            },
        ]);
        expect(triggers).toHaveLength(1);
        state.stack.push(...triggers);
        resolveTopOfStack(state);
        const p1 = state.players[0];
        const token = p1.battlefield.find((c) => c.isToken);
        expect(token).toBeDefined();
        expect(token!.power).toBe(5);
        expect(token!.toughness).toBe(3);
    });

    it("does NOT create a token when an opponent's land dies (controller-scoped, CR 109.5)", () => {
        const titania = makeInstance(titaniaProtectorOfArgoth.id, {
            id: "titania",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [titania] }),
                makePlayer("p2"),
            ],
        });
        const triggers = collectTriggers(state, [
            {
                type: "PERMANENT_LEFT",
                instanceId: "oppLand",
                controllerId: "p2",
                ownerId: "p2",
                cardId: swamp.id,
                types: ["Land"],
                wasAura: false,
                toZone: "graveyard",
            },
        ]);
        expect(triggers).toHaveLength(0);
    });
});
