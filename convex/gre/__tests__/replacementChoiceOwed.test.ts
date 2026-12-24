// CR 616.1e — the auto-resolution predicate: given the free-choice set of
// replacement/prevention effects applicable to an event, is the affected
// player's choice owed (can the order change the final event or a side
// effect)? Each row builds a real board, collects the event kind's candidate
// set with `collectReplacementCandidates`, splits it into the choices the row
// names and the rest (`others`), and asks `isReplacementChoiceOwed`.
//
// Board: p2 is active; p1, the affected player, controls the CR 614.9
// redirects Veteran Bodyguard and Personal Incarnation — pure recipient
// rewrites — plus whatever synthetic source a row adds.

import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { martyrsOfKorlis } from "../../cards/sets/atq/white.cards";
import {
    personalIncarnation,
    veteranBodyguard,
} from "../../cards/sets/lea/white.cards";
import type {
    CardDefinition,
    DamageEffectKind,
    ReplacementEventKind,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    collectReplacementCandidates,
    isReplacementChoiceOwed,
    type ReplacementCandidate,
} from "../replacements";
import type { GameState } from "../state";

const SYNTHETIC = {
    /** A continuous damage replacement with a rider ("other"). */
    rider: "test-choice-owed-rider",
    /** A continuous damage replacement nobody classified. */
    unclassified: "test-choice-owed-unclassified",
    /** A continuous CR 615 prevention replacement. */
    prevention: "test-choice-owed-prevention",
    /** Two lifegain replacements (a non-damage family). */
    lifeA: "test-choice-owed-life-a",
    lifeB: "test-choice-owed-life-b",
} as const;

