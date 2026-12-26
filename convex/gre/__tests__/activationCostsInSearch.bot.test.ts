// CR 602.1 / 118 (issue #2155) — the ISMCTS search leaf must PAY an activated
// ability's non-mana costs.
//
// There are two move-application sandboxes: `applyMoveForSearch`
// (`applyMove.ts`, the greedy 1-ply selector) and `applyMoveInSearch`
// (`search.ts`, every ISMCTS rollout and probe — the path that actually picks
// the move). The second used to apply the tap plan only, so `cost.sacrifice`,
// `cost.sacrificeFilter`, `cost.tapOtherFilter`, `cost.discardFilter` and
// `cost.exileFromGraveyard` were FREE inside the tree that chooses.
//
// Combined with the payoff gap (issue #1920 — the ability never reaches the
// stack, so no depth of search sees what it DOES), a cost-free activation
// scores exactly equal to `pass` and wins on rollout noise. Two field repros:
// #2422 (Sylvan Safekeeper sacrificing lands on turn 3 with nothing on the
// stack) and #2415 (Iron-Shield Elf discarding its controller's hand away at
// DECLARE_ATTACKERS).
//
// The fix is one shared helper — `applyActivationCostsForSearch`
// (`applyMove.ts`) — called by BOTH sandboxes, resolving the payment through
// the same `activationCostPicks.ts` / `paymentPicks.ts` plan the live bot and
// `executor.ts` use. These tests pin (a) that each cost leg is actually paid
// in the ISMCTS leaf, (b) that the two sandboxes pay the SAME cards, and
// (c) that the two field repros now score strictly below `pass`.
import { describe, expect, it } from "vitest";
import { getCardByName, preloadDefinitions } from "../../cards";
import { streetWraith } from "../../cards/sets/fut/black.cards";
import {
    applyActivationCostsForSearch,
    applyMoveForSearch,
} from "../applyMove";
import { applyMoveInSearch, searchWithTrace } from "../search";
import {
    activateAbilityOnState,
    selectActivationDiscardCostOnState,
} from "../../game";
import {
    MAX_VICTIM_VARIANTS,
    planActivationCostPicks,
} from "../activationCostPicks";
import { enumerateMoves, type Move } from "../moves";
import { evaluate } from "../evaluate";
import { cloneGameState } from "../clone";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { GameState } from "../state";
import type { CardDefinition } from "../../cards/types";
import { withTemporaryDefinition } from "../../cards/registry";

const BOT = "p2";
const OPP = "p1";

const SAFEKEEPER = getCardByName("Sylvan Safekeeper").id;
const IRON_SHIELD_ELF = getCardByName("Iron-Shield Elf").id;
const EARTHCRAFT = getCardByName("Earthcraft").id;
const NIGHT_SOIL = getCardByName("Night Soil").id;
const LLANOWAR_VANGUARD = getCardByName("Llanowar Vanguard").id;
const FOREST = getCardByName("Forest").id;
const SWAMP = getCardByName("Swamp").id;
const GRIZZLY_BEARS = getCardByName("Grizzly Bears").id;
const LIGHTNING_BOLT = getCardByName("Lightning Bolt").id;
const THALLID = getCardByName("Thallid").id;
const GRISELBRAND = getCardByName("Griselbrand").id;
const JANDORS_RING = getCardByName("Jandor's Ring").id;
const CORAL_HELM = getCardByName("Coral Helm").id;
const HARVESTER = getCardByName("Harvester of Misery").id;
const RING_OF_RENEWAL = getCardByName("Ring of Renewal").id;
/** CR 118.3 — an untargeted ability whose COST discards a card at random,
 *  registered under Ring of Renewal's id for the tests that need one: the
 *  printed Ring discards on resolution (CR 602.1a), and the printed costs of
 *  this shape (Coral Helm, Meteor Storm) target, which opens target selection
 *  before the cost is validated. */
const RANDOM_DISCARD_COST: CardDefinition = {
    ...getCardByName("Ring of Renewal"),
    oracleText: "{5}, {T}, Discard a card at random: Draw two cards.",
    activatedAbilities: [
        {
            id: "ring-of-renewal",
            oracleText: "{5}, {T}, Discard a card at random: Draw two cards.",
            cost: { mana: { X: 5 }, tap: true, discardAtRandom: 1 },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 2 }],
        },
    ],
};
function withRandomDiscardCost(fn: () => void): void {
    withTemporaryDefinition(RANDOM_DISCARD_COST, fn);
}
const ISLAND = getCardByName("Island").id;
const METEOR_STORM = getCardByName("Meteor Storm").id;
const LILIANA_VEIL = getCardByName("Liliana of the Veil").id;
const MOUNTAIN = getCardByName("Mountain").id;

function bf(cardId: string, id: string, owner = BOT, extra = {}) {
    return makeInstance(cardId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "battlefield",
        ...extra,
    });
}

function inZone(
    cardId: string,
    id: string,
    zone: "hand" | "graveyard",
    owner = BOT
) {
    return makeInstance(cardId, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone,
    });
}

function activationOf(state: GameState, cardInstanceId: string) {
    return enumerateMoves(state, BOT).find(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" && m.cardInstanceId === cardInstanceId
    );
}

function botOf(state: GameState) {
    return state.players.find((p) => p.id === BOT)!;
}

// ───────────────────────────────────────────────────────────────────────────
// 1. Each deferred cost leg is actually paid in the ISMCTS leaf, and the two
//    sandboxes pay the SAME cards (agreement by construction).
// ───────────────────────────────────────────────────────────────────────────

