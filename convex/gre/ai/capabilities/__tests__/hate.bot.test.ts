// The hate role (ADR 0192 Amendment I, point 5): the card that denies a goal
// to the other deck — graveyard hate on `in-graveyard`, an attack tax or a
// creature sweep on `go-wide`, a land destruction or a Blood Moon on `ramp`.
// Hate lives mostly in static effects and replacements whose reach is a
// closure: each such shape is named unread, never guessed into a tag.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { resolveCompiledStatic } from "../../../../cards/compiledStatics";
import type { PermanentFilter } from "../../../../cards/filters";
import type { EffectOp, ExpandedCardDefinition } from "../../../../cards/types";
import { capabilitiesOf, derivedSides } from "../derive";

const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

const hates = (name: string): readonly string[] =>
    capabilitiesOf(card(name)).hates;

/** Per goal: cards that deny it, cards that do not. */
const CASES: Record<string, { tags: string[]; not: string[] }> = {
    // CR 406: exiled from a graveyard not only its controller's.
    "in-graveyard.any": {
        tags: [
            "Tormod's Crypt",
            "Relic of Progenitus",
            "Bojuka Bog",
            "Rest in Peace",
            // Target cards in a target player's graveyard shuffled into a
            // library (CR 701.24a), or exiled from any graveyard by a mode.
            "Memory's Journey",
            "Kozilek's Command",
            // A card at random from a target opponent's graveyard.
            "Crabomination",
            // A trigger on a card put into any graveyard exiles it.
            "Planar Void",
            // Spells cast from a graveyard forbidden (CR 601.3).
            "Soulless Jailer",
            "Grafdigger's Cage",
        ],
        // Its controller's own graveyard shuffled back: no hate. Every
        // player's hand and graveyard shuffled back, a spell cap: no hate.
        not: [
            "Faithless Looting",
            "Swords to Plowshares",
            "Raise Dead",
            "Feldon's Cane",
            "Timetwister",
            "Arcane Laboratory",
        ],
    },
    "in-graveyard.land": {
        tags: ["Tormod's Crypt", "Bojuka Bog"],
        not: ["Faithless Looting"],
    },
    "in-graveyard.creature": {
        // Surgical Extraction: the graveyard of its target's owner.
        tags: [
            "Tormod's Crypt",
            "Relic of Progenitus",
            "Surgical Extraction",
            // A delayed trigger exiles the target creature as it dies
            // (CR 603.7a).
            "Whippoorwill",
            "Grafdigger's Cage",
        ],
        // Only noncreature spells are kept from being cast.
        not: ["Raise Dead", "Soulless Jailer"],
    },
    // CR 508.1h: a cost to attack; a cap on attackers; a creature sweep.
    "go-wide": {
        tags: [
            "Ghostly Prison",
            "Propaganda",
            "Caverns of Despair",
            "Pyroclasm",
            "Wrath of God",
            // Damage to each creature an opponent controls (CR 120.3).
            "Tectonic Hazard",
            // An overloaded spell sweeps its targets (CR 702.96a).
            "Mizzium Mortars",
            "Winds of Abandon",
            // A static -1/-1 over creatures not only its controller's
            // (CR 613.4c, 704.5f), read off its compiled filter.
            "Dread of Night",
            "Illness in the Ranks",
            "Night of Souls' Betrayal",
            // An ability granted to a land that damages each creature
            // (CR 613.1f).
            "Noxious Field",
            // A granted upkeep trigger that sacrifices the creature bearing
            // it, granted to every creature (CR 613.1f).
            "Magus of the Tabernacle",
            // Piles: one taken whole (CR 700.3).
            "Do or Die",
            // Each player keeps one of each type and sacrifices the rest
            // (CR 701.21a).
            "Cataclysm",
        ],
        // Life gain is `aggro`'s hate, never `go-wide`'s.
        not: [
            "Lightning Bolt",
            "Swords to Plowshares",
            "Armageddon",
            "Absorb",
            // A static that grows creatures; its controller's own
            // creatures shrink; the card itself.
            "Crusade",
            "Flowstone Surge",
            "Ruham Djinn",
            // Creatures of one chosen type (the owner's NO).
            "Engineered Plague",
            // A sweep of enchantments, of noncreature permanents; piles and
            // keeps of lands only.
            "Tranquility",
            "Filter Out",
            "Bend or Break",
            "Global Ruin",
            // An Aura's -2/-2 lowers the one creature it enchants.
            "Dead Weight",
        ],
    },
    // `go-wide`'s reading, shared (an attack tax or cap, a creature sweep),
    // an attack restriction on every creature, damage prevented at its
    // attacking source or in combat, and life gain, the owner's tentative
    // call: its controller gains life (CR 119.3), or has lifelink
    // (CR 702.15b).
    aggro: {
        tags: [
            "Ghostly Prison",
            "Propaganda",
            "Pyroclasm",
            "Wrath of God",
            // An overload (CR 702.96a), a static -1/-1 (CR 613.4c).
            "Electrickery",
            "Elesh Norn, Grand Cenobite",
            // Creatures that can't attack (CR 508.1c).
            "Moat",
            "Ensnaring Bridge",
            // All combat damage prevented (CR 615.1a), or a creature's that
            // may be an opponent's.
            "Holy Day",
            "Darkness",
            "Maze of Ith",
            "Kor Haven",
            "Absorb",
            "Lightning Helix",
            "Kitchen Finks",
            "Healing Salve",
            "Baneslayer Angel",
            "Batterskull",
            // Lifelink granted by a script, or a token made with it.
            "Rush of Battle",
            "Give In to Violence",
            "Sorin, Lord of Innistrad",
        ],
        // Life given to an opponent (Fiery Justice), or to the controller of
        // the creature exiled (Swords to Plowshares).
        not: [
            "Lightning Bolt",
            "Swords to Plowshares",
            "Fiery Justice",
            "Armageddon",
            "Llanowar Elves",
            // Life gained by a token it makes (a Food), or by a keyword
            // chosen among others.
            "Hot Dog Cart",
            "Ezrim, Agency Chief",
            // An ability any player may activate denies the other deck
            // nothing it does not deny its controller.
            "Warmonger",
            // A sweep of enchantments.
            "Tranquility",
            // Combat damage prevented for its controller's own creature, or
            // for the card itself.
            "Ebony Horse",
            "Urborg Phantom",
            "Loafing Giant",
        ],
    },
    // A removal that can take another player's land, whatever else it
    // takes; a sacrifice of lands asked of each player (CR 701.21a);
    // nonbasics made basic types (CR 305.7); lands held down, their type
    // or their mana changed.
    ramp: {
        tags: [
            "Armageddon",
            "Stone Rain",
            "Wasteland",
            "Blood Moon",
            "Magus of the Moon",
            "Pillage",
            "Acidic Slime",
            "Vindicate",
            "Jokulhaups",
            "Tremble",
            "Wildfire",
            // Lands held down in the untap step (CR 502.3): a cap or a skip
            // whose filter lets lands through.
            "Winter Orb",
            "Choke",
            "Stasis",
            // A land type changed (CR 305.7): by a static over lands, by an
            // Aura on a land, by an effect on a target land.
            "Glaciers",
            "Sea's Claim",
            "Jinx",
            "Mystic Compass",
            "Reef Shaman",
            // The mana a land makes replaced (CR 106.12b).
            "Infernal Darkness",
            "Reality Twist",
            "Damping Sphere",
            // An Aura that destroys the land it enchants (CR 303.4).
            "Blight",
            "Uncontrolled Infestation",
            "Brink of Disaster",
            // A land sacrificed by the player a trigger names (CR 701.21a):
            // each player in their upkeep, the player a creature damages.
            "Destructive Flow",
            "Destructive Urge",
            // A keep whose rest is sacrificed; lands chosen among every
            // player's, then destroyed.
            "Global Ruin",
            "Sundering Titan",
        ],
        // A nonland permanent (Abrupt Decay), a coloured one (Northern
        // Paladin: a land has no colour, CR 105.2c), its controller's own
        // lands (Crop Rotation, Roiling Regrowth).
        not: [
            "Swords to Plowshares",
            "Pyroclasm",
            "Forest",
            "Abrupt Decay",
            "Northern Paladin",
            "Crop Rotation",
            "Roiling Regrowth",
            // Each player sacrifices a creature, not a land.
            "Innocent Blood",
            // Creatures held down, never lands; an Aura on a creature.
            "Smoke",
            "Blizzard",
            "Thelon's Curse",
            "Merseine",
            // Lands with a non-mana ability: which lands is a closure.
            "Tsabo's Web",
            // A land type changed by counters (the owner's NO), among lands
            // of a chosen type (a mode), or only its controller's land.
            "Gaea's Liege",
            "Vision Charm",
            "Unstable Frontier",
            // Mana of its controller's basics; a Mountain's mana by an
            // imperative trigger.
            "Pulse of Llanowar",
            "Chaos Moon",
            // An Aura that destroys the creature it enchants.
            "Dwindle",
            // Lands chosen among every player's and untapped, not taken.
            "Frantic Search",
            // Damage by nonbasic lands; mana tapped away.
            "Price of Progress",
            "Power Sink",
        ],
    },
    // Indestructible or protection granted to its controller's creatures
    // as a group (CR 702.12b, 702.16e), by a spell, a mode, an activated or
    // a triggered ability.
    "mass-removal": {
        tags: [
            "Dauntless Escort",
            "Selfless Spirit",
            "Boros Charm",
            "Soul of New Phyrexia",
            "Hero of Goma Fada",
            "Akroma's Blessing",
            "Dominaria's Judgment",
            // A static grant over a group, read off its filter (CR 702.12b):
            // other permanents, other legendaries, artifacts, every land,
            // a creature type.
            "Avacyn, Angel of Hope",
            "Avacyn's Memorial",
            "Darksteel Forge",
            "Terra Eternal",
            "Sliver Hivelord",
            "Crested Sunmare",
            // All damage to its controller's creatures from a source of a
            // colour prevented (CR 615.1a).
            "Surge of Salvation",
        ],
        // One creature's indestructibility, the card's own (Svyelun) or
        // one target's; hexproof, which no sweep targets, given to a
        // group by a static or a script; combat damage prevented; the
        // sweep itself.
        not: [
            "Ephemeral Shields",
            "Voice of All",
            "Svyelun of Sea and Sky",
            "Veil of Summer",
            "Asceticism",
            "Privileged Position",
            "Family Reunion",
            "Holy Day",
            "Spore Cloud",
            "Wrath of God",
            "Swords to Plowshares",
        ],
    },
};

