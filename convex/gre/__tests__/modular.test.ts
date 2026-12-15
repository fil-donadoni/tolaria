// Modular N (CR 702.43, issue #10527), and a replacement scoped to its
// trigger (Zabaz, the Glimmerwasp).
//
// CR 702.43a — "Modular N" means "This permanent enters with N +1/+1 counters
// on it" and "When this permanent is put into a graveyard from the
// battlefield, you may put a +1/+1 counter on target artifact creature for each
// +1/+1 counter on this permanent."
// CR 702.43b — "If a creature has multiple instances of modular, each one works
// separately."
//
// Both halves expand from the `"modular N"` string at the `getDefinition` seam
// (`convex/cards/abilities/modular.ts`). Every board goes through the
// production funnels: `pushSpell` → `resolveTopOfStack` for the entry,
// `removePermanentTo` → `processPendingActionTriggers` → the target
// announcement → the stack → the "may" answer for the trigger.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards";
import {
    MODULAR_TRIGGER,
    MODULAR_TRIGGER_ID,
    expandModular,
    parseModular,
} from "../../cards/abilities/modular";
import { withTemporaryDefinition } from "../../cards/registry";
import { zabazTheGlimmerwasp } from "../../cards/sets/mh2/colorless.cards";
import type { CardDefinition, ExpandedCardDefinition } from "../../cards/types";
import { finalizeTargetSelection } from "../../game";
import { validateAbilityEffectScript } from "../effects/validate";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import {
    addCounterToCard,
    beginApplyingStaticEffects,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const humility = () => getDefinition("a2fb7128-806b-4148-80fe-eb967f248021");

/** A 0/0 artifact creature with modular 2 — the Arcbound body. */
const MODULAR: ExpandedCardDefinition = {
    id: "test-only-modular",
    rarity: "common",
    name: "Test Modular",
    oracleText: "Modular 2",
    manaCost: { X: 2 },
    types: ["Artifact", "Creature"],
    power: 0,
    toughness: 0,
    staticAbilities: ["modular 2"],
};

/** Two instances (CR 702.43b). */
const DOUBLE_MODULAR: CardDefinition = {
    ...MODULAR,
    id: "test-only-double-modular",
    name: "Test Double Modular",
    oracleText: "Modular 1\nModular 2",
    staticAbilities: ["modular 1", "modular 2"],
};

/** A NONCREATURE artifact with modular: the rule says "this permanent". */
const MODULAR_ARTIFACT: ExpandedCardDefinition = {
    id: "test-only-modular-artifact",
    rarity: "common",
    name: "Test Modular Artifact",
    oracleText: "Modular 1",
    manaCost: { X: 1 },
    types: ["Artifact"],
    staticAbilities: ["modular 1"],
};

/** A 1/1 artifact creature with no ability — the counters' destination. */
const RECIPIENT: ExpandedCardDefinition = {
    id: "test-only-modular-recipient",
    rarity: "common",
    name: "Test Artifact Creature",
    oracleText: "",
    manaCost: { X: 1 },
    types: ["Artifact", "Creature"],
    power: 1,
    toughness: 1,
};

function withDefs<T>(run: () => T): T {
    return withTemporaryDefinition(MODULAR, () =>
        withTemporaryDefinition(DOUBLE_MODULAR, () =>
            withTemporaryDefinition(MODULAR_ARTIFACT, () =>
                withTemporaryDefinition(RECIPIENT, run)
            )
        )
    );
}

function permanent(
    defId: string,
    id: string,
    controllerId = "p1",
    extra: Partial<CardInstanceState> = {}
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone: "battlefield",
        isSummoningSick: false,
        ...extra,
    });
}

function board(
    p1: CardInstanceState[] = [],
    p2: CardInstanceState[] = []
): GameState {
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });
}

function find(state: GameState, id: string): CardInstanceState | undefined {
    for (const p of state.players) {
        const c = p.battlefield.find((x) => x.id === id);
        if (c) return c;
    }
    return undefined;
}

const modularItems = (state: GameState) =>
    state.stack.filter((s) => s.triggeredAbilityId === MODULAR_TRIGGER_ID);

/** Puts the permanent into its owner's graveyard through the production
 *  departure funnel and puts whatever triggered on the stack. */
function dies(state: GameState, id: string): void {
    removePermanentTo(state, id, "graveyard", "destroy");
    processPendingActionTriggers(state);
    resolveTriggerOrder(state);
}

function resolveAndAnswer(state: GameState, accept: boolean): void {
    resolveTopOfStack(state);
    applyMayPaySubmit(state, { playerId: "p1", accept });
}

