// Bot-play sweep position for targeted spells (issue #4259). A spell whose
// target requirement narrows the creature, or whose cost needs more than the
// position's lands, was refused by the ENGINE for a human too — the verdict
// `position-unmodelled` was a fact about the harness. One case per class of
// pose, each asserting the very affordance a human's client gates the cast on
// (`getLegalActions`), plus a full sweep play for the combat shapes.

import { describe, expect, it } from "vitest";
import {
    registerTokenDefinition,
    withTemporaryDefinition,
} from "../../../cards/registry";
import type {
    CardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../../cards/types";
import { getCardByName } from "../../../cards";
import { getCardColors } from "../../../cards/colors";
import { enumerateMoves } from "../../moves";
import { getLegalActions } from "../../rules";
import {
    botReachSpec,
    buildBotReachState,
    playBotReach,
    BLOCKED_ATTACK_WINDOW,
    TRICK_WINDOW,
} from "../botReach";
import {
    blockedAttackPose,
    combatTrickPosition,
    costPose,
    targetPose,
} from "../botReachTarget";
import { usesCard } from "../botReachTrace";

const targetPoseCards = (def: CardDefinition) => targetPose(def).cards;

const DESTROY: EffectOp[] = [{ op: "destroy", target: { target: 0 } }];
const PUMP: EffectOp[] = [
    {
        op: "pump",
        target: { target: 0 },
        power: 2,
        toughness: 2,
        duration: { phase: "end-of-turn" },
    },
];

/** Printed by no card, so a requirement naming it can only be posed by a grant
 *  — whatever keywords the catalogue's creatures happen to print. */
const GRANT_ONLY_KEYWORD = "test-grant-only-keyword";

function instant(
    slug: string,
    requirement: Partial<TargetRequirement>,
    extra: Partial<CardDefinition> = {}
): CardDefinition {
    return {
        id: `bot-reach-target-test:${slug}`,
        name: `Bot Reach Target ${slug}`,
        rarity: "common",
        manaCost: { W: 1, generic: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1, ...requirement },
        effects: DESTROY,
        ...extra,
    };
}

/** CR 117.1 — does the engine offer the holder this card's cast? */
function castable(def: CardDefinition): boolean {
    return withTemporaryDefinition(def, () => {
        const { state, holderId, instanceId } = buildBotReachState(def, 0);
        const player = state.players.find((p) => p.id === holderId)!;
        const card = player.hand.find((c) => c.id === instanceId)!;
        return getLegalActions(state, player, card).includes("cast");
    });
}

/** Does the Bot enumerate a Move that casts this card? Stricter than
 *  {@link castable}: `getLegalActions` reads only the first target group, while
 *  the cast announcement and the Bot's group enumerator need EVERY group to
 *  have a legal target (CR 601.2c). */
function botCanCast(def: CardDefinition): boolean {
    return withTemporaryDefinition(def, () => {
        const { state, holderId, instanceId } = buildBotReachState(def, 0);
        return enumerateMoves(state, holderId).some((m) =>
            usesCard(m, instanceId)
        );
    });
}

describe("the generated position poses a narrowed creature target (CR 115.1)", () => {
    const shapes: ReadonlyArray<readonly [string, CardDefinition]> = [
        ["power N or greater", instant("power", { powerFilter: { min: 4 } })],
        [
            "toughness N or less (no toughness boost)",
            instant("toughness", { toughnessFilter: { max: 3 } }),
        ],
        ["a colour", instant("colour", { colorFilter: "W" })],
        ["a subtype", instant("subtype", { subtypeFilter: ["Human"] })],
        [
            "a subtype only defenders carry",
            instant("wall", { subtypeFilter: "Wall" }),
        ],
        ["a supertype", instant("legend", { supertypeFilter: ["Legendary"] })],
        ["tapped", instant("tapped", { tappedFilter: "tapped" })],
        ["mana value N or greater", instant("mv", { mvFilter: { min: 3 } })],
        [
            "a keyword only defenders carry",
            instant("defender", { requireAbility: "defender" }),
        ],
        [
            "a keyword no plain body carries",
            instant("grant-only", { requireAbility: GRANT_ONLY_KEYWORD }),
        ],
    ];
    it.each(shapes)("%s", (_label, def) => {
        expect(castable(def)).toBe(true);
    });
});

describe("the generated position poses a declared combat (CR 508.1, 509.1)", () => {
    it("attacking creature (CR 508.1)", () => {
        const def = instant("attacking", { combatRoleFilter: ["attacking"] });
        expect(castable(def)).toBe(true);
        expect(withTemporaryDefinition(def, () => playBotReach(def))).toEqual({
            outcome: "played",
        });
    });

    it("blocking creature of the opponent (CR 509.1)", () => {
        const def = instant("blocking-removal", {
            combatRoleFilter: ["blocking"],
        });
        expect(castable(def)).toBe(true);
    });

    it("blocking creature of the holder, for a pump (CR 509.1)", () => {
        const def = instant(
            "blocking-pump",
            { combatRoleFilter: ["blocking"] },
            { effects: PUMP }
        );
        expect(castable(def)).toBe(true);
        expect(withTemporaryDefinition(def, () => playBotReach(def))).toEqual({
            outcome: "played",
        });
    });
});

describe("every target group's combat role is posed (CR 115.3, 508.1, 509.1)", () => {
    // The printed "ANOTHER target" (`excludePriorTargets`) forbids the first
    // group's pick, which CR 115.3 alone would allow, so the second group
    // needs a combatant of its own: one declared blocker left "another target
    // blocking creature" with nothing to choose (issue #6060).
    const another = (role: "attacking" | "blocking"): TargetRequirement => ({
        type: "Creature",
        count: 1,
        combatRoleFilter: [role],
        excludePriorTargets: true,
    });
    const FIGHT: EffectOp[] = [
        { op: "fight", creature: { target: 0 }, other: { target: 1 } },
    ];
    const fight = (
        first: "attacking" | "blocking",
        second: "attacking" | "blocking"
    ): CardDefinition =>
        instant(
            `fight-${first}-${second}`,
            { combatRoleFilter: [first] },
            { effects: FIGHT, additionalTargetRequirements: [another(second)] }
        );

    it.each([
        ["two blocking creatures", "blocking", "blocking"],
        ["two attacking creatures", "attacking", "attacking"],
        ["an attacking and a blocking creature", "attacking", "blocking"],
    ] as const)("%s", (_label, first, second) => {
        expect(botCanCast(fight(first, second))).toBe(true);
    });

    it("a blocking and an attacking creature: the later group takes the declared attacker", () => {
        // Removal of a blocker is posed with the holder attacking, and that
        // attacker is no earlier group's pick: nothing more is declared.
        const def = fight("blocking", "attacking");
        expect(targetPose(def).position.combat?.attackers).toEqual([
            "Grizzly Bears",
        ]);
        expect(botCanCast(def)).toBe(true);
    });

    it("a later group's toughness ceiling drops the position's +0/+2", () => {
        const def = instant(
            "fight-blocking-small-blocking",
            { combatRoleFilter: ["blocking"] },
            {
                effects: FIGHT,
                additionalTargetRequirements: [
                    { ...another("blocking"), toughnessFilter: { max: 2 } },
                ],
            }
        );
        expect(botCanCast(def)).toBe(true);
    });

    it("no blocker is posed for an attacker that evasion could refuse it (CR 509.1b)", () => {
        const def = instant(
            "fight-flier-blocking",
            { combatRoleFilter: ["attacking"], requireAbility: "flying" },
            {
                effects: FIGHT,
                additionalTargetRequirements: [another("blocking")],
            }
        );
        const combat = targetPose(def).position.combat;
        // The first group's flier attacks; the later group gets no blocker.
        expect(combat?.attackers).toHaveLength(1);
        expect(combat?.blockers).toBeUndefined();
    });

    it("the blocked-attack window declares the later group's attacker too", () => {
        const combat = blockedAttackPose(fight("attacking", "attacking"))
            ?.position.combat;
        expect(combat?.attackers).toHaveLength(2);
    });

    it("two blocking creatures: the Bot casts the fight", () => {
        const def = fight("blocking", "blocking");
        expect(withTemporaryDefinition(def, () => playBotReach(def))).toEqual({
            outcome: "played",
        });
    });
});

describe("the generated position pays a cost its lands cannot (CR 601.2h)", () => {
    it("an additional discard cost needs a real card to discard", () => {
        const def = instant(
            "discard",
            {},
            { additionalCosts: { discard: { filter: {}, count: 1 } } }
        );
        expect(castable(def)).toBe(true);
    });

    it("a colourless mana symbol needs colourless mana (CR 106.1b)", () => {
        const def = instant(
            "colourless",
            {},
            { manaCost: { C: 1, generic: 1 } }
        );
        expect(castable(def)).toBe(true);
    });
});

describe("a requirement no plain creature satisfies stays unmodelled", () => {
    it("is refused the cast, not posed with something else", () => {
        const def = instant("nothing", {
            subtypeFilter: ["Bot Reach Nonexistent Type"],
        });
        expect(castable(def)).toBe(false);
    });
});

describe("the pose stays out of positions that did not need it", () => {
    it("an untyped X discard is paid by real fodder, enough to name X above 1", () => {
        // CR 601.2b + CR 118.3 — the caster names X and cannot pay more than the hand
        // holds; one opaque card capped the sweep at X <= 1 (issue #5015).
        const def = instant(
            "x-discard",
            {},
            { additionalCosts: { discard: { filter: {}, count: "X" } } }
        );
        const fodder = botReachSpec(def).cards.filter(
            (c) => c.zone === "hand" && c.name === "Plains"
        );
        expect(fodder.reduce((n, c) => n + (c.count ?? 1), 0)).toBeGreaterThan(
            1
        );
    });

    it("a card with no discard cost is posed with no fodder in hand", () => {
        const hand = botReachSpec(instant("plain", {})).cards.filter(
            (c) => c.zone === "hand"
        );
        expect(hand).toEqual([]);
    });

    it("an unnarrowed requirement declares no combat and seeds no extra creature", () => {
        const spec = botReachSpec(instant("plain", {}));
        expect(spec.combat).toBeUndefined();
        expect(spec.phase).toBe("PRECOMBAT_MAIN");
        expect(spec.manaPool).toBeUndefined();
    });
});

describe("the pose puts the target on the side where the spell is cast", () => {
    it("a boon on a blocker is cast with the holder defending", () => {
        const spec = botReachSpec(
            instant(
                "boon",
                { combatRoleFilter: ["blocking"] },
                { effects: PUMP }
            )
        );
        expect(spec.activePlayer).toBe("opp");
    });

    it("removal of a blocker is cast with the holder attacking", () => {
        const spec = botReachSpec(
            instant("removal", { combatRoleFilter: ["blocking"] })
        );
        expect(spec.activePlayer).toBe("me");
    });
});

describe("what the sweep registered for its own plays never decides the pose", () => {
    it("a creature registered under the sweep's id prefix is not posed", () => {
        const type = "Bot Reach Sweep Only Type";
        const sweepCreature: CardDefinition = {
            id: "oracle-bot-reach:sweep-only",
            name: "Bot Reach Sweep Only",
            rarity: "common",
            manaCost: { generic: 1 },
            types: ["Creature"],
            subtypes: [type],
            power: 1,
            toughness: 1,
        };
        const def = instant("sweep-only", { subtypeFilter: [type] });
        expect(
            withTemporaryDefinition(sweepCreature, () => castable(def))
        ).toBe(false);
    });
});

describe("a synthesized token registered by an earlier play is never posed (issue #4624)", () => {
    it("a `gen-source-…` token satisfying the filter leaves the pose unthrowing and unposed", () => {
        // A scenario generator registers its source permanent by id, with no
        // name entry: a spec naming it throws "Card not found by name".
        const type = "Bot Reach Token Only Type";
        registerTokenDefinition({
            id: `gen-source-Creature|${type}|3/3`,
            name: `gen-source-Creature|${type}|3/3`,
            rarity: "common",
            manaCost: { C: 1 },
            types: ["Creature"],
            subtypes: [type],
            power: 3,
            toughness: 3,
        });
        const def = instant("token-only", { subtypeFilter: [type] });
        let posed: boolean | undefined;
        expect(() => {
            posed = castable(def);
        }).not.toThrow();
        expect(posed).toBe(false);
    });
});

describe("the generated position poses a land target on the opponent's side (issue #4262)", () => {
    const STONE_RAIN_SHAPE = instant(
        "land-destroy",
        { type: "Land" },
        { types: ["Sorcery"], manaCost: { R: 1, generic: 2 } }
    );
    const oppLands = (def: CardDefinition): number =>
        botReachSpec(def).cards.filter(
            (c) =>
                c.owner === "opp" &&
                c.zone === "battlefield" &&
                c.name === "Forest"
        ).length;

    it("gives the opponent a land, so the holder's own mana is not the only target", () => {
        expect(oppLands(STONE_RAIN_SHAPE)).toBe(1);
    });

    it("leaves a creature spell's position without one", () => {
        expect(oppLands(instant("creature", {}))).toBe(0);
    });

    it("the Bot casts a land destroyer at that land", () => {
        expect(
            withTemporaryDefinition(STONE_RAIN_SHAPE, () =>
                playBotReach(STONE_RAIN_SHAPE)
            )
        ).toEqual({ outcome: "played" });
    });
});

describe("the generated position poses a land card in a graveyard (issue #6307)", () => {
    // CR 115.1 — "target land card from a graveyard" needs one there; a land on
    // the battlefield is not a legal target for it.
    const LAND_RECURSION = instant(
        "land-recursion",
        { type: "Land", zone: "graveyard", controller: "any" },
        {
            types: ["Sorcery"],
            manaCost: { G: 1, generic: 1 },
            effects: [
                {
                    op: "moveZone",
                    target: { target: 0 },
                    to: "battlefield",
                    controller: "controller",
                },
            ] as CardDefinition["effects"],
        }
    );

    it("seeds the land in the holder's graveyard, none on the opponent's battlefield", () => {
        const { cards } = botReachSpec(LAND_RECURSION);
        expect(
            cards.filter(
                (c) =>
                    c.owner === "me" &&
                    c.zone === "graveyard" &&
                    c.name === "Dryad Arbor"
            ).length
        ).toBe(1);
        expect(
            cards.some(
                (c) =>
                    c.owner === "opp" &&
                    c.zone === "battlefield" &&
                    c.name === "Forest"
            )
        ).toBe(false);
    });

    it("the engine offers the cast, and the Bot plays the recursion", () => {
        expect(castable(LAND_RECURSION)).toBe(true);
        expect(
            withTemporaryDefinition(LAND_RECURSION, () =>
                playBotReach(LAND_RECURSION)
            )
        ).toEqual({ outcome: "played" });
    });
});

describe("the generated position poses every target group's characteristics (CR 601.2c)", () => {
    const destroyBoth: EffectOp[] = [
        { op: "destroy", target: { target: 0 } },
        { op: "destroy", target: { target: 1 } },
    ];
    const destroyMode = (
        id: string,
        land: string,
        color: "W" | "U"
    ): NonNullable<CardDefinition["modes"]>[number] => ({
        id,
        label: id,
        oracleText: id,
        effects: destroyBoth,
        targetRequirement: { type: "Land", count: 1, subtypeFilter: [land] },
        additionalTargetRequirements: [
            { type: "Creature", count: 1, colorFilter: color },
        ],
    });
    const LAND_AND_COLORED_CREATURE: CardDefinition = {
        id: "bot-reach-target-test:land-and-colored",
        name: "Bot Reach Target land-and-colored",
        rarity: "common",
        manaCost: { R: 2, generic: 2 },
        types: ["Sorcery"],
        modes: [
            destroyMode("plains-white", "Plains", "W"),
            destroyMode("island-blue", "Island", "U"),
        ],
    };

    it("poses what EACH mode's later group names, on the opponent's side", () => {
        const posed = targetPoseCards(LAND_AND_COLORED_CREATURE);
        expect(posed.map((c) => c.owner)).toEqual(posed.map(() => "opp"));
        const bodies = posed
            .map((c) => getCardByName(c.name))
            .filter((body) => body.types.includes("Creature"));
        expect(bodies.length).toBe(2);
        expect(getCardColors(bodies[0]!)).toContain("W");
        expect(getCardColors(bodies[1]!)).toContain("U");
    });

    it("poses the biggest plain body of a later group it would take", () => {
        const sizes = targetPoseCards(LAND_AND_COLORED_CREATURE).flatMap(
            (c) => {
                const { power, toughness } = getCardByName(c.name);
                return typeof power === "number" &&
                    typeof toughness === "number"
                    ? [power + toughness]
                    : [];
            }
        );
        expect(sizes.length).toBe(2);
        // The first white and blue plain bodies by name are 1/4s, under what
        // the card is worth: the Bot passes them.
        for (const size of sizes) expect(size).toBeGreaterThan(5);
    });

    it("the Bot can announce both groups, and plays the spell", () => {
        expect(botCanCast(LAND_AND_COLORED_CREATURE)).toBe(true);
        expect(
            withTemporaryDefinition(LAND_AND_COLORED_CREATURE, () =>
                playBotReach(LAND_AND_COLORED_CREATURE)
            )
        ).toEqual({ outcome: "played" });
    });

    it("a beneficial later group is posed on the holder's own side", () => {
        const PUMP_SECOND: CardDefinition = {
            ...instant("later-pump", {}),
            additionalTargetRequirements: [
                { type: "Creature", count: 1, colorFilter: "W" },
            ],
            effects: [
                {
                    op: "pump",
                    target: { target: 1 },
                    power: 2,
                    toughness: 2,
                    duration: { phase: "end-of-turn" },
                },
            ],
        };
        expect(targetPoseCards(PUMP_SECOND).map((c) => c.owner)).toEqual([
            "me",
        ]);
    });

    it("a plain later group adds nothing", () => {
        const PLAIN_LATER: CardDefinition = {
            ...instant("later-plain", {}),
            additionalTargetRequirements: [{ type: "Creature", count: 1 }],
        };
        expect(targetPoseCards(PLAIN_LATER)).toEqual([]);
    });
});

describe("the generated position poses an instant or sorcery card in the holder's graveyard (issue #4871)", () => {
    // CR 115.1 — "target instant or sorcery card in your graveyard" needs one there.
    const SPELL_RECURSION = instant(
        "spell-recursion",
        {
            type: ["Instant", "Sorcery"],
            zone: "graveyard",
            controller: "you",
        },
        {
            types: ["Sorcery"],
            manaCost: { U: 1, generic: 2 },
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
            ] as CardDefinition["effects"],
        }
    );

    it("seeds a spell card in the holder's graveyard", () => {
        expect(
            botReachSpec(SPELL_RECURSION).cards.some(
                (c) =>
                    c.owner === "me" &&
                    c.zone === "graveyard" &&
                    c.name === "Ancestral Recall"
            )
        ).toBe(true);
    });

    it("the engine offers the cast, and the Bot plays the recursion", () => {
        expect(castable(SPELL_RECURSION)).toBe(true);
        expect(
            withTemporaryDefinition(SPELL_RECURSION, () =>
                playBotReach(SPELL_RECURSION)
            )
        ).toEqual({ outcome: "played" });
    });
});

