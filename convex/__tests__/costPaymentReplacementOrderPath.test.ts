// CR 616.1 / 601.2h / 602.2b (ADR 0190, issue #11935) — the commits in
// `game.ts` that pay a settled cost inline (`announceCast`'s immediate
// branches, `finalizeTargetSelection`'s immediate spell and ability branches)
// park when the payment may owe the payer a replacement-order choice, so the
// payment runs as a unit of the deferred commit. Driven through the registered
// mutation handlers over the stub ctx: p1 sacrifices Blightsteel Colossus
// under p2's Rest in Peace and is asked before anything is paid; two Rest in
// Peace ask nobody.

import { beforeAll, describe, expect, it } from "vitest";
import {
    activateAbility,
    announceCast,
    selectTargets,
    submitReplacementOrder,
} from "../game";
import { registerTokenDefinition } from "../cards";
import type { EffectOp } from "../cards/types";
import type { PermanentFilter } from "../cards/filters";
import type { CardInstanceState, GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { restInPeace } from "../cards/sets/big/white.cards";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "./gameMutationHarness.fixture";
import { getDefinition } from "../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const blightsteelColossus = () =>
    getDefinition("7928bb14-7631-4830-a756-26d1ea832ba2");

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const SAC_SPELL = "test-11935-path-sac-spell";
const SAC_TARGET_SPELL = "test-11935-path-sac-target-spell";
const ALT_SAC_SPELL = "test-11935-path-alt-sac-spell";
const SAC_TARGET_OUTLET = "test-11935-path-sac-target-outlet";

const GAME_ID = "game-1" as Id<"games">;
type Ctx = Parameters<typeof runMutation>[1];
const call = (fn: unknown, ctx: Ctx, args: Record<string, unknown>) =>
    runMutation<Record<string, unknown>, void>(
        fn as Handler<never, void>,
        ctx,
        { gameId: GAME_ID, ...args }
    );

const DRAW: EffectOp = { op: "draw", player: "controller", count: 1 };
const SACRIFICE_A_CREATURE: PermanentFilter = { types: ["Creature"] };

beforeAll(() => {
    registerTokenDefinition({
        id: SAC_SPELL,
        name: "Test Path Sacrifice Spell",
        rarity: "common",
        types: ["Sorcery"],
        manaCost: {},
        additionalCosts: { sacrificeFilter: SACRIFICE_A_CREATURE },
        effects: [DRAW],
    });
    registerTokenDefinition({
        id: SAC_TARGET_SPELL,
        name: "Test Path Targeted Sacrifice Spell",
        rarity: "common",
        types: ["Sorcery"],
        manaCost: {},
        additionalCosts: { sacrificeFilter: SACRIFICE_A_CREATURE },
        targetRequirement: { type: "player", count: 1 },
        effects: [{ op: "draw", player: { target: 0 }, count: 1 } as EffectOp],
    });
    registerTokenDefinition({
        id: ALT_SAC_SPELL,
        name: "Test Path Alternative Sacrifice Spell",
        rarity: "common",
        types: ["Sorcery"],
        manaCost: { R: 1 },
        alternativeCosts: [
            {
                id: "alt-sacrifice-creature",
                description: "Sacrifice a creature",
                permanent: {
                    action: "sacrifice",
                    count: 1,
                    filter: SACRIFICE_A_CREATURE,
                },
            },
        ],
        effects: [DRAW],
    });
    registerTokenDefinition({
        id: SAC_TARGET_OUTLET,
        name: "Test Path Targeted Sacrifice Outlet",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [
            {
                id: "sac-target-outlet",
                oracleText: "Sacrifice a creature: Target player draws a card.",
                cost: { sacrificeFilter: SACRIFICE_A_CREATURE },
                useStack: true,
                targetRequirement: { type: "player", count: 1 },
                effects: [
                    {
                        op: "draw",
                        player: { target: 0 },
                        count: 1,
                    } as EffectOp,
                ],
            },
        ],
    });
});

function card(
    defId: string,
    controller: string,
    id: string,
    zone: CardInstanceState["zone"] = "battlefield"
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone,
    });
}

/** p1 (active, priority) controls the victim (Blightsteel Colossus when
 *  `victim` is "bs", else a Grizzly Bears) and `extra`, holds `hand`; p2
 *  controls one Rest in Peace per id in `ripIds`. */
function position(opts: {
    victim: string;
    ripIds: string[];
    hand?: CardInstanceState[];
    extra?: CardInstanceState[];
}): GameState {
    return makeState({
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        turn: 1,
        players: [
            makePlayer("p1", {
                battlefield: [
                    opts.victim === "bs"
                        ? card(blightsteelColossus().id, "p1", "bs")
                        : card(BEARS, "p1", opts.victim),
                    ...(opts.extra ?? []),
                ],
                hand: opts.hand ?? [],
                library: [card(BEARS, "p1", "lib-0", "library")],
            }),
            makePlayer("p2", {
                battlefield: opts.ripIds.map((id) =>
                    card(restInPeace().id, "p2", id)
                ),
                library: [card(BEARS, "p2", "lib-p2", "library")],
            }),
        ],
    });
}

