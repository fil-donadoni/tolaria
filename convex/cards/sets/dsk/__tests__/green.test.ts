// Per-card behaviour tests for green cards in `convex/cards/sets/dsk/green.cards.ts`
// (Duskmourn: House of Horror, split by colour per ADR 0043). Fixtures from
// convex/cards/__tests__/setup.helper.ts.
//
// Enduring Vitality (issue #2085) is the catalogue's FIRST GROUP
// `activated-grant` (CR 611.2a / 613.1f): every shipped one before it is an
// aura granting its single `attachedTo` host, so nothing yet proved the layer-6
// walk carries a `grantTemplates[]` ability onto a whole board slice — nor that
// a granted MANA ability reaches `getActivatedManaAbility`, the single gate the
// auto-tap solver, the castability probe and the client's tap affordance all
// read through. That, plus the wire projection the client actually sees, is
// what earns tests here; the cycle's shared dies-trigger is covered once on
// Enduring Innocence (`white.test.ts`).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { getActivatedManaAbility } from "../../../../gre/constants";
import { getEffectiveActivatedAbilities } from "../../../../gre/activatedAbilities";
import {
    beginApplyingStaticEffects,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
} from "../../../../gre/state";
import { tapSourceIntoPayment } from "../../../../game";
import { resolveTriggerOrder } from "../../../__tests__/setup.helper";
import { projectPublicState } from "../../../../gameProjections";
import type { CardInstanceState, GameState } from "../../../../gre/state";
import { getDefinition } from "../../../index";
import { preloadDefinitions } from "../../../registry";
import { lockStateDefinitionId, type SplitHalfSide } from "../../../splitCard";
import { getGraveyardPlayPermissions } from "../../../../gre/rules";
import { applyUnlockHalf } from "../../../../gre/unlock";
import { walkInClosetForgottenCellar } from "../green.cards";
import { applyCastModeCharacteristics } from "../../../../gre/castMode";
import { NO_BOARD_LAYER_VIEW } from "../../../../gre/layers";
import { splitCastAltCostId } from "../../../../gre/splitCast";
import type { StackItem } from "../../../../gre/state";

const enduringVitality = getDefinition("9d76a30c-0431-4334-892a-9822dda9671a");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** p1 controls Enduring Vitality and a Grizzly Bears; p2 controls a Bears of
 *  their own (the "creatures you control" negative half).
 *
 *  The board is brought up through `beginApplyingStaticEffects` — the production
 *  entry path — rather than a bare `syncLayer6`: CR 613.7a says a continuous
 *  effect from a static ability takes the timestamp of the object it is on,
 *  and layer 6 SKIPS an unstamped source outright, so a hand-planted instance
 *  with no `staticSeq` would silently grant nothing. Everything asserted below
 *  is therefore the engine's own DERIVED output, never a planted row. */
function board(): { state: GameState } {
    const vitality = makeInstance(enduringVitality.id, {
        id: "vitality",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
    const mine = makeInstance(grizzlyBears.id, {
        id: "mine",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
    // Summoning-sick on purpose: the CR 302.6 gate on the granted {T} needs a
    // creature that HAS the grant and still cannot pay for it.
    const sick = makeInstance(grizzlyBears.id, {
        id: "sick",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: true,
    });
    const theirs = makeInstance(grizzlyBears.id, {
        id: "theirs",
        controllerId: "p2",
        ownerId: "p2",
        isSummoningSick: false,
    });
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [vitality, mine, sick] }),
            makePlayer("p2", { battlefield: [theirs] }),
        ],
    });
    beginApplyingStaticEffects(state, vitality);
    return { state };
}

function find(state: GameState, id: string): CardInstanceState | undefined {
    for (const p of state.players) {
        const found = p.battlefield.find((c) => c.id === id);
        if (found) return found;
    }
    return undefined;
}

