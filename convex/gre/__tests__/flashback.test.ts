// Flashback capability tests (CR 702.34). Built once here, reused by all six
// cube flashback cards. Covers the whole GRE → game.ts → UI path the capability
// crosses:
//   - the flashback cost lookup (printed + Snapcaster's granted, convex/gre/flashback.ts)
//   - the cast affordance gate (getLegalActions offers "cast" from the graveyard)
//   - the real cast-commit seam (locateCastSource / castRawManaCost /
//     flashbackStackFlags exported from game.ts, driven in the same order
//     announceCast drives them — the project has no convex-test harness, issue #944)
//   - exile-on-resolve (finalizeSpellResolution routes the card to exile, not
//     the graveyard) via resolveTopOfStack
//   - the "cast from a graveyard" clause accessor (wasCastFromGraveyard)
//   - the until-end-of-turn grant expiry at cleanup (CR 514.2)
//   - serialization round-trip of the two new fields
//   - the frontend wiring SURFACE: projectPublicState tags the viewer's own
//     graveyard flashback card with legalActions (the affordance the UI reads)
import { describe, it, expect } from "vitest";
import type { PermanentFilter } from "../../cards/filters";
import {
    resolveTopOfStack,
    removeFromZone,
    getPlayer,
    type GameState,
    type StackItem,
} from "../state";
import { getLegalActions } from "../rules";
import {
    getFlashbackCost,
    getFlashbackAdditionalCost,
    normalizeFlashbackCost,
    findFlashbackCastable,
    hasFlashback,
} from "../flashback";
import { finalizeCleanup } from "../phases";
import { flashbackHandCostLeg, flashbackLifeCost } from "../castCost";
import {
    locateCastSource,
    castRawManaCost,
    flashbackStackFlags,
    buildCastSacrificeSelection,
    recordCastExileCostPick,
    finalizeTargetSelection,
    tryAutoCommitPendingCast,
    recordCastAlternativeHandCostPick,
} from "../../game";
import type { PendingTarget } from "../state";
import { applySacrificeSelection } from "../sacrificeChoice";
import { compactState, expandState } from "../serialize";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { firebolt } from "../../cards/sets/ody/red.cards";
import { faithlessLooting } from "../../cards/sets/dka/red.cards";
import { ancestralRecall } from "../../cards/sets/lea/index.cards";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const mountain = () => getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");

