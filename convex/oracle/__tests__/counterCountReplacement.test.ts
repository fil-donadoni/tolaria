// The counter-count replacement (CR 614.1a / 122.6):
//   "If one or more +1/+1 counters would be put on a creature you control,
//   that many plus one +1/+1 counters are put on it instead." (Hardened
//   Scales; Michelangelo, Weirdness to 11; Yoshimaru, Beloved Companion; High
//   Score)
//
//  1. GOLDENS — real corpus rows, the whole Compiled Definition.
//  2. REFUSALS — the neighbours the anchored frame does not read.
//  3. ENGINE — the descriptor rebuilt by `expandDefinition` into a
//     `counter-placed` replacement at the counter chokepoints: a placement on
//     a creature its controller controls gains one, an opponent's creature,
//     a non-creature and another counter type are untouched, two sources add
//     (CR 614.5: one opportunity each), and a creature ENTERING with counters
//     gains one too (CR 122.6).

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition, TokenSpec } from "../../cards/types";
import { makePlayer, makeState } from "../../cards/__tests__/setup.helper";
import type { CardInstanceState } from "../../gre/state";
import { addCounterToCard, createTokenPermanents } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const PLUS_ONE =
    "If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.";

const HARDENED_SCALES = oracleCard({
    oracleId: "a1f3da21-af6d-450e-bf0b-985d158418e6",
    name: "Hardened Scales",
    manaCost: "{G}",
    typeLine: "Enchantment",
    oracleText: PLUS_ONE,
    power: undefined,
    toughness: undefined,
});

describe("the counter-count replacement compiles (CR 614.1a / 122.6)", () => {
    it('golden: Hardened Scales — "that many plus one +1/+1 counters"', () => {
        const outcome = compileCard(HARDENED_SCALES);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Hardened Scales",
                types: ["Enchantment"],
                manaCost: { G: 1 },
                oracleText: PLUS_ONE,
                compiledReplacements: [
                    {
                        kind: "counter-count",
                        id: "hardened-scales-counter-count",
                        oracleText: PLUS_ONE,
                        counterType: "+1/+1",
                        controller: "you",
                        outcome: { kind: "modify-count", delta: 1 },
                    },
                ],
            })
        );
    });
});

describe("the counter-count frame refuses its neighbours (fail-closed)", () => {
    const REFUSED: readonly [string, string][] = [
        [
            'another arithmetic ("twice that many", Corpsejack Menace)',
            "If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.",
        ],
        [
            "another addend",
            "If one or more +1/+1 counters would be put on a creature you control, that many plus two +1/+1 counters are put on it instead.",
        ],
        [
            "another counter type",
            "If one or more -1/-1 counters would be put on a creature you control, that many plus one -1/-1 counters are put on it instead.",
        ],
        [
            "any counter",
            "If one or more counters would be put on a creature you control, that many plus one of each of those kinds of counters are put on it instead.",
        ],
        [
            "an unscoped creature",
            "If one or more +1/+1 counters would be put on a creature, that many plus one +1/+1 counters are put on it instead.",
        ],
        [
            "another object",
            "If one or more +1/+1 counters would be put on a permanent you control, that many plus one +1/+1 counters are put on it instead.",
        ],
        [
            'another pronoun ("that creature", Conclave Mentor — its own gap)',
            "If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on that creature instead.",
        ],
        [
            "a duration (a resolving effect, not a static)",
            "Until end of turn, if one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.",
        ],
    ];
    for (const [why, text] of REFUSED)
        it(`refuses ${why}`, () => {
            expect(
                compileCard(
                    oracleCard({
                        name: "Test Card",
                        typeLine: "Enchantment",
                        oracleText: text,
                        power: undefined,
                        toughness: undefined,
                    })
                ).state
            ).toBe("unparsed");
        });
});