describe("Enduring Vitality — group activated-grant (CR 611.2a / 613.1f, issue #2085)", () => {
    it("grants '{T}: Add one mana of any color' to every creature its controller controls", () => {
        const { state } = board();

        const granted = getEffectiveActivatedAbilities(find(state, "mine")!);
        const mana = granted.find(
            (g) => g.ability.id === "enduring-vitality-any-color"
        );
        expect(mana).toBeDefined();
        expect(mana!.grantedSourceCardId).toBe(enduringVitality.id);
        // CR 605.3a — a mana ability never uses the stack.
        expect(mana!.ability.useStack).toBe(false);
        expect(mana!.ability.manaChoices).toEqual([
            { W: 1 },
            { U: 1 },
            { B: 1 },
            { R: 1 },
            { G: 1 },
        ]);
    });

    it("the granted ability is a real mana ability at the single tap gate (CR 605.1a)", () => {
        const { state } = board();

        // `getActivatedManaAbility` is what the auto-tap solver, the
        // castability probe and the client's tap affordance all read (issue
        // #1880). A grant invisible here is clickable and produces nothing.
        const ability = getActivatedManaAbility(find(state, "mine")!, state);
        expect(ability?.id).toBe("enduring-vitality-any-color");
        expect(ability?.cost).toEqual({ tap: true });
    });

    it("grants it to Enduring Vitality itself — the Oracle says 'creatures', not 'other creatures'", () => {
        const { state } = board();

        expect(
            getActivatedManaAbility(find(state, "vitality")!, state)?.id
        ).toBe("enduring-vitality-any-color");
    });

    it("does NOT grant it to an opponent's creature (CR 109.5 — 'you control')", () => {
        const { state } = board();

        expect(getActivatedManaAbility(find(state, "theirs")!, state)).toBe(
            null
        );
    });

    it("the grant is continuous — it disappears the moment Enduring Vitality leaves (CR 611.3b)", () => {
        const { state } = board();
        expect(getActivatedManaAbility(find(state, "mine")!, state)).not.toBe(
            null
        );

        // Exiled rather than destroyed: the dies trigger would return it as an
        // enchantment and keep granting, which is a different assertion.
        // The departure funnel re-derives layer 6 itself (CR 611.3b) — no
        // hand-driven resync, so this is the production behaviour.
        removePermanentTo(state, "vitality", "exile");

        expect(getActivatedManaAbility(find(state, "mine")!, state)).toBe(null);
    });

    it("actually PRODUCES mana — the granted ability taps for the colour picked (CR 605.1a)", () => {
        const { state } = board();
        const player = state.players[0];
        const mine = find(state, "mine")!;

        // The production payment entry point, not a hand-rolled addMana: it
        // re-derives the ability through `getActivatedManaAbility`, applies the
        // CR 302.6 / tapped gates, and resolves the colour pick against the
        // unified option list. Index 3 is {R} in `manaChoices` order (WUBRG).
        const tapped: string[] = [];
        tapSourceIntoPayment(state, player, mine, 3, tapped);

        expect(player.manaPool.R).toBe(1);
        expect(find(state, "mine")!.isTapped).toBe(true);
    });

    it("a summoning-sick creature cannot use the granted {T} ability (CR 302.6)", () => {
        const { state } = board();
        const player = state.players[0];
        const sick = find(state, "sick")!;
        // It really does hold the grant — the refusal below is the CR 302.6
        // gate, not a missing ability.
        expect(getActivatedManaAbility(sick, state)?.id).toBe(
            "enduring-vitality-any-color"
        );

        // CR 302.6 gates an activated ability whose cost contains {T}; the
        // grant does not opt out of it.
        expect(() => tapSourceIntoPayment(state, player, sick, 3, [])).toThrow(
            /summoning sickness/i
        );
        expect(player.manaPool.R).toBe(0);
    });

    it("keeps granting to the board after it dies and returns as an enchantment, but drops ITSELF", () => {
        const { state } = board();

        // The cycle's dies-trigger sets its card types to Enchantment only
        // (CR 205.1a), so it stops matching its OWN `types.includes("Creature")`
        // predicate while every other creature keeps the ability.
        removePermanentTo(state, "vitality", "graveyard", "destroy");
        processPendingActionTriggers(state);
        resolveTriggerOrder(state);
        while (state.stack.length > 0) resolveTopOfStack(state);

        const back = find(state, "vitality")!;
        expect(back.types).toEqual(["Enchantment"]);
        expect(getActivatedManaAbility(back, state)).toBe(null);
        expect(getActivatedManaAbility(find(state, "mine")!, state)?.id).toBe(
            "enduring-vitality-any-color"
        );
    });

    it("wire format — the projection carries the grant, so the client sees the mana ability too", () => {
        const { state } = board();

        // The projection strips fat fields; a GRE-only assertion passes while
        // the client silently loses the affordance
        // (`.claude/rules/gre-development.md` § Card testing convention).
        const view = projectPublicState(state, 1, "p1");
        const mine = view.players
            .find((p) => p.id === "p1")!
            .battlefield.find((c) => c.id === "mine")!;
        expect(mine.grantedActivatedAbilities).toEqual([
            expect.objectContaining({
                sourceCardId: enduringVitality.id,
                abilityId: "enduring-vitality-any-color",
            }),
        ]);
    });
});

