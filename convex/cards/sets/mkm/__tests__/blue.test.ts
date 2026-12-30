// MKM — blue per-card behaviour tests (ADR 0043 colour split). Each describe
// block cites the CR section it exercises; assertions check external behaviour
// only, through a real engine entry point.
import { describe, it, expect } from "vitest";
import {
    resolveTopOfStack,
    getCostModifiers,
    applyCostModifiers,
    normalizeManaCost,
    getMayPayDiscardCandidateIds,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import { effectiveMaxHandSize } from "../../../../gre/phases";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    submitChoice,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../..";
import { tapUntap } from "../../../../game";
import type { Id } from "../../../../_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "../../../../__tests__/gameMutationHarness.fixture";

// The registry seam (ADR 0046): the card is reached by ID through
// `makeInstance`, never by importing its definition out of the set module.
const PROFT_ID = "af5b29b3-974c-4200-8df8-b072c11e1600";
/** Grizzly Bears — a vanilla 2/2 body for the counters to land on. */
const BEAR_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const FORENSIC_GADGETEER_ID = "97d08a15-e61c-4421-a541-c68a4f87cb74";
/** Dragon Engine (atq/colorless.cards.ts) — Artifact Creature, "{2}: +1/+0"
 *  (non-mana, useStack: true). Cross-set fixture, same pattern as Power
 *  Artifact's own test (atq/__tests__/blue.test.ts). */
const DRAGON_ENGINE_ID = "07793a71-1106-4303-b620-e403bd378020";
/** Ancient Kavu (inv/red.cards.ts) — a NON-artifact creature, "{2}: This creature
 *  becomes colorless until end of turn." GENERIC-only cost above the floor,
 *  so a reduction that wrongly ignored the "artifacts you control" scope
 *  would show up as a smaller number, not hide behind the floor the way a
 *  colored-pip-only or already-at-floor cost would. */
const ANCIENT_KAVU_ID = "c8ccb5d0-735b-443f-addd-8b70f5f2c60d";
/** Celestial Prism (lea/colorless.cards.ts) — Artifact, "{2}, {T}: Add one mana of
 *  any color" — a MANA ability (`useStack: false`) with mana in its own
 *  cost, and no static `manaProduced` (it uses `manaChoices` instead). Proves
 *  the reduction reaches the mana-ability PAYMENT chokepoint
 *  (`applyManaAbilityManaCost`, game.ts) and not just the affordability
 *  probes — issue #1339 found the two disagreeing on this exact shape. */
const CELESTIAL_PRISM_ID = "a47417cb-1ea7-4f65-ba06-e27a99373114";
const GAME_ID = "game-1" as Id<"games">;
type TapUntapArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    manaChoiceIndex?: number;
};

function resolveTrigger(
    state: GameState,
    source: CardInstanceState,
    triggeredAbilityId: string,
    triggerEvent: StackItem["triggerEvent"],
    targets: StackItem["targets"] = []
): void {
    state.stack.push({
        ...source,
        zone: "stack",
        castById: source.controllerId,
        triggeredAbilityId,
        triggerSourceId: source.id,
        triggerEvent,
        targets,
    });
    resolveTopOfStack(state);
}

const beginCombat = (activePlayerId: string): StackItem["triggerEvent"] =>
    ({
        type: "PHASE_BEGIN" as const,
        phase: "BEGINNING_OF_COMBAT" as const,
        activePlayerId,
    }) as StackItem["triggerEvent"];

function setup(drawn: string[]) {
    const proft = makeInstance(PROFT_ID, {
        id: "proft",
        controllerId: "p1",
        ownerId: "p1",
    });
    const bear = makeInstance(BEAR_ID, {
        id: "bear",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        phase: "BEGINNING_OF_COMBAT",
        activePlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [proft, bear],
                drawnThisTurn: drawn,
            }),
            makePlayer("p2"),
        ],
    });
    return { state, proft, bear };
}