describe("the rebuilt counter-count replacement at the counter chokepoints (CR 614.1a / 122.6)", () => {
    function compiled(name: string): CardDefinition {
        const outcome = compileCard(
            oracleCard({
                name,
                manaCost: "{G}",
                typeLine: "Enchantment",
                oracleText: PLUS_ONE,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state !== "ready")
            throw new Error(`${name} ${outcome.state}`);
        return {
            ...outcome.definition,
            id: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
            rarity: "common",
        } as CardDefinition;
    }

    const SCALES = compiled("Counter Count Probe");
    const SECOND_SCALES = compiled("Second Counter Count Probe");
    const BEAR: CardDefinition = {
        id: "test-counter-count-bear",
        name: "Test Counter Count Bear",
        rarity: "common",
        types: ["Creature"],
        subtypes: ["Bear"],
        power: 2,
        toughness: 2,
    };
    const ROCK: CardDefinition = {
        id: "test-counter-count-rock",
        name: "Test Counter Count Rock",
        rarity: "common",
        types: ["Artifact"],
    };

    function permanent(
        def: CardDefinition,
        id: string,
        controllerId: string
    ): CardInstanceState {
        return {
            id,
            card: { id: def.id },
            types: def.types,
            subtypes: def.subtypes ?? [],
            power: def.power,
            toughness: def.toughness,
            staticAbilities: [],
            controllerId,
            ownerId: controllerId,
            zone: "battlefield",
            isTapped: false,
        };
    }

    /** Runs `body` with `sources` (each on p1's battlefield) and the probe
     *  bodies registered. */
    function withSources<T>(
        sources: readonly CardDefinition[],
        body: (state: ReturnType<typeof makeState>) => T
    ): T {
        const run = () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            ...sources.map((def, i) =>
                                permanent(def, `source-${i}`, "p1")
                            ),
                            permanent(BEAR, "my-bear", "p1"),
                            permanent(ROCK, "my-rock", "p1"),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [permanent(BEAR, "their-bear", "p2")],
                    }),
                ],
            });
            return body(state);
        };
        return [...sources, BEAR, ROCK].reduceRight<() => T>(
            (inner, def) => () =>
                withTemporaryDefinition(expandDefinition(def), inner),
            run
        )();
    }

    function card(
        state: ReturnType<typeof makeState>,
        id: string
    ): CardInstanceState {
        for (const player of state.players) {
            const found = player.battlefield.find((c) => c.id === id);
            if (found !== undefined) return found;
        }
        throw new Error(`no ${id}`);
    }

    it("expandDefinition rebuilds the descriptor and drops the field", () => {
        const expanded = expandDefinition(SCALES);
        expect(expanded.compiledReplacements).toBeUndefined();
        expect(
            expanded.replacementEffects?.map((r) => [r.id, r.eventKind])
        ).toEqual([["counter-count-probe-counter-count", "counter-placed"]]);
    });

    it("a +1/+1 placement on my creature gains one; an opponent's is untouched", () => {
        withSources([SCALES], (state) => {
            expect(
                addCounterToCard(state, card(state, "my-bear"), "+1/+1", 2)
            ).toBe(3);
            expect(card(state, "my-bear").counters).toEqual({ "+1/+1": 3 });
            expect(
                addCounterToCard(state, card(state, "their-bear"), "+1/+1", 2)
            ).toBe(2);
        });
    });

    it("another counter type and a non-creature are untouched", () => {
        withSources([SCALES], (state) => {
            expect(
                addCounterToCard(state, card(state, "my-bear"), "-1/-1", 1)
            ).toBe(1);
            expect(
                addCounterToCard(state, card(state, "my-rock"), "+1/+1", 1)
            ).toBe(1);
        });
    });

    it("two sources each add one (CR 614.5: one opportunity each)", () => {
        withSources([SCALES, SECOND_SCALES], (state) => {
            expect(
                addCounterToCard(state, card(state, "my-bear"), "+1/+1", 1)
            ).toBe(3);
        });
    });

    it("a creature entering with +1/+1 counters gains one (CR 122.6)", () => {
        const incubated: TokenSpec = {
            name: "Soldier",
            types: ["Creature"],
            subtypes: ["Soldier"],
            colors: ["W"],
            power: 1,
            toughness: 1,
            entersWith: { counters: [{ type: "+1/+1", count: 2 }] },
        };
        withSources([SCALES], (state) => {
            const [id] = createTokenPermanents(state, incubated, "p1", 1);
            expect(card(state, id!).counters).toEqual({ "+1/+1": 3 });
        });
    });
});