describe("Flashback capability (CR 702.34)", () => {
    describe("flashback cost lookup (convex/gre/flashback.ts)", () => {
        it("getFlashbackCost reads the printed flashback cost", () => {
            const fb = makeInstance(firebolt().id, { zone: "graveyard" });
            expect(getFlashbackCost(fb)).toEqual({ X: 4, R: 1 });
            expect(hasFlashback(fb)).toBe(true);
        });

        it("a card with no flashback has no flashback cost", () => {
            const bear = makeInstance(grizzlyBears().id, { zone: "graveyard" });
            expect(getFlashbackCost(bear)).toBeUndefined();
            expect(hasFlashback(bear)).toBe(false);
        });

        it("a granted flashback (Snapcaster) overrides the printed cost", () => {
            const bear = makeInstance(grizzlyBears().id, {
                zone: "graveyard",
                grantedFlashback: { X: 1, U: 1 },
            });
            expect(getFlashbackCost(bear)).toEqual({ X: 1, U: 1 });
        });

        it("findFlashbackCastable locates a flashback card in the graveyard", () => {
            const fb = makeInstance(firebolt().id, { zone: "graveyard" });
            const bear = makeInstance(grizzlyBears().id, { zone: "graveyard" });
            const p1 = makePlayer("p1", { graveyard: [fb, bear] });
            expect(findFlashbackCastable(p1, fb.id)?.id).toBe(fb.id);
            // A graveyard card without flashback is not castable from there.
            expect(findFlashbackCastable(p1, bear.id)).toBeUndefined();
        });
    });

    describe("cast affordance from the graveyard (getLegalActions)", () => {
        function stateWithGraveyardFirebolt(
            manaPool: Record<string, number>,
            phase: GameState["phase"] = "PRECOMBAT_MAIN"
        ): { state: GameState; fireboltId: string } {
            const fb = makeInstance(firebolt().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
            });
            const p1 = makePlayer("p1", {
                graveyard: [fb],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, ...manaPool },
            });
            const state = makeState({
                players: [p1, makePlayer("p2")],
                phase,
            });
            return { state, fireboltId: fb.id };
        }

        it('offers "cast" for an affordable flashback card at sorcery timing', () => {
            const { state, fireboltId } = stateWithGraveyardFirebolt({ R: 5 });
            const card = getPlayer(state, "p1").graveyard.find(
                (c) => c.id === fireboltId
            )!;
            expect(
                getLegalActions(state, getPlayer(state, "p1"), card)
            ).toEqual(["cast"]);
        });

        it("does NOT offer cast when the flashback cost is unaffordable", () => {
            const { state, fireboltId } = stateWithGraveyardFirebolt({ R: 1 });
            const card = getPlayer(state, "p1").graveyard.find(
                (c) => c.id === fireboltId
            )!;
            expect(
                getLegalActions(state, getPlayer(state, "p1"), card)
            ).toEqual([]);
        });

        it("does NOT offer cast for a sorcery outside sorcery timing", () => {
            // Firebolt is a sorcery: not castable while the stack is non-empty.
            const { state, fireboltId } = stateWithGraveyardFirebolt({ R: 5 });
            state.stack.push(
                makeInstance(grizzlyBears().id, { zone: "stack" }) as StackItem
            );
            const card = getPlayer(state, "p1").graveyard.find(
                (c) => c.id === fireboltId
            )!;
            expect(
                getLegalActions(state, getPlayer(state, "p1"), card)
            ).toEqual([]);
        });

        it("a plain (non-flashback) graveyard card is never castable", () => {
            const bear = makeInstance(grizzlyBears().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
            });
            const p1 = makePlayer("p1", {
                graveyard: [bear],
                manaPool: { W: 0, U: 0, B: 0, R: 9, G: 0, C: 0 },
            });
            const state = makeState({ players: [p1, makePlayer("p2")] });
            expect(getLegalActions(state, p1, bear)).toEqual([]);
        });
    });

    describe("flashback cast + exile-on-resolve (the real cast seam)", () => {
        it("casts Firebolt from the graveyard, deals damage, and exiles it (not graveyard)", () => {
            const fb = makeInstance(firebolt().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
            });
            const p1 = makePlayer("p1", { graveyard: [fb] });
            const state = makeState({ players: [p1, makePlayer("p2")] });

            // Drive the REAL cast-source resolution announceCast uses.
            const src = locateCastSource(state, getPlayer(state, "p1"), fb.id);
            expect(src.zone).toBe("graveyard");
            expect(src.card?.id).toBe(fb.id);
            // CR 702.34a — the cost paid is the flashback cost, not the printed {R}.
            expect(castRawManaCost(state, src.card!, src.zone)).toEqual({
                X: 4,
                R: 1,
            });

            // Commit: move graveyard → stack with the flashback flags, then resolve.
            const removed = removeFromZone(
                state,
                getPlayer(state, "p1"),
                fb.id,
                src.zone,
                "p1"
            );
            const stackItem: StackItem = {
                ...removed,
                castById: "p1",
                targets: [{ type: "player", id: "p2" }],
                castFromZone: src.zone,
                ...flashbackStackFlags(src.zone),
            };
            expect(stackItem.exileOnResolve).toBe(true);
            state.stack.push(stackItem);
            resolveTopOfStack(state);

            // CR 115.4 — 2 damage to the targeted player.
            expect(getPlayer(state, "p2").life).toBe(18);
            // CR 702.34a — the flashback card is EXILED, never returned to the
            // graveyard.
            expect(
                getPlayer(state, "p1").exile.some((c) => c.id === fb.id)
            ).toBe(true);
            expect(
                getPlayer(state, "p1").graveyard.some((c) => c.id === fb.id)
            ).toBe(false);
        });
    });

    describe("until-end-of-turn grant expiry (CR 514.2)", () => {
        it("clears a granted flashback on a graveyard card at cleanup", () => {
            const granted = makeInstance(grizzlyBears().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
                grantedFlashback: { X: 1, U: 1 },
            });
            const p1 = makePlayer("p1", { graveyard: [granted] });
            const state = makeState({
                players: [p1, makePlayer("p2")],
                phase: "CLEANUP",
            });
            finalizeCleanup(state);
            expect(
                getPlayer(state, "p1").graveyard[0].grantedFlashback
            ).toBeUndefined();
        });
    });

    describe("serialization round-trip (grantedFlashback + castFromZone)", () => {
        it("preserves the granted-flashback field on a graveyard card", () => {
            const granted = makeInstance(grizzlyBears().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
                grantedFlashback: { X: 2, R: 1 },
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { graveyard: [granted] }),
                    makePlayer("p2"),
                ],
            });
            const round = expandState(compactState(state));
            expect(
                getPlayer(round, "p1").graveyard[0].grantedFlashback
            ).toEqual({ X: 2, R: 1 });
        });

        it("preserves castFromZone on a stack item", () => {
            const item: StackItem = {
                ...makeInstance(firebolt().id, {
                    zone: "stack",
                    controllerId: "p1",
                    ownerId: "p1",
                }),
                castById: "p1",
                exileOnResolve: true,
                castFromZone: "graveyard",
            };
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2")],
                stack: [item],
            });
            const round = expandState(compactState(state));
            expect(round.stack[0].castFromZone).toBe("graveyard");
            expect(round.stack[0].exileOnResolve).toBe(true);
        });

        it("hydrates the legacy castFromGraveyard key of an already-persisted row as castFromZone graveyard", () => {
            const item: StackItem = {
                ...makeInstance(firebolt().id, {
                    zone: "stack",
                    controllerId: "p1",
                    ownerId: "p1",
                }),
                castById: "p1",
                exileOnResolve: true,
            };
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2")],
                stack: [item],
            });
            const compact = compactState(state);
            // The shape a row saved before the provenance became one fact
            // carries: the boolean, no `castFromZone`.
            const [persisted] = compact.stack as Record<string, unknown>[];
            expect(persisted.castFromZone).toBeUndefined();
            persisted.castFromGraveyard = true;
            const round = expandState(compact);
            expect(round.stack[0].castFromZone).toBe("graveyard");
            expect(round.stack[0]).not.toHaveProperty("castFromGraveyard");
        });
    });

    // CR 702.34a / 118.5 — the flashback cost may carry a NON-mana component
    // (sacrifice a permanent / exile a card from hand) that applies ONLY on the
    // graveyard (flashback) cast, never on the normal hand cast. Lava Dart
    // ("Flashback—Sacrifice a Mountain") is the driving case: no mana at all.
    describe("non-mana flashback cost (CR 702.34a / 118.5)", () => {
        const SAC_MOUNTAIN = { subtypes: ["Mountain"] as string[] };

        describe("cost shape normalization + accessors", () => {
            it("normalizeFlashbackCost keeps a FlashbackCost, wraps a bare ManaCost", () => {
                expect(normalizeFlashbackCost({ R: 1 })).toEqual({
                    mana: { R: 1 },
                });
                expect(
                    normalizeFlashbackCost({ sacrifice: SAC_MOUNTAIN })
                ).toEqual({ sacrifice: SAC_MOUNTAIN });
                expect(
                    normalizeFlashbackCost({
                        mana: { U: 1 },
                        sacrifice: SAC_MOUNTAIN,
                    })
                ).toEqual({ mana: { U: 1 }, sacrifice: SAC_MOUNTAIN });
            });

            it("a purely non-mana flashback has NO mana but IS castable (Lava Dart)", () => {
                const c = makeInstance(grizzlyBears().id, {
                    zone: "graveyard",
                    grantedFlashback: { sacrifice: SAC_MOUNTAIN },
                });
                // No mana portion...
                expect(getFlashbackCost(c)).toBeUndefined();
                // ...but the card still has a flashback, and the additional cost.
                expect(hasFlashback(c)).toBe(true);
                expect(getFlashbackAdditionalCost(c)).toEqual({
                    sacrifice: SAC_MOUNTAIN,
                });
            });

            it("a mana-only flashback carries no additional cost (backward compat)", () => {
                const fb = makeInstance(firebolt().id, { zone: "graveyard" });
                expect(getFlashbackCost(fb)).toEqual({ X: 4, R: 1 });
                expect(getFlashbackAdditionalCost(fb)).toBeUndefined();
            });

            it("mana + sacrifice compose (both accessors return their part)", () => {
                const c = makeInstance(grizzlyBears().id, {
                    zone: "graveyard",
                    grantedFlashback: {
                        mana: { U: 1 },
                        sacrifice: SAC_MOUNTAIN,
                    },
                });
                expect(getFlashbackCost(c)).toEqual({ U: 1 });
                expect(getFlashbackAdditionalCost(c)).toEqual({
                    sacrifice: SAC_MOUNTAIN,
                });
            });
        });

        describe("affordance gate (getLegalActions)", () => {
            function graveyardFlashbackState(
                grantedFlashback: NonNullable<
                    ReturnType<typeof makeInstance>["grantedFlashback"]
                >,
                battlefield: ReturnType<typeof makeInstance>[] = [],
                hand: ReturnType<typeof makeInstance>[] = []
            ): { state: GameState; card: ReturnType<typeof makeInstance> } {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback,
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    battlefield,
                    hand,
                    // No mana — the sacrifice/exile flashback needs none.
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                const card = getPlayer(state, "p1").graveyard.find(
                    (c) => c.id === fb.id
                )!;
                return { state, card };
            }

            it('offers "cast" for a sacrifice flashback only when a matching permanent is controlled', () => {
                const withMountain = graveyardFlashbackState(
                    { sacrifice: SAC_MOUNTAIN },
                    [
                        makeInstance(mountain().id, {
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ]
                );
                expect(
                    getLegalActions(
                        withMountain.state,
                        getPlayer(withMountain.state, "p1"),
                        withMountain.card
                    )
                ).toEqual(["cast"]);

                const noMountain = graveyardFlashbackState({
                    sacrifice: SAC_MOUNTAIN,
                });
                expect(
                    getLegalActions(
                        noMountain.state,
                        getPlayer(noMountain.state, "p1"),
                        noMountain.card
                    )
                ).toEqual([]);
            });

            it('offers "cast" for an exile-from-hand flashback only when a matching card is held', () => {
                const withBlue = graveyardFlashbackState(
                    { exileFromHand: { color: "U" } },
                    [],
                    [
                        makeInstance(ancestralRecall().id, {
                            zone: "hand",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ]
                );
                expect(
                    getLegalActions(
                        withBlue.state,
                        getPlayer(withBlue.state, "p1"),
                        withBlue.card
                    )
                ).toEqual(["cast"]);

                // A red land in hand does not satisfy an "exile a blue card" cost.
                const wrongColor = graveyardFlashbackState(
                    { exileFromHand: { color: "U" } },
                    [],
                    [
                        makeInstance(mountain().id, {
                            zone: "hand",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ]
                );
                expect(
                    getLegalActions(
                        wrongColor.state,
                        getPlayer(wrongColor.state, "p1"),
                        wrongColor.card
                    )
                ).toEqual([]);
            });

            // Issue #1688 — `hasPayableFlashbackAdditionalCost` now delegates its
            // `exileFromHand` colour leg to the shared `isExileCostEligible`
            // (convex/cards/exileCostEligibility.ts, issue #1659). A card with NO
            // colour filter (`exileFromHand: {}` — no shipped card uses this shape
            // yet, only a hypothetical/granted flashback) must accept ANY hand
            // card, including a colourless one, and must still fail with an empty
            // hand.
            it("an exile-from-hand flashback with no colour filter accepts ANY hand card", () => {
                const anyColorless = graveyardFlashbackState(
                    { exileFromHand: {} },
                    [],
                    [
                        makeInstance(mountain().id, {
                            zone: "hand",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ]
                );
                expect(
                    getLegalActions(
                        anyColorless.state,
                        getPlayer(anyColorless.state, "p1"),
                        anyColorless.card
                    )
                ).toEqual(["cast"]);

                const emptyHand = graveyardFlashbackState({
                    exileFromHand: {},
                });
                expect(
                    getLegalActions(
                        emptyHand.state,
                        getPlayer(emptyHand.state, "p1"),
                        emptyHand.card
                    )
                ).toEqual([]);
            });
        });

        describe("sacrifice cost folds into the cast selection — graveyard cast only", () => {
            it("builds a Mountain-sacrifice requirement on the flashback cast and pays it", () => {
                const mtn = makeInstance(mountain().id, {
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const fb = makeInstance(grizzlyBears().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { sacrifice: SAC_MOUNTAIN },
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    battlefield: [mtn],
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });

                const { selection } = buildCastSacrificeSelection(
                    state,
                    undefined,
                    fb,
                    getPlayer(state, "p1"),
                    undefined,
                    "Flashback",
                    "graveyard"
                );
                expect(selection).toBeDefined();
                expect(selection!.requirements).toEqual([
                    { filter: SAC_MOUNTAIN, count: 1 },
                ]);
                // A single matching Mountain is auto-resolved (fungible).
                expect(selection!.picked).toEqual([mtn.id]);

                // Paying the cost sacrifices the Mountain to the graveyard.
                applySacrificeSelection(state, selection!);
                expect(
                    getPlayer(state, "p1").battlefield.some(
                        (c) => c.id === mtn.id
                    )
                ).toBe(false);
                expect(
                    getPlayer(state, "p1").graveyard.some(
                        (c) => c.id === mtn.id
                    )
                ).toBe(true);
            });

            it("does NOT fold the flashback sacrifice onto a hand (non-flashback) cast", () => {
                const mtn = makeInstance(mountain().id, {
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const fb = makeInstance(grizzlyBears().id, {
                    zone: "hand",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { sacrifice: SAC_MOUNTAIN },
                });
                const p1 = makePlayer("p1", {
                    hand: [fb],
                    battlefield: [mtn],
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });

                const { selection } = buildCastSacrificeSelection(
                    state,
                    undefined,
                    fb,
                    getPlayer(state, "p1"),
                    undefined,
                    "Cast",
                    "hand"
                );
                // Hand cast: the flashback-only cost never applies (CR 702.34a).
                expect(selection).toBeUndefined();
            });
        });

        describe("exile-from-hand cost picker (zone-aware)", () => {
            it("records a picked hand card, rejecting a non-matching colour", () => {
                const blue = makeInstance(ancestralRecall().id, {
                    zone: "hand",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const red = makeInstance(mountain().id, {
                    zone: "hand",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const fb = makeInstance(grizzlyBears().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const p1 = makePlayer("p1", {
                    hand: [blue, red],
                    graveyard: [fb],
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                state.pendingCast = {
                    playerId: "p1",
                    cardInstanceId: fb.id,
                    manaCost: {},
                    tappedLandIds: [],
                    exileFromGraveyardChoice: {
                        count: 1,
                        color: "U",
                        excludeInstanceId: fb.id,
                        zone: "hand",
                    },
                };

                // A red card in hand does not satisfy an "exile a blue card" cost.
                expect(() =>
                    recordCastExileCostPick(state, "p1", [red.id])
                ).toThrow(/does not match/);
                // The matching blue card is recorded (moves at commit).
                recordCastExileCostPick(state, "p1", [blue.id]);
                expect(
                    state.pendingCast!.exileFromGraveyardChoice!.pickedCardIds
                ).toEqual([blue.id]);
            });
        });

        // Issue #1038 — the exileFromHand picker was wired only into
        // announceCast's NO-TARGET path; a TARGETED flashback card (any card
        // needing a target, e.g. Firebolt "deals 2 damage to any target")
        // carrying exileFromHand returned early into target selection and
        // finalizeTargetSelection never opened the picker, so the mandatory
        // cost was silently unpaid. This exercises the full targeted path:
        // finalizeTargetSelection → recordCastExileCostPick →
        // tryAutoCommitPendingCast → resolveTopOfStack.
        describe("targeted flashback cast wires the exile-from-hand picker (issue #1038)", () => {
            function targetedFlashbackState(): {
                state: GameState;
                fb: ReturnType<typeof makeInstance>;
                blue: ReturnType<typeof makeInstance>;
            } {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    // Purely non-mana flashback cost (Lava-Dart-shaped): the
                    // card ALSO requires a target (Firebolt's printed
                    // targetRequirement), which is the gap this issue closes.
                    grantedFlashback: { exileFromHand: { color: "U" } },
                });
                const blue = makeInstance(ancestralRecall().id, {
                    zone: "hand",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    hand: [blue],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                return { state, fb, blue };
            }

            it("opens the exile-from-hand picker in finalizeTargetSelection, not just announceCast", () => {
                const { state, fb } = targetedFlashbackState();
                const pt: PendingTarget = {
                    playerId: "p1",
                    cardInstanceId: fb.id,
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                };

                finalizeTargetSelection(state, pt, "p1");

                expect(state.pendingCast).toBeDefined();
                expect(state.pendingCast!.exileFromGraveyardChoice).toEqual({
                    count: 1,
                    color: "U",
                    excludeInstanceId: fb.id,
                    zone: "hand",
                });
            });

            it("rejects a targeted flashback cast when no matching card is in hand", () => {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { exileFromHand: { color: "U" } },
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    hand: [], // no blue (or any) card to exile
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                const pt: PendingTarget = {
                    playerId: "p1",
                    cardInstanceId: fb.id,
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                };

                expect(() => finalizeTargetSelection(state, pt, "p1")).toThrow(
                    /No matching card in your hand/
                );
            });

            it("pays the exile-from-hand cost and resolves the targeted flashback cast end to end", () => {
                const { state, fb, blue } = targetedFlashbackState();
                const pt: PendingTarget = {
                    playerId: "p1",
                    cardInstanceId: fb.id,
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                };

                finalizeTargetSelection(state, pt, "p1");
                // Picker is open — commit is gated until the cost is paid.
                expect(tryAutoCommitPendingCast(state, "p1")).toBeNull();

                recordCastExileCostPick(state, "p1", [blue.id]);
                const committed = tryAutoCommitPendingCast(state, "p1");
                expect(committed).not.toBeNull();
                expect(committed!.cardInstanceId).toBe(fb.id);

                // The spell is on the stack, targeting p2, with the flashback
                // exile-on-resolve flags carried over.
                const stackItem = state.stack.find((s) => s.id === fb.id)!;
                expect(stackItem.targets).toEqual([
                    { type: "player", id: "p2" },
                ]);
                expect(stackItem.exileOnResolve).toBe(true);

                resolveTopOfStack(state);

                // CR 115.4 — 2 damage to the targeted player.
                expect(getPlayer(state, "p2").life).toBe(18);
                // CR 702.34a / 118.5 — BOTH the flashback card and the paid
                // exile-from-hand cost card end up in exile.
                const p1After = getPlayer(state, "p1");
                expect(p1After.exile.some((c) => c.id === fb.id)).toBe(true);
                expect(p1After.exile.some((c) => c.id === blue.id)).toBe(true);
                expect(p1After.hand.some((c) => c.id === blue.id)).toBe(false);
            });
        });

        describe('"Pay N life" flashback leg (CR 702.34a / 119.4)', () => {
            function lifeFlashbackState(life: number) {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { life: 3 },
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    life,
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                return { state, fb };
            }

            it("normalizes and exposes the life leg as flashback-only additional cost", () => {
                const { fb } = lifeFlashbackState(20);
                expect(hasFlashback(fb)).toBe(true);
                expect(getFlashbackCost(fb)).toBeUndefined();
                expect(getFlashbackAdditionalCost(fb)).toEqual({ life: 3 });
            });

            it("owes the life only on a graveyard cast", () => {
                const { state, fb } = lifeFlashbackState(20);
                expect(flashbackLifeCost(state, fb, "graveyard")).toBe(3);
                expect(flashbackLifeCost(state, fb, "hand")).toBe(0);
            });

            it('offers "cast" only while life >= N (CR 119.4)', () => {
                for (const [life, expected] of [
                    [3, ["cast"]],
                    [2, []],
                ] as const) {
                    const { state, fb } = lifeFlashbackState(life);
                    expect(
                        getLegalActions(state, getPlayer(state, "p1"), fb)
                    ).toEqual(expected);
                }
            });

            it("refuses the targeted cast at life < N and pays + exiles at life >= N", () => {
                const pt = (id: string): PendingTarget => ({
                    playerId: "p1",
                    cardInstanceId: id,
                    targetType: "any",
                    count: 1,
                    selected: [{ type: "player", id: "p2" }],
                });
                const poor = lifeFlashbackState(2);
                expect(() =>
                    finalizeTargetSelection(poor.state, pt(poor.fb.id), "p1")
                ).toThrow(/Cannot pay more life than you have/);
                expect(getPlayer(poor.state, "p1").life).toBe(2);

                const { state, fb } = lifeFlashbackState(20);
                finalizeTargetSelection(state, pt(fb.id), "p1");
                if (state.pendingCast) tryAutoCommitPendingCast(state, "p1");
                expect(getPlayer(state, "p1").life).toBe(17);
                const item = state.stack.find((s) => s.id === fb.id)!;
                expect(item.exileOnResolve).toBe(true);
                resolveTopOfStack(state);
                expect(
                    getPlayer(state, "p1").exile.some((c) => c.id === fb.id)
                ).toBe(true);
            });

            it("frontend wiring — projectPublicState tags the card only when life covers it", () => {
                for (const [life, expected] of [
                    [3, ["cast"]],
                    [2, []],
                ] as const) {
                    const { state, fb } = lifeFlashbackState(life);
                    const projected = projectPublicState(state, 1, "p1");
                    const projFb = projected.players[0].graveyard.find(
                        (c) => c.id === fb.id
                    )!;
                    expect(projFb.legalActions ?? []).toEqual(expected);
                }
            });
        });

        describe('"Discard a card" flashback leg (CR 702.34a flashback, CR 701.9a discard)', () => {
            function discardFlashbackState(handCount: number) {
                const fb = makeInstance(firebolt().id, {
                    id: "fb",
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { discard: { count: 1 } },
                });
                const hand = Array.from({ length: handCount }, (_, i) =>
                    makeInstance(grizzlyBears().id, {
                        id: `h${i}`,
                        zone: "hand",
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                );
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    hand,
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                return { state, fb };
            }
            const pt = (id: string): PendingTarget => ({
                playerId: "p1",
                cardInstanceId: id,
                targetType: "any",
                count: 1,
                selected: [{ type: "player", id: "p2" }],
            });

            it("owes the hand leg only on a graveyard cast", () => {
                const { state, fb } = discardFlashbackState(1);
                expect(getFlashbackAdditionalCost(fb)).toEqual({
                    discard: { count: 1 },
                });
                expect(flashbackHandCostLeg(state, fb, "graveyard")).toEqual({
                    hand: {
                        action: "discard",
                        requirements: [{ filter: {}, count: 1 }],
                    },
                });
                expect(flashbackHandCostLeg(state, fb, "hand")).toBeUndefined();
            });

            it('offers "cast" only with a card in hand to discard', () => {
                for (const [handCount, expected] of [
                    [1, ["cast"]],
                    [0, []],
                ] as const) {
                    const { state, fb } = discardFlashbackState(handCount);
                    expect(
                        getLegalActions(state, getPlayer(state, "p1"), fb)
                    ).toEqual(expected);
                    const projFb = projectPublicState(
                        state,
                        1,
                        "p1"
                    ).players[0].graveyard.find((c) => c.id === fb.id)!;
                    expect(projFb.legalActions ?? []).toEqual(expected);
                }
            });

            it("a forced discard is paid at commit and the spell exiles on resolve", () => {
                const { state, fb } = discardFlashbackState(1);
                finalizeTargetSelection(state, pt(fb.id), "p1");
                if (state.pendingCast) tryAutoCommitPendingCast(state, "p1");
                const p1 = getPlayer(state, "p1");
                expect(p1.hand).toHaveLength(0);
                expect(p1.graveyard.map((c) => c.id)).toContain("h0");
                const item = state.stack.find((s) => s.id === fb.id)!;
                expect(item.exileOnResolve).toBe(true);
            });

            it("a real choice parks the cast on the hand-cost picker", () => {
                const { state, fb } = discardFlashbackState(2);
                finalizeTargetSelection(state, pt(fb.id), "p1");
                expect(state.stack).toHaveLength(0);
                expect(
                    state.pendingCast?.alternativeCostHandChoice
                ).toMatchObject({
                    action: "discard",
                    requirements: [{ filter: {}, count: 1 }],
                });
                recordCastAlternativeHandCostPick(state, "p1", ["h1"]);
                expect(tryAutoCommitPendingCast(state, "p1")).not.toBeNull();
                const p1 = getPlayer(state, "p1");
                expect(p1.hand.map((c) => c.id)).toEqual(["h0"]);
                expect(p1.graveyard.map((c) => c.id)).toContain("h1");
                expect(state.stack.map((s) => s.id)).toEqual([fb.id]);
            });
        });

        describe("counted sacrifice and tap legs (CR 702.34a flashback, CR 701.21a / 701.26a)", () => {
            const CREATURE: PermanentFilter = { types: ["Creature"] };
            const GREEN_CREATURE: PermanentFilter = {
                types: ["Creature"],
                colors: ["G"],
            };
            function bears(n: number, opts: { tapped?: number } = {}) {
                return Array.from({ length: n }, (_, i) =>
                    makeInstance(grizzlyBears().id, {
                        controllerId: "p1",
                        ownerId: "p1",
                        // CR 302.6 — the tap leg has no {T}: a summoning-sick
                        // creature pays it.
                        isSummoningSick: true,
                        isTapped: i < (opts.tapped ?? 0),
                    })
                );
            }
            function castState(
                grantedFlashback: NonNullable<
                    ReturnType<typeof makeInstance>["grantedFlashback"]
                >,
                battlefield: ReturnType<typeof makeInstance>[]
            ) {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback,
                });
                const p1 = makePlayer("p1", {
                    graveyard: [fb],
                    battlefield,
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                });
                const state = makeState({ players: [p1, makePlayer("p2")] });
                const card = getPlayer(state, "p1").graveyard[0];
                return { state, card };
            }
            const legal = (s: ReturnType<typeof castState>) =>
                getLegalActions(s.state, getPlayer(s.state, "p1"), s.card);
            const select = (
                s: ReturnType<typeof castState>,
                zone: "graveyard" | "hand"
            ) =>
                buildCastSacrificeSelection(
                    s.state,
                    undefined,
                    s.card,
                    getPlayer(s.state, "p1"),
                    undefined,
                    "Flashback",
                    zone
                ).selection;

            it('offers "cast" for "Sacrifice three creatures" only with three to give', () => {
                const cost = { sacrifice: CREATURE, sacrificeCount: 3 };
                expect(legal(castState(cost, bears(2)))).toEqual([]);
                expect(legal(castState(cost, bears(3)))).toEqual(["cast"]);
            });

            it('offers "cast" for "Tap three untapped creatures" only with three untapped', () => {
                const cost = { tap: { filter: GREEN_CREATURE, count: 3 } };
                expect(legal(castState(cost, bears(3, { tapped: 1 })))).toEqual(
                    []
                );
                expect(legal(castState(cost, bears(3)))).toEqual(["cast"]);
                // The filter's colour is read: green creatures do not pay a
                // white-creature tap.
                const white = {
                    tap: {
                        filter: {
                            ...CREATURE,
                            colors: ["W"],
                        } as PermanentFilter,
                        count: 1,
                    },
                };
                expect(legal(castState(white, bears(3)))).toEqual([]);
            });

            it("sacrifices all three creatures the counted leg owes", () => {
                const s = castState(
                    { sacrifice: CREATURE, sacrificeCount: 3 },
                    bears(3)
                );
                const selection = select(s, "graveyard");
                expect(selection!.requirements).toEqual([
                    { filter: CREATURE, count: 3 },
                ]);
                expect(selection!.picked).toHaveLength(3);
                applySacrificeSelection(s.state, selection!);
                expect(getPlayer(s.state, "p1").battlefield).toHaveLength(0);
            });

            it("taps the creatures the tap leg owes and leaves them on the battlefield", () => {
                const s = castState(
                    { tap: { filter: GREEN_CREATURE, count: 2 } },
                    bears(3, { tapped: 1 })
                );
                const selection = select(s, "graveyard");
                expect(selection!.requirements).toEqual([
                    {
                        filter: { ...GREEN_CREATURE, tapped: false },
                        count: 2,
                        action: "tap",
                    },
                ]);
                // Exactly two untapped creatures: a forced pick.
                expect(selection!.picked).toHaveLength(2);
                applySacrificeSelection(s.state, selection!);
                const field = getPlayer(s.state, "p1").battlefield;
                expect(field).toHaveLength(3);
                expect(field.every((c) => c.isTapped)).toBe(true);
            });

            it("owes neither leg on a hand cast", () => {
                const s = castState(
                    {
                        sacrifice: CREATURE,
                        sacrificeCount: 3,
                        tap: { filter: CREATURE, count: 1 },
                    },
                    bears(3)
                );
                expect(select(s, "hand")).toBeUndefined();
            });
        });

        describe("serialization round-trip", () => {
            it("preserves a FlashbackCost grant + the exile-cost zone", () => {
                const granted = makeInstance(grizzlyBears().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: {
                        mana: { U: 1 },
                        sacrifice: SAC_MOUNTAIN,
                    },
                });
                const state = makeState({
                    players: [
                        makePlayer("p1", { graveyard: [granted] }),
                        makePlayer("p2"),
                    ],
                });
                state.pendingCast = {
                    playerId: "p1",
                    cardInstanceId: granted.id,
                    manaCost: {},
                    tappedLandIds: [],
                    exileFromGraveyardChoice: {
                        count: 1,
                        color: "U",
                        excludeInstanceId: granted.id,
                        zone: "hand",
                    },
                };
                const round = expandState(compactState(state));
                expect(
                    getPlayer(round, "p1").graveyard[0].grantedFlashback
                ).toEqual({ mana: { U: 1 }, sacrifice: SAC_MOUNTAIN });
                expect(round.pendingCast!.exileFromGraveyardChoice!.zone).toBe(
                    "hand"
                );
            });
        });

        describe("frontend wiring — projectPublicState tags a non-mana flashback", () => {
            it("attaches legalActions to a sacrifice-flashback card when affordable", () => {
                const fb = makeInstance(firebolt().id, {
                    zone: "graveyard",
                    controllerId: "p1",
                    ownerId: "p1",
                    grantedFlashback: { sacrifice: SAC_MOUNTAIN },
                });
                const mtn = makeInstance(mountain().id, {
                    controllerId: "p1",
                    ownerId: "p1",
                });
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            graveyard: [fb],
                            battlefield: [mtn],
                            // No mana pool — the flashback cost is a sacrifice.
                            manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
                        }),
                        makePlayer("p2"),
                    ],
                });
                const projected = projectPublicState(state, 1, "p1");
                const projFb = projected.players[0].graveyard.find(
                    (c) => c.id === fb.id
                )!;
                expect(projFb.legalActions).toEqual(["cast"]);
            });
        });
    });

    describe("frontend wiring — projectPublicState tags the affordance", () => {
        it("attaches legalActions to the viewer's OWN graveyard flashback card, not the opponent's", () => {
            const mine = makeInstance(faithlessLooting().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
            });
            const theirs = makeInstance(firebolt().id, {
                zone: "graveyard",
                controllerId: "p2",
                ownerId: "p2",
            });
            const plainMine = makeInstance(grizzlyBears().id, {
                zone: "graveyard",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        graveyard: [mine, plainMine],
                        // Ample pool so the flashback cast is affordable → "cast".
                        manaPool: { W: 0, U: 0, B: 0, R: 5, G: 0, C: 0 },
                    }),
                    makePlayer("p2", { graveyard: [theirs] }),
                ],
            });

            const projected = projectPublicState(state, 1, "p1");
            const p1gy = projected.players[0].graveyard;
            const p2gy = projected.players[1].graveyard;

            // Own flashback card carries the cast affordance the UI reads.
            const projMine = p1gy.find((c) => c.id === mine.id)!;
            expect(projMine.legalActions).toEqual(["cast"]);
            // Own non-flashback card carries no affordance.
            const projPlain = p1gy.find((c) => c.id === plainMine.id)!;
            expect(projPlain.legalActions).toBeUndefined();
            // The opponent's graveyard flashback card is never castable by p1.
            const projTheirs = p2gy.find((c) => c.id === theirs.id)!;
            expect(projTheirs.legalActions).toBeUndefined();
        });
    });
});