describe("applyMoveInSearch pays activation costs (issue #2155)", () => {
    it("cost.sacrificeFilter — the land leaves the battlefield (CR 701.21)", () => {
        const safekeeper = bf(SAFEKEEPER, "keeper");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        safekeeper,
                        bf(FOREST, "forest1"),
                        bf(FOREST, "forest2"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, safekeeper.id);
        expect(move).toBeDefined();

        // The ISMCTS leaf — applied in place.
        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        const treeBot = botOf(tree);
        expect(
            treeBot.battlefield.filter((c) => c.types.includes("Land"))
        ).toHaveLength(1);
        expect(treeBot.graveyard).toHaveLength(1);

        // The greedy sandbox — same move, same victim.
        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(botOf(greedy).graveyard.map((c) => c.id)).toEqual(
            treeBot.graveyard.map((c) => c.id)
        );
    });

    // ───────────────────────────────────────────────────────────────────────
    // The legs #2448 left free, closed by the issue-#1920 review (finding 2).
    // While the ability's PAYOFF was invisible, an unpaid leg was a benign tie
    // — the activation scored equal to `pass` either way. The moment the search
    // could SEE what an activation buys, an unpaid leg became free VALUE in the
    // scoring leaf: the exact shape of the shipped repros #2422 / #2415.
    // ───────────────────────────────────────────────────────────────────────

    it("cost.removeCounter — the counters leave the source (CR 118)", () => {
        const thallid = bf(THALLID, "thallid", BOT, {
            counters: { spore: 3 },
        });
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [thallid] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, thallid.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        const source = botOf(tree).battlefield.find((c) => c.id === "thallid");
        // Three spore counters paid: the map is dropped entirely at zero.
        expect(source?.counters?.spore ?? 0).toBe(0);

        // The greedy sandbox pays the same leg — the two sandboxes agree.
        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(
            botOf(greedy).battlefield.find((c) => c.id === "thallid")?.counters
                ?.spore ?? 0
        ).toBe(0);
    });

    it("cost.removeCounter — an unpayable leg REPORTS, changes nothing, and is never pushed", () => {
        // Issue #1920 review round 2's blocking finding, at the level it bit.
        // The round-2 code guarded this leg by SKIPPING it, which quietly turned
        // an unpayable cost into a free one — the search kept the payoff and
        // dropped the price. A payer that cannot pay must say so and change
        // nothing, and the caller must decline to push on that answer.
        const thallid = bf(THALLID, "thallid", BOT, { counters: { spore: 1 } });
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [thallid] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const handBuilt: Move = {
            kind: "activate-ability",
            cardInstanceId: "thallid",
            abilityId: "thallid-ability",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
        };

        // REPORTS: false, not a throw and not a silent true.
        expect(applyActivationCostsForSearch(state, BOT, handBuilt)).toBe(
            false
        );
        // CHANGES NOTHING: the counter is still there.
        expect(
            botOf(state).battlefield.find((c) => c.id === "thallid")?.counters
                ?.spore
        ).toBe(1);

        // AND IS NEVER PUSHED: the fail-closed backstop for a hand-built move,
        // the door `enumerateAbilityMoves`' gate does not cover. Without it the
        // ability resolves in the tree for free.
        const leaf = cloneGameState(state);
        applyMoveInSearch(leaf, BOT, handBuilt);
        expect(leaf.stack.filter((i) => i.abilityId !== undefined)).toEqual([]);
        expect(
            botOf(leaf).battlefield.find((c) => c.id === "thallid")?.counters
                ?.spore
        ).toBe(1);

        // The gate mirrors the SERVER's own rule — that is why it is the right
        // gate rather than a heuristic.
        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "thallid",
                abilityId: "thallid-ability",
            })
        ).toThrow(/Not enough counters/);
    });

    it("cost.loyalty — a CR 606.6 activation REPORTS, changes nothing, and is never pushed", () => {
        // The loyalty leg's fail-closed door (issue #2491 review finding 1),
        // in the shape its siblings above use. It needs the report more than
        // the `removeCounter` leg does, because `payLoyaltyCost` CLAMPS at zero
        // (`Math.max(0, …)`) instead of throwing: with the guard gone, Liliana
        // pays 3 counters for a 6-counter ultimate, drops to 0, sets the
        // CR 606.3 lock and the ability reaches the stack — a FREE ultimate in
        // the very leaf that scores it, exactly the #2422 / #2415 shape.
        //
        // Only a hand-built move can express this: `enumerateAbilityMoves`
        // gates the same predicate, so a legal search line never gets here with
        // a violation (asserted below).
        const liliana = bf(LILIANA_VEIL, "liliana", BOT, {
            counters: { loyalty: 3 },
        });
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [liliana] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        // The enumerator's own refusal — this ultimate is not on the menu, so
        // the guard below is genuinely the last line and not a second opinion.
        expect(
            enumerateMoves(state, BOT).filter(
                (m) =>
                    m.kind === "activate-ability" &&
                    m.abilityId === "liliana-veil-minus6"
            )
        ).toEqual([]);

        const handBuilt: Move = {
            kind: "activate-ability",
            cardInstanceId: "liliana",
            abilityId: "liliana-veil-minus6",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
        };

        // REPORTS: false, not a throw and not a silent true.
        expect(applyActivationCostsForSearch(state, BOT, handBuilt)).toBe(
            false
        );
        // CHANGES NOTHING: the counters stay, and the CR 606.3 per-permanent
        // lock is not spent either.
        const untouched = botOf(state).battlefield.find(
            (c) => c.id === "liliana"
        );
        expect(untouched?.counters?.loyalty).toBe(3);
        expect(untouched?.loyaltyActivationsThisTurn).toBeUndefined();

        // AND IS NEVER PUSHED: the ability does not buy its effect in the tree.
        const leaf = cloneGameState(state);
        applyMoveInSearch(leaf, BOT, handBuilt);
        expect(leaf.stack.filter((i) => i.abilityId !== undefined)).toEqual([]);
        const inLeaf = botOf(leaf).battlefield.find((c) => c.id === "liliana");
        expect(inLeaf?.counters?.loyalty).toBe(3);
        expect(inLeaf?.loyaltyActivationsThisTurn).toBeUndefined();

        // The gate mirrors the SERVER's own rule — same predicate, one throw
        // away (`assertLoyaltyActivationLegal`, `convex/game.ts`).
        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "liliana",
                abilityId: "liliana-veil-minus6",
            })
        ).toThrow(/Not enough loyalty/);
    });

    it("cost.loyalty — the CR 606.3 once-per-permanent lock is a door too", () => {
        // The second clause of the same guard, on a `+N` cost — the one the
        // sandbox has a positive REASON to prefer (the counter goes on, the
        // effect is skipped, the ratio term reads the gain). Liliana already
        // activated this turn, so a second activation is illegal however much
        // loyalty is on her.
        const liliana = bf(LILIANA_VEIL, "liliana", BOT, {
            counters: { loyalty: 3 },
            loyaltyActivationsThisTurn: 1,
        });
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [liliana] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const handBuilt: Move = {
            kind: "activate-ability",
            cardInstanceId: "liliana",
            abilityId: "liliana-veil-plus1",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
        };

        expect(applyActivationCostsForSearch(state, BOT, handBuilt)).toBe(
            false
        );
        expect(
            botOf(state).battlefield.find((c) => c.id === "liliana")?.counters
                ?.loyalty
        ).toBe(3);

        const leaf = cloneGameState(state);
        applyMoveInSearch(leaf, BOT, handBuilt);
        expect(leaf.stack.filter((i) => i.abilityId !== undefined)).toEqual([]);
        expect(
            botOf(leaf).battlefield.find((c) => c.id === "liliana")?.counters
                ?.loyalty
        ).toBe(3);

        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "liliana",
                abilityId: "liliana-veil-plus1",
            })
        ).toThrow(/already been activated/);
    });

    it("cost.life — the life is deducted from the ACTIVATING player (CR 119.4)", () => {
        const griselbrand = bf(GRISELBRAND, "gris");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [griselbrand] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const lifeBefore = botOf(state).life;
        const move = activationOf(state, griselbrand.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        expect(botOf(tree).life).toBe(lifeBefore - 7);
    });

    it("cost.discardLastDrawn — the drawn card leaves hand (CR 118.3)", () => {
        const ring = bf(JANDORS_RING, "ring");
        const drawn = inZone(GRIZZLY_BEARS, "drawn", "hand");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [ring, bf(FOREST, "f1"), bf(FOREST, "f2")],
                    hand: [drawn],
                    lastDrawnCardId: "drawn",
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, ring.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        expect(botOf(tree).hand.map((c) => c.id)).not.toContain("drawn");
        expect(botOf(tree).graveyard.map((c) => c.id)).toContain("drawn");
    });

    it("cost.discardAtRandom — a card leaves hand at random (CR 118.3)", () => {
        const helm = bf(CORAL_HELM, "helm");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        helm,
                        bf(GRIZZLY_BEARS, "bear"),
                        bf(FOREST, "f1"),
                        bf(FOREST, "f2"),
                        bf(FOREST, "f3"),
                    ],
                    hand: [
                        inZone(GRIZZLY_BEARS, "h1", "hand"),
                        inZone(GRIZZLY_BEARS, "h2", "hand"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, helm.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        // WHICH card is random (seeded); that exactly one left is not.
        expect(botOf(tree).hand).toHaveLength(1);
        expect(botOf(tree).graveyard).toHaveLength(1);
    });

    it("cost.discardThis — the hand source is discarded (CR 118.3 / 702.29a)", () => {
        // No ENUMERATED move reaches this leg: `enumerateAbilityMoves` scans
        // the battlefield and the graveyard, never the hand, so an
        // `activateFromHand` ability (Cycling, Harvester of Misery) is not a
        // macro-move today. The helper is exported and must still pay every leg
        // it can be handed, so this drives it directly rather than pretending
        // the gap is unreachable-therefore-absent.
        const harvester = inZone(HARVESTER, "harv", "hand");
        const state = makeState({
            players: [makePlayer(OPP), makePlayer(BOT, { hand: [harvester] })],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const handBuilt: Move = {
            kind: "activate-ability",
            cardInstanceId: "harv",
            abilityId: "harvester-of-misery-discard",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
        };

        applyActivationCostsForSearch(state, BOT, handBuilt);

        expect(botOf(state).hand.map((c) => c.id)).not.toContain("harv");
        expect(botOf(state).graveyard.map((c) => c.id)).toContain("harv");
    });

    it("cost.life on a hand source — Cycling—Pay 2 life. pays the life (CR 119.4 / 702.29a)", () => {
        // A new card is absent from a clean-tree registry; preload it.
        preloadDefinitions([streetWraith()]);
        const build = (life: number) =>
            makeState({
                players: [
                    makePlayer(OPP),
                    makePlayer(BOT, {
                        hand: [inZone(streetWraith().id, "wraith", "hand")],
                        life,
                    }),
                ],
                activePlayerId: BOT,
                priorityPlayerId: BOT,
                phase: "PRECOMBAT_MAIN",
            });
        const move: Move = {
            kind: "activate-ability",
            cardInstanceId: "wraith",
            abilityId: "cycling",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
        };

        const paid = build(20);
        expect(applyActivationCostsForSearch(paid, BOT, move)).toBe(true);
        expect(botOf(paid).life).toBe(18);
        expect(botOf(paid).graveyard.map((c) => c.id)).toContain("wraith");

        // Fail closed: at 1 life the cost is unpayable and nothing is paid.
        const broke = build(1);
        expect(applyActivationCostsForSearch(broke, BOT, move)).toBe(false);
        expect(botOf(broke).life).toBe(1);
    });

    it("cost.discardFilter — the card leaves hand (CR 118.3)", () => {
        const elf = bf(IRON_SHIELD_ELF, "elf");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [elf],
                    hand: [
                        inZone(LIGHTNING_BOLT, "bolt1", "hand"),
                        inZone(GRIZZLY_BEARS, "bears1", "hand"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, elf.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        const treeBot = botOf(tree);
        expect(treeBot.hand).toHaveLength(1);
        expect(treeBot.graveyard).toHaveLength(1);

        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(botOf(greedy).graveyard.map((c) => c.id)).toEqual(
            treeBot.graveyard.map((c) => c.id)
        );
    });

    it("cost.tapOtherFilter — the crewing/tapped body is tapped (CR 118.8)", () => {
        const earthcraft = bf(EARTHCRAFT, "earthcraft");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        earthcraft,
                        bf(GRIZZLY_BEARS, "bears1"),
                        bf(FOREST, "forest1", BOT, { isTapped: true }),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, earthcraft.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        expect(
            botOf(tree).battlefield.find((c) => c.id === "bears1")!.isTapped
        ).toBe(true);

        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(
            botOf(greedy).battlefield.find((c) => c.id === "bears1")!.isTapped
        ).toBe(true);
    });

    // CR 602.1 — the `{T}` leg is CONDITIONAL on the cost actually carrying a
    // tap symbol. The ISMCTS leaf used to tap an activation's source
    // unconditionally, which silently taxed every ability WITHOUT `{T}` — both
    // field repros (Sylvan Safekeeper, Iron-Shield Elf) and Earthcraft — inside
    // the very tree that picks the move: the phantom tap made the sacrifice
    // look worse than it is in some windows and masked the real tie in others
    // (see the DECLARE_ATTACKERS note in the #2422 repro below). Both
    // directions are pinned, so restoring the unconditional tap goes red.
    it("cost without {T} — the source is NOT tapped (CR 602.1)", () => {
        const safekeeper = bf(SAFEKEEPER, "keeper");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        safekeeper,
                        bf(FOREST, "forest1"),
                        bf(FOREST, "forest2"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, safekeeper.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        expect(
            botOf(tree).battlefield.find((c) => c.id === "keeper")!.isTapped
        ).toBeFalsy();

        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(
            botOf(greedy).battlefield.find((c) => c.id === "keeper")!.isTapped
        ).toBeFalsy();
    });

    it("cost.tap — the source IS tapped (CR 602.1)", () => {
        const vanguard = bf(LLANOWAR_VANGUARD, "vanguard");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, { battlefield: [vanguard] }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, vanguard.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        expect(
            botOf(tree).battlefield.find((c) => c.id === "vanguard")!.isTapped
        ).toBe(true);

        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(
            botOf(greedy).battlefield.find((c) => c.id === "vanguard")!.isTapped
        ).toBe(true);
    });

    // CR 113.3c — the PAYER is the ACTIVATING player, never the source's
    // controller. An `activatableByAnyPlayer` ability is enumerated off the
    // OPPONENT's battlefield (`moves.ts`) with `costPicks` built from the
    // activator's own resources, so deriving the payer from the permanent
    // discards/sacrifices/taps the wrong player's cards. No shipped card
    // combines "any player may activate" with a deferred cost leg today, so the
    // contract is pinned on the shared helper directly — it is the seam both
    // sandboxes now go through.
    it("pays from the ACTIVATING player, not the source's controller (CR 113.3c)", () => {
        const elf = bf(IRON_SHIELD_ELF, "elf", OPP);
        const state = makeState({
            players: [
                makePlayer(OPP, { battlefield: [elf] }),
                makePlayer(BOT, {
                    hand: [inZone(LIGHTNING_BOLT, "bolt1", "hand")],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });

        applyActivationCostsForSearch(state, BOT, {
            kind: "activate-ability",
            cardInstanceId: "elf",
            abilityId: "iron-shield-elf-discard",
            targets: [],
            confirmTargets: false,
            tapPlan: [],
            costPicks: { discardIds: ["bolt1"] },
        });

        expect(botOf(state).hand).toHaveLength(0);
        expect(botOf(state).graveyard.map((c) => c.id)).toEqual(["bolt1"]);
        expect(state.players.find((p) => p.id === OPP)!.graveyard).toHaveLength(
            0
        );
    });

    it("cost.exileFromGraveyard — the graveyard cards leave for exile (CR 118.5)", () => {
        const nightSoil = bf(NIGHT_SOIL, "nightsoil");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [nightSoil, bf(FOREST, "forest1")],
                    graveyard: [
                        inZone(GRIZZLY_BEARS, "gy1", "graveyard"),
                        inZone(GRIZZLY_BEARS, "gy2", "graveyard"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = activationOf(state, nightSoil.id);
        expect(move).toBeDefined();

        const tree = cloneGameState(state);
        applyMoveInSearch(tree, BOT, move!);
        const treeBot = botOf(tree);
        expect(treeBot.graveyard).toHaveLength(0);
        expect(treeBot.exile.map((c) => c.id).sort()).toEqual(["gy1", "gy2"]);

        const greedy = applyMoveForSearch(state, BOT, move!);
        expect(
            botOf(greedy)
                .exile.map((c) => c.id)
                .sort()
        ).toEqual(["gy1", "gy2"]);
    });
});

// ───────────────────────────────────────────────────────────────────────────
// 2. The deterministic single scenario the DoD asks for: the SAME activation
//    is now scored below the cost-free version of itself.
//
//    For both repro abilities the "cost-free version" is exactly the root
//    position: neither has a mana leg or a `{T}` cost, so the pre-fix leaf
//    (tap plan only, `applyTapPlanInSearch` over an empty plan) left the state
//    byte-identical to the root. Comparing the paid leaf against the root is
//    therefore literally "with the cost" vs "with the cost free", with no
//    hand-rolled counterfactual engine.
// ───────────────────────────────────────────────────────────────────────────

describe("a paid activation evaluates below its cost-free self (issue #2155)", () => {
    it("Sylvan Safekeeper: sacrificing a land costs evaluation points", () => {
        const safekeeper = bf(SAFEKEEPER, "keeper");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        safekeeper,
                        bf(FOREST, "forest1"),
                        bf(FOREST, "forest2"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "BEGINNING_OF_COMBAT",
        });
        // The cost-free leaf is the root itself (empty tap plan, no {T}).
        const costFree = evaluate(state, BOT);

        const move = activationOf(state, safekeeper.id)!;
        const paidState = cloneGameState(state);
        applyMoveInSearch(paidState, BOT, move);
        expect(evaluate(paidState, BOT)).toBeLessThan(costFree);
    });

    it("Iron-Shield Elf: discarding a card costs evaluation points", () => {
        const elf = bf(IRON_SHIELD_ELF, "elf");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [elf],
                    hand: [
                        inZone(LIGHTNING_BOLT, "bolt1", "hand"),
                        inZone(GRIZZLY_BEARS, "bears1", "hand"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "DECLARE_ATTACKERS",
        });
        const costFree = evaluate(state, BOT);

        const move = activationOf(state, elf.id)!;
        const paidState = cloneGameState(state);
        applyMoveInSearch(paidState, BOT, move);
        expect(evaluate(paidState, BOT)).toBeLessThan(costFree);
    });
});

// ───────────────────────────────────────────────────────────────────────────
// 3. Root-move regressions for the two field repros. The assertion is the one
//    the triage comment demands: the activation's mean reward must be
//    STRICTLY below `pass`'s, not merely "not chosen at this seed".
// ───────────────────────────────────────────────────────────────────────────

/** Mean rewards the real ISMCTS root assigned to the activation of
 *  `cardInstanceId` and to `pass`, from one deterministic search. */
function rootRewards(state: GameState, cardInstanceId: string, seed: number) {
    const { trace } = searchWithTrace(state, BOT, { iterations: 200 }, seed);
    expect(trace).not.toBeNull();
    const activation = trace!.candidates.find(
        (c) =>
            c.move.kind === "activate-ability" &&
            c.move.cardInstanceId === cardInstanceId
    );
    const pass = trace!.candidates.find((c) => c.move.kind === "pass");
    expect(activation, "the activation must be a root candidate").toBeDefined();
    expect(pass, "pass must be a root candidate").toBeDefined();
    return {
        activation: activation!.meanReward,
        pass: pass!.meanReward,
        chosen: trace!.chosen,
    };
}

/** Seeds chosen against the PRE-FIX baseline, where the ISMCTS leaf applied
 *  the tap plan only: at every one of these the activation tied or beat
 *  `pass`, and the bot actually chose it. A seed at which the old code
 *  already declined would make the assertion vacuous. */
const SEEDS = [0xb1ade, 1, 2, 3, 4, 42];

describe("field repro #2422 — Sylvan Safekeeper does not eat its own lands", () => {
    /** Turn 3, BEGINNING_OF_COMBAT, nothing on the stack and nothing
     *  threatening the Safekeeper: shroud protects against a threat that does
     *  not exist, and the land is a real, permanent loss. */
    function position(): GameState {
        return makeState({
            players: [
                makePlayer(OPP, {
                    battlefield: [
                        bf(SWAMP, "oppSwamp1", OPP),
                        bf(SWAMP, "oppSwamp2", OPP),
                    ],
                }),
                makePlayer(BOT, {
                    battlefield: [
                        bf(SAFEKEEPER, "keeper"),
                        bf(FOREST, "forest1"),
                        bf(FOREST, "forest2"),
                        bf(FOREST, "forest3"),
                    ],
                }),
            ],
            turn: 3,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            // The field report was `BEGINNING_OF_COMBAT`; the assertion is
            // pinned one step later, in the declare-attackers window, because
            // that is where the pre-fix leaf genuinely PREFERRED the
            // sacrifice. Earlier in combat the old code's OTHER inaccuracy —
            // it tapped an activation's source unconditionally, whether or
            // not the cost had `{T}` — accidentally penalised the Safekeeper
            // and masked the tie. Same defect, same class, discriminating
            // window.
            phase: "DECLARE_ATTACKERS",
        });
    }

    it.each(SEEDS)(
        "scores the sacrifice strictly below pass (seed %i)",
        (seed) => {
            const { activation, pass, chosen } = rootRewards(
                position(),
                "keeper",
                seed
            );
            expect(activation).toBeLessThan(pass);
            expect(chosen).not.toContain("Sylvan Safekeeper");
        }
    );

    // Issue #1920 re-check. The repro above is pinned at DECLARE_ATTACKERS;
    // this is the SAME position in the bot's own PRECOMBAT_MAIN, added because
    // the payoff half of #1920 could plausibly reopen the shipped bug from the
    // other side: the shroud grant is now visible material where it used to be
    // invisible, so "sacrifice a land for nothing" acquired a payoff term it
    // did not have when #2155 landed. It must still lose to `pass`.
    it.each(SEEDS)(
        "still scores below pass in the bot's own sorcery window (seed %i)",
        (seed) => {
            const { activation, pass, chosen } = rootRewards(
                { ...position(), phase: "PRECOMBAT_MAIN" },
                "keeper",
                seed
            );
            expect(activation).toBeLessThan(pass);
            expect(chosen).not.toContain("Sylvan Safekeeper");
        }
    );
});

// ───────────────────────────────────────────────────────────────────────────
// The ENUMERATOR gates (issue #1920 review round 2, blocking finding). The
// authoritative half of the fix: `enumerateAbilityMoves` gated affordability
// for tap / discardLastDrawn / sacrificeFilter / discardFilter /
// exileFromGraveyard / tapOtherFilter but NOT for `removeCounter` or `life`,
// both of which the server validates and throws on. Once issue #1920 made an
// activation's payoff visible, the bot did not merely tolerate those moves — it
// PREFERRED one the mutation rejects.
// ───────────────────────────────────────────────────────────────────────────
describe("enumerateAbilityMoves affordability parity with the server (#1920 review)", () => {
    function thallidWith(spore: number): GameState {
        return makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        bf(THALLID, "thallid", BOT, {
                            counters: { spore },
                        }),
                    ],
                }),
            ],
            turn: 3,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
    }

    it.each([0, 1, 2])(
        "does not offer a removeCounter activation at %i counters (CR 118)",
        (spore) => {
            const state = thallidWith(spore);
            expect(activationOf(state, "thallid")).toBeUndefined();
            // The gate is the server's rule, not a guess: the same activation
            // throws in the mutation.
            expect(() =>
                activateAbilityOnState(cloneGameState(state), {
                    playerId: BOT,
                    cardInstanceId: "thallid",
                    abilityId: "thallid-ability",
                })
            ).toThrow(/Not enough counters/);
        }
    );

    it("still offers it at exactly the required counters — the gate is not a mute button", () => {
        const state = thallidWith(3);
        expect(activationOf(state, "thallid")).toBeDefined();
        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "thallid",
                abilityId: "thallid-ability",
            })
        ).not.toThrow();
    });

    it("the ROOT no longer chooses a server-illegal activation (seed 1, 200 iterations)", () => {
        // The measured symptom: at one spore counter the root chose the
        // activation (1.0 against `pass` 0.99826) while `main` chose `pass`.
        // With the gate the move is not a candidate at all, so there is nothing
        // to rank — asserted on the CANDIDATE SET rather than on the ranking,
        // because that is what the fix changes.
        const { trace } = searchWithTrace(
            thallidWith(1),
            BOT,
            { iterations: 200 },
            1
        );
        const activations = (trace?.candidates ?? []).filter(
            (c) => c.move.kind === "activate-ability"
        );
        expect(activations).toEqual([]);
    });

    function griselbrandAt(life: number): GameState {
        return makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [bf(GRISELBRAND, "gris")],
                    life,
                }),
            ],
            turn: 3,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
    }

    it("does not offer a life activation below the cost (CR 119.4)", () => {
        // The sibling gap: fail-closed today only because the leaf happened not
        // to flip the choice. Gated in the same pass rather than left behind.
        const state = griselbrandAt(3);
        expect(activationOf(state, "gris")).toBeUndefined();
        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "gris",
                abilityId: "griselbrand-ability",
            })
        ).toThrow(/Not enough life/);
    });

    it("still offers it at exactly the cost in life", () => {
        expect(activationOf(griselbrandAt(7), "gris")).toBeDefined();
    });

    function ringWithHand(cards: number): GameState {
        return makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        bf(RING_OF_RENEWAL, "ring"),
                        ...Array.from({ length: 5 }, (_, i) =>
                            bf(ISLAND, `i${i}`)
                        ),
                    ],
                    hand: Array.from({ length: cards }, (_, i) =>
                        inZone(GRIZZLY_BEARS, `h${i}`, "hand")
                    ),
                }),
            ],
            turn: 5,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
    }

    it("does not offer a discardAtRandom activation with an EMPTY hand (CR 118.3)", () =>
        withRandomDiscardCost(() => {
            // The leg whose payer does not throw: `payDiscardAtRandomCost` clamps to
            // hand size, so an empty hand was a silent no-op that still bought the
            // ability's effect. "Safe from throwing" and "legal" are different
            // properties, and only the second one is the server's rule.
            const state = ringWithHand(0);
            expect(activationOf(state, "ring")).toBeUndefined();
            expect(() =>
                activateAbilityOnState(cloneGameState(state), {
                    playerId: BOT,
                    cardInstanceId: "ring",
                    abilityId: "ring-of-renewal",
                })
            ).toThrow(/No card in hand to discard/);
        }));

    it("still offers it with a single card in hand", () =>
        withRandomDiscardCost(() => {
            const state = ringWithHand(1);
            expect(activationOf(state, "ring")).toBeDefined();
            expect(() =>
                activateAbilityOnState(cloneGameState(state), {
                    playerId: BOT,
                    cardInstanceId: "ring",
                    abilityId: "ring-of-renewal",
                })
            ).not.toThrow();
        }));

    it("offers a TWO-card random discard against a ONE-card hand — emptiness, not count", () => {
        // The boundary the predicate actually draws, and it needs a cost whose
        // count EXCEEDS the hand. Ring of Renewal discards one, so `hand.length
        // > 0` and `hand.length >= count` are indistinguishable there and a test
        // built on it cannot fail — it stayed green when the predicate was
        // tightened to `>= count`. Meteor Storm discards TWO, so one card in
        // hand separates them: the server accepts it and
        // `discardCardsAtRandom` clamps to the single card, which is why
        // `canPayDiscardAtRandom` asks whether the hand is EMPTY and not
        // whether it is deep enough.
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [
                        bf(METEOR_STORM, "storm"),
                        bf(MOUNTAIN, "m1"),
                        bf(MOUNTAIN, "m2"),
                        bf(FOREST, "g1"),
                        bf(FOREST, "g2"),
                    ],
                    hand: [inZone(GRIZZLY_BEARS, "only", "hand")],
                }),
            ],
            turn: 5,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });

        expect(activationOf(state, "storm")).toBeDefined();
        // Server parity: the mutation accepts it rather than rejecting the
        // shallow hand, so the enumerator must too.
        expect(() =>
            activateAbilityOnState(cloneGameState(state), {
                playerId: BOT,
                cardInstanceId: "storm",
                abilityId: "meteor-storm-ability",
            })
        ).not.toThrow();
    });

    it("the fail-closed door covers it too — a hand-built move reports and is not pushed", () =>
        withRandomDiscardCost(() => {
            const state = ringWithHand(0);
            const handBuilt: Move = {
                kind: "activate-ability",
                cardInstanceId: "ring",
                abilityId: "ring-of-renewal",
                targets: [],
                confirmTargets: false,
                tapPlan: [],
            };
            expect(applyActivationCostsForSearch(state, BOT, handBuilt)).toBe(
                false
            );
            const leaf = cloneGameState(state);
            applyMoveInSearch(leaf, BOT, handBuilt);
            expect(leaf.stack.filter((i) => i.abilityId !== undefined)).toEqual(
                []
            );
        }));
});

