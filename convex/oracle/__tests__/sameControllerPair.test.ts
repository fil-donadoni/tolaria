// Same-controller pair: "Choose two target creatures controlled by the same
// player." and the sentence naming the pair's fate (CR 601.2c + CR 608.2d;
// issue #4594).
//
//  1. GOLDENS — the three printed fates, compiled whole: the controller
//     sacrifices one (Incriminate), sacrifices one and the other is bounced
//     (Barrin's Spite), the caster exiles one and counters the other
//     (Cannibalize). Barrin's Spite and Cannibalize are also
//     `GOLDEN_FIXTURES` rows (their choice-bound Ops are smoke skips); here
//     all three must reach `ready`.
//  2. BEHAVIOUR — Cannibalize through the interpreter and the real submit
//     seam: the caster picks among the OPPONENT's two creatures, so the pick
//     reads their battlefield (`zoneOwnerId`), not the chooser's.
//  3. REFUSALS — the fold is fail-closed: the head without a fate, a fate
//     without the head, and the sacrifice of "one of them" whose other is
//     never named.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function sorcery(name: string, manaCost: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost,
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome;
}

const PAIR = { type: "Creature", count: 2, sameController: true };
const HEAD = "Choose two target creatures controlled by the same player.";
const INCRIMINATE = `${HEAD} That player sacrifices one of them of their choice.`;
const BARRINS_SPITE = `${HEAD} Their controller chooses and sacrifices one of them. Return the other to its owner's hand.`;
const CANNIBALIZE = `${HEAD} Exile one of those creatures and put two +1/+1 counters on the other.`;

describe("same-controller pair — goldens (CR 601.2c, CR 608.2d)", () => {
    it("Incriminate: the pair's controller sacrifices the one they pick (CR 701.21a)", () => {
        const outcome = compiled(sorcery("Incriminate", "{1}{B}", INCRIMINATE));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Incriminate",
                types: ["Sorcery"],
                manaCost: { X: 1, B: 1 },
                oracleText: INCRIMINATE,
                targetRequirement: PAIR,
                effects: [
                    {
                        op: "choice",
                        kind: "sacrifice-permanents",
                        player: { controllerOf: { target: 0 } },
                        zone: "battlefield",
                        candidates: [{ target: 0 }, { target: 1 }],
                        count: 1,
                        prompt: "Choose which of the two creatures to sacrifice",
                        bind: "$sacrificed",
                    },
                    { op: "sacrifice", permanents: { ref: "$sacrificed" } },
                ],
            })
        );
    });

    it("Barrin's Spite: the other one returns to its owner's hand (CR 400.3)", () => {
        const outcome = compiled(
            sorcery("Barrin's Spite", "{2}{U}{B}", BARRINS_SPITE)
        );
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Barrin's Spite",
                types: ["Sorcery"],
                manaCost: { X: 2, U: 1, B: 1 },
                oracleText: BARRINS_SPITE,
                targetRequirement: PAIR,
                effects: [
                    {
                        op: "choice",
                        kind: "sacrifice-permanents",
                        player: { controllerOf: { target: 0 } },
                        zone: "battlefield",
                        candidates: [{ target: 0 }, { target: 1 }],
                        count: 1,
                        prompt: "Choose which of the two creatures to sacrifice",
                        bind: "$sacrificed",
                        bindOther: "$spared",
                    },
                    { op: "sacrifice", permanents: { ref: "$sacrificed" } },
                    { op: "moveZone", target: { ref: "$spared" }, to: "hand" },
                ],
            })
        );
    });

    it("Cannibalize: the caster exiles one and counters the other (CR 701.13a, CR 122.1)", () => {
        const outcome = compiled(sorcery("Cannibalize", "{1}{B}", CANNIBALIZE));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Cannibalize",
                types: ["Sorcery"],
                manaCost: { X: 1, B: 1 },
                oracleText: CANNIBALIZE,
                targetRequirement: PAIR,
                effects: [
                    {
                        op: "choice",
                        kind: "choose-permanents",
                        player: "controller",
                        zone: "battlefield",
                        zoneOwnerId: { controllerOf: { target: 0 } },
                        candidates: [{ target: 0 }, { target: 1 }],
                        count: 1,
                        prompt: "Choose which of the two creatures to exile",
                        bind: "$exiled",
                        bindOther: "$other",
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: "$exiled" },
                        effects: [{ op: "exile", target: { ref: "$each" } }],
                    },
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { ref: "$other" },
                        count: 2,
                    },
                ],
            })
        );
    });
});

describe("same-controller pair — behaviour through the interpreter (CR 608.2d)", () => {
    it("Cannibalize: the caster picks the opponent's creature to exile; the other gets the counters", () => {
        const definition = {
            ...compiled(sorcery("Cannibalize", "{1}{B}", CANNIBALIZE))
                .definition,
            id: "test-4594-cannibalize",
            rarity: "common",
        } as unknown as CardDefinition;
        const bears = getCardByName("Grizzly Bears").id;
        withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(bears, {
                                id: "cz-a",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                            makeInstance(bears, {
                                id: "cz-b",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                        ],
                    }),
                ],
            });
            pushSpell(state, definition.id, "p1", [
                { type: "permanent", id: "cz-a" },
                { type: "permanent", id: "cz-b" },
            ]);
            expect(resolveTopOfStack(state)).toBeNull();
            const head = state.pendingChoices![0]!;
            expect(head.playerId).toBe("p1"); // the caster chooses
            expect(head.candidateIds?.slice().sort()).toEqual(["cz-a", "cz-b"]);
            submitChoice(state, ["cz-a"]);
            const opponent = state.players[1]!;
            expect(opponent.exile.map((c) => c.id)).toEqual(["cz-a"]);
            const other = opponent.battlefield.find((c) => c.id === "cz-b");
            expect(other?.counters?.["+1/+1"]).toBe(2);
            expect(state.stack).toHaveLength(0);
        });
    });
});

describe("same-controller pair — the fold is fail-closed", () => {
    it.each([
        ["the head with no fate", HEAD],
        [
            "a fate with no head",
            "That player sacrifices one of them of their choice.",
        ],
        [
            "a sacrifice of one of them whose other is never named",
            `${HEAD} Their controller chooses and sacrifices one of them.`,
        ],
    ])("%s is not read", (_label, oracleText) => {
        expect(compileCard(sorcery("Probe", "{1}{B}", oracleText)).state).toBe(
            "unparsed"
        );
    });
});
