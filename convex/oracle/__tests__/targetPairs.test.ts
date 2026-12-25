// Target referents and target pairs (issue #14048):
//
//  1. FIXED GROUPS — "two target <plural>" announces exactly two (CR 601.2c),
//     optionally "controlled by different players".
//  2. NAMED BACK — "Choose <targets>." announces and does nothing; "those
//     creatures" / "that creature" name what was announced (CR 608.2c).
//  3. TWO GROUPS on an enters or attack trigger (CR 603.3d).
//  4. GATES — "if that creature's power is …", "if you control another …".
//  5. "other than that creature" — the creature the event saw become a target
//     is no candidate (CR 601.2c).
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition, ExpandedCardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { finalizeCleanup } from "../../gre/phases";
import {
    resolveTopOfStack,
    type GameState,
    type StackItem,
} from "../../gre/state";
import { triggerTargetLegality } from "../../gre/rules";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function outcomeOf(typeLine: string, oracleText: string) {
    const creature = typeLine.includes("Creature");
    return compileCard(
        oracleCard({
            name: "Test Pair Card",
            manaCost: "{1}{U}",
            typeLine,
            oracleText,
            power: creature ? "2" : undefined,
            toughness: creature ? "2" : undefined,
        })
    );
}

function ready(typeLine: string, oracleText: string) {
    const outcome = outcomeOf(typeLine, oracleText);
    if (outcome.state !== "ready")
        throw new Error(`not ready: ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

function refusal(typeLine: string, oracleText: string): string {
    const outcome = outcomeOf(typeLine, oracleText);
    expect(outcome.state).toBe("unparsed");
    return outcome.state === "unparsed" ? JSON.stringify(outcome.gaps) : "";
}

const ID = "test-target-pair-card";
const board = (typeLine: string, oracleText: string): ExpandedCardDefinition =>
    expandDefinition({
        ...ready(typeLine, oracleText),
        id: ID,
        rarity: "common",
    } as CardDefinition);

const bear = (id: string, controllerId: string) =>
    makeInstance(getCardByName("Grizzly Bears").id, {
        id,
        controllerId,
        ownerId: controllerId,
    });
const permanent = (id: string) => ({ type: "permanent" as const, id });

describe("a fixed group of targets (CR 601.2c)", () => {
    it.each([
        ["Destroy two target creatures.", 2],
        ["Destroy three target creatures.", 3],
    ])("%s", (text, count) => {
        const def = ready("Sorcery", text);
        expect(def.targetRequirement).toEqual({ type: "Creature", count });
        expect(def.effects).toHaveLength(count);
    });

    it("joins two types with and/or", () => {
        expect(
            ready("Sorcery", "Destroy two target artifacts and/or lands.")
                .targetRequirement
        ).toEqual({ type: ["Artifact", "Land"], count: 2 });
        refusal("Sorcery", "Destroy two target artifacts or lands.");
    });

    it("binds the group to different controllers", () => {
        expect(
            ready(
                "Instant",
                "Tap two target creatures controlled by different players."
            ).targetRequirement
        ).toEqual({ type: "Creature", count: 2, differentControllers: true });
    });

    it.each([
        // The clause beside a controller, or on cards that have none.
        "Tap two target creatures you control controlled by different players.",
        "Return two target cards from graveyards controlled by different players to their owners' hands.",
        // One object has one controller.
        "Tap target creature controlled by different players.",
    ])("refuses %s", (text) => {
        refusal("Instant", text);
    });
});

describe("targets announced, then named back (CR 608.2c)", () => {
    const RUN_AWAY =
        "Choose two target creatures controlled by different players. Return those creatures to their owners' hands.";

    it("returns both creatures, each to its owner's hand", () => {
        const def = board("Instant", RUN_AWAY);
        withTemporaryDefinition(def, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [bear("mine", "p1")] }),
                    makePlayer("p2", { battlefield: [bear("theirs", "p2")] }),
                ],
            });
            pushSpell(state, ID, "p1", [
                permanent("mine"),
                permanent("theirs"),
            ]);
            resolveTopOfStack(state);
            expect(state.players.map((p) => p.hand.map((c) => c.id))).toEqual([
                ["mine"],
                ["theirs"],
            ]);
        });
    });

    it.each([
        // No group before it, or one creature only.
        "Untap those creatures.",
        "Tap target creature. Untap those creatures.",
        // Announced as another type.
        "Tap two target lands. Untap those creatures.",
        // Moved already: the slots name them no more (CR 400.7).
        "Destroy two target creatures. Tap those creatures.",
        // Two groups: no one referent.
        "Tap two target creatures. Tap two target lands. Untap those permanents.",
        // A spell on the stack is no permanent (CR 110.1).
        "Counter target spell. Destroy that permanent.",
        // One creature, gone already: neither the verb nor the gate reads it.
        "Choose target creature. Destroy it. Untap that creature.",
        "Choose target creature. Return that creature to its owner's hand. If that creature's power is 2 or less, draw a card.",
        // One target of the group is not "that creature".
        "Tap two target creatures. Untap that creature.",
    ])("refuses %s", (text) => {
        refusal("Sorcery", text);
    });

    it("a player announced first is no object 'it' could mean (CR 109.1)", () => {
        const def = ready(
            "Sorcery",
            "Target player draws three cards. Tap target creature an opponent controls and put a stun counter on it."
        );
        expect(def.targetRequirement).toEqual({ type: "player", count: 1 });
        expect(def.effects?.slice(1)).toEqual([
            { op: "tapUntap", action: "tap", target: { target: 1 } },
            {
                op: "counters",
                action: "add",
                counter: "stun",
                target: { target: 1 },
                count: 1,
            },
        ]);
    });
});

describe("the pair's relation as the spell resolves (CR 608.2b)", () => {
    const resolvePair = (text: string, controllers: [string, string]) => {
        const def = board("Instant", text);
        return withTemporaryDefinition(def, () => {
            const state = makeState({
                players: [makePlayer("p1"), makePlayer("p2")],
            });
            ["a", "b"].forEach((id, at) =>
                state.players
                    .find((p) => p.id === controllers[at])!
                    .battlefield.push(bear(id, controllers[at]!))
            );
            pushSpell(state, ID, "p1", [permanent("a"), permanent("b")]);
            resolveTopOfStack(state);
            return state.players.flatMap((p) => p.battlefield).length;
        });
    };
    const DIFFERENT =
        "Choose two target creatures controlled by different players. Return those creatures to their owners' hands.";

    it("one player controls both by then: neither is a legal target", () => {
        expect(resolvePair(DIFFERENT, ["p2", "p2"])).toBe(2);
        expect(resolvePair(DIFFERENT, ["p1", "p2"])).toBe(0);
    });
});

describe("two target groups on one trigger (CR 603.3d)", () => {
    const trigger = (text: string) =>
        ready("Creature — Bear", text).triggerDescriptors![0]!;

    it.each([
        "When this creature enters, target creature you control deals damage equal to its power to target creature you don't control.",
        "Whenever this creature attacks, target creature you control deals damage equal to its power to target creature you don't control.",
    ])("%s", (text) => {
        expect(trigger(text)).toMatchObject({
            targetRequirement: { type: "Creature", controller: "you" },
            additionalTargetRequirements: [
                { type: "Creature", controller: "opponent" },
            ],
        });
    });

    it("a mode of a trigger declares one group: a second is refused", () => {
        refusal(
            "Creature — Bear",
            "Whenever this creature attacks, choose one —\n• Draw a card.\n• Target creature you control fights target creature you don't control."
        );
    });

    it("an attack trigger carries both groups onto the built ability", () => {
        const def = board(
            "Creature — Bear",
            "Whenever this creature attacks, tap target creature. Tap target land."
        );
        expect(def.triggeredAbilities![0]).toMatchObject({
            event: "ATTACKERS_DECLARED",
            targetRequirement: { type: "Creature", count: 1 },
            additionalTargetRequirements: [{ type: "Land", count: 1 }],
        });
    });
});

describe("a steal behind a power or a controls gate (CR 608.2c)", () => {
    const RECRUIT =
        "When this creature enters, choose target creature. If that creature's power is 2 or less or if you control another Bear, gain control of that creature until end of turn, untap it, and it gains haste until end of turn.";

    /** Resolves the enters trigger on a creature of `power`, the source being a
     *  Bear itself, with or without a second Bear beside it. */
    function steal(power: number, secondBear: boolean): GameState {
        const def = board("Creature — Bear", RECRUIT);
        return withTemporaryDefinition(def, () => {
            const prey = {
                ...bear("prey", "p2"),
                power,
                isTapped: true,
            };
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(ID, {
                                id: "source",
                                controllerId: "p1",
                                ownerId: "p1",
                            }),
                            ...(secondBear ? [bear("second", "p1")] : []),
                        ],
                    }),
                    makePlayer("p2", { battlefield: [prey] }),
                ],
            });
            state.stack.push({
                ...makeInstance(ID, {
                    id: "trigger",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "stack",
                }),
                castById: "p1",
                triggeredAbilityId: def.triggeredAbilities![0]!.id,
                triggerSourceId: "source",
                triggerEvent: {
                    type: "PERMANENT_ENTERED",
                    instanceId: "source",
                    controllerId: "p1",
                    types: ["Creature"],
                } as StackItem["triggerEvent"],
                targets: [permanent("prey")],
            } as StackItem);
            resolveTopOfStack(state);
            return state;
        });
    }
    const prey = (state: GameState) =>
        state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === "prey")!;

    it("power 2: stolen, untapped, given back at cleanup", () => {
        const state = steal(2, false);
        expect(prey(state)).toMatchObject({
            controllerId: "p1",
            isTapped: false,
        });
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(prey(state).controllerId).toBe("p2");
    });

    it("power 3 and no other Bear: the source does not count itself", () => {
        expect(prey(steal(3, false))).toMatchObject({
            controllerId: "p2",
            isTapped: true,
        });
    });

    it("power 3 beside another Bear: stolen", () => {
        expect(prey(steal(3, true)).controllerId).toBe("p1");
    });
});

describe("'other than that creature' (CR 601.2c)", () => {
    const PAWPATCH =
        "Whenever a creature you control becomes the target of a spell or ability an opponent controls, put a +1/+1 counter on target creature you control other than that creature.";

    it("the creature that became a target is no candidate", () => {
        const def = board("Creature — Rabbit", PAWPATCH);
        withTemporaryDefinition(def, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [bear("hit", "p1"), bear("other", "p1")],
                    }),
                    makePlayer("p2"),
                ],
            });
            const item = {
                ...makeInstance(ID, {
                    id: "trigger",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "stack",
                }),
                castById: "p1",
                triggeredAbilityId: def.triggeredAbilities![0]!.id,
                triggerSourceId: "source",
                triggerEvent: {
                    type: "BECAME_TARGET",
                    target: permanent("hit"),
                    targetControllerId: "p1",
                    sourceControllerId: "p2",
                    sourceKind: "spell",
                    sourceInstanceId: "bolt",
                },
            } as unknown as StackItem;
            state.stack.push(item);
            const requirement = def.triggeredAbilities![0]!.targetRequirement!;
            expect(
                triggerTargetLegality(
                    state,
                    item,
                    requirement
                ).effectiveLegal.map((t) => t.id)
            ).toEqual(["other"]);
        });
    });

    it.each([
        // No creature of the event's to exclude.
        "When this creature enters, destroy target creature other than that creature.",
        // A sweep has no field for it.
        "Whenever a creature you control becomes the target of a spell or ability an opponent controls, destroy all creatures other than that creature.",
    ])("refuses %s", (text) => {
        refusal("Creature — Rabbit", text);
    });
});