describe("review repro (#1920 finding 2) — a counter cost is not free at the root", () => {
    /** Thallid with exactly the three spore counters its ability eats, in the
     *  bot's own precombat main. The REVIEWER's measurement: on the #1920 branch
     *  before this fix the root chose the activation (0.99965 vs 0.99896) while
     *  `main` chose `pass` (0.94899 vs 0.94897) — and the three counters were
     *  still on the card in the leaf that scored it. Making the payoff visible
     *  turned an unpaid cost leg into free value, which is precisely the
     *  #2422 / #2415 shape. */
    function position(): GameState {
        return makeState({
            players: [
                makePlayer(OPP, {
                    battlefield: [
                        bf(SWAMP, "oppSwamp1", OPP),
                        bf(SWAMP, "oppSwamp2", OPP),
                    ],
                }),
                makePlayer(BOT, {
                    battlefield: [
                        bf(THALLID, "thallid", BOT, { counters: { spore: 3 } }),
                    ],
                }),
            ],
            turn: 3,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
    }

    it("spends the counters in the leaf that scores the activation", () => {
        // The mechanism, asserted where the reviewer found it wrong: the cost
        // must be paid in the very state the evaluator sees.
        const state = position();
        const move = activationOf(state, "thallid");
        expect(move).toBeDefined();
        const leaf = cloneGameState(state);
        applyMoveInSearch(leaf, BOT, move!);

        expect(
            botOf(leaf).battlefield.find((c) => c.id === "thallid")?.counters
                ?.spore ?? 0
        ).toBe(0);
    });

    it.each(SEEDS)(
        "does not make a free Saproling out of an unpaid cost (seed %i)",
        (seed) => {
            // Deliberately NOT asserting `activation < pass`: with the counters
            // actually paid, making a 1/1 for three spore counters may well be
            // correct play. What must not happen is the bot preferring it
            // BECAUSE the cost was free. The counter assertion above is the
            // mechanism; this is the root-level guard that the trace still sees
            // both candidates and the search terminates on this shape.
            const { activation, pass } = rootRewards(
                position(),
                "thallid",
                seed
            );
            expect(Number.isFinite(activation)).toBe(true);
            expect(Number.isFinite(pass)).toBe(true);
        }
    );
});

describe("field repro #2415 — Iron-Shield Elf does not empty its own hand", () => {
    /** Turn 16, DECLARE_ATTACKERS, no damage or removal in flight: the
     *  indestructible grant answers nothing, and the discarded card is gone. */
    function position(): GameState {
        return makeState({
            players: [
                makePlayer(OPP, {
                    battlefield: [
                        bf(SWAMP, "oppSwamp1", OPP),
                        bf(SWAMP, "oppSwamp2", OPP),
                    ],
                }),
                makePlayer(BOT, {
                    battlefield: [
                        bf(IRON_SHIELD_ELF, "elf"),
                        bf(SWAMP, "swamp1"),
                        bf(SWAMP, "swamp2"),
                    ],
                    hand: [
                        inZone(GRIZZLY_BEARS, "bears1", "hand"),
                        inZone(GRIZZLY_BEARS, "bears2", "hand"),
                    ],
                }),
            ],
            turn: 16,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "DECLARE_ATTACKERS",
        });
    }

    it.each(SEEDS)(
        "scores the discard strictly below pass (seed %i)",
        (seed) => {
            const { activation, pass, chosen } = rootRewards(
                position(),
                "elf",
                seed
            );
            expect(activation).toBeLessThan(pass);
            expect(chosen).not.toContain("Iron-Shield Elf");
        }
    );

    // Issue #1920 re-check, same reasoning as the Safekeeper sibling above and
    // a sharper case: the Elf's indestructible grant is a KEYWORD, which
    // `evaluateCreature` reads off `staticAbilities` and prices as material —
    // unlike an until-end-of-turn P/T pump, which is invisible to it by
    // construction. So of the two field repros this is the one whose payoff the
    // 1-ply leaf now scores most generously (measured: +22 over `pass` at the
    // policy level in this window), and the root must still decline it.
    it.each(SEEDS)(
        "still scores below pass in the bot's own sorcery window (seed %i)",
        (seed) => {
            const { activation, pass, chosen } = rootRewards(
                { ...position(), phase: "PRECOMBAT_MAIN" },
                "elf",
                seed
            );
            expect(activation).toBeLessThan(pass);
            expect(chosen).not.toContain("Iron-Shield Elf");
        }
    );
});

// ───────────────────────────────────────────────────────────────────────────
// CR 118.3 / 602.2b (issue #14603) — WHICH cards a multi-card discard cost
// gives up is a search decision, exactly as it is for one card. Zombie
// Infestation's "Discard two cards" used to be offered as ONE move: the
// cheapest pair. Every variant must also be paid by the search and accepted
// by the server's discard picker.
// ───────────────────────────────────────────────────────────────────────────
describe("a multi-card discard cost offers several combinations (CR 118.3)", () => {
    const ZOMBIE_INFESTATION = getCardByName("Zombie Infestation").id;
    const SQUEE = getCardByName("Squee, Goblin Nabob").id;
    const PLAINS = getCardByName("Plains").id;
    const SHIVAN_DRAGON = getCardByName("Shivan Dragon").id;
    const SERRA_ANGEL = getCardByName("Serra Angel").id;

    function infestationWith(
        hand: [cardId: string, id: string][],
        battlefield = [bf(ZOMBIE_INFESTATION, "zi")]
    ): GameState {
        return makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield,
                    hand: hand.map(([cardId, id]) =>
                        inZone(cardId, id, "hand")
                    ),
                }),
            ],
            turn: 3,
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
    }

    function activationsOf(state: GameState, cardInstanceId: string) {
        return enumerateMoves(state, BOT).filter(
            (m): m is Extract<Move, { kind: "activate-ability" }> =>
                m.kind === "activate-ability" &&
                m.cardInstanceId === cardInstanceId
        );
    }

    function discardSets(state: GameState, cardInstanceId: string) {
        return activationsOf(state, cardInstanceId).map(
            (m) => m.costPicks?.discardIds ?? []
        );
    }

    /** Multiset of definition ids a pick names — CR 400.7: two copies of one
     *  card are the same decision. */
    function definitionKey(state: GameState, ids: string[]): string {
        const hand = botOf(state).hand;
        return ids
            .map((id) => hand.find((c) => c.id === id)!.card.id)
            .sort()
            .join("|");
    }

    const FOUR_DIFFERENT: [string, string][] = [
        [SQUEE, "squee"],
        [SWAMP, "swamp"],
        [MOUNTAIN, "mountain"],
        [LIGHTNING_BOLT, "bolt"],
    ];

    it("offers more than one pair, one of them outside the cheapest pair", () => {
        const state = infestationWith(FOUR_DIFFERENT);
        const sets = discardSets(state, "zi");
        expect(sets.length).toBeGreaterThan(1);
        const cheapest = new Set(sets[0]);
        expect(sets[0].sort()).toEqual(["mountain", "swamp"]);
        expect(sets.some((ids) => ids.some((id) => !cheapest.has(id)))).toBe(
            true
        );
        expect(sets.some((ids) => ids.includes("squee"))).toBe(true);
        // A pair disjoint from the cheapest pair is reachable too.
        expect(sets.some((ids) => ids.every((id) => !cheapest.has(id)))).toBe(
            true
        );
        // The cap must not hide the useful choices: the variants do not all
        // keep the cheapest card.
        const head = sets[0][0];
        expect(sets.every((ids) => ids.includes(head))).toBe(false);
    });

    it("the first variant is the deterministic cheapest plan", () => {
        const state = infestationWith(FOUR_DIFFERENT);
        const ability =
            getCardByName("Zombie Infestation").activatedAbilities![0];
        const plan = planActivationCostPicks(
            state,
            botOf(state),
            botOf(state).battlefield[0],
            ability
        );
        expect(activationsOf(state, "zi")[0].costPicks).toEqual(plan);
    });

    it("two copies of one card yield no duplicate combination (CR 400.7)", () => {
        const state = infestationWith([
            [SWAMP, "swamp1"],
            [SWAMP, "swamp2"],
            [LIGHTNING_BOLT, "bolt"],
            [SQUEE, "squee"],
        ]);
        const keys = discardSets(state, "zi").map((ids) =>
            definitionKey(state, ids)
        );
        expect(keys.length).toBeGreaterThan(1);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("caps the variants per activation at MAX_VICTIM_VARIANTS", () => {
        const state = infestationWith([
            [SQUEE, "squee"],
            [SWAMP, "swamp"],
            [MOUNTAIN, "mountain"],
            [ISLAND, "island"],
            [PLAINS, "plains"],
            [LIGHTNING_BOLT, "bolt"],
            [GRIZZLY_BEARS, "bears"],
            [SERRA_ANGEL, "angel"],
            [SHIVAN_DRAGON, "dragon"],
        ]);
        expect(discardSets(state, "zi")).toHaveLength(MAX_VICTIM_VARIANTS);
    });

    it("a one-card discard cost enumerates what it always did", () => {
        const elf = bf(IRON_SHIELD_ELF, "elf");
        const state = makeState({
            players: [
                makePlayer(OPP),
                makePlayer(BOT, {
                    battlefield: [elf],
                    hand: [
                        inZone(SHIVAN_DRAGON, "dragon", "hand"),
                        inZone(LIGHTNING_BOLT, "bolt1", "hand"),
                        inZone(LIGHTNING_BOLT, "bolt2", "hand"),
                        inZone(GRIZZLY_BEARS, "bears", "hand"),
                        inZone(SWAMP, "swamp", "hand"),
                        inZone(SERRA_ANGEL, "angel", "hand"),
                    ],
                }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        // Cheapest first, one per distinct card, four at most.
        expect(discardSets(state, "elf")).toEqual([
            ["swamp"],
            ["bolt1"],
            ["bears"],
            ["angel"],
        ]);
    });

    it("every combination is paid by the search and accepted by the server", () => {
        const state = infestationWith(FOUR_DIFFERENT);
        const moves = activationsOf(state, "zi");
        expect(moves.length).toBeGreaterThan(1);
        for (const move of moves) {
            const ids = move.costPicks!.discardIds!;

            const tree = cloneGameState(state);
            applyMoveInSearch(tree, BOT, move);
            expect(
                botOf(tree)
                    .graveyard.map((c) => c.id)
                    .sort()
            ).toEqual([...ids].sort());

            const server = cloneGameState(state);
            activateAbilityOnState(server, {
                playerId: BOT,
                cardInstanceId: "zi",
                abilityId: move.abilityId,
            });
            selectActivationDiscardCostOnState(server, {
                playerId: BOT,
                cardInstanceIds: ids,
            });
            expect(server.pendingActivation).toBeUndefined();
            expect(
                botOf(server)
                    .graveyard.map((c) => c.id)
                    .sort()
            ).toEqual([...ids].sort());
        }
    });
});
