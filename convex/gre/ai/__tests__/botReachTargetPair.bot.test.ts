// Bot-play sweep — a spell that announces two hostile creature targets needs
// two opposing bodies to aim at. The position seeds each side one plain
// creature and one colourless artifact creature, so a "destroy two target
// creatures unless either is a colour the other isn't" sorcery could only
// pair the opponent's body with the holder's own (the one same-coloured pair)
// or two colourless bodies, one of them the holder's: the Bot rightly held
// it, and the verdict read `never-chosen` about a position that never posed
// the removal. The pose seats one more copy of the opponent's plain body per
// extra target. Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type {
    CardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

const NONBLACK_PAIR: TargetRequirement = {
    type: "Creature",
    count: 2,
    excludeColors: "B",
};

const DESTROY_IF_SAME_COLORS: EffectOp = {
    op: "if",
    predicate: { sameColors: { target: 0 }, with: { target: 1 } },
    then: [
        { op: "destroy", target: { target: 0 }, cantBeRegenerated: true },
        { op: "destroy", target: { target: 1 }, cantBeRegenerated: true },
    ],
} as EffectOp;

function sorcery(
    effects: EffectOp[],
    targetRequirement: TargetRequirement = NONBLACK_PAIR
): CardDefinition {
    return {
        id: "probe-target-pair",
        name: "Target Pair Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { X: 4, B: 1 },
        types: ["Sorcery"],
        targetRequirement,
        effects,
    } as CardDefinition;
}

/** The names of the cards the spec seats on the opponent's battlefield. */
const opposingBattlefield = (def: CardDefinition): string[] =>
    botReachSpec(def).cards.flatMap((c) =>
        c.owner === "opp" && c.zone === "battlefield"
            ? Array<string>(c.count ?? 1).fill(c.name)
            : []
    );

const BASE_OPPOSING = opposingBattlefield(sorcery([]));

describe("botReachSpec — a hostile pair of creature targets poses two opposing bodies", () => {
    it("seats one more opposing creature for a destroy of two targets", () => {
        expect(
            opposingBattlefield(sorcery([DESTROY_IF_SAME_COLORS])).sort()
        ).toEqual(BASE_OPPOSING.concat("Grizzly Bears").sort());
    });

    it("seats nothing more for a single hostile target", () => {
        expect(
            opposingBattlefield(
                sorcery([DESTROY_IF_SAME_COLORS], {
                    type: "Creature",
                    count: 1,
                })
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a pair the spell helps", () => {
        expect(
            opposingBattlefield(
                sorcery([
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { target: 0 },
                        count: 1,
                    },
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        target: { target: 1 },
                        count: 1,
                    },
                ] as EffectOp[])
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a pair the holder controls", () => {
        expect(
            opposingBattlefield(
                sorcery([DESTROY_IF_SAME_COLORS], {
                    ...NONBLACK_PAIR,
                    controller: "you",
                })
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a range count (up to two may announce one)", () => {
        expect(
            opposingBattlefield(
                sorcery([DESTROY_IF_SAME_COLORS], {
                    ...NONBLACK_PAIR,
                    count: { min: 0, max: 2 },
                })
            )
        ).toEqual(BASE_OPPOSING);
    });
});

describe("playBotReach — destroy two creatures of the same colours", () => {
    it("plays it once the opponent holds two same-coloured bodies", () => {
        const def = sorcery([DESTROY_IF_SAME_COLORS]);
        withTemporaryDefinition(def, () => {
            expect(playBotReach(def).outcome).toBe("played");
        });
    });
});

describe("botReachSpec — a hostile pair of noncreature permanent targets", () => {
    const exileBoth: EffectOp[] = [
        { op: "exile", target: { target: 0 } },
        { op: "exile", target: { target: 1 } },
    ] as EffectOp[];

    it("seats one more opposing artifact for an exile of two target artifacts", () => {
        expect(
            opposingBattlefield(
                sorcery(exileBoth, { type: "Artifact", count: 2 })
            ).sort()
        ).toEqual(BASE_OPPOSING.concat("Ornithopter").sort());
    });

    it("seats one more opposing enchantment for an exile of two target enchantments", () => {
        expect(
            opposingBattlefield(
                sorcery(exileBoth, { type: "Enchantment", count: 2 })
            ).sort()
        ).toEqual(BASE_OPPOSING.concat("Castle").sort());
    });

    it("seats nothing more for a single artifact target", () => {
        expect(
            opposingBattlefield(
                sorcery(exileBoth.slice(0, 1), { type: "Artifact", count: 1 })
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("plays an exile of two target artifacts", () => {
        const def = sorcery(exileBoth, { type: "Artifact", count: 2 });
        withTemporaryDefinition(def, () => {
            expect(playBotReach(def).outcome).toBe("played");
        });
    });
});

describe("playBotReach — a shipped pair of noncreature targets", () => {
    it.each(["Dust to Dust", "Rack and Ruin", "Peace and Quiet"])(
        "plays %s",
        (name) => {
            expect(playBotReach(getCardByName(name)!).outcome).toBe("played");
        }
    );
});
