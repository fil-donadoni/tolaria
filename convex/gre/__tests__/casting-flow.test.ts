import { describe, it, expect } from "vitest";
import {
    getBasicLandMana,
    getPlayer,
    getOpponentId,
    removeFromZone,
    isManaCostCovered,
    normalizeManaCost,
    payManaCost,
    commitLandsForCost,
    type CardInstanceState,
    type PlayerState,
    type GameState,
    type StackItem,
} from "../state";
import type { CardType } from "../../cards/types";
import { getInstanceManaCost, tryGetDefinition } from "../../cards";
import { armageddon } from "../../cards/sets/lea/index.cards";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const mountain = () => getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");
const plains = () => getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const savannahLions = () =>
    getDefinition("d05b92bd-797e-413f-a8b0-32e0937a1ee0");

// ---------------------------------------------------------------------------
// Helpers — simulate mutation logic as pure functions
// ---------------------------------------------------------------------------

// Builds a CardInstanceState with the SLIM `card: { id }` shape. When the
// `id` matches a registry card, runtime fields default to the def
// (types/subtypes/power/toughness/staticAbilities) so call sites stay
// concise. Synthetic ids fall back to empty arrays; tests that need
// non-default runtime fields pass them explicitly via `overrides`.
//
// One concession to legacy fixtures: an inline `manaCost` on `overrides.card`
// is preserved on the final instance so test cards without a registry entry
// can still drive `getInstanceManaCost` correctly. Production never produces
// such instances, but synthetic fixtures depend on this passthrough.
function makeCard(
    overrides: Partial<CardInstanceState> & {
        card?: Record<string, unknown>;
    } = {}
): CardInstanceState {
    const cardRef = overrides.card as
        | { id?: string; manaCost?: unknown }
        | undefined;
    const id = cardRef?.id ?? `synth-${crypto.randomUUID()}`;
    const def = tryGetDefinition(id);
    const cardField: { id: string; manaCost?: unknown } = { id };
    if (cardRef?.manaCost !== undefined) {
        cardField.manaCost = cardRef.manaCost;
    }
    const rest: Partial<CardInstanceState> = { ...overrides };
    delete rest.card;
    return {
        id: overrides.id ?? crypto.randomUUID(),
        card: cardField,
        types: (overrides.types as CardType[]) ?? def?.types ?? [],
        subtypes: (overrides.subtypes as string[]) ?? def?.subtypes ?? [],
        power: overrides.power ?? def?.power,
        toughness: overrides.toughness ?? def?.toughness,
        staticAbilities:
            (overrides.staticAbilities as string[]) ??
            def?.staticAbilities ??
            [],
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
        isTapped: false,
        ...rest,
    };
}

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
    return {
        id: "p1",
        name: "Player 1",
        bgColor: "#000",
        life: 20,
        hand: [],
        library: [],
        graveyard: [],
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        ...overrides,
    };
}

function makeGameState(overrides: Partial<GameState> = {}): GameState {
    return {
        players: [makePlayer({ id: "p1" }), makePlayer({ id: "p2" })],
        stack: [],
        turn: 1,
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 0,
        rngCounter: 0,
        ...overrides,
    };
}

// Card fixtures — slim refs into the registry. makeCard pulls
// types/subtypes/power/toughness/staticAbilities and getInstanceManaCost
// pulls the cost from the same def at read time.
const PLAINS_CARD = { id: plains().id };
const MOUNTAIN_CARD = { id: mountain().id };
const SAVANNAH_LIONS_CARD = { id: savannahLions().id };
const ARMAGEDDON_CARD = { id: armageddon().id };

/** Simulates announceCast mutation logic. Returns 'committed' or 'pending'. */
function announceCast(
    state: GameState,
    playerId: string,
    cardInstanceId: string
): "committed" | "pending" {
    const player = getPlayer(state, playerId);
    const cardInHand = player.hand.find((c) => c.id === cardInstanceId);
    if (!cardInHand) throw new Error("Card not in hand");

    const rawCost = getInstanceManaCost(cardInHand);
    const manaCost = rawCost ? normalizeManaCost(rawCost) : {};

    if (
        Object.keys(manaCost).length === 0 ||
        isManaCostCovered(player.manaPool, manaCost)
    ) {
        if (Object.keys(manaCost).length > 0) {
            payManaCost(player.manaPool, manaCost);
            commitLandsForCost(player, manaCost);
        }
        const card = removeFromZone(
            state,
            player,
            cardInstanceId,
            "hand",
            player.id
        );
        const stackItem: StackItem = { ...card, castById: playerId };
        state.stack.push(stackItem);
        state.passCount = 0;
        state.priorityPlayerId = getOpponentId(state, playerId);
        return "committed";
    } else {
        state.pendingCast = {
            playerId,
            cardInstanceId,
            manaCost,
            tappedLandIds: [],
        };
        return "pending";
    }
}

