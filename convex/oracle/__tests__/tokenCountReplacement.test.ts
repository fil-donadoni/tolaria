// The token-count replacement (CR 614.1a / 111.1), printed three ways:
//   "If one or more tokens would be created under your control, twice that
//   many of those tokens are created instead." (Adrix and Nev, Twincasters;
//   Exalted Sunborn; Elspeth, Storm Slayer)
//   "If an effect would create one or more tokens under your control, it
//   creates twice that many of those tokens instead." (Parallel Lives,
//   Anointed Procession, Doubling Season)
//   "If one or more tokens would be created, twice that many of those tokens
//   are created instead." (Primal Vigor — unscoped)
//
//  1. GOLDENS — real corpus rows, the whole Compiled Definition.
//  2. REFUSALS — the neighbours the anchored frames do not read.
//  3. ENGINE — the descriptor rebuilt by `expandDefinition` into a
//     `token-created` replacement at the `createTokenPermanents` chokepoint:
//     two doublers compound (CR 614.5), the "under your control" scope reads
//     the tokens' controller (CR 111.2), the unscoped form reads every one.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition, TokenSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { createTokenPermanents } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const SCOPED =
    "If one or more tokens would be created under your control, twice that many of those tokens are created instead.";
const EFFECT_SCOPED =
    "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.";
const UNSCOPED =
    "If one or more tokens would be created, twice that many of those tokens are created instead.";

const ADRIX_AND_NEV = oracleCard({
    oracleId: "12a6cad9-eb42-43bd-9e68-aaf862cd83db",
    name: "Adrix and Nev, Twincasters",
    manaCost: "{2}{G}{U}",
    typeLine: "Legendary Creature — Merfolk Wizard",
    oracleText: `Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)\n${SCOPED}`,
    power: "2",
    toughness: "2",
});

const ANOINTED_PROCESSION = oracleCard({
    oracleId: "7246d45b-2185-4cdd-981b-5419b7d52bce",
    name: "Anointed Procession",
    manaCost: "{3}{W}",
    typeLine: "Enchantment",
    oracleText: EFFECT_SCOPED,
    power: undefined,
    toughness: undefined,
});

const PRIMAL_VIGOR = oracleCard({
    oracleId: "c665544f-557b-4631-a1dc-39571470ca2e",
    name: "Primal Vigor",
    manaCost: "{4}{G}",
    typeLine: "Enchantment",
    oracleText: `${UNSCOPED}\nIf one or more +1/+1 counters would be put on a creature, twice that many +1/+1 counters are put on that creature instead.`,
    power: undefined,
    toughness: undefined,
});

describe("the token-count replacement compiles (CR 614.1a / 111.1)", () => {
    it('golden: Adrix and Nev — "tokens would be created under your control"', () => {
        const outcome = compileCard(ADRIX_AND_NEV);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Adrix and Nev, Twincasters",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Merfolk", "Wizard"],
                manaCost: { X: 2, U: 1, G: 1 },
                power: 2,
                toughness: 2,
                oracleText: ADRIX_AND_NEV.oracleText,
                staticAbilities: ["ward {2}"],
                compiledReplacements: [
                    {
                        kind: "token-count",
                        id: "adrix-and-nev-twincasters-token-count",
                        oracleText: SCOPED,
                        controller: "you",
                        outcome: { kind: "multiply-count", factor: 2 },
                    },
                ],
            })
        );
    });

    it('golden: Anointed Procession — "an effect would create one or more tokens under your control"', () => {
        const outcome = compileCard(ANOINTED_PROCESSION);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Anointed Procession",
                types: ["Enchantment"],
                manaCost: { X: 3, W: 1 },
                oracleText: EFFECT_SCOPED,
                compiledReplacements: [
                    {
                        kind: "token-count",
                        id: "anointed-procession-token-count",
                        oracleText: EFFECT_SCOPED,
                        controller: "you",
                        outcome: { kind: "multiply-count", factor: 2 },
                    },
                ],
            })
        );
    });

    it("Primal Vigor: the unscoped token line is read, its only gap is the counter line", () => {
        const outcome = compileCard(PRIMAL_VIGOR);
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((g) => g.line)).toEqual([
            "If one or more +1/+1 counters would be put on a creature, twice that many +1/+1 counters are put on that creature instead.",
        ]);
    });
});