describe("expandModular (CR 702.43a)", () => {
    it("reads each `modular N`, literal repeats included, and nothing else", () => {
        expect(parseModular(["flying", "modular 1", "modular 3"])).toEqual([
            1, 3,
        ]);
        expect(parseModular(["modular 1", "modular 1"])).toEqual([1, 1]);
        expect(parseModular(["modular", "modular x", "modular 0"])).toEqual([]);
    });

    it("declares N +1/+1 entry counters and one trigger, once", () => {
        const once = expandModular(MODULAR);
        expect(once.entersWith?.counters).toEqual([
            { type: "+1/+1", count: 2 },
        ]);
        expect(once.triggeredAbilities).toEqual([MODULAR_TRIGGER]);
        expect(expandModular(once)).toBe(once);
    });

    it("leaves a definition without the keyword untouched", () => {
        const plain = grizzlyBears();
        expect(expandModular(plain)).toBe(plain);
    });

    it("the trigger body is a valid script on PERMANENT_LEFT", () => {
        expect(
            validateAbilityEffectScript(
                MODULAR_TRIGGER,
                "Modular",
                "PERMANENT_LEFT"
            )
        ).toEqual([]);
    });
});

describe("Modular — the entry counters (CR 702.43a, CR 614.1c)", () => {
    it("a resolving modular 2 creature enters with two +1/+1 counters: a 2/2, not a dying 0/0", () => {
        withDefs(() => {
            const state = board();
            pushSpell(state, MODULAR.id, "p1");
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => (c.card as { id?: string }).id === MODULAR.id
            )!;
            expect(entered.counters).toEqual({ "+1/+1": 2 });
            expect(getEffectivePower(state, entered)).toBe(2);
            expect(getEffectiveToughness(state, entered)).toBe(2);
        });
    });

    it("under a loses-all-abilities effect it enters with no counter (CR 613.1f)", () => {
        withDefs(() => {
            const state = board([permanent(humility().id, "humility")]);
            pushSpell(state, MODULAR.id, "p1");
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => (c.card as { id?: string }).id === MODULAR.id
            );
            expect(entered?.counters?.["+1/+1"] ?? 0).toBe(0);
        });
    });
});