/** Simulates tapForPayment mutation logic. Returns 'committed' or 'tapped'. */
function tapForPayment(
    state: GameState,
    playerId: string,
    landId: string
): "committed" | "tapped" {
    if (!state.pendingCast) throw new Error("No spell being cast");
    const player = getPlayer(state, playerId);
    const card = player.battlefield.find((c) => c.id === landId);
    if (!card) throw new Error("Card not on battlefield");
    if (card.isTapped) throw new Error("Card already tapped");

    const manaColor = getBasicLandMana(card);
    if (!manaColor) throw new Error("Land does not produce mana");

    card.isTapped = true;
    player.manaPool[manaColor] = (player.manaPool[manaColor] ?? 0) + 1;
    state.pendingCast.tappedLandIds.push(card.id);

    if (isManaCostCovered(player.manaPool, state.pendingCast.manaCost)) {
        payManaCost(player.manaPool, state.pendingCast.manaCost);
        commitLandsForCost(player, state.pendingCast.manaCost);
        const spellCard = removeFromZone(
            state,
            player,
            state.pendingCast.cardInstanceId,
            "hand",
            player.id
        );
        const stackItem: StackItem = { ...spellCard, castById: playerId };
        state.stack.push(stackItem);
        state.pendingCast = undefined;
        state.passCount = 0;
        state.priorityPlayerId = getOpponentId(state, playerId);
        return "committed";
    }
    return "tapped";
}

/** Simulates untapForPayment. */
function untapForPayment(
    state: GameState,
    playerId: string,
    landId: string
): void {
    if (!state.pendingCast) throw new Error("No spell being cast");
    const idx = state.pendingCast.tappedLandIds.indexOf(landId);
    if (idx === -1) throw new Error("Not tapped during this cast");

    const player = getPlayer(state, playerId);
    const card = player.battlefield.find((c) => c.id === landId);
    if (!card) throw new Error("Card not on battlefield");

    const manaColor = getBasicLandMana(card);
    if (!manaColor) throw new Error("Land does not produce mana");

    card.isTapped = false;
    player.manaPool[manaColor] = Math.max(
        0,
        (player.manaPool[manaColor] ?? 0) - 1
    );
    state.pendingCast.tappedLandIds.splice(idx, 1);
}

/** Simulates cancelCast. */
function cancelCast(state: GameState, playerId: string): void {
    if (!state.pendingCast) throw new Error("No spell being cast");
    const player = getPlayer(state, playerId);

    for (const landId of state.pendingCast.tappedLandIds) {
        const land = player.battlefield.find((c) => c.id === landId);
        if (land) {
            land.isTapped = false;
            const manaColor = getBasicLandMana(land);
            if (manaColor) {
                player.manaPool[manaColor] = Math.max(
                    0,
                    (player.manaPool[manaColor] ?? 0) - 1
                );
            }
        }
    }
    state.pendingCast = undefined;
}

/** Simulates tapUntap (outside payment) for tapping a land for mana. */
function tapLandForMana(
    state: GameState,
    playerId: string,
    landId: string
): void {
    if (state.pendingCast) throw new Error("Cannot tap during payment");
    const player = getPlayer(state, playerId);
    const card = player.battlefield.find((c) => c.id === landId);
    if (!card) throw new Error("Card not on battlefield");
    if (card.isTapped) throw new Error("Already tapped");

    const manaColor = getBasicLandMana(card);
    card.isTapped = true;
    if (manaColor) {
        player.manaPool[manaColor] = (player.manaPool[manaColor] ?? 0) + 1;
    }
}

