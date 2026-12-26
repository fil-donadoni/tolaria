// Per-card behavior tests for colorless cards in `convex/cards/sets/dsk/colorless.cards.ts`
// (Duskmourn: House of Horror, split by colour per ADR 0043). Fixtures from
// convex/cards/__tests__/setup.helper.ts.

import { describe, it, expect } from "vitest";
import { makeInstance, makeState } from "../../../__tests__/setup.helper";
import { getEffectiveManaChoices } from "../../../../gre/constants";
import type { GameState, CardInstanceState } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import { floodfarmVerge as floodfarmVergeExport } from "../colorless.cards";

// The PR head carries no definition-index row for the card (derived state is
// regenerated post-merge), so register the module's own definition.
preloadDefinitions([resolveCardExport(floodfarmVergeExport)!]);

const thornspireVerge = getDefinition("7e1cdc03-6faa-4138-9a52-caafbe34fb59");
const blazemireVerge = getDefinition("d151c8e2-d715-470d-868a-f45191db9fa0");

const FOREST = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id;
const MOUNTAIN = getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56").id;
const SWAMP = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8").id;
const PLAINS = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed").id;
const ISLAND = getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5").id;

function manaChoices(
    state: GameState,
    land: CardInstanceState,
    controllerId: string
): ReturnType<typeof getEffectiveManaChoices> {
    return getEffectiveManaChoices(
        land,
        controllerId,
        state.players.map((p) => ({
            playerId: p.id,
            battlefield: p.battlefield,
        }))
    );
}

describe("Thornspire Verge (CR 605.1a mana ability; CR 602.5b activation restriction)", () => {
    it("offers only the primary colour when the controller controls neither unlock subtype", () => {
        const land = makeInstance(thornspireVerge.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [land];
        expect(manaChoices(state, land, "p1")).toEqual([{ R: 1 }]);
    });

    it("unlocks the secondary colour once the controller controls a Mountain", () => {
        const land = makeInstance(thornspireVerge.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [
            land,
            makeInstance(MOUNTAIN, { controllerId: "p1" }),
        ];
        expect(manaChoices(state, land, "p1")).toEqual([{ R: 1 }, { G: 1 }]);
    });

    it("unlocks the secondary colour once the controller controls a Forest (OR, not AND)", () => {
        const land = makeInstance(thornspireVerge.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [
            land,
            makeInstance(FOREST, { controllerId: "p1" }),
        ];
        expect(manaChoices(state, land, "p1")).toEqual([{ R: 1 }, { G: 1 }]);
    });

    it("scopes the unlock check to the ACTIVATING PLAYER's own battlefield — an opponent's Forest does not unlock it", () => {
        const land = makeInstance(thornspireVerge.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [land];
        state.players[1].battlefield = [
            makeInstance(FOREST, { controllerId: "p2" }),
        ];
        expect(manaChoices(state, land, "p1")).toEqual([{ R: 1 }]);
    });
});

describe("Blazemire Verge (CR 605.1a / 602.5b)", () => {
    it("B primary, R secondary, unlocked by Swamp or Mountain", () => {
        const land = makeInstance(blazemireVerge.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [land];
        expect(manaChoices(state, land, "p1")).toEqual([{ B: 1 }]);

        state.players[0].battlefield = [
            land,
            makeInstance(SWAMP, { controllerId: "p1" }),
        ];
        expect(manaChoices(state, land, "p1")).toEqual([{ B: 1 }, { R: 1 }]);

        state.players[0].battlefield = [
            land,
            makeInstance(MOUNTAIN, { controllerId: "p1" }),
        ];
        expect(manaChoices(state, land, "p1")).toEqual([{ B: 1 }, { R: 1 }]);
    });
});

describe("Floodfarm Verge (CR 605.1a / 602.5b)", () => {
    it("prints the Oracle text", () => {
        const def = getDefinition("d53ed0db-1199-44b3-8eda-8189dfcf53d1");
        expect(def.oracleText).toBe(
            "{T}: Add {W}.\n{T}: Add {U}. Activate only if you control a Plains or an Island."
        );
    });

    it("W primary, U secondary, unlocked by Plains or Island", () => {
        const def = getDefinition("d53ed0db-1199-44b3-8eda-8189dfcf53d1");
        const land = makeInstance(def.id, { controllerId: "p1" });
        const state = makeState();
        state.players[0].battlefield = [land];
        expect(manaChoices(state, land, "p1")).toEqual([{ W: 1 }]);
        for (const basic of [PLAINS, ISLAND]) {
            state.players[0].battlefield = [
                land,
                makeInstance(basic, { controllerId: "p1" }),
            ];
            expect(manaChoices(state, land, "p1")).toEqual([
                { W: 1 },
                { U: 1 },
            ]);
        }
    });
});
