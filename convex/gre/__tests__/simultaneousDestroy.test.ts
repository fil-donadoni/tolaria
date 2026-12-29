// "Destroy all …" is ONE event (CR 603.2c): every victim's indestructible
// check reads the board as it stood before the event, so the order the engine
// walks the victims in cannot change who survives. Guardian Beast is the
// consumer: its noncreature artifacts have indestructible only while it is
// untapped on the battlefield, and a sweep that also destroys the Beast must
// still find them indestructible. The look-back half (CR 603.10a): a "whenever
// a creature dies" permanent destroyed in the same sweep sees every victim.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { checkStateBasedActions } from "../sba";
import { resolveTopOfStack, type GameState } from "../state";

const GUARDIAN_BEAST = "9941f83b-2903-4eab-ac6d-5313e3978fa3";
const BLACK_LOTUS = "b0faa7f2-b547-42c4-a810-839da50dadfe";
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const GOBLIN_SHARPSHOOTER = "7e689df7-b85d-4346-bee8-5e978b5cbbbc";
const DAY_OF_JUDGMENT = "2aa98fca-972b-46c2-bdec-6ace35c988d5";

/** "Destroy all artifacts and creatures." as an Effect Script sweep. */
const scriptedSweep: CardDefinition = {
    id: "test-simultaneous-destroy-script",
    name: "test-simultaneous-destroy-script",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { type: ["Artifact", "Creature"] },
            },
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        },
    ],
};

/** The same sweep through the imperative primitive. */
const closureSweep: CardDefinition = {
    id: "test-simultaneous-destroy-closure",
    name: "test-simultaneous-destroy-closure",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    resolve: (ctx) => ctx.destroyAll(["Artifact", "Creature"]),
};

/** p1 controls Guardian Beast and a noncreature artifact, the Beast walked
 *  FIRST (`beastFirst`) or last. */
function guardedBoard(beastFirst: boolean): GameState {
    const beast = makeInstance(GUARDIAN_BEAST, { id: "beast" });
    const lotus = makeInstance(BLACK_LOTUS, { id: "lotus" });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: beastFirst ? [beast, lotus] : [lotus, beast],
            }),
            makePlayer("p2"),
        ],
    });
}

const onBattlefield = (state: GameState, id: string) =>
    state.players.some((p) => p.battlefield.some((c) => c.id === id));

describe("destroy all is one event (CR 603.2c, CR 702.12b)", () => {
    for (const [label, sweep] of [
        ["forEach destroy $each", scriptedSweep],
        ["ctx.destroyAll", closureSweep],
    ] as const) {
        for (const beastFirst of [true, false]) {
            it(`${label}: Guardian Beast's artifact survives, Beast walked ${
                beastFirst ? "first" : "last"
            }`, () => {
                withTemporaryDefinition(sweep, () => {
                    const state = guardedBoard(beastFirst);
                    pushSpell(state, sweep.id, "p2");
                    resolveTopOfStack(state);
                    expect(onBattlefield(state, "beast")).toBe(false);
                    expect(onBattlefield(state, "lotus")).toBe(true);
                });
            });
        }
    }
});

describe("destroy all: look-back triggers (CR 603.10a)", () => {
    it("a 'whenever a creature dies' permanent destroyed in the sweep sees every victim", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(GOBLIN_SHARPSHOOTER, { id: "shooter" }),
                        makeInstance(GRIZZLY_BEARS, { id: "bears-1" }),
                        makeInstance(GRIZZLY_BEARS, { id: "bears-2" }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, DAY_OF_JUDGMENT, "p2");
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        const triggers = state.stack.filter(
            (item) => item.triggerSourceId === "shooter"
        );
        expect(triggers).toHaveLength(3);
    });
});
