// Counters on an own permanent picked as the effect applies: "Put a <kind>
// counter on a creature you control" (CR 608.2d + CR 122.1) — the
// `spell › effect clause › a creature you control` Grammar Gap.
//
//  1. GOLDENS — Blood Curdle and Humiliate (their GOLDEN_FIXTURES rows,
//     which clear the `forEach` over the pick's bound result, first and
//     second bind) and Choking Miasma (the same sentence behind a kicker
//     gate) compiled whole, all `ready`.
//  2. BEHAVIOUR — Blood Curdle through the interpreter and the real submit
//     seam: the caster picks among THEIR OWN creatures only, and the counter
//     lands on the one picked.
//  3. REFUSALS — the neighbours the reader must NOT take: two permanents, an
//     opponent's creature, another verb on the same phrase, and Season of
//     Gathering's "It gains …" naming the pick (a referent no sentence binds).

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
import { eligibleZonePickCards } from "../../gre/zonePickEligibility";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function spell(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
): OracleCard {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const BLOOD_CURDLE = GOLDEN_FIXTURES.find(
    (fixture) => fixture.card.name === "Blood Curdle"
)!;

const CHOKING_MIASMA_TEXT =
    "Kicker {G} (You may pay an additional {G} as you cast this spell.)\nIf this spell was kicked, put a +1/+1 counter on a creature you control.\nAll creatures get -2/-2 until end of turn.";

describe("counters on an own permanent — goldens (CR 608.2d, CR 122.1)", () => {
    it("Blood Curdle compiles whole to its GOLDEN_FIXTURES row, ready", () => {
        const outcome = compileCard(BLOOD_CURDLE.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(BLOOD_CURDLE.expected)
        );
    });

    it("Humiliate compiles whole to its GOLDEN_FIXTURES row, ready: the pick is the script's second", () => {
        const humiliate = GOLDEN_FIXTURES.find(
            (fixture) => fixture.card.name === "Humiliate"
        )!;
        const outcome = compileCard(humiliate.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(humiliate.expected)
        );
    });

    it("Choking Miasma: the pick and its counter sit behind the kicker gate", () => {
        const outcome = compileCard(
            spell("Choking Miasma", "{1}{B}{B}", "Sorcery", CHOKING_MIASMA_TEXT)
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Choking Miasma",
                types: ["Sorcery"],
                manaCost: { X: 1, B: 2 },
                oracleText: CHOKING_MIASMA_TEXT,
                kickers: [
                    {
                        id: "kicker",
                        description: "Kicker {G}",
                        mana: { G: 1 },
                    },
                ],
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: { kickerCount: true },
                            op: "ge",
                            right: 1,
                        },
                        then: [
                            {
                                op: "choice",
                                kind: "choose-permanents",
                                player: "controller",
                                zone: "battlefield",
                                filter: { type: "Creature" },
                                count: 1,
                                prompt: "Put a +1/+1 counter on a creature you control.",
                                bind: "$chosen1",
                            },
                            {
                                op: "forEach",
                                select: { set: "bound", ref: "$chosen1" },
                                effects: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        target: { ref: "$each" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            filter: { type: "Creature" },
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$each" },
                                power: -2,
                                toughness: -2,
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("counters on an own permanent — behaviour through the interpreter (CR 608.2d)", () => {
    it("Blood Curdle: the caster picks one of their own creatures, and the counter lands on it", () => {
        const outcome = compileCard(BLOOD_CURDLE.card);
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const definition = {
            ...outcome.definition,
            id: "test-13464-blood-curdle",
            rarity: "common",
        } as unknown as CardDefinition;
        const bears = getCardByName("Grizzly Bears").id;
        const bear = (id: string, owner: string) =>
            makeInstance(bears, { id, controllerId: owner, ownerId: owner });
        withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [bear("own-a", "p1"), bear("own-b", "p1")],
                    }),
                    makePlayer("p2", {
                        battlefield: [bear("opp-a", "p2"), bear("opp-b", "p2")],
                    }),
                ],
            });
            pushSpell(state, definition.id, "p1", [
                { type: "permanent", id: "opp-a" },
            ]);
            expect(resolveTopOfStack(state)).toBeNull();
            const pick = state.pendingChoices![0]!;
            expect(pick.playerId).toBe("p1");
            expect(
                eligibleZonePickCards(state, pick)
                    .map((c) => c.id)
                    .sort()
            ).toEqual(["own-a", "own-b"]);
            submitChoice(state, ["own-b"]);
            const [mine, theirs] = state.players;
            expect(theirs!.graveyard.map((c) => c.id)).toEqual(["opp-a"]);
            const picked = mine!.battlefield.find((c) => c.id === "own-b");
            const other = mine!.battlefield.find((c) => c.id === "own-a");
            expect(picked?.counters?.menace).toBe(1);
            expect(other?.counters?.menace).toBeUndefined();
            expect(state.stack).toHaveLength(0);
        });
    });
});

describe("counters on an own permanent — the reader is fail-closed", () => {
    it.each([
        [
            "two permanents",
            "Put a +1/+1 counter on each of two creatures you control.",
        ],
        [
            "an opponent's creature",
            "Put a +1/+1 counter on a creature an opponent controls.",
        ],
        ["another verb on the same phrase", "Destroy a creature you control."],
        [
            'Season of Gathering\'s "It" naming the pick',
            "Put a +1/+1 counter on a creature you control. It gains vigilance and trample until end of turn.",
        ],
    ])("%s is not read", (_label, oracleText) => {
        expect(
            compileCard(spell("Probe", "{1}{G}", "Sorcery", oracleText)).state
        ).toBe("unparsed");
    });
});