function syntheticDef(
    id: string,
    eventKind: ReplacementEventKind,
    damageEffectKind?: DamageEffectKind
): CardDefinition {
    return {
        id,
        name: `Choice Owed ${id}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            {
                id: `${id}-effect`,
                oracleText: `Synthetic ${id}.`,
                eventKind,
                ...(damageEffectKind ? { damageEffectKind } : {}),
                appliesTo: () => true,
                replace: (event) => ({ kind: "modified", event }),
            },
        ],
    };
}

beforeAll(() => {
    registerTokenDefinition(syntheticDef(SYNTHETIC.rider, "damage", "other"));
    registerTokenDefinition(syntheticDef(SYNTHETIC.unclassified, "damage"));
    registerTokenDefinition(
        syntheticDef(SYNTHETIC.prevention, "damage", "prevention")
    );
    registerTokenDefinition(syntheticDef(SYNTHETIC.lifeA, "lifegain"));
    registerTokenDefinition(syntheticDef(SYNTHETIC.lifeB, "lifegain"));
});

/** p2 active; p1 controls the named permanents (instance id = the name). */
function board(p1Permanents: Record<string, string>): GameState {
    const battlefield = Object.entries(p1Permanents).map(([name, cardId]) =>
        makeInstance(cardId, { id: name, controllerId: "p1", ownerId: "p1" })
    );
    return makeState({
        players: [
            makePlayer("p1", { battlefield }),
            makePlayer("p2", { battlefield: [] }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
}

const REDIRECTS = {
    bodyguard: veteranBodyguard().id,
    incarnation: personalIncarnation().id,
};

/** A candidate's row label: the instance id of a CR 614 source, else its
 *  store (or `shield`) and slot. */
function label(c: ReplacementCandidate): string {
    switch (c.candidateClass) {
        case "replacement":
        case "draw-replacement":
            return c.source.id;
        case "draw-look":
            return `draw-look:${c.slot}`;
        case "source-prevention":
            return `shield:${c.slot}`;
        case "one-shot-replacement":
        case "target-prevention":
            return `${c.store}:${c.slot}`;
        case "destroy-shield":
            return `${c.shape}:${c.holder.id}`;
    }
}

/** Collects `kind`'s candidate set on `state` and asks the predicate with the
 *  labelled `choices` as the free-choice set and the rest as `others`. */
function owed(
    state: GameState,
    choices: readonly string[],
    kind: ReplacementEventKind = "damage"
): boolean {
    const all = collectReplacementCandidates(state, kind);
    const picked = all.filter((c) => choices.includes(label(c)));
    expect(picked.map(label).sort()).toEqual([...choices].sort());
    return isReplacementChoiceOwed(
        picked,
        all.filter((c) => !choices.includes(label(c)))
    );
}

describe("CR 616.1e auto-resolution — is a choice owed?", () => {
    describe("no choice to make", () => {
        it("an empty set is not owed", () => {
            expect(isReplacementChoiceOwed([], [])).toBe(false);
        });

        it("a single candidate is not owed, whatever its shape (CR 616.1 needs two or more)", () => {
            const state = board({ rider: SYNTHETIC.rider });
            expect(owed(state, ["rider"])).toBe(false);
        });
    });

    describe("provably commuting", () => {
        it("two source-scoped shields: either one ends the event, neither is spent", () => {
            const state = board({});
            state.sourcePreventionShields = [
                { sourceIds: ["src"] },
                { match: { colors: ["R"] } },
            ];
            expect(owed(state, ["shield:0", "shield:1"])).toBe(false);
        });

        it("a source-scoped shield and a CR 510.1c assignment restriction on the same list", () => {
            const state = board({});
            state.sourcePreventionShields = [
                { sourceIds: ["src"], combatOnly: true },
                { sourceIds: ["src"], combatOnly: true, assignsNone: true },
            ];
            expect(owed(state, ["shield:0", "shield:1"])).toBe(false);
        });
    });

    describe("consume vs redirect", () => {
        it("a shield that zeroes the event against a redirect is NOT owed", () => {
            const state = board({ bodyguard: REDIRECTS.bodyguard });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "bodyguard"])).toBe(false);
        });

        it("a shield against two redirects is NOT owed: every order ends with the shield", () => {
            const state = board({
                bodyguard: REDIRECTS.bodyguard,
                incarnation: REDIRECTS.incarnation,
            });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "bodyguard", "incarnation"])).toBe(
                false
            );
        });

        it("a redirect elsewhere on the board that does not apply now is harmless (CR 616.1f)", () => {
            const state = board({
                bodyguard: REDIRECTS.bodyguard,
                martyrs: martyrsOfKorlis().id,
            });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "bodyguard"])).toBe(false);
        });

        it("an unproven effect that could meet the redirected event makes it owed (CR 616.1f)", () => {
            const state = board({
                bodyguard: REDIRECTS.bodyguard,
                rider: SYNTHETIC.rider,
            });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "bodyguard"])).toBe(true);
        });

        it("a target-keyed shield waiting on another recipient makes it owed (CR 615, CR 616.1f)", () => {
            const state = board({ bodyguard: REDIRECTS.bodyguard });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            state.targetPreventionShields = [
                {
                    targetType: "permanent",
                    targetId: "bodyguard",
                    remaining: 2,
                    duration: { phase: "end-of-turn" },
                },
            ] as GameState["targetPreventionShields"];
            expect(owed(state, ["shield:0", "bodyguard"])).toBe(true);
        });
    });

    describe("provably diverging", () => {
        it("a source-scoped shield against Reverse Damage's prevent-and-gain-life is owed (PRD #2054)", () => {
            // Shield first: no damage, no life, Reverse Damage unspent.
            // Reverse Damage first: no damage, life gained, its shield spent.
            const state = board({});
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            state.damageRedirections = [
                {
                    kind: "prevent-from-source-gain-life",
                    sourceInstanceId: "src",
                    playerId: "p1",
                    duration: { phase: "end-of-turn" },
                },
            ];
            expect(owed(state, ["shield:0", "damageRedirections:0"])).toBe(
                true
            );
        });

        it("a source-scoped shield against a one-shot redirect is owed: only redirect-first spends it", () => {
            const state = board({ bodyguard: REDIRECTS.bodyguard });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            state.damageRedirections = [
                {
                    kind: "to-self-redirect-to-owner",
                    targetInstanceId: "bodyguard",
                    remaining: 1,
                    duration: { phase: "end-of-turn" },
                },
            ];
            expect(owed(state, ["shield:0", "damageRedirections:0"])).toBe(
                true
            );
        });

        it("two redirects with no shield are owed: where the damage lands depends on the order", () => {
            const state = board({
                bodyguard: REDIRECTS.bodyguard,
                incarnation: REDIRECTS.incarnation,
            });
            expect(owed(state, ["bodyguard", "incarnation"])).toBe(true);
        });

        it("a source-scoped shield against a continuous prevention replacement is owed", () => {
            const state = board({ prevention: SYNTHETIC.prevention });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "prevention"])).toBe(true);
        });
    });

    describe("total: unknown falls to owed, never silently auto-picked", () => {
        it("a replacement with a rider against a shield is owed", () => {
            const state = board({ rider: SYNTHETIC.rider });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "rider"])).toBe(true);
        });

        it("an unclassified damage replacement against a shield is owed", () => {
            const state = board({ unclassified: SYNTHETIC.unclassified });
            state.sourcePreventionShields = [{ sourceIds: ["src"] }];
            expect(owed(state, ["shield:0", "unclassified"])).toBe(true);
        });

        it("a non-damage family's pair is owed", () => {
            const state = board({
                lifeA: SYNTHETIC.lifeA,
                lifeB: SYNTHETIC.lifeB,
            });
            expect(owed(state, ["lifeA", "lifeB"], "lifegain")).toBe(true);
        });
    });
});
