// "If <a source> would deal damage to <a recipient>, it deals double that
// damage instead." (CR 701.10g): the source deals twice that much damage, a
// replacement effect (CR 614.1a).
//
//  1. GRAMMAR — four sources and three recipients, on the printed lines.
//  2. REFUSALS — the neighbours the anchored frame does not read.
//  3. ENGINE — the rebuilt replacement over real damage.

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import {
    dealDamageFromPermanentToPlayer,
    resolveTopOfStack,
} from "../../gre/state";
import type { GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const FURNACE =
    "If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.";
const TYRANT =
    "If a source you control would deal damage to an opponent or a permanent an opponent controls, it deals double that damage instead.";
const DUO =
    "If a source would deal damage to an opponent, it deals double that damage to that player instead.";
const VIOLENCE =
    "If a creature you control would deal damage to a permanent or player, it deals double that damage instead.";
const BEARER =
    "If a Giant source you control would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.";

const compile = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Doubler Probe",
            manaCost: "{1}{R}{R}{R}",
            typeLine: "Enchantment",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );

function doubler(oracleText: string): CardDefinition {
    const outcome = compile(oracleText);
    if (outcome.state !== "ready") throw new Error(outcome.state);
    return {
        ...outcome.definition,
        id: "test-damage-doubler",
        rarity: "rare",
    } as CardDefinition;
}

const creature = (subtype: string): CardDefinition => ({
    id: `test-damage-doubler-${subtype.toLowerCase()}`,
    name: `Doubler ${subtype}`,
    rarity: "common",
    types: ["Creature"],
    subtypes: [subtype],
    power: 3,
    toughness: 30,
});
const GIANT = creature("Giant");
const BEAR = creature("Bear");
const ROCK: CardDefinition = {
    id: "test-damage-doubler-rock",
    name: "Doubler Rock",
    rarity: "common",
    types: ["Artifact"],
};

/** "The first target deals 3 damage to the second." */
const BITE: CardDefinition = {
    id: "test-damage-doubler-bite",
    name: "Doubler Bite",
    rarity: "common",
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    additionalTargetRequirements: [{ type: "Creature", count: 1 }],
    effects: [
        {
            op: "dealDamage",
            amount: 3,
            to: { target: 1 },
            source: { target: 0 },
        },
    ],
};

/** `p1` controls `copies` doublers; each side has a Giant, a Bear, a rock. */
function onBoard(
    oracleText: string,
    deal: (state: GameState) => void,
    copies = 1
): GameState {
    const def = expandDefinition(doubler(oracleText));
    const side = (seat: "p1" | "p2") =>
        [GIANT, BEAR, ROCK].map((d) =>
            makeInstance(d.id, {
                id: `${seat}-${d.name.split(" ")[1]!.toLowerCase()}`,
                controllerId: seat,
                ownerId: seat,
            })
        );
    return [def, GIANT, BEAR, ROCK, BITE].reduceRight<() => GameState>(
        (inner, d) => () => withTemporaryDefinition(d, inner),
        () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        life: 40,
                        battlefield: [
                            ...side("p1"),
                            ...Array.from({ length: copies }, (_, i) =>
                                makeInstance(def.id, {
                                    id: `doubler-${i}`,
                                    controllerId: "p1",
                                    ownerId: "p1",
                                })
                            ),
                        ],
                    }),
                    makePlayer("p2", { life: 40, battlefield: side("p2") }),
                ],
            });
            deal(state);
            return state;
        }
    )();
}

const find = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!;

/** The damage `victim` was dealt when `source` would deal it 3. */
function dealt(
    oracleText: string,
    source: string,
    victim: string,
    copies = 1
): number {
    const toPlayer = victim === "p1" || victim === "p2";
    const state = onBoard(
        oracleText,
        (s) => {
            if (toPlayer) {
                dealDamageFromPermanentToPlayer(
                    s,
                    find(s, source),
                    source.slice(0, 2),
                    victim,
                    3
                );
                return;
            }
            pushSpell(s, BITE.id, "p1", [
                { type: "permanent", id: source },
                { type: "permanent", id: victim },
            ]);
            resolveTopOfStack(s);
        },
        copies
    );
    const seen = projectPublicState(state, 1, "p2");
    if (toPlayer) return 40 - seen.players.find((p) => p.id === victim)!.life;
    return (
        seen.players.flatMap((p) => p.battlefield).find((c) => c.id === victim)!
            .damageMarked ?? 0
    );
}

describe("damage doubling — grammar (CR 701.10g)", () => {
    it.each([
        [FURNACE, { controller: "any" }, "any"],
        [TYRANT, { controller: "you" }, "opponent-side"],
        [DUO, { controller: "any" }, "opponent"],
        [VIOLENCE, { controller: "you", type: "Creature" }, "any"],
        [BEARER, { controller: "you", subtype: "Giant" }, "any"],
    ])("%s", (oracleText, source, recipient) => {
        expect(doubler(oracleText).compiledReplacements).toEqual([
            {
                kind: "damage-multiply",
                id: "doubler-probe-damage-double",
                oracleText,
                factor: 2,
                source,
                recipient,
            },
        ]);
    });
});

describe("damage doubling — refusals", () => {
    it.each([
        "If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals double that damage instead.",
        "If a red source you control would deal damage to a permanent or player, it deals double that damage instead.",
        "If a source you control with an odd mana value would deal damage to a permanent or player, it deals double that damage instead.",
        "If a source would deal damage to enchanted player, it deals double that damage to that player instead.",
        "If a source would deal damage to an opponent, it deals double that damage to that permanent or player instead.",
        "If a source would deal damage to a permanent or player this turn, it deals double that damage instead.",
        "If a source would deal damage to a permanent or player, it deals triple that damage instead.",
    ])("%s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});

describe("damage doubling — engine (CR 701.10g)", () => {
    it("any source, any recipient: both sides' damage doubles", () => {
        expect(dealt(FURNACE, "p1-bear", "p2")).toBe(6);
        expect(dealt(FURNACE, "p2-bear", "p1")).toBe(6);
        expect(dealt(FURNACE, "p2-bear", "p1-giant")).toBe(6);
    });

    it("two of them compound, one opportunity each (CR 614.5)", () => {
        expect(dealt(FURNACE, "p1-bear", "p2", 2)).toBe(12);
    });

    it("your sources, the opponent's side only", () => {
        expect(dealt(TYRANT, "p1-bear", "p2")).toBe(6);
        expect(dealt(TYRANT, "p1-bear", "p2-giant")).toBe(6);
        expect(dealt(TYRANT, "p1-bear", "p1-giant")).toBe(3);
        expect(dealt(TYRANT, "p1-bear", "p1")).toBe(3);
        expect(dealt(TYRANT, "p2-bear", "p1")).toBe(3);
    });

    it('"to an opponent" is no permanent of theirs', () => {
        expect(dealt(DUO, "p1-bear", "p2")).toBe(6);
        expect(dealt(DUO, "p1-bear", "p2-giant")).toBe(3);
        expect(dealt(DUO, "p2-bear", "p1")).toBe(3);
    });

    it("a creature you control, not another permanent", () => {
        expect(dealt(VIOLENCE, "p1-bear", "p2")).toBe(6);
        expect(dealt(VIOLENCE, "p1-rock", "p2")).toBe(3);
    });

    it("the subtype names the source", () => {
        expect(dealt(BEARER, "p1-giant", "p2")).toBe(6);
        expect(dealt(BEARER, "p1-bear", "p2")).toBe(3);
    });
});