describe("the generated position poses a sorcery card in the holder's graveyard (issue #4872)", () => {
    // CR 115.1 — "target sorcery card in your graveyard" needs one there.
    const SORCERY_RECURSION = instant(
        "sorcery-recursion",
        { type: "Sorcery", zone: "graveyard", controller: "you" },
        {
            types: ["Sorcery"],
            manaCost: { U: 1, generic: 2 },
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
            ] as CardDefinition["effects"],
        }
    );

    it("seeds a sorcery card in the holder's graveyard", () => {
        expect(
            botReachSpec(SORCERY_RECURSION).cards.some(
                (c) =>
                    c.owner === "me" &&
                    c.zone === "graveyard" &&
                    c.name === "Time Walk"
            )
        ).toBe(true);
    });

    it("the engine offers the cast, and the Bot plays the recursion", () => {
        expect(castable(SORCERY_RECURSION)).toBe(true);
        expect(
            withTemporaryDefinition(SORCERY_RECURSION, () =>
                playBotReach(SORCERY_RECURSION)
            )
        ).toEqual({ outcome: "played" });
    });
});

describe("the generated position poses an artifact or enchantment card in the holder's graveyard (issue #4873)", () => {
    // CR 115.1 — "target artifact or enchantment card in your graveyard" needs one there.
    const FIND = instant(
        "artifact-or-enchantment-recursion",
        {
            type: ["Artifact", "Enchantment"],
            zone: "graveyard",
            controller: "you",
        },
        {
            manaCost: { W: 1 },
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
            ] as CardDefinition["effects"],
        }
    );

    it("seeds an artifact card in the holder's graveyard", () => {
        expect(
            botReachSpec(FIND).cards.some(
                (c) =>
                    c.owner === "me" &&
                    c.zone === "graveyard" &&
                    c.name === "Myr Battlesphere"
            )
        ).toBe(true);
    });

    it("the engine offers the cast, and the Bot plays the recursion", () => {
        expect(castable(FIND)).toBe(true);
        expect(withTemporaryDefinition(FIND, () => playBotReach(FIND))).toEqual(
            { outcome: "played" }
        );
    });
});