/** Simulates tapUntap (outside payment) for untapping a land (undo floating mana). */
function untapLand(state: GameState, playerId: string, landId: string): void {
    if (state.pendingCast) throw new Error("Cannot untap during payment");
    const player = getPlayer(state, playerId);
    const card = player.battlefield.find((c) => c.id === landId);
    if (!card) throw new Error("Card not on battlefield");
    if (!card.isTapped) throw new Error("Already untapped");

    // Block untap if land is committed (mana spent on a cast)
    if (card.manaCommitted) {
        throw new Error("Cannot untap: mana already spent");
    }

    card.isTapped = false;
    const manaColor = getBasicLandMana(card);
    if (manaColor) {
        player.manaPool[manaColor] = (player.manaPool[manaColor] ?? 0) - 1;
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("casting flow — tap then cast (floating mana)", () => {
    it("pre-tapped land mana is used automatically on announceCast", () => {
        const plains = makeCard({
            id: "plains-1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Tap Plains outside of payment
        tapLandForMana(state, "p1", "plains-1");
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);

        // Cast Lions — should auto-commit since pool covers cost
        const result = announceCast(state, "p1", "lions");

        expect(result).toBe("committed");
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].card).toHaveProperty("id", savannahLions().id);
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
        expect(getPlayer(state, "p1").hand).toHaveLength(0);
        expect(state.priorityPlayerId).toBe("p2");
    });

    it("partial floating mana enters payment for the rest", () => {
        // Armageddon costs {3}{W} — pre-float 2W, need 2 more
        const plains1 = makeCard({
            id: "p1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains2 = makeCard({
            id: "p2-land",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains3 = makeCard({
            id: "p3",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains4 = makeCard({
            id: "p4",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const armageddon = makeCard({
            id: "arma",
            card: ARMAGEDDON_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [armageddon],
                    battlefield: [plains1, plains2, plains3, plains4],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Pre-float 2W
        tapLandForMana(state, "p1", "p1");
        tapLandForMana(state, "p1", "p2-land");
        expect(getPlayer(state, "p1").manaPool.W).toBe(2);

        // Announce cast — pool has 2W, need {3}{W} = 4 total, not enough
        const result = announceCast(state, "p1", "arma");
        expect(result).toBe("pending");
        expect(state.pendingCast).toBeDefined();

        // Tap 2 more plains during payment
        const r1 = tapForPayment(state, "p1", "p3");
        expect(r1).toBe("tapped");

        const r2 = tapForPayment(state, "p1", "p4");
        expect(r2).toBe("committed");

        // All paid: 2 pre-floated + 2 tapped during payment = 4W, cost {3}{W}
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
    });
});

describe("casting flow — payment phase", () => {
    it("tap land during payment adds mana and auto-commits when cost met", () => {
        const plains = makeCard({
            id: "plains-1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Announce — no mana in pool, enters payment
        const result = announceCast(state, "p1", "lions");
        expect(result).toBe("pending");
        expect(state.pendingCast).toBeDefined();

        // Tap plains during payment
        const tapResult = tapForPayment(state, "p1", "plains-1");
        expect(tapResult).toBe("committed");

        expect(state.pendingCast).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        expect(getPlayer(state, "p1").hand).toHaveLength(0);
        expect(plains.isTapped).toBe(true);
    });

    it("untap during payment reverses the tap", () => {
        // Use Armageddon ({3}{W}) so tapping 1 land doesn't auto-commit
        const plains1 = makeCard({
            id: "p-1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains2 = makeCard({
            id: "p-2",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains3 = makeCard({
            id: "p-3",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains4 = makeCard({
            id: "p-4",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const arma = makeCard({
            id: "arma",
            card: ARMAGEDDON_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [arma],
                    battlefield: [plains1, plains2, plains3, plains4],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "arma");

        // Tap first plains, then undo
        tapForPayment(state, "p1", "p-1");
        expect(plains1.isTapped).toBe(true);
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);

        untapForPayment(state, "p1", "p-1");
        expect(plains1.isTapped).toBe(false);
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
        expect(state.pendingCast!.tappedLandIds).toHaveLength(0);

        // Tap all 4 to pay {3}{W}
        tapForPayment(state, "p1", "p-2");
        tapForPayment(state, "p1", "p-3");
        tapForPayment(state, "p1", "p-4");
        const result = tapForPayment(state, "p1", "p-1");
        expect(result).toBe("committed");
    });

    it("cannot untap a land not tapped during this payment", () => {
        const plains = makeCard({
            id: "p-pre",
            card: PLAINS_CARD,
            zone: "battlefield",
            isTapped: true, // tapped before payment
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "lions");

        expect(() => untapForPayment(state, "p1", "p-pre")).toThrow(
            "Not tapped during this cast"
        );
    });
});

describe("casting flow — cancelCast rollback (CR 601.2)", () => {
    it("cancelling restores all tapped lands and removes mana", () => {
        const plains1 = makeCard({
            id: "p-1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plains2 = makeCard({
            id: "p-2",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const arma = makeCard({
            id: "arma",
            card: ARMAGEDDON_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [arma],
                    battlefield: [plains1, plains2],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "arma");
        tapForPayment(state, "p1", "p-1");
        tapForPayment(state, "p1", "p-2");

        // Still pending (need 4 mana, have 2)
        expect(state.pendingCast).toBeDefined();

        cancelCast(state, "p1");

        expect(state.pendingCast).toBeUndefined();
        expect(plains1.isTapped).toBe(false);
        expect(plains2.isTapped).toBe(false);
        const p1 = getPlayer(state, "p1");
        expect(p1.manaPool.W).toBe(0);
        // Card still in hand
        expect(p1.hand).toHaveLength(1);
    });

    it("cancelling does not affect lands tapped before payment", () => {
        const preTapped = makeCard({
            id: "pre",
            card: PLAINS_CARD,
            zone: "battlefield",
            isTapped: true,
        });
        const fresh = makeCard({
            id: "fresh",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        // Armageddon costs four, so one Plains leaves the cast pending.
        const arma = makeCard({
            id: "arma",
            card: ARMAGEDDON_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [arma],
                    battlefield: [preTapped, fresh],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "arma");
        tapForPayment(state, "p1", "fresh");
        expect(fresh.isTapped).toBe(true);
        expect(state.pendingCast).toBeDefined();

        cancelCast(state, "p1");

        // The rollback untaps only what THIS cast tapped.
        expect(fresh.isTapped).toBe(false);
        expect(preTapped.isTapped).toBe(true);
    });
});

describe("casting flow — tapUntap blocked during payment", () => {
    it("throws when trying to tapUntap during a pending cast", () => {
        const plains = makeCard({
            id: "p-1",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "lions");

        expect(() => tapLandForMana(state, "p1", "p-1")).toThrow(
            "Cannot tap during payment"
        );
    });
});

describe("casting flow — zero-cost spell", () => {
    it("zero-cost spell goes straight to stack without payment", () => {
        const zeroCostSpell = makeCard({
            id: "spell",
            card: {
                name: "Ornithopter",
                manaCost: {},
                types: ["Artifact", "Creature"],
            },
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({ id: "p1", hand: [zeroCostSpell] }),
                makePlayer({ id: "p2" }),
            ],
        });

        const result = announceCast(state, "p1", "spell");

        expect(result).toBe("committed");
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        expect(state.priorityPlayerId).toBe("p2");
    });
});

describe("casting flow — multi-color mana", () => {
    it("mixed pre-float and payment with different colors", () => {
        // Hypothetical spell costing {R}{W}
        const bolt = makeCard({
            id: "bolt",
            card: {
                name: "Hypothetical RW",
                manaCost: { R: 1, W: 1 },
                types: ["Instant"],
            },
            zone: "hand",
        });
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const mountain = makeCard({
            id: "mountain",
            card: MOUNTAIN_CARD,
            zone: "battlefield",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [bolt],
                    battlefield: [plains, mountain],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Pre-float R
        tapLandForMana(state, "p1", "mountain");
        expect(getPlayer(state, "p1").manaPool.R).toBe(1);

        // Announce — pool has R but needs RW, enters payment
        const result = announceCast(state, "p1", "bolt");
        expect(result).toBe("pending");

        // Tap plains during payment
        const tapResult = tapForPayment(state, "p1", "plains");
        expect(tapResult).toBe("committed");

        expect(state.stack).toHaveLength(1);
        const p1 = getPlayer(state, "p1");
        expect(p1.manaPool.W).toBe(0);
        expect(p1.manaPool.R).toBe(0);
    });
});

describe("casting flow — priority after cast", () => {
    it("priority passes to opponent after spell committed", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        tapLandForMana(state, "p1", "plains");
        announceCast(state, "p1", "lions");

        expect(state.priorityPlayerId).toBe("p2");
        expect(state.passCount).toBe(0);
    });

    it("passCount resets on cast", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
            passCount: 1,
        });

        tapLandForMana(state, "p1", "plains");
        announceCast(state, "p1", "lions");

        expect(state.passCount).toBe(0);
    });
});

describe("casting flow — tapped land stays tapped after cast", () => {
    it("land tapped before cast stays tapped after successful cast", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        tapLandForMana(state, "p1", "plains");
        announceCast(state, "p1", "lions");

        // Plains stays tapped — mana was consumed
        expect(plains.isTapped).toBe(true);
        // Mana was spent
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
    });

    it("land tapped during payment stays tapped after commit", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        announceCast(state, "p1", "lions");
        tapForPayment(state, "p1", "plains");

        expect(plains.isTapped).toBe(true);
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
    });

    it("cannot untap a land after cast is committed (no pendingCast)", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        tapLandForMana(state, "p1", "plains");
        announceCast(state, "p1", "lions");

        // pendingCast is cleared, untapForPayment should fail
        expect(() => untapForPayment(state, "p1", "plains")).toThrow(
            "No spell being cast"
        );
    });

    it("cannot untap land when pool is empty (mana fully spent)", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plains],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Tap → cast → pool is 0
        tapLandForMana(state, "p1", "plains");
        announceCast(state, "p1", "lions");

        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
        expect(plains.isTapped).toBe(true);

        // Cannot untap: pool.W = 0, mana was spent
        expect(() => untapLand(state, "p1", "plains")).toThrow(
            "Cannot untap: mana already spent"
        );
    });

    it("tap A, cast Lions, tap B — can untap B but not A after untapping B", () => {
        const plainsA = makeCard({
            id: "plains-a",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plainsB = makeCard({
            id: "plains-b",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plainsA, plainsB],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Tap A → 1W, cast Lions → 0W. A is committed.
        tapLandForMana(state, "p1", "plains-a");
        announceCast(state, "p1", "lions");
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);

        // Tap B → 1W floating
        tapLandForMana(state, "p1", "plains-b");
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);

        // Can untap B (its mana is still in pool)
        untapLand(state, "p1", "plains-b");
        expect(plainsB.isTapped).toBe(false);
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);

        // Cannot untap A (pool.W is now 0, A's mana was spent on Lions)
        expect(() => untapLand(state, "p1", "plains-a")).toThrow(
            "Cannot untap: mana already spent"
        );
    });

    it("tap A, tap B, cast Lions — one land's mana spent, one floating, can untap one", () => {
        const plainsA = makeCard({
            id: "plains-a",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const plainsB = makeCard({
            id: "plains-b",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const lions = makeCard({
            id: "lions",
            card: SAVANNAH_LIONS_CARD,
            zone: "hand",
        });
        const state = makeGameState({
            players: [
                makePlayer({
                    id: "p1",
                    hand: [lions],
                    battlefield: [plainsA, plainsB],
                }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Tap both → 2W
        tapLandForMana(state, "p1", "plains-a");
        tapLandForMana(state, "p1", "plains-b");
        expect(getPlayer(state, "p1").manaPool.W).toBe(2);

        // Cast Lions → costs {W}, pool.W = 1 (one W remaining)
        // commitLandsForCost marks plains-a as committed (first tapped land found)
        announceCast(state, "p1", "lions");
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);
        expect(plainsA.manaCommitted).toBe(true);
        expect(plainsB.manaCommitted).toBeUndefined();

        // Cannot untap A (committed)
        expect(() => untapLand(state, "p1", "plains-a")).toThrow(
            "Cannot untap: mana already spent"
        );

        // Can untap B (not committed, mana still floating)
        untapLand(state, "p1", "plains-b");
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
    });

    it("can freely tap and untap when no mana has been spent", () => {
        const plains = makeCard({
            id: "plains",
            card: PLAINS_CARD,
            zone: "battlefield",
        });
        const state = makeGameState({
            players: [
                makePlayer({ id: "p1", battlefield: [plains] }),
                makePlayer({ id: "p2" }),
            ],
        });

        // Tap → 1W
        tapLandForMana(state, "p1", "plains");
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);

        // Untap → 0W
        untapLand(state, "p1", "plains");
        expect(getPlayer(state, "p1").manaPool.W).toBe(0);
        expect(plains.isTapped).toBe(false);

        // Tap again → 1W
        tapLandForMana(state, "p1", "plains");
        expect(getPlayer(state, "p1").manaPool.W).toBe(1);
    });
});