describe("the hate role (ADR 0192 Amendment I, point 5)", () => {
    for (const [goal, { tags, not }] of Object.entries(CASES)) {
        it(`${goal}: denied by ${tags.join(", ")}; not by ${not.join(", ")}`, () => {
            expect(tags.filter((name) => !hates(name).includes(goal))).toEqual(
                []
            );
            expect(not.filter((name) => hates(name).includes(goal))).toEqual(
                []
            );
        });
    }

    it("hate is no side of the goal: the card is neither its enabler nor its payoff for it", () => {
        const derived = capabilitiesOf(card("Ghostly Prison"));
        expect(derived.hates).toEqual(["go-wide", "aggro"]);
        const sides = derivedSides(derived);
        expect([...sides.enabler, ...sides.payoff]).not.toContain("go-wide");
        expect([...sides.enabler, ...sides.payoff]).not.toContain("aggro");
    });

    it("in-graveyard: a shape that reaches only its controller's own graveyard, or no graveyard, denies nothing", () => {
        const denies = (def: ExpandedCardDefinition): boolean =>
            capabilitiesOf(def).hates.some((goal) =>
                goal.startsWith("in-graveyard.")
            );
        // The target cards in its controller's own graveyard.
        const journey = card("Memory's Journey");
        const ownCards: ExpandedCardDefinition = {
            ...journey,
            additionalTargetRequirements: (
                journey.additionalTargetRequirements ?? []
            ).map((req) => ({ ...req, controller: "you" as const })),
        };
        expect(denies(journey)).toBe(true);
        expect(denies(ownCards)).toBe(false);
        // CR 603.6c: a card put into its controller's own graveyard.
        const voidCard = card("Planar Void");
        const ownGraveyard: ExpandedCardDefinition = {
            ...voidCard,
            triggeredAbilities: (voidCard.triggeredAbilities ?? []).map(
                (ability) => ({
                    ...ability,
                    head: { kind: "graveyard-entry", graveyard: "yours" },
                })
            ),
        };
        expect(denies(voidCard)).toBe(true);
        expect(denies(ownGraveyard)).toBe(false);
        // CR 603.7a: a delayed trigger on its controller's own creature.
        const whippoorwill = card("Whippoorwill");
        const ownCreature: ExpandedCardDefinition = {
            ...whippoorwill,
            activatedAbilities: (whippoorwill.activatedAbilities ?? []).map(
                (ability) => ({
                    ...ability,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                })
            ),
        };
        expect(denies(whippoorwill)).toBe(true);
        expect(denies(ownCreature)).toBe(false);
        // A card at random from its controller's own graveyard.
        const crab = card("Crabomination");
        const ownPick: ExpandedCardDefinition = {
            ...crab,
            triggeredAbilities: (crab.triggeredAbilities ?? []).map(
                (ability) => ({
                    ...ability,
                    targetRequirement: {
                        type: "player",
                        count: 1,
                        controller: "you",
                    },
                })
            ),
        };
        expect(denies(crab)).toBe(true);
        expect(denies(ownPick)).toBe(false);
        // CR 601.3: a restriction that forbids a spell from every zone names
        // no graveyard.
        const jailer = card("Soulless Jailer");
        const everyZone: ExpandedCardDefinition = {
            ...jailer,
            staticEffects: (jailer.staticEffects ?? []).map((effect) => ({
                ...effect,
                forbids: (_caster: string, spell: { types: string[] }) =>
                    !spell.types.includes("Creature"),
            })) as ExpandedCardDefinition["staticEffects"],
        };
        expect(denies(jailer)).toBe(true);
        expect(denies(everyZone)).toBe(false);
    });

    it("ramp: a land edict or a land Aura that reaches only its controller's own lands denies nothing", () => {
        // CR 701.21a: "that player" of its controller's own upkeep only.
        const flow = card("Destructive Flow");
        const ownUpkeep: ExpandedCardDefinition = {
            ...flow,
            triggeredAbilities: (flow.triggeredAbilities ?? []).map(
                (ability) => ({
                    ...ability,
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                })
            ),
        };
        expect(capabilitiesOf(flow).hates).toContain("ramp");
        expect(capabilitiesOf(ownUpkeep).hates).not.toContain("ramp");
        // CR 303.4b: an Aura that may enchant only its controller's land.
        const blight = card("Blight");
        const ownLand: ExpandedCardDefinition = {
            ...blight,
            targetRequirement: { type: "Land", count: 1, controller: "you" },
        };
        expect(capabilitiesOf(blight).hates).toContain("ramp");
        expect(capabilitiesOf(ownLand).hates).not.toContain("ramp");
    });

    it("mass-removal: a shield given to an opponent's permanents, to the card itself, or from combat damage only denies nothing", () => {
        // CR 613.1f: the grant's reach is its filter.
        const avacyn = card("Avacyn, Angel of Hope");
        const grant = (filter: PermanentFilter): ExpandedCardDefinition => ({
            ...avacyn,
            staticEffects: [
                resolveCompiledStatic({
                    kind: "keyword-grant",
                    filter,
                    keyword: "indestructible",
                }),
            ],
        });
        expect(
            capabilitiesOf(grant({ controllerRelation: "you" })).hates
        ).toContain("mass-removal");
        expect(
            capabilitiesOf(grant({ controllerRelation: "opponents" })).hates
        ).not.toContain("mass-removal");
        expect(
            capabilitiesOf(grant({ controllerRelation: "self" })).hates
        ).not.toContain("mass-removal");
        // The creatures of a chosen type: a group.
        const chosenType: ExpandedCardDefinition = {
            ...avacyn,
            staticEffects: [
                resolveCompiledStatic({
                    kind: "keyword-grant",
                    appliesTo: "chosen-subtype",
                    youControl: true,
                    keyword: "indestructible",
                }),
            ],
        };
        expect(capabilitiesOf(chosenType).hates).toContain("mass-removal");
        // CR 615.1a: combat damage only, or an opponent's creatures.
        const surge = card("Surge of Salvation");
        const prevention = (
            change: Record<string, unknown>
        ): ExpandedCardDefinition => ({
            ...surge,
            effects: (surge.effects ?? []).map((op) =>
                op.op === "preventDamage"
                    ? ({ ...op, ...change } as EffectOp)
                    : op
            ),
        });
        expect(capabilitiesOf(prevention({})).hates).toContain("mass-removal");
        expect(
            capabilitiesOf(prevention({ combatOnly: true })).hates
        ).not.toContain("mass-removal");
        expect(
            capabilitiesOf(
                prevention({
                    match: { controller: "opponent", cardType: "Creature" },
                })
            ).hates
        ).not.toContain("mass-removal");
        expect(
            capabilitiesOf(
                prevention({
                    match: {
                        controller: "controller",
                        cardType: "Planeswalker",
                    },
                })
            ).hates
        ).not.toContain("mass-removal");
    });

    it("a shape that may deny a goal and cannot be read is named, under the hate role", () => {
        const unread = (name: string) =>
            capabilitiesOf(card(name))
                .unread.filter((shape) => shape.relation === "hate")
                .map((shape) => `${shape.family} ${shape.site}`);
        // CR 614.1a: whose cards a graveyard replacement takes is a closure.
        expect(unread("Rest in Peace")).toContain(
            "in-graveyard replacementEffects[0]"
        );
        // CR 601.3: a cast restriction is read by asking it of a spell in a
        // graveyard and in a hand.
        expect(unread("Grafdigger's Cage")).not.toContain(
            "in-graveyard staticEffects[0]"
        );
        expect(unread("Arcane Laboratory")).not.toContain(
            "in-graveyard staticEffects[0]"
        );
        expect(unread("Moat")).toContain("go-wide staticEffects[0]");
        // `aggro` reads it: every creature it stops is one that attacks.
        expect(unread("Moat")).not.toContain("aggro staticEffects[0]");
        expect(unread("Ensnaring Bridge")).not.toContain(
            "aggro staticEffects[0]"
        );
        // Whose damage a prevention replacement stops is a closure.
        expect(unread("Solitary Confinement")).toContain(
            "aggro replacementEffects[0]"
        );
        // Which lands an untap restriction holds is read off its filter,
        // unless a predicate picks them (Tsabo's Web); a land type change
        // riding on counters names its lands by a closure.
        expect(unread("Winter Orb")).not.toContain("ramp staticEffects[0]");
        expect(unread("Tsabo's Web")).toContain("ramp staticEffects[0]");
        expect(unread("Gaea's Liege")).toContain("ramp staticEffects[1]");
        expect(unread("Glaciers")).toEqual([]);
        // Which creatures a hand-written static -1/-1 lowers is a closure;
        // a compiled one is read off its filter.
        expect(unread("Ruham Djinn")).toContain("go-wide staticEffects[0]");
        expect(unread("Night of Souls' Betrayal")).toEqual([]);
        // Which creatures a hand-written grant reaches is a closure.
        expect(unread("The Tabernacle at Pendrell Vale")).toContain(
            "go-wide staticEffects[0]"
        );
        expect(unread("Magus of the Tabernacle")).toEqual([]);
        // An Aura lowers the one creature it enchants: no sweep to name.
        expect(unread("Dead Weight")).toEqual([]);
        // Which permanents a compiled static keyword grant reaches is read
        // off its filter.
        expect(unread("Avacyn, Angel of Hope")).toEqual([]);
        // An Aura's protection is the one creature's it enchants.
        expect(unread("Black Ward")).toEqual([]);
        // Read, so not unread.
        expect(unread("Ghostly Prison")).toEqual([]);
        expect(unread("Blood Moon")).toEqual([]);
    });
});
