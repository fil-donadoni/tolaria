// DSL-derived ability-script valuation — the `zone`-aware self-bounce fix
// (issue #1964). `opValuers.bot.test.ts` pins the Op-level sign (a bare
// `{ ref: "$source" }` selector on a `moveZone → hand` scores as a self-cost);
// this file pins the ABILITY-level gate around it that keeps the fix from
// over-firing: a `zone: "graveyard"` triggered ability's `$source` denotes a
// GRAVEYARD card, not a battlefield permanent, so the identical Op shape
// there is card advantage (regrowth), never a cost. `dslAbilityScriptOpValue`
// (`cardScriptValue.ts`) is the only place both pieces of context — the
// Op tree AND the enclosing ability's `zone` — are visible together, so this
// is the layer that has to prove the gate, not `opValuers.bot.test.ts` alone.

import { describe, it, expect } from "vitest";
import type {
    ExpandedCardDefinition,
    ActivatedAbility,
    TriggeredAbility,
} from "../../../cards/types";
import { masterOfDeath } from "../../../cards/sets/mh2/index.cards";
import { expandCompiledTriggers } from "../../../cards/compiledTriggers";
import { whiteout } from "../../../cards/sets/ice/index.cards";
import {
    dslAbilityScriptOpValue,
    dslRealizedAbilityScriptValue,
    dslSpellScriptValue,
} from "../cardScriptValue";
import { getCardByName, getDefinition } from "../../../cards";
import { creatureValueRaw } from "../../creatureBody";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { contextFreeGrounding } from "../grounding";

/** A minimal card carrying exactly ONE triggered ability, so the ability's
 *  own script value is the WHOLE result (no other ability's contribution to
 *  disentangle) — mirrors `triggerGate.bot.test.ts`'s own `defWith` helper. */
function defWith(ability: TriggeredAbility): ExpandedCardDefinition {
    return {
        id: "test-zone-card",
        name: "Test Zone Card",
        manaCost: { generic: 2 },
        types: ["Creature"],
        triggeredAbilities: [ability],
    } as ExpandedCardDefinition;
}

const selfBounceToHand: TriggeredAbility["effects"] = [
    { op: "moveZone", target: { ref: "$source" }, to: "hand" },
];