describe("Proft's Eidetic Memory — ETB draw (CR 121.1 / 603.6a)", () => {
    it("draws a card when it enters", () => {
        const proft = makeInstance(PROFT_ID, {
            id: "proft",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [proft],
                    library: [
                        makeInstance(BEAR_ID, {
                            id: "lib-1",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(state, proft, "profts-eidetic-memory-etb-draw", {
            type: "PERMANENT_ENTERED",
            instanceId: "proft",
            controllerId: "p1",
            types: ["Enchantment"],
        } as StackItem["triggerEvent"]);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["lib-1"]);
        // CR 121.1 — the draw feeds the same per-turn tally the combat trigger
        // reads, so the ETB is itself one of the "cards you've drawn".
        expect(state.players[0].drawnThisTurn).toEqual(["lib-1"]);
    });
});

describe("Proft's Eidetic Memory — no maximum hand size (CR 402.2 / 514.1)", () => {
    it("lifts the controller's cleanup discard ceiling while it is on the battlefield", () => {
        const { state } = setup([]);
        expect(effectiveMaxHandSize(state.players[0], state)).toBe(Infinity);
        // The opponent is untouched — "YOU have no maximum hand size".
        expect(effectiveMaxHandSize(state.players[1], state)).toBe(7);
    });
});

describe("Proft's Eidetic Memory — beginning-of-combat counters (CR 603.4 / 121.1)", () => {
    it("does nothing when exactly one card was drawn this turn ('MORE than one')", () => {
        const { state, proft } = setup(["d1"]);
        resolveTrigger(
            state,
            proft,
            "profts-eidetic-memory-combat",
            beginCombat("p1"),
            [{ type: "permanent", id: "bear" }]
        );
        const bear = state.players[0].battlefield.find((c) => c.id === "bear")!;
        expect(bear.counters?.["+1/+1"]).toBeUndefined();
    });

    it("puts (cards drawn − 1) +1/+1 counters on the target (CR 608.2h — X at resolution)", () => {
        const { state, proft } = setup(["d1", "d2", "d3", "d4"]);
        resolveTrigger(
            state,
            proft,
            "profts-eidetic-memory-combat",
            beginCombat("p1"),
            [{ type: "permanent", id: "bear" }]
        );
        const bear = state.players[0].battlefield.find((c) => c.id === "bear")!;
        expect(bear.counters?.["+1/+1"]).toBe(3);
        // Counters are board-visible, so they must survive the projection.
        const projected = projectPublicState(state, 0, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "bear"
        )!;
        expect(slim.counters?.["+1/+1"]).toBe(3);
    });

    it("two drawn cards is the boundary — exactly one counter", () => {
        const { state, proft } = setup(["d1", "d2"]);
        resolveTrigger(
            state,
            proft,
            "profts-eidetic-memory-combat",
            beginCombat("p1"),
            [{ type: "permanent", id: "bear" }]
        );
        const bear = state.players[0].battlefield.find((c) => c.id === "bear")!;
        expect(bear.counters?.["+1/+1"]).toBe(1);
    });

    it("the CHECK-TIME half of the intervening if gates the trigger too (CR 603.4)", () => {
        const { state } = setup(["d1"]);
        const event = {
            type: "PHASE_BEGIN" as const,
            phase: "BEGINNING_OF_COMBAT" as const,
            activePlayerId: "p1",
        };
        const matching = (s: GameState) =>
            collectTriggers(s, [event as never]).filter(
                (t) => t.triggeredAbilityId === "profts-eidetic-memory-combat"
            );
        expect(matching(state)).toHaveLength(0);
        state.players[0].drawnThisTurn = ["d1", "d2"];
        expect(matching(state)).toHaveLength(1);
    });

    it("only on YOUR turn — the opponent's beginning of combat never fires it", () => {
        const { state } = setup(["d1", "d2", "d3"]);
        state.activePlayerId = "p2";
        const event = {
            type: "PHASE_BEGIN" as const,
            phase: "BEGINNING_OF_COMBAT" as const,
            activePlayerId: "p2",
        };
        expect(
            collectTriggers(state, [event as never]).filter(
                (t) => t.triggeredAbilityId === "profts-eidetic-memory-combat"
            )
        ).toHaveLength(0);
    });
});

describe("Forensic Gadgeteer — investigate on an artifact spell you cast (CR 603.2)", () => {
    function scan(casterId: string, spellTypes: string[]) {
        const gadgeteer = makeInstance(FORENSIC_GADGETEER_ID, {
            id: "gadgeteer",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [gadgeteer] }),
                makePlayer("p2"),
            ],
        });
        return collectTriggers(state, [
            {
                type: "SPELL_CAST",
                casterId,
                spellInstanceId: "spell",
                spellCardId: "probe",
                spellTypes,
                spellSubtypes: [],
                spellColors: [],
            } as never,
        ]);
    }

    it("fires from the battlefield when its controller casts an artifact spell", () => {
        expect(scan("p1", ["Artifact"])).toHaveLength(1);
    });

    it("does not fire on a nonartifact spell or an opponent's artifact spell", () => {
        expect(scan("p1", ["Instant"])).toHaveLength(0);
        expect(scan("p2", ["Artifact"])).toHaveLength(0);
    });
});

describe("Forensic Gadgeteer (activated-ability cost reduction scoped to artifacts you control, CR 601.2f / 118.7, issue #1339)", () => {
    /** Mirror game.ts's `activateAbility` cost calculation, same helper shape
     *  as Power Artifact's own test (atq/__tests__/blue.test.ts). */
    function effectiveAbilityCost(
        state: GameState,
        host: CardInstanceState,
        abilityId: string
    ): Record<string, number> {
        const def = getDefinition((host.card as { id: string }).id);
        const ability = def.activatedAbilities!.find(
            (a) => a.id === abilityId
        )!;
        const cost = ability.cost.mana
            ? normalizeManaCost(ability.cost.mana)
            : {};
        applyCostModifiers(
            cost,
            getCostModifiers(state, host, "ability", ability)
        );
        return cost;
    }

    function board(hostCardId: string, hostController: "p1" | "p2") {
        const host = makeInstance(hostCardId, {
            id: "host",
            controllerId: hostController,
            ownerId: hostController,
        });
        const gadgeteer = makeInstance(FORENSIC_GADGETEER_ID, {
            id: "gadgeteer",
            controllerId: "p1",
            ownerId: "p1",
        });
        const p1Battlefield =
            hostController === "p1" ? [host, gadgeteer] : [gadgeteer];
        const p2Battlefield = hostController === "p2" ? [host] : [];
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: p1Battlefield }),
                makePlayer("p2", { battlefield: p2Battlefield }),
            ],
        });
        return { state, host };
    }

    it("reduces its controller's artifact ability by {1}, floored at one mana (CR 118.7)", () => {
        const { state, host } = board(DRAGON_ENGINE_ID, "p1");
        // Dragon Engine's {2} pump ability: {2} - {1} = {1}.
        expect(
            effectiveAbilityCost(state, host, "dragon-engine-ability")
        ).toEqual({ X: 1 });
    });

    it("does NOT reduce a non-artifact permanent's ability", () => {
        const { state, host } = board(ANCIENT_KAVU_ID, "p1");
        // Unreduced {2} — the artifact-type scope excludes this creature.
        expect(
            effectiveAbilityCost(state, host, "ancient-kavu-colorless")
        ).toEqual({ X: 2 });
    });

    it("does NOT reduce an artifact ability its controller doesn't control ('artifacts YOU control')", () => {
        const { state, host } = board(DRAGON_ENGINE_ID, "p2");
        expect(
            effectiveAbilityCost(state, host, "dragon-engine-ability")
        ).toEqual({ X: 2 });
    });

    it("wire format: the reduction survives projectPublicState", () => {
        const { state } = board(DRAGON_ENGINE_ID, "p1");
        const projected = projectPublicState(state as GameState, 1, "p1");
        const slimHost = projected.players[0].battlefield.find(
            (c) => c.id === "host"
        )!;
        expect(
            effectiveAbilityCost(
                projected as unknown as GameState,
                slimHost as unknown as CardInstanceState,
                "dragon-engine-ability"
            )
        ).toEqual({ X: 1 });
    });

    // The reduction must reach the ACTUAL mana-ability payment
    // (`applyManaAbilityManaCost`, game.ts), not just the affordability
    // probes above — before this fix that chokepoint read `ability.cost.mana`
    // raw, so the auto-tap Demand builder (already reduced) and the real
    // charge disagreed on Celestial Prism's cost the moment Forensic
    // Gadgeteer made the reduction board-wide.
    it("Celestial Prism's mana ability is CHARGED the reduced {1}, not the printed {2}, through the real tapUntap mutation", async () => {
        const prism = makeInstance(CELESTIAL_PRISM_ID, {
            id: "prism",
            controllerId: "p1",
            ownerId: "p1",
        });
        const gadgeteer = makeInstance(FORENSIC_GADGETEER_ID, {
            id: "gadgeteer",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [prism, gadgeteer],
                    // Exactly enough for the REDUCED {1} — not the printed
                    // {2}. Pre-fix this activation threw "Not enough mana".
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 1 },
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const stub = makeMutationCtx("p1", [gameStateSeed(state)]);

        await runMutation<TapUntapArgs, void>(
            tapUntap as unknown as Handler<TapUntapArgs, void>,
            stub.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                cardInstanceId: "prism",
                manaChoiceIndex: 0, // {W}
            }
        );

        const player = stub.state().players[0];
        expect(player.manaPool.W).toBe(1);
        // The reduced {1} was paid entirely out of the floating {C}.
        expect(player.manaPool.C ?? 0).toBe(0);
        const card = player.battlefield.find((c) => c.id === "prism")!;
        expect(card.isTapped).toBe(true);
        expect(card.manaPaidThisTap).toEqual({ C: 1 });
    });
});

