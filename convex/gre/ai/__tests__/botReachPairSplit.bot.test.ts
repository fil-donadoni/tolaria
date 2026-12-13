// Bot-play sweep — a spell that announces two creatures, removes one and grows
// the other splits the pair between a loss and a gain. The position seeds the
// opponent two plain fillers, so the split trades a body for a bigger one and
// the Bot rightly holds the spell: the verdict read `never-chosen` about a
// position that never posed the removal. The pose gives the opponent a body
// worth more than the growth. Verdicts go through the real `playBotReach`
// pipeline.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards/registry";
import type {
    CardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";

const SAME_CONTROLLER_PAIR: TargetRequirement = {
    type: "Creature",
    count: 2,
    sameController: true,
};

const CHOOSE_ONE: EffectOp = {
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
} as EffectOp;

const EXILE_CHOSEN: EffectOp = {
    op: "forEach",
    select: { set: "bound", ref: "$exiled" },
    effects: [{ op: "exile", target: { ref: "$each" } }],
} as EffectOp;

const GROW_OTHER: EffectOp = {
    op: "counters",
    action: "add",
    counter: "+1/+1",
    target: { ref: "$other" },
    count: 2,
} as EffectOp;

function sorcery(
    effects: EffectOp[],
    targetRequirement: TargetRequirement = SAME_CONTROLLER_PAIR
): CardDefinition {
    return {
        id: "probe-pair-split",
        name: "Pair Split Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { X: 1, B: 1 },
        types: ["Sorcery"],
        targetRequirement,
        effects,
    } as CardDefinition;
}

/** The names of the creatures the spec seats on the opponent's battlefield
 *  beyond the position's own fillers. */
const opposingBattlefield = (def: CardDefinition): string[] =>
    botReachSpec(def)
        .cards.filter((c) => c.owner === "opp" && c.zone === "battlefield")
        .map((c) => c.name);

const BASE_OPPOSING = opposingBattlefield(sorcery([]));

describe("botReachSpec — a pair split poses an opposing body worth removing", () => {
    it("seats one more opposing creature for exile-one, grow-the-other", () => {
        const posed = opposingBattlefield(
            sorcery([CHOOSE_ONE, EXILE_CHOSEN, GROW_OTHER])
        );
        expect(posed.length).toBe(BASE_OPPOSING.length + 1);
    });

    it("seats nothing more for a pair that is only removed", () => {
        expect(
            opposingBattlefield(sorcery([CHOOSE_ONE, EXILE_CHOSEN]))
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a range count (up to two may announce one)", () => {
        expect(
            opposingBattlefield(
                sorcery([CHOOSE_ONE, EXILE_CHOSEN, GROW_OTHER], {
                    ...SAME_CONTROLLER_PAIR,
                    count: { min: 0, max: 2 },
                })
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a pair of non-creature targets", () => {
        expect(
            opposingBattlefield(
                sorcery([CHOOSE_ONE, EXILE_CHOSEN, GROW_OTHER], {
                    type: "Artifact",
                    count: 2,
                })
            )
        ).toEqual(BASE_OPPOSING);
    });

    it("seats nothing more for a single target", () => {
        expect(
            opposingBattlefield(
                sorcery([CHOOSE_ONE, EXILE_CHOSEN, GROW_OTHER], {
                    type: "Creature",
                    count: 1,
                })
            )
        ).toEqual(BASE_OPPOSING);
    });
});

describe("playBotReach — exile one of two same-controller creatures, grow the other", () => {
    it("plays it once the opponent holds a body worth more than the growth", () => {
        const def = sorcery([CHOOSE_ONE, EXILE_CHOSEN, GROW_OTHER]);
        withTemporaryDefinition(def, () => {
            expect(playBotReach(def).outcome).toBe("played");
        });
    });
});