const REST_IN_PEACE = `rip|${restInPeace().replacementEffects![0].id}`;
const BLIGHTSTEEL = `bs|${blightsteelColossus().replacementEffects![0].id}`;

const zone = (
    state: GameState,
    z: "battlefield" | "exile" | "library" | "graveyard",
    pid = "p1"
) => state.players.find((p) => p.id === pid)![z].map((c) => c.id);

function expectAsked(state: GameState) {
    const head = state.pendingChoices?.[0];
    expect(head?.kind).toBe("replacement-order");
    expect(head?.playerId).toBe("p1");
    expect(head?.replacementOrder?.resume).toBe("cost");
    expect(head?.options?.map((o) => o.id).sort()).toEqual(
        [BLIGHTSTEEL, REST_IN_PEACE].sort()
    );
    expect(zone(state, "battlefield")).toContain("bs");
    expect(state.stack).toHaveLength(0);
}

type Drive = (harness: ReturnType<typeof makeMutationCtx>) => Promise<void>;

/** The shared shape of each site: the diverging pair asks before paying and
 *  the answer finishes the payment; the non-diverging pair asks nobody. */
function siteCases(
    title: string,
    opts: {
        hand?: () => CardInstanceState[];
        extra?: () => CardInstanceState[];
    },
    drive: Drive,
    stackItemOn: (state: GameState) => boolean
) {
    describe(title, () => {
        it("Rest in Peace beside Blightsteel Colossus asks the payer before the cost is paid; the answer pays it", async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(
                    position({
                        victim: "bs",
                        ripIds: ["rip"],
                        hand: opts.hand?.(),
                        extra: opts.extra?.(),
                    })
                ),
            ]);
            await drive(harness);
            expectAsked(harness.state());
            await call(submitReplacementOrder, harness.ctx, {
                playerId: "p1",
                optionId: REST_IN_PEACE,
            });
            const after = harness.state();
            expect(after.pendingChoices ?? []).toHaveLength(0);
            expect(zone(after, "exile")).toContain("bs");
            expect(stackItemOn(after)).toBe(true);
        });

        it("two Rest in Peace exile the victim alike and nobody is asked", async () => {
            const harness = makeMutationCtx("p1", [
                gameStateSeed(
                    position({
                        victim: "bears",
                        ripIds: ["rip1", "rip2"],
                        hand: opts.hand?.(),
                        extra: opts.extra?.(),
                    })
                ),
            ]);
            await drive(harness);
            const after = harness.state();
            expect(after.pendingChoices ?? []).toHaveLength(0);
            expect(zone(after, "exile")).toContain("bears");
            expect(stackItemOn(after)).toBe(true);
        });
    });
}

const spellOnStack = (id: string) => (state: GameState) =>
    state.stack.some((s) => s.id === id);
const abilityOnStack = (state: GameState) => state.stack.length === 1;

siteCases(
    "CR 601.2h / 616.1 — announceCast's immediate branch (an additional sacrifice, no target)",
    { hand: () => [card(SAC_SPELL, "p1", "spell", "hand")] },
    async (h) => {
        await call(announceCast, h.ctx, {
            playerId: "p1",
            cardInstanceId: "spell",
        });
    },
    spellOnStack("spell")
);

siteCases(
    "CR 118.9 / 616.1 — announceCast's alternative-cost branch (sacrifice a creature instead)",
    { hand: () => [card(ALT_SAC_SPELL, "p1", "spell", "hand")] },
    async (h) => {
        await call(announceCast, h.ctx, {
            playerId: "p1",
            cardInstanceId: "spell",
            alternativeCostId: "alt-sacrifice-creature",
        });
    },
    spellOnStack("spell")
);

siteCases(
    "CR 601.2h / 616.1 — finalizeTargetSelection's immediate spell branch",
    { hand: () => [card(SAC_TARGET_SPELL, "p1", "spell", "hand")] },
    async (h) => {
        await call(announceCast, h.ctx, {
            playerId: "p1",
            cardInstanceId: "spell",
        });
        await call(selectTargets, h.ctx, {
            playerId: "p1",
            targets: [{ targetType: "player", targetId: "p2" }],
        });
    },
    spellOnStack("spell")
);

siteCases(
    "CR 602.2b / 616.1 — finalizeTargetSelection's immediate ability branch",
    { extra: () => [card(SAC_TARGET_OUTLET, "p1", "outlet")] },
    async (h) => {
        await call(activateAbility, h.ctx, {
            playerId: "p1",
            cardInstanceId: "outlet",
            abilityId: "sac-target-outlet",
        });
        await call(selectTargets, h.ctx, {
            playerId: "p1",
            targets: [{ targetType: "player", targetId: "p2" }],
        });
    },
    abilityOnStack
);