describe("dslAbilityScriptOpValue — zone-aware self-bounce (issue #1964)", () => {
    it("a BATTLEFIELD-zoned ability's $source -> hand is a self-cost", () => {
        const def = defWith({
            id: "t",
            oracleText: "t",
            event: "CREATURE_DIED",
            matches: () => true,
            // No `zone` — defaults to battlefield (the overwhelming common
            // case: every ActivatedAbility and most TriggeredAbility rows).
            effects: selfBounceToHand,
        });
        const v = dslAbilityScriptOpValue(def);
        expect(v?.points).toBeLessThan(0);
        expect(v?.tags).toContain("self-cost");
    });

    it("a GRAVEYARD-zoned ability's $source -> hand is card advantage, NOT a self-cost (Master of Death shape)", () => {
        const def = defWith({
            id: "t",
            oracleText: "t",
            event: "PHASE_BEGIN",
            zone: "graveyard",
            matches: () => true,
            effects: selfBounceToHand,
        });
        const v = dslAbilityScriptOpValue(def);
        expect(v?.points).toBeGreaterThan(0);
        expect(v?.tags).not.toContain("self-cost");
    });

    it("Master of Death's real upkeep-return ability scores its own graveyard->hand move positively", () => {
        // The card authors Trigger Descriptors (ADR 0182): read the
        // ability the expansion seam builds from them.
        const upkeepReturn = expandCompiledTriggers(
            masterOfDeath()
        ).triggeredAbilities!.find(
            (t) => t.id === "master-of-death-upkeep-return"
        )!;
        expect(upkeepReturn.zone).toBe("graveyard");
        const def = defWith(upkeepReturn);
        const v = dslAbilityScriptOpValue(def);
        // `mayPay` + `if` wrap the move, but the walker's context-free
        // grounding takes the "effect happens" branch — the `moveZone`
        // inside is what must NOT be swept into the self-cost branch.
        expect(v?.points).toBeGreaterThan(0);
        expect(v?.tags).not.toContain("self-cost");
    });

    /** A minimal card carrying exactly ONE activated ability, so the
     *  ability's own script value is the WHOLE result — the ACTIVATED-
     *  ability sibling of `defWith` above. */
    function defWithActivated(
        ability: ActivatedAbility
    ): ExpandedCardDefinition {
        return {
            id: "test-zone-activated-card",
            name: "Test Zone Activated Card",
            manaCost: { generic: 2 },
            types: ["Creature"],
            activatedAbilities: [ability],
        } as ExpandedCardDefinition;
    }

    it("an `activateFromGraveyard` ActivatedAbility's $source -> hand is card advantage, NOT a self-cost (Whiteout shape, review round 1 regression)", () => {
        const def = defWithActivated({
            id: "t",
            oracleText: "t",
            cost: {},
            useStack: true,
            activateFromGraveyard: true,
            effects: selfBounceToHand,
        });
        const v = dslAbilityScriptOpValue(def);
        expect(v?.points).toBeGreaterThan(0);
        expect(v?.tags).not.toContain("self-cost");
    });

    it("Whiteout's real graveyard-return activated ability scores its own graveyard->hand move positively", () => {
        const whiteoutReturn = whiteout().activatedAbilities!.find(
            (a) => a.id === "whiteout-return"
        )!;
        expect(whiteoutReturn.activateFromGraveyard).toBe(true);
        const def = defWithActivated(whiteoutReturn);
        const v = dslAbilityScriptOpValue(def);
        expect(v?.points).toBeGreaterThan(0);
        expect(v?.tags).not.toContain("self-cost");
    });
});

// A utility creature's worth in play is its body plus what its abilities can
// do (issue #13231): the owner's comparisons, stronger first, on the in-play
// reading the Evaluation and the `cheat` payoff's strength both take — the
// body (`creatureValueRaw`) and the realized ability scripts.
describe("in-play worth of a utility creature's abilities", () => {
    const ctx = contextFreeGrounding(DEFAULT_EVAL_WEIGHTS.latent);
    const def = (name: string) => getDefinition(getCardByName(name).id);
    const abilities = (name: string) =>
        dslRealizedAbilityScriptValue(def(name), ctx);
    const inPlay = (name: string) => {
        const d = def(name);
        return (
            creatureValueRaw(
                d.power ?? 0,
                d.toughness ?? 0,
                d.staticAbilities ?? []
            ) + abilities(name)
        );
    };

    // CR 702.16b/e/f — protection stops targeting and damage from the quality
    // AND blockers of it: a protective grant outweighs a one-turn haste grant.
    for (const [stronger, weaker] of [
        ["Mother of Runes", "Hill Giant"],
        ["Mother of Runes", "Bloodlust Inciter"],
        // Putting an Equipment from hand onto the battlefield saves its cast.
        ["Stoneforge Mystic", "Grizzly Bears"],
    ]) {
        it(`${stronger} is worth more in play than ${weaker}`, () => {
            expect(inPlay(stronger)).toBeGreaterThan(inPlay(weaker));
        });
    }

    // CR 701.21a — the swap sacrifices one artifact for a card put back.
    it("a sacrifice-and-return swap is worth more than nothing", () => {
        expect(abilities("Goblin Welder")).toBeGreaterThan(0);
    });

    // ADR 0151 — "each player may put …" has no fixed sign: whom it favours
    // is the board's, so the context-free reading takes neither side.
    it("a permanent every player may put from hand reads nothing", () => {
        expect(dslSpellScriptValue(def("Show and Tell"))).toBe(0);
    });

    // CR 701.23a — a search picks the card it finds.
    it("a search of the library is worth more than nothing", () => {
        expect(abilities("Elvish Reclaimer")).toBeGreaterThan(0);
    });
});