describe("the generated position poses an artifact card in the holder's graveyard (issue #4352)", () => {
    // CR 115.1 — "target artifact card in your graveyard" needs one there.
    const RECURSION = instant(
        "artifact-recursion",
        { type: "Artifact", zone: "graveyard", controller: "you" },
        {
            types: ["Sorcery"],
            manaCost: { W: 1 },
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "hand" },
            ] as CardDefinition["effects"],
        }
    );
    const RETURN_ALL_THE_WAY = instant(
        "artifact-reanimation",
        { type: "Artifact", zone: "graveyard", controller: "you" },
        {
            types: ["Sorcery"],
            manaCost: { W: 1, generic: 3 },
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ] as CardDefinition["effects"],
        }
    );

    it("seeds an artifact in the holder's graveyard", () => {
        expect(
            botReachSpec(RECURSION).cards.some(
                (c) =>
                    c.owner === "me" &&
                    c.zone === "graveyard" &&
                    c.name === "Myr Battlesphere"
            )
        ).toBe(true);
    });

    it("leaves a creature spell's graveyard without one", () => {
        expect(
            botReachSpec(instant("creature", {})).cards.some(
                (c) => c.zone === "graveyard" && c.name === "Myr Battlesphere"
            )
        ).toBe(false);
    });

    it("the engine offers the cast, and the Bot plays a recursion spell", () => {
        expect(castable(RECURSION)).toBe(true);
        expect(
            withTemporaryDefinition(RECURSION, () => playBotReach(RECURSION))
        ).toEqual({ outcome: "played" });
    });

    it("the Bot plays one that sacrifices an artifact to return another", () => {
        const swap = {
            ...RETURN_ALL_THE_WAY,
            id: "bot-reach-target-test:artifact-swap",
            manaCost: { R: 1, generic: 2 },
            additionalCosts: { sacrificeFilter: { types: ["Artifact"] } },
        } as CardDefinition;
        expect(withTemporaryDefinition(swap, () => playBotReach(swap))).toEqual(
            { outcome: "played" }
        );
    });

    it("the Bot plays one that returns the artifact to the battlefield", () => {
        expect(
            withTemporaryDefinition(RETURN_ALL_THE_WAY, () =>
                playBotReach(RETURN_ALL_THE_WAY)
            )
        ).toEqual({ outcome: "played" });
    });
});

