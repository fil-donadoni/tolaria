/**
 * Tiered (CR 702.183a) — "Choose one. As an additional cost to cast this
 * spell, pay the cost associated with that mode." Driven with Fire Magic and
 * Thunder Magic compiled from their Oracle text: the castability gate, the
 * `announceCast` handler, the commit, the resolution and the wire projection.
 */

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../cards";
import type { CardDefinition } from "../cards/types";
import { announceCast } from "../game";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";
import type { Id } from "../_generated/dataModel";
import { getLegalActions } from "../gre/rules";
import { getPlayer, resolveTopOfStack, type GameState } from "../gre/state";
import { projectPublicState } from "../gameProjections";
import { checkStateBasedActions } from "../gre/sba";
import { compileCard } from "../oracle/compile";
import { oracleCard } from "../oracle/__tests__/oracle.fixture";

function register(
    id: string,
    name: string,
    lines: readonly string[]
): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            name,
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText: ["Tiered (Choose one additional cost.)", ...lines].join(
                "\n"
            ),
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state !== "ready")
        throw new Error(`${name} did not compile: ${outcome.state}`);
    const definition = {
        ...outcome.definition,
        id,
        rarity: "uncommon" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const FIRE_MAGIC = register("test-tiered-fire-magic", "Fire Magic", [
    "• Fire — {0} — Fire Magic deals 1 damage to each creature.",
    "• Fira — {2} — Fire Magic deals 2 damage to each creature.",
    "• Firaga — {5} — Fire Magic deals 3 damage to each creature.",
]);
const THUNDER_MAGIC = register("test-tiered-thunder-magic", "Thunder Magic", [
    "• Thunder — {0} — Thunder Magic deals 2 damage to target creature.",
    "• Thundara — {3} — Thunder Magic deals 4 damage to target creature.",
    "• Thundaga — {5}{R} — Thunder Magic deals 8 damage to target creature.",
]);

const SPELL = "tiered";
const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };
/** Fire / Fira / Firaga, in printed order. */
const fire = (n: 1 | 2 | 3) => FIRE_MAGIC.modes![n - 1].id;

type Pool = Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>;

/** p1 holds `spell` with `mountains` untapped Mountains and `pool` floating;
 *  with `creatures` p2 controls a Grizzly Bears (2/2) and a Hill Giant (3/3). */
function board(opts: {
    spell?: CardDefinition;
    mountains?: number;
    pool?: Pool;
    creatures?: boolean;
}): GameState {
    const card = (name: string, id: string, controller: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: controller,
            ownerId: controller,
            zone: "battlefield",
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance((opts.spell ?? FIRE_MAGIC).id, {
                        id: SPELL,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from(
                    { length: opts.mountains ?? 0 },
                    (_, i) => card("Mountain", `mountain${i}`, "p1")
                ),
            }),
            makePlayer("p2", {
                battlefield: opts.creatures
                    ? [
                          card("Grizzly Bears", "bears", "p2"),
                          card("Hill Giant", "giant", "p2"),
                      ]
                    : [],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    Object.assign(getPlayer(state, "p1").manaPool, opts.pool ?? {});
    return state;
}

async function announce(
    harness: ReturnType<typeof makeMutationCtx>,
    args: Record<string, unknown>
): Promise<void> {
    await runMutation(
        announceCast as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        { ...BASE, cardInstanceId: SPELL, ...args }
    );
}

const canCast = (state: GameState): boolean => {
    const p1 = getPlayer(state, "p1");
    return getLegalActions(state, p1, p1.hand[0]).includes("cast");
};

const floating = (state: GameState): number =>
    Object.values(getPlayer(state, "p1").manaPool).reduce((a, b) => a + b, 0);

describe("Tiered — castability (CR 702.183a / 700.2a)", () => {
    // Fire's {0} mode costs nothing on top of {R}.
    it.each([
        [0, false],
        [1, true],
    ])("Fire Magic, %i Mountain(s): castable %s", (mountains, castable) => {
        expect(canCast(board({ mountains }))).toBe(castable);
    });

    // Every Thunder Magic mode targets a creature: with none, the cheap mode
    // cannot be chosen and nothing else casts it.
    it.each([
        [6, false, false],
        [1, true, true],
    ])(
        "Thunder Magic, %i Mountain(s), creatures %s: castable %s",
        (mountains, creatures, castable) => {
            expect(
                canCast(board({ spell: THUNDER_MAGIC, mountains, creatures }))
            ).toBe(castable);
        }
    );
});

describe("Tiered — announcement through the real cast path", () => {
    it("the {0} mode owes the printed cost alone", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { R: 1 }, creatures: true })),
        ]);
        await announce(harness, { chosenModeIds: [fire(1)] });
        const state = harness.state();
        expect(state.stack).toHaveLength(1);
        expect(floating(state)).toBe(0);
        expect(
            projectPublicState(state, 1, "p1").stack[0].chosenModeIds
        ).toEqual([fire(1)]);
        resolveTopOfStack(state);
        const p2 = getPlayer(state, "p2");
        expect(p2.battlefield.map((c) => [c.id, c.damageMarked ?? 0])).toEqual([
            ["bears", 1],
            ["giant", 1],
        ]);
    });

    it("a costed mode owes the printed cost plus that mode's cost", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { R: 1, C: 6 }, creatures: true })),
        ]);
        await announce(harness, { chosenModeIds: [fire(3)] });
        const state = harness.state();
        expect(state.stack).toHaveLength(1);
        expect(floating(state)).toBe(1);
        // CR 702.33d — never "kicked".
        expect(state.stack[0].unkickedCostPayments).toEqual({ "tiered-3": 1 });
        expect(state.stack[0].kickerPayments).toBeUndefined();
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        // 3 damage to each creature: the 2/2 and the 3/3 both die.
        expect(getPlayer(state, "p2").battlefield).toEqual([]);
        expect(getPlayer(state, "p2").graveyard).toHaveLength(2);
    });

    it("mana for the cheap mode does not pay for a costed one", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { R: 1, C: 1 } })),
        ]);
        await announce(harness, { chosenModeIds: [fire(2)] });
        const state = harness.state();
        expect(state.stack).toHaveLength(0);
        expect(state.pendingCast?.manaCost).toMatchObject({ R: 1, X: 2 });
    });

    it.each([
        ["no mode", { chosenModeIds: [] }, /must choose a mode/],
        [
            "two modes (choose one)",
            { chosenModeIds: [fire(1), fire(2)] },
            /at most 1 mode/,
        ],
        [
            "a cost for a mode not chosen",
            { chosenModeIds: [fire(1)], kickerPayments: { "tiered-3": 1 } },
            /exactly when that mode is chosen/,
        ],
    ])("refuses %s", async (_name, args, error) => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { R: 5, C: 5 } })),
        ]);
        await expect(announce(harness, args)).rejects.toThrow(error);
    });
});
