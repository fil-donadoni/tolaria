// CR 709.5e — the Bot unlocks a door of a shipped Room, Walk-In Closet //
// Forgotten Cellar, with mana that would otherwise empty. A blade entry
// cannot stage this yet: a Scenario Spec has no field for a Room's lock
// state, so a spec Room enters fully unlocked (issue #14183). This pins the
// search's choice on the real card meanwhile, the way `unlockHalf.bot.test.ts`
// pins it on the test Room.
//
// The position: both doors locked (CR 709.5d — a Room put onto the
// battlefield uncast), three Forests and an empty hand in the Bot's last main
// phase. Walk-In Closet's {2}{G} is the only unlock the Forests pay, and
// nothing else can spend them.

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { preloadDefinitions } from "../../cards/registry";
import { walkInClosetForgottenCellar } from "../../cards/sets/dsk/green.cards";
import { lockStateDefinitionId } from "../../cards/splitCard";
import { search } from "../search";
import type { GameState } from "../state";

preloadDefinitions([walkInClosetForgottenCellar()]);
const ROOM = walkInClosetForgottenCellar().id;
const FOREST = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id;

function position(): GameState {
    const library = (owner: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(FOREST, {
                id: `lib-${owner}-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone: "library",
            })
        );
    return makeState({
        phase: "POSTCOMBAT_MAIN",
        turn: 3,
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(lockStateDefinitionId(ROOM, []), {
                        id: "room",
                    }),
                    ...Array.from({ length: 3 }, (_, i) =>
                        makeInstance(FOREST, { id: `forest${i}` })
                    ),
                ],
                graveyard: [
                    makeInstance(FOREST, {
                        id: "gy-forest",
                        zone: "graveyard",
                    }),
                ],
                library: library("p1"),
            }),
            makePlayer("p2", { library: library("p2") }),
        ],
    });
}

describe("CR 709.5e — the Bot unlocks Walk-In Closet", () => {
    it.each([0xb1ade, 1, 2])(
        "seed %i: pays the {2}{G} unlock rather than letting the mana empty",
        (seed) => {
            const move = search(position(), "p1", { iterations: 400 }, seed);
            expect(move).toEqual({
                kind: "unlock-half",
                cardInstanceId: "room",
                side: "left",
            });
        }
    );
});