describe("a combat trick is posed in a declared combat once the main phases passed it over (issue #4264)", () => {
    const TRICK = instant("trick", {}, { effects: PUMP });
    const combat = (def: CardDefinition) => botReachSpec(def, TRICK_WINDOW);

    it("declares the holder's attacker blocked, holder holding priority", () => {
        const spec = combat(TRICK);
        expect(spec.phase).toBe("DECLARE_BLOCKERS");
        expect(spec.activePlayer).toBe("me");
        expect(spec.priority).toBe("me");
        expect(spec.combat?.blockers).toHaveLength(1);
    });

    it("the engine offers the cast in that position", () => {
        withTemporaryDefinition(TRICK, () => {
            const { state, holderId, instanceId } = buildBotReachState(
                TRICK,
                0,
                TRICK_WINDOW
            );
            const player = state.players.find((p) => p.id === holderId)!;
            const card = player.hand.find((c) => c.id === instanceId)!;
            expect(getLegalActions(state, player, card)).toContain("cast");
        });
    });

    it("leaves the main-phase windows exactly as they were", () => {
        expect(botReachSpec(TRICK).phase).toBe("PRECOMBAT_MAIN");
        expect(botReachSpec(TRICK, "POSTCOMBAT_MAIN").phase).toBe(
            "POSTCOMBAT_MAIN"
        );
    });

    it("poses no combat for a removal spell or a sorcery pump", () => {
        expect(combatTrickPosition(instant("removal", {}))).toBeNull();
        const sorcery = instant(
            "sorcery",
            {},
            { types: ["Sorcery"], effects: PUMP }
        );
        expect(combatTrickPosition(sorcery)).toBeNull();
    });

    it("the Bot casts the trick in that combat", () => {
        expect(
            withTemporaryDefinition(TRICK, () => playBotReach(TRICK))
        ).toEqual({ outcome: "played" });
    });
});