// ── Steamcore Scholar (issue #14332) ────────────────────────────────────────

const SCHOLAR_ID = "6bbf7394-9b17-45f8-a25b-d865e8452b2c";

/** Hand-filler cards, one per class the discard rider must tell apart. */
const FILLERS = {
    instant: "70e7ddf2-5604-41e7-bb9d-ddd03d3e9d0b", // Ancestral Recall
    sorcery: "711d4d54-5520-4de8-9b93-79902ed8e562", // Demonic Tutor
    flyer: "57ff74cb-a2ed-4123-ac42-f72f9820049e", // Serra Angel
    ground: BEAR_ID, // Grizzly Bears: a creature, no flying
    land: "6f1c8cb0-38eb-408b-94e8-16db83999b3b", // Forest
} as const;
type Filler = keyof typeof FILLERS;

/** Resolves the ETB up to its first choice: `hand` is what the player held,
 *  the library's two Forests are what they draw. */
function scholarEtb(hand: Filler[]): GameState {
    const card = (kind: Filler, id: string, zone: "hand" | "library") =>
        makeInstance(FILLERS[kind], {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone,
        });
    const scholar = makeInstance(SCHOLAR_ID, {
        id: "scholar",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [scholar],
                hand: hand.map((kind) => card(kind, kind, "hand")),
                library: [
                    card("land", "drawn-1", "library"),
                    card("land", "drawn-2", "library"),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    state.stack.push(
        ...collectTriggers(state, [
            {
                type: "PERMANENT_ENTERED" as const,
                instanceId: "scholar",
                controllerId: "p1",
                cardId: SCHOLAR_ID,
                types: ["Creature"] as const,
            },
        ])
    );
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
    return state;
}

const handIds = (state: GameState) =>
    state.players[0].hand.map((c) => c.id).sort();

describe("Steamcore Scholar — draw two, then discard two unless one typed card (CR 118.12a)", () => {
    it("only an instant, a sorcery or a flying creature pays the single discard (CR 109.3 / 702.9a)", () => {
        const state = scholarEtb([
            "instant",
            "sorcery",
            "flyer",
            "ground",
            "land",
        ]);
        const choice = state.pendingChoices![0];
        expect(choice.kind).toBe("may-pay");
        if (choice.kind !== "may-pay") return;

        const view = projectPublicState(state, 1, "p1");
        for (const shown of [state, view as unknown as GameState]) {
            expect(
                getMayPayDiscardCandidateIds(shown, "p1", choice.cost!).sort()
            ).toEqual(["flyer", "instant", "sorcery"]);
        }
    });

    it("discarding one flying creature card discards nothing else", () => {
        const state = scholarEtb(["flyer", "ground"]);
        applyMayPaySubmit(state, {
            playerId: "p1",
            accept: true,
            discardIds: ["flyer"],
        });
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(handIds(state)).toEqual(["drawn-1", "drawn-2", "ground"]);
    });

    it("declining discards two cards of the player's choice", () => {
        const state = scholarEtb(["instant", "ground"]);
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        submitChoice(state, ["ground", "drawn-1"]);
        expect(handIds(state)).toEqual(["drawn-2", "instant"]);
    });
});