describe("the token-count frames refuse their neighbours (fail-closed)", () => {
    const REFUSED: readonly [string, string][] = [
        [
            "a duration (a resolving effect, not a static)",
            "Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.",
        ],
        [
            "a token filter",
            "If one or more creature tokens would be created under your control, twice that many of those tokens are created instead.",
        ],
        [
            "another controller scope",
            "If one or more tokens would be created under an opponent's control, twice that many of those tokens are created instead.",
        ],
        [
            "an additive rewrite",
            "If one or more tokens would be created under your control, those tokens plus an additional 1/1 green Squirrel creature token are created instead.",
        ],
        [
            "the older printing without its controller scope",
            "If an effect would create one or more tokens, it creates twice that many of those tokens instead.",
        ],
        [
            "a factor other than twice",
            "If one or more tokens would be created under your control, three times that many of those tokens are created instead.",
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

describe("the rebuilt token-count replacement at the creation chokepoint (CR 614.1a / 111.2)", () => {
    function compiled(name: string, oracleText: string): CardDefinition {
        const outcome = compileCard(
            oracleCard({
                name,
                manaCost: "{3}{G}",
                typeLine: "Enchantment",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state !== "ready")
            throw new Error(`${name} ${outcome.state}`);
        return {
            ...outcome.definition,
            id: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
            rarity: "rare",
        } as CardDefinition;
    }

    const SCOPED_DOUBLER = compiled("Scoped Doubler Probe", SCOPED);
    const EFFECT_DOUBLER = compiled("Effect Doubler Probe", EFFECT_SCOPED);
    const UNSCOPED_DOUBLER = compiled("Unscoped Doubler Probe", UNSCOPED);

    const SOLDIER: TokenSpec = {
        name: "Soldier",
        types: ["Creature"],
        subtypes: ["Soldier"],
        colors: ["W"],
        power: 1,
        toughness: 1,
    };

    /** Tokens created for `p1` and for `p2` (`count` each) with `defs` on
     *  `p1`'s battlefield. */
    function created(
        defs: readonly CardDefinition[],
        count: number
    ): { mine: number; theirs: number } {
        const run = () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: defs.map((def, i) =>
                            makeInstance(def.id, {
                                id: `doubler-${i}`,
                                controllerId: "p1",
                                ownerId: "p1",
                            })
                        ),
                    }),
                    makePlayer("p2"),
                ],
            });
            return {
                mine: createTokenPermanents(state, SOLDIER, "p1", count).length,
                theirs: createTokenPermanents(state, SOLDIER, "p2", count)
                    .length,
            };
        };
        return defs.reduceRight<() => { mine: number; theirs: number }>(
            (inner, def) => () =>
                withTemporaryDefinition(expandDefinition(def), inner),
            run
        )();
    }

    it("expandDefinition rebuilds the descriptor and drops the field", () => {
        const expanded = expandDefinition(SCOPED_DOUBLER);
        expect(expanded.compiledReplacements).toBeUndefined();
        expect(
            expanded.replacementEffects?.map((r) => [r.id, r.eventKind])
        ).toEqual([["scoped-doubler-probe-token-count", "token-created"]]);
    });

    it("one scoped doubler: my creation doubles, an opponent's is untouched", () => {
        expect(created([SCOPED_DOUBLER], 2)).toEqual({ mine: 4, theirs: 2 });
        expect(created([EFFECT_DOUBLER], 1)).toEqual({ mine: 2, theirs: 1 });
    });

    it("two compiled doublers compound: ×4, not ×3 (CR 614.5)", () => {
        expect(created([SCOPED_DOUBLER, EFFECT_DOUBLER], 1)).toEqual({
            mine: 4,
            theirs: 1,
        });
    });

    it("the unscoped form doubles every player's creation", () => {
        expect(created([UNSCOPED_DOUBLER], 1)).toEqual({ mine: 2, theirs: 2 });
    });
});