// CR 615.7 — a shield on "any target" absorbs only damage about to be dealt:
// a main phase holds none, so it is posed in the trick's declared combat.
describe("a damage shield on any target is posed in a declared combat (issue #11925)", () => {
    const SHIELD: EffectOp[] = [
        {
            op: "preventDamage",
            mode: "next-n",
            to: { target: 0 },
            amount: 4,
            duration: { phase: "end-of-turn" },
        },
    ];

    it("an any-target shield gets the trick's combat", () => {
        const shield = instant(
            "any-shield",
            { type: "any" },
            { effects: SHIELD }
        );
        expect(combatTrickPosition(shield)?.phase).toBe("DECLARE_BLOCKERS");
    });

    it("a creature-target shield gets it too", () => {
        const shield = instant("creature-shield", {}, { effects: SHIELD });
        expect(combatTrickPosition(shield)?.phase).toBe("DECLARE_BLOCKERS");
    });

    it("a player-only shield gets no combat", () => {
        const shield = instant(
            "player-shield",
            { type: "player" },
            { effects: SHIELD }
        );
        expect(combatTrickPosition(shield)).toBeNull();
    });

    it("the Bot casts Sunfire Balm in that combat", () => {
        expect(playBotReach(getCardByName("Sunfire Balm")!)).toEqual({
            outcome: "played",
        });
    });
});

