// The hate role (ADR 0192 Amendment I, point 5): the card that denies a goal
// to the other deck — graveyard hate on `in-graveyard`, an attack tax or a
// creature sweep on `go-wide`, a land destruction or a Blood Moon on `ramp`.
// Hate lives mostly in static effects and replacements whose reach is a
// closure: each such shape is named unread, never guessed into a tag.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import type { ExpandedCardDefinition } from "../../../../cards/types";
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
        ],
        // Its controller's own graveyard shuffled back: no hate.
        not: [
            "Faithless Looting",
            "Swords to Plowshares",
            "Raise Dead",
            "Feldon's Cane",
        ],
    },
    "in-graveyard.land": {
        tags: ["Tormod's Crypt", "Bojuka Bog"],
        not: ["Faithless Looting"],
    },
    "in-graveyard.creature": {
        // Surgical Extraction: the graveyard of its target's owner.
        tags: ["Tormod's Crypt", "Relic of Progenitus", "Surgical Extraction"],
        not: ["Raise Dead"],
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
        ],
        // One creature's indestructibility; hexproof, which no sweep
        // targets; the sweep itself.
        not: [
            "Ephemeral Shields",
            "Veil of Summer",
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

    it("a shape that may deny a goal and cannot be read is named, under the hate role", () => {
        const unread = (name: string) =>
            capabilitiesOf(card(name))
                .unread.filter((shape) => shape.relation === "hate")
                .map((shape) => `${shape.family} ${shape.site}`);
        // CR 614.1a: whose cards a graveyard replacement takes is a closure.
        expect(unread("Rest in Peace")).toContain(
            "in-graveyard replacementEffects[0]"
        );
        expect(unread("Grafdigger's Cage")).toContain(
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
        // Which permanents a static keyword grant reaches is a closure.
        expect(unread("Avacyn, Angel of Hope")).toContain(
            "mass-removal staticEffects[0]"
        );
        // An Aura's protection is the one creature's it enchants.
        expect(unread("Black Ward")).toEqual([]);
        // Read, so not unread.
        expect(unread("Ghostly Prison")).toEqual([]);
        expect(unread("Blood Moon")).toEqual([]);
    });
});
