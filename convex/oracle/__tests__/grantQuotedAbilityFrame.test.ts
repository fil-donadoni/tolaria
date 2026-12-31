// A quoted ability granted until end of turn, and protection from each colour
// among the permanents you control (issue #14062).
//
//  1. GOLDENS — real corpus cards compiled whole, `sortKeys` equality: the
//     `grantQuotedAbility` Verb Frame's forms (the quote alone, a keyword
//     beside it, a colour and a pump beside it, a triggered quote on a
//     two-line spell) and the host's colour-gated protection.
//  2. REFUSALS — the neighbours neither rule reads.
//  3. BEHAVIOUR — the compiled definitions run through the real engine: the
//     granted ability is the target's, a granted dies trigger fires from the
//     graveyard, and the protection set follows the Aura controller's board.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { expandCompiledTriggers } from "../../cards/compiledTriggers";
import { getEffectiveColors } from "../../cards/effectiveColors";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectiveActivatedAbilities } from "../../gre/activatedAbilities";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { getProtectedColors } from "../../gre/protection";
import { checkStateBasedActions } from "../../gre/sba";
import {
    destroyWithReplacements,
    getPlayer,
    moveCard,
    resolveTopOfStack,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { readFrameChain } from "../grammar/shared/verbFrames";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const EOT = { phase: "end-of-turn" };

/** Defiling Tears's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const DEFILING_TEARS: OracleCard = {
    oracleId: "0decd8ea-a3d6-436b-81e9-bdd836537a1c",
    name: "Defiling Tears",
    manaCost: "{2}{B}",
    typeLine: "Instant",
    oracleText:
        'Until end of turn, target creature becomes black, gets +1/-1, and gains "{B}: Regenerate this creature."',
    layout: "normal",
};

/** Run Wild's corpus row, verbatim. */
const RUN_WILD: OracleCard = {
    oracleId: "91d69d6a-3832-4d20-a02b-1e83c08ac723",
    name: "Run Wild",
    manaCost: "{G}",
    typeLine: "Instant",
    oracleText:
        'Until end of turn, target creature gains trample and "{G}: Regenerate this creature."',
    layout: "normal",
};

/** Verdant Rebirth's corpus row, verbatim. */
const VERDANT_REBIRTH: OracleCard = {
    oracleId: "c35540ad-9ab1-4be9-b97d-603813394a26",
    name: "Verdant Rebirth",
    manaCost: "{1}{G}",
    typeLine: "Instant",
    oracleText:
        'Until end of turn, target creature gains "When this creature dies, return it to its owner\'s hand."\nDraw a card.',
    layout: "normal",
};

/** Banishing Knack's corpus row, verbatim. */
const BANISHING_KNACK: OracleCard = {
    oracleId: "6f23621e-eceb-402e-a8d3-8e2b734762b3",
    name: "Banishing Knack",
    manaCost: "{U}",
    typeLine: "Instant",
    oracleText:
        'Until end of turn, target creature gains "{T}: Return target nonland permanent to its owner\'s hand."',
    layout: "normal",
};

/** Pledge of Loyalty's corpus row, verbatim. */
const PLEDGE_OF_LOYALTY: OracleCard = {
    oracleId: "e88b3066-eb10-4ade-8207-af4de40facec",
    name: "Pledge of Loyalty",
    manaCost: "{1}{W}",
    typeLine: "Enchantment — Aura",
    oracleText:
        "Enchant creature\nEnchanted creature has protection from each color among permanents you control. This effect doesn't remove this Aura.",
    layout: "normal",
};

/** Lorehold Apprentice's corpus row, verbatim: a group is granted the quote. */
const LOREHOLD_APPRENTICE: OracleCard = {
    oracleId: "3858a2ff-cdc9-4e40-bc2c-42ed691aae08",
    name: "Lorehold Apprentice",
    manaCost: "{R}{W}",
    typeLine: "Creature — Human Cleric",
    oracleText:
        'Magecraft — Whenever you cast or copy an instant or sorcery spell, until end of turn, Spirit creatures you control gain "{T}: This creature deals 1 damage to each opponent."',
    power: "2",
    toughness: "2",
    layout: "normal",
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const spell = (oracleText: string) =>
    oracleCard({
        name: "Probe",
        manaCost: "{1}{U}",
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

/** A `{B}`/`{G}` "Regenerate this creature." template. */
function regenerateTemplate(id: string, color: "B" | "G") {
    return {
        id,
        oracleText: `{${color}}: Regenerate this creature.`,
        cost: { mana: { [color]: 1 } },
        useStack: true,
        effects: [{ op: "regenerate", target: { ref: "$source" } }],
    };
}

describe("grantQuotedAbility frame — golden fixtures (CR 113.1a, CR 613.1f)", () => {
    it("Defiling Tears: the colour and the pump, then the quote, each until end of turn", () => {
        expect(sortKeys(compiled(DEFILING_TEARS))).toEqual(
            sortKeys({
                name: "Defiling Tears",
                types: ["Instant"],
                manaCost: { X: 2, B: 1 },
                oracleText: DEFILING_TEARS.oracleText,
                grantTemplates: [
                    regenerateTemplate("defiling-tears-grant", "B"),
                ],
                effects: [
                    {
                        op: "setColor",
                        target: { target: 0 },
                        colors: ["B"],
                        duration: EOT,
                    },
                    {
                        op: "pump",
                        target: { target: 0 },
                        power: 1,
                        toughness: -1,
                        duration: EOT,
                    },
                    {
                        op: "grantAbility",
                        target: { target: 0 },
                        grantedActivatedId: "defiling-tears-grant",
                        duration: EOT,
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("Run Wild: a keyword beside the quote", () => {
        expect(sortKeys(compiled(RUN_WILD))).toEqual(
            sortKeys({
                name: "Run Wild",
                types: ["Instant"],
                manaCost: { G: 1 },
                oracleText: RUN_WILD.oracleText,
                grantTemplates: [regenerateTemplate("run-wild-grant", "G")],
                effects: [
                    {
                        op: "grantAbility",
                        target: { target: 0 },
                        ability: "trample",
                        duration: EOT,
                    },
                    {
                        op: "grantAbility",
                        target: { target: 0 },
                        grantedActivatedId: "run-wild-grant",
                        duration: EOT,
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("Verdant Rebirth: a triggered quote, on a spell whose body is lowered again for its second line", () => {
        // The spell body is re-lowered whole for "Draw a card.": the first
        // line's template is taken back and minted again under the same id,
        // never a second "-grant-2" beside it.
        expect(sortKeys(compiled(VERDANT_REBIRTH))).toEqual(
            sortKeys({
                name: "Verdant Rebirth",
                types: ["Instant"],
                manaCost: { X: 1, G: 1 },
                oracleText: VERDANT_REBIRTH.oracleText,
                triggerGrantDescriptors: [
                    {
                        id: "verdant-rebirth-grant",
                        oracleText:
                            "When this creature dies, return it to its owner's hand.",
                        head: { kind: "died", scope: "self" },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$source" },
                                to: "hand",
                            },
                        ],
                    },
                ],
                effects: [
                    {
                        op: "grantAbility",
                        target: { target: 0 },
                        grantedTriggeredId: "verdant-rebirth-grant",
                        duration: EOT,
                    },
                    { op: "draw", player: "controller", count: 1 },
                ],
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });

    it("the quote after its keyword, the duration last: Subterfuge's enters line", () => {
        // Subterfuge itself waits on Encore; its first line is the tail form.
        const chain = readFrameChain(
            'target creature gains flying and "Whenever this creature deals combat damage to a player, draw that many cards" until end of turn',
            parseContext()
        );
        expect(chain).toMatchObject({
            ok: true,
            value: {
                frames: [
                    {
                        frame: "grantQuotedAbility",
                        subject: {
                            kind: "target",
                            requirement: { type: "Creature", count: 1 },
                        },
                        grants: [{ ability: "flying" }],
                        quoted: {
                            text: "Whenever this creature deals combat damage to a player, draw that many cards.",
                            ability: {
                                kind: "triggered",
                                head: { kind: "combat-damage-to-player" },
                            },
                        },
                    },
                ],
            },
        });
    });

    it("a granted activated ability on a target reaches ready through its golden fixture (Banishing Knack)", () => {
        expect(compileCard(BANISHING_KNACK).state).toBe("ready");
    });
});

describe("controlled-colour protection — golden fixture (CR 702.16i)", () => {
    it("Pledge of Loyalty: one protection per colour, each while you control a permanent of it", () => {
        const permanent = [
            "Artifact",
            "Battle",
            "Creature",
            "Enchantment",
            "Land",
            "Planeswalker",
        ];
        expect(sortKeys(compiled(PLEDGE_OF_LOYALTY))).toEqual(
            sortKeys({
                name: "Pledge of Loyalty",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 1, W: 1 },
                oracleText: PLEDGE_OF_LOYALTY.oracleText,
                compiledStaticEffects: (
                    [
                        ["white", "W"],
                        ["blue", "U"],
                        ["black", "B"],
                        ["red", "R"],
                        ["green", "G"],
                    ] as const
                ).map(([word, color]) => ({
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: `protection from ${word}`,
                    condition: {
                        kind: "controls",
                        filter: { types: permanent, colors: [color] },
                        atLeast: 1,
                    },
                })),
                exemptFromProtectionDetach: true,
                targetRequirement: { type: "Creature", count: 1 },
            })
        );
    });
});

describe("refused neighbours (fail-closed)", () => {
    const refused = (card: OracleCard) =>
        expect(compileCard(card).state).toBe("unparsed");

    it("a group granted the quote (Lorehold Apprentice)", () => {
        refused(LOREHOLD_APPRENTICE);
    });

    it("a quoted mana ability", () => {
        refused(
            spell('Until end of turn, target creature gains "{T}: Add {G}."')
        );
    });

    it("a land granted the quote", () => {
        refused(
            spell('Target land gains "{T}: Add {G}{G}{G}" until end of turn.')
        );
    });

    it("a quote naming the granting card, not the creature", () => {
        refused(
            spell(
                'Until end of turn, target creature gains "{T}: Probe deals 1 damage to any target."'
            )
        );
    });

    it("a pump with no colour beside the quote", () => {
        refused(
            spell(
                'Until end of turn, target creature gets +2/+0 and gains "{T}: Draw a card."'
            )
        );
    });

    it("no duration", () => {
        refused(spell('Target creature gains "{T}: Draw a card."'));
    });

    it("the colour protection on the source itself is another key", () => {
        refused(
            oracleCard({
                name: "Probe",
                manaCost: "{1}",
                typeLine: "Creature — Spirit",
                oracleText:
                    "This creature has protection from each color among permanents you control.",
            })
        );
    });
});

/** A hydrated compiled definition under a test id, registered for `fn`. */
function withCompiled<T>(card: OracleCard, fn: (id: string) => T): T {
    const id = `test-14062-${card.name.toLowerCase().replace(/\W+/g, "-")}`;
    const definition = expandCompiledStatics(
        expandCompiledTriggers({
            ...compiled(card),
            id,
            rarity: "common",
        } as unknown as CardDefinition)
    );
    return withTemporaryDefinition(definition, () => fn(id));
}

const mine = (name: string, id: string) =>
    makeInstance(getCardByName(name).id, {
        id,
        controllerId: "p1",
        ownerId: "p1",
    });

describe("behaviour through the engine", () => {
    it("Defiling Tears: the target is black, +1/-1, and has the regeneration ability, on the wire too", () => {
        withCompiled(DEFILING_TEARS, (id) => {
            const bears = mine("Grizzly Bears", "bears");
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [bears] }),
                    makePlayer("p2"),
                ],
            });
            pushSpell(state, id, "p1", [{ type: "permanent", id: "bears" }]);
            resolveTopOfStack(state);
            const after = getPlayer(state, "p1").battlefield[0]!;
            expect(getEffectiveColors(after)).toEqual(["B"]);
            expect(getEffectivePower(state, after)).toBe(3);
            expect(getEffectiveToughness(state, after)).toBe(1);
            const granted = getEffectiveActivatedAbilities(after).map(
                (a) => a.ability.id
            );
            expect(granted).toContain("defiling-tears-grant");
            const slim = projectPublicState(state, 1, "p1").players[0]!
                .battlefield[0]!;
            expect(
                getEffectiveActivatedAbilities(slim).map((a) => a.ability.id)
            ).toContain("defiling-tears-grant");
        });
    });

    it("Verdant Rebirth: the granted dies trigger fires from the graveyard and returns the creature to its owner's hand", () => {
        withCompiled(VERDANT_REBIRTH, (id) => {
            const bears = mine("Grizzly Bears", "bears");
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [bears],
                        library: [mine("Island", "lib")],
                    }),
                    makePlayer("p2"),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
            });
            pushSpell(state, id, "p1", [{ type: "permanent", id: "bears" }]);
            resolveTopOfStack(state);
            expect(getPlayer(state, "p1").hand.map((c) => c.id)).toEqual([
                "lib",
            ]);
            state.pendingEvents = [];
            expect(destroyWithReplacements(state, "bears")).toBe(true);
            const triggers = collectTriggers(state, state.pendingEvents ?? []);
            expect(triggers.map((t) => t.triggeredAbilityId)).toEqual([
                "verdant-rebirth-grant",
            ]);
            state.stack.push(...triggers);
            resolveTopOfStack(state);
            const p1 = getPlayer(state, "p1");
            expect(p1.graveyard.map((c) => c.id)).not.toContain("bears");
            expect(p1.hand.map((c) => c.card.id)).toContain(
                getCardByName("Grizzly Bears").id
            );
        });
    });

    it("Pledge of Loyalty: protection from the colours its controller's permanents have, and it stays attached", () => {
        withCompiled(PLEDGE_OF_LOYALTY, (id) => {
            const bears = mine("Grizzly Bears", "bears");
            const dragon = mine("Shivan Dragon", "dragon");
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [bears, dragon] }),
                    makePlayer("p2"),
                ],
            });
            pushSpell(state, id, "p1", [{ type: "permanent", id: "bears" }]);
            resolveTopOfStack(state);
            checkStateBasedActions(state);
            const p1 = getPlayer(state, "p1");
            // CR 702.16n — Pledge is white, so white is in the set, and the
            // Aura stays on.
            expect(p1.battlefield.map((c) => c.card.id)).toContain(id);
            const host = () => p1.battlefield.find((c) => c.id === "bears")!;
            // Green: the bears' own colour, a permanent its controller has.
            expect([...getProtectedColors(host())].sort()).toEqual([
                "G",
                "R",
                "W",
            ]);
            const slim = projectPublicState(
                state,
                1,
                "p1"
            ).players[0]!.battlefield.find((c) => c.id === "bears")!;
            expect([...getProtectedColors(slim)].sort()).toEqual([
                "G",
                "R",
                "W",
            ]);
            // CR 611.3a — the dragon leaves: red leaves the set on the next read.
            moveCard(p1, "dragon", "battlefield", "graveyard");
            checkStateBasedActions(state);
            expect([...getProtectedColors(host())].sort()).toEqual(["G", "W"]);
        });
    });
});