// Issue #5816 — a shield on the opponent's attacker (Warning, CR 615.1a) is
// worth a card only once the attacker is blocked by a creature it would kill.
describe("an answer to the opponent's attacker is posed after blocks once earlier windows passed it over (issue #5816)", () => {
    const warning = getCardByName("Warning")!;

    it("Warning's target slot is posed on the OPPONENT's attacker, blocked by the holder's creature", () => {
        // The pose reads the Bot's own beneficence sign: a source-scoped shield
        // signed as a gift posed Warning on the holder's own attacker.
        const spec = botReachSpec(warning, BLOCKED_ATTACK_WINDOW);
        expect(spec.phase).toBe("DECLARE_BLOCKERS");
        expect(spec.activePlayer).toBe("opp");
        expect(spec.priority).toBe("me");
        expect(spec.combat?.attackers).toEqual(["Hill Giant"]);
        expect(spec.combat?.blockers).toEqual([
            { blocker: "Grizzly Bears", blocking: [0] },
        ]);
        // No Castle: its +0/+2 would keep the blocker alive anyway.
        expect(spec.cards.some((c) => c.name === "Castle")).toBe(false);
    });

    it("poses nothing for a spell that helps its own attacker", () => {
        expect(
            blockedAttackPose(
                instant(
                    "own-attacker",
                    { combatRoleFilter: "attacking" },
                    {
                        effects: PUMP,
                    }
                )
            )
        ).toBeNull();
    });

    it("the Bot casts Warning in that combat", () => {
        expect(playBotReach(warning)).toEqual({ outcome: "played" });
    });
});