describe("Modular — the dies trigger (CR 702.43a)", () => {
    it("moves EVERY +1/+1 counter it had as it died, wherever they came from (CR 603.10a)", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 3 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "mod");
            const [item] = modularItems(state);
            expect(item.targets).toEqual([{ type: "permanent", id: "rec" }]);
            resolveAndAnswer(state, true);
            expect(find(state, "rec")!.counters).toEqual({ "+1/+1": 3 });
        });
    });

    it("declining puts nothing", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 2 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "mod");
            resolveAndAnswer(state, false);
            expect(find(state, "rec")!.counters?.["+1/+1"] ?? 0).toBe(0);
        });
    });

    it("with no +1/+1 counter left, it resolves without asking and puts nothing", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "-1/-1": 1 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "mod");
            expect(modularItems(state)).toHaveLength(1);
            resolveTopOfStack(state);
            expect(state.pendingChoices ?? []).toEqual([]);
            expect(find(state, "rec")!.counters?.["+1/+1"] ?? 0).toBe(0);
        });
    });

    it("targets only an ARTIFACT creature (CR 205.2b): a lone non-artifact creature leaves it no target (CR 603.3d)", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 2 },
                }),
                permanent(grizzlyBears().id, "bear"),
                permanent(MODULAR_ARTIFACT.id, "relic"),
            ]);
            dies(state, "mod");
            expect(modularItems(state)).toHaveLength(0);
            expect(state.pendingTarget).toBeUndefined();
        });
    });

    it("an opponent's artifact creature is a legal target, announced among several (CR 603.3d)", () => {
        withDefs(() => {
            const state = board(
                [
                    permanent(MODULAR.id, "mod", "p1", {
                        counters: { "+1/+1": 2 },
                    }),
                    permanent(RECIPIENT.id, "mine"),
                ],
                [permanent(RECIPIENT.id, "theirs", "p2")]
            );
            dies(state, "mod");
            const pending = state.pendingTarget!;
            expect(pending.playerId).toBe("p1");
            expect(pending.requireTypes).toEqual(["Artifact"]);
            pending.selected = [{ type: "permanent", id: "theirs" }];
            finalizeTargetSelection(state, pending, "p1");
            resolveAndAnswer(state, true);
            expect(find(state, "theirs")!.counters).toEqual({ "+1/+1": 2 });
            expect(find(state, "mine")!.counters?.["+1/+1"] ?? 0).toBe(0);
        });
    });

    it("a noncreature modular permanent still triggers: the rule says permanent", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR_ARTIFACT.id, "relic", "p1", {
                    counters: { "+1/+1": 1 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "relic");
            resolveAndAnswer(state, true);
            expect(find(state, "rec")!.counters).toEqual({ "+1/+1": 1 });
        });
    });

    it("a departure to exile is not a death: nothing triggers", () => {
        withDefs(() => {
            const state = board([
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 2 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            removePermanentTo(state, "mod", "exile");
            processPendingActionTriggers(state);
            expect(modularItems(state)).toHaveLength(0);
        });
    });

    it("having lost its abilities as it died, it does not trigger (CR 613.1f, CR 603.10a)", () => {
        withDefs(() => {
            const state = board([
                permanent(humility().id, "humility"),
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 2 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            beginApplyingStaticEffects(state, find(state, "humility")!);
            dies(state, "mod");
            expect(modularItems(state)).toHaveLength(0);
        });
    });
});

describe("Modular — multiple instances (CR 702.43b)", () => {
    it("each entry clause adds its own counters: modular 1 and modular 2 enter with three", () => {
        withDefs(() => {
            const state = board();
            pushSpell(state, DOUBLE_MODULAR.id, "p1");
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => (c.card as { id?: string }).id === DOUBLE_MODULAR.id
            )!;
            expect(entered.counters).toEqual({ "+1/+1": 3 });
        });
    });

    it("each trigger moves the full count: two triggers, three counters each", () => {
        withDefs(() => {
            const state = board([
                permanent(DOUBLE_MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 3 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "mod");
            expect(modularItems(state)).toHaveLength(2);
            resolveAndAnswer(state, true);
            resolveAndAnswer(state, true);
            expect(find(state, "rec")!.counters).toEqual({ "+1/+1": 6 });
        });
    });
});

describe("a counter-placement replacement scoped to modular triggers (CR 614.1a)", () => {
    /** Zabaz, the Glimmerwasp: "If a modular triggered ability would put one
     *  or more +1/+1 counters on a creature you control, that many plus one
     *  +1/+1 counters are put on it instead." */
    const zabaz = () => zabazTheGlimmerwasp();
    // Registered directly: the card's catalogue rows are derived state the
    // base writes after the merge (ADR 0157), so a registry lookup by id
    // would not find it on a branch.
    const withZabaz = <T>(run: () => T): T =>
        withDefs(() => withTemporaryDefinition(zabaz(), run));

    it("a modular trigger's counters on a creature you control get one more", () => {
        withZabaz(() => {
            const state = board([
                permanent(zabaz().id, "zabaz", "p1", {
                    counters: { "+1/+1": 1 },
                }),
                permanent(MODULAR.id, "mod", "p1", {
                    counters: { "+1/+1": 2 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            dies(state, "mod");
            const pending = state.pendingTarget!;
            pending.selected = [{ type: "permanent", id: "rec" }];
            finalizeTargetSelection(state, pending, "p1");
            resolveAndAnswer(state, true);
            expect(find(state, "rec")!.counters).toEqual({ "+1/+1": 3 });
        });
    });

    it("an opponent's creature gets no bonus: the scope is a creature you control", () => {
        withZabaz(() => {
            const state = board(
                [
                    permanent(zabaz().id, "zabaz", "p1", {
                        counters: { "+1/+1": 1 },
                    }),
                    permanent(MODULAR.id, "mod", "p1", {
                        counters: { "+1/+1": 2 },
                    }),
                ],
                [permanent(RECIPIENT.id, "theirs", "p2")]
            );
            dies(state, "mod");
            const pending = state.pendingTarget!;
            pending.selected = [{ type: "permanent", id: "theirs" }];
            finalizeTargetSelection(state, pending, "p1");
            resolveAndAnswer(state, true);
            expect(find(state, "theirs")!.counters).toEqual({ "+1/+1": 2 });
        });
    });

    it("the entry half of modular is a static ability, not a trigger: no bonus on entering", () => {
        withZabaz(() => {
            const state = board([
                permanent(zabaz().id, "zabaz", "p1", {
                    counters: { "+1/+1": 1 },
                }),
            ]);
            pushSpell(state, MODULAR.id, "p1");
            resolveTopOfStack(state);
            const entered = state.players[0].battlefield.find(
                (c) => (c.card as { id?: string }).id === MODULAR.id
            )!;
            expect(entered.counters).toEqual({ "+1/+1": 2 });
        });
    });

    it("counters from a non-modular source get no bonus", () => {
        withZabaz(() => {
            const state = board([
                permanent(zabaz().id, "zabaz", "p1", {
                    counters: { "+1/+1": 1 },
                }),
                permanent(RECIPIENT.id, "rec"),
            ]);
            addCounterToCard(state, find(state, "rec")!, "+1/+1", 2, "p1");
            expect(find(state, "rec")!.counters).toEqual({ "+1/+1": 2 });
        });
    });
});