// ─────────────────────────────────────────────────────────────────────────
// Walk-In Closet // Forgotten Cellar — a PERMANENT split card (CR 709.5). Each
// door's text functions only while that door is unlocked; the right door's
// "When you unlock this door" (CR 709.5h) is the `door-unlocked` head, fired
// by the one designation-grant emitter (`gre/unlock.ts`).
// ─────────────────────────────────────────────────────────────────────────

describe("Walk-In Closet // Forgotten Cellar (CR 709.5, 709.5h)", () => {
    preloadDefinitions([walkInClosetForgottenCellar()]);
    const ROOM = walkInClosetForgottenCellar().id;
    const FOREST = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id;

    /** p1 controls the Room presenting `unlocked` and five Forests; p1 is in
     *  their precombat main phase with the stack empty. */
    function closet(unlocked: SplitHalfSide[]): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(lockStateDefinitionId(ROOM, unlocked), {
                            id: "room",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        ...[0, 1, 2, 3, 4].map((n) =>
                            makeInstance(FOREST, {
                                id: `forest-${n}`,
                                controllerId: "p1",
                                ownerId: "p1",
                            })
                        ),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
    }

    const roomTriggers = (state: GameState) =>
        state.stack.filter((item) => item.triggerSourceId === "room");

    it("Walk-In Closet unlocked: p1 may play lands from their graveyard (ADR 0093)", () => {
        const state = closet(["left"]);
        const permissions = getGraveyardPlayPermissions(
            state,
            state.players[0]
        );
        expect(permissions).toEqual([
            { actions: ["play-land"], sourceId: "room" },
        ]);
    });

    it("Walk-In Closet LOCKED: its text is not the permanent's (CR 709.5)", () => {
        const state = closet(["right"]);
        expect(getGraveyardPlayPermissions(state, state.players[0])).toEqual(
            []
        );
    });

    it("unlocking Forgotten Cellar puts its trigger on the stack; it grants graveyard casting and arms the redirect", () => {
        const state = closet(["left"]);
        applyUnlockHalf(state, "p1", "room", "right");
        processPendingActionTriggers(state);
        expect(roomTriggers(state)).toHaveLength(1);
        resolveTopOfStack(state);
        expect(state.graveyardPlayPermissionThisTurn).toEqual([
            expect.objectContaining({ playerId: "p1", actions: ["cast"] }),
        ]);
        expect(state.graveyardBoundRedirectThisTurn).toEqual([
            expect.objectContaining({ ownerId: "p1" }),
        ]);
    });

    it("casting Forgotten Cellar fires its own trigger as the Room enters with that door unlocked (CR 709.5d)", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const item: StackItem = {
            ...makeInstance(ROOM, {
                id: "room",
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }),
            castById: "p1",
            targets: [],
        };
        applyCastModeCharacteristics(
            NO_BOARD_LAYER_VIEW,
            item,
            splitCastAltCostId(walkInClosetForgottenCellar(), "right")
        );
        state.stack.push(item);
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        expect(roomTriggers(state)).toHaveLength(1);
    });

    it("unlocking Walk-In Closet does NOT fire Forgotten Cellar's trigger — 'this door' is the right one", () => {
        const state = closet(["right"]);
        applyUnlockHalf(state, "p1", "room", "left");
        processPendingActionTriggers(state);
        expect(roomTriggers(state)).toEqual([]);
    });
});