// Issue #4265 — a sorcery whose creature target is named by a mana value or a
// keyword no plain catalogue body carries. Each was refused by the engine for a
// human too (`position-unmodelled`); the position now poses the body, and the
// Bot casts the removal at it.
describe("a sorcery removal spell's narrowed target is posed and played (CR 115.1)", () => {
    const removal = (
        slug: string,
        requirement: Partial<TargetRequirement>
    ): CardDefinition => ({
        ...instant(slug, requirement),
        types: ["Sorcery"],
    });
    const shapes: ReadonlyArray<readonly [string, CardDefinition]> = [
        [
            "mana value N or greater",
            removal("sorcery-mv", { mvFilter: { min: 3 } }),
        ],
        [
            "a printed keyword (defender)",
            removal("sorcery-defender", { requireAbility: "defender" }),
        ],
        [
            "a keyword only a grant can supply",
            removal("sorcery-grant-only", {
                requireAbility: GRANT_ONLY_KEYWORD,
            }),
        ],
    ];
    it.each(shapes)("%s", (_label, def) => {
        expect(castable(def)).toBe(true);
        expect(withTemporaryDefinition(def, () => playBotReach(def))).toEqual({
            outcome: "played",
        });
    });

    it("a mana value bound the position cannot read poses nothing", () => {
        const def = removal("sorcery-mv-x", {
            mvFilter: { max: "X" },
            subtypeFilter: ["Human"],
        });
        expect(
            withTemporaryDefinition(def, () => targetPoseCards(def))
        ).toEqual([]);
    });
});

describe("mana value equality and granted keyword with a combat role (issue #4265)", () => {
    it("an exact mana value is posed", () => {
        const def = { ...instant("mv-eq", { mvFilter: { equals: 3 } }) };
        expect(castable(def)).toBe(true);
    });

    it("a granted keyword with a combat role poses nothing", () => {
        const def = instant("grant-only-attacking", {
            requireAbility: GRANT_ONLY_KEYWORD,
            combatRoleFilter: ["attacking"],
        });
        expect(targetPose(def).cards).toEqual([]);
    });
});

// Issue #4842 — a discard leg behind an `additionalCosts.oneOf` disjunction
// (CR 601.2b) is posed with its fodder in hand, like a flat discard cost.
describe("costPose — discard leg of a caster-chosen additional cost", () => {
    it("holds a card to discard for Bone Shards", () => {
        const hand = costPose(getCardByName("Bone Shards")!).cards.filter(
            (c) => c.zone === "hand"
        );
        expect(hand.length).toBeGreaterThan(0);
    });

    it("plays Bone Shards", () => {
        expect(playBotReach(getCardByName("Bone Shards")!).outcome).toBe(
            "played"
        );
    });
});

// Issue #8531 (CR 601.2h) — "exile six cards from your graveyard" as an
// additional cost is unpayable on the position's one-card graveyard, so the
// engine refused the cast and the card read `position-unmodelled`.
describe("costPose — graveyard exile as an additional cost", () => {
    it("plays Abhorrent Oculus", () => {
        expect(playBotReach(getCardByName("Abhorrent Oculus")!)).toEqual({
            outcome: "played",
        });
    }, 300_000);
});

// CR 701.12 — an enters-trigger that exchanges control of the card itself for
// an opposing creature is only worth casting against a better body than its own.
describe("targetPose — exchange of control", () => {
    it("poses the opponent a creature worth taking for Gilded Drake", () => {
        const cards = targetPose(getCardByName("Gilded Drake")!).cards;
        expect(cards).toEqual([
            { name: "Force of Nature", owner: "opp", zone: "battlefield" },
        ]);
    });

    it("poses nothing for a creature that only takes control", () => {
        const def: CardDefinition = {
            id: "bot-reach-test:steal",
            name: "Bot Reach Steal",
            rarity: "common",
            manaCost: { U: 1 },
            types: ["Sorcery"],
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "gainControl",
                    target: { target: 0 },
                    controller: "controller",
                },
            ],
        };
        expect(targetPose(def).cards).toEqual([]);
    });

    it("plays Gilded Drake", () => {
        expect(playBotReach(getCardByName("Gilded Drake")!).outcome).toBe(
            "played"
        );
    }, 300_000);
});

describe("the generated position poses a subtype card in a graveyard (CR 115.1, 700.2a)", () => {
    const RETURN: EffectOp[] = [
        { op: "moveZone", target: { target: 0 }, to: "hand" },
    ];
    const recursion = (subtype: string): TargetRequirement => ({
        type: "card",
        count: 1,
        subtypeFilter: [subtype],
        zone: "graveyard",
        controller: "you",
    });
    const modal: CardDefinition = {
        id: "bot-reach-target-test:subtype-modal",
        name: "Bot Reach Target subtype-modal",
        rarity: "common",
        manaCost: { B: 1, generic: 1 },
        types: ["Instant"],
        modes: [
            {
                id: "first",
                label: "First",
                oracleText: "x",
                targetRequirement: recursion("Villain"),
                effects: RETURN,
            },
            {
                id: "second",
                label: "Second",
                oracleText: "y",
                targetRequirement: recursion("Hero"),
                effects: RETURN,
            },
        ],
        modeSelection: { min: 1, max: 2 },
    };

    it("each mode's subtype sits in the holder's graveyard", () => {
        const posed = withTemporaryDefinition(modal, () =>
            targetPoseCards(modal)
        );
        for (const subtype of ["Villain", "Hero"]) {
            const card = posed.find((c) =>
                (getCardByName(c.name).subtypes ?? []).includes(subtype)
            );
            expect(card).toMatchObject({ owner: "me", zone: "graveyard" });
        }
        expect(botCanCast(modal)).toBe(true);
    });

    it("a single-target creature-card subtype is posed too", () => {
        const def = instant(
            "subtype-creature-card",
            { ...recursion("Goblin"), type: "Creature" },
            { effects: RETURN }
        );
        const posed = withTemporaryDefinition(def, () => targetPoseCards(def));
        const card = posed.find((c) => c.zone === "graveyard");
        expect(card).toBeDefined();
        const body = getCardByName(card!.name);
        expect(body.types).toContain("Creature");
        expect(body.subtypes).toContain("Goblin");
        expect(botCanCast(def)).toBe(true);
    });

    it("a subtype no catalogue card carries is not posed, and the cast is refused", () => {
        const def = instant(
            "subtype-unknown",
            recursion("Test-Unprinted-Subtype"),
            { effects: RETURN }
        );
        expect(
            withTemporaryDefinition(def, () => targetPoseCards(def))
        ).toEqual([]);
        expect(castable(def)).toBe(false);
    });
});
