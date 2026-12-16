// Every Capability rule on real catalogue definitions (ADR 0192): per
// registry row and side, cards it tags and cards it does not, named — and
// what a tagged card asks, the magnitude it carries, and the shapes a rule
// reports unread.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import { expandCompiledStatics } from "../../../../cards/compiledStatics";
import type {
    EffectCardFilter,
    EffectOp,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import { CAPABILITY_RULES, capabilitiesOf, capabilityRuleKey } from "../derive";

/** The definition the engine plays, Trigger Descriptors expanded. */
const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

/** Per rule: cards it tags, cards it does not. */
const CASES: Record<string, { tags: string[]; not: string[] }> = {
    "reanimatable.provides": {
        tags: ["Griselbrand"],
        // Both shuffle themselves out of the graveyard; a spell is no creature.
        not: ["Worldspine Wurm", "Emrakul, the Aeons Torn", "Lightning Bolt"],
    },
    "reanimatable.requires": {
        tags: ["Reanimate", "Animate Dead", "Exhume"],
        not: ["Show and Tell"],
    },
    "self-mills.provides": {
        tags: ["Thought Scour", "Hermit Druid"],
        not: ["Faithless Looting"],
    },
    "self-mills.requires": {
        tags: ["Treasure Cruise", "Abhorrent Oculus"],
        not: ["Ancestral Recall"],
    },
    "discard-outlet.provides": {
        tags: ["Faithless Looting", "Entomb"],
        not: ["Thought Scour"],
    },
    "discard-outlet.requires": {
        tags: ["Treasure Cruise"],
        not: ["Lightning Bolt"],
    },
    "cheat-target.provides": {
        tags: ["Griselbrand", "Emrakul, the Aeons Torn"],
        not: ["Forest", "Lightning Bolt"],
    },
    "cheat-target.requires": {
        tags: ["Show and Tell", "Natural Order"],
        // A cheat that sacrifices its card; a cheat of artifacts only.
        not: ["Sneak Attack", "Tinker"],
    },
    "value-on-etb.provides": {
        tags: ["Craterhoof Behemoth", "Flickerwisp"],
        not: ["Griselbrand"],
    },
    "value-on-etb.requires": {
        tags: ["Sneak Attack", "Flash", "Ephemerate"],
        not: ["Show and Tell"],
    },
    "value-on-attack.provides": {
        tags: ["Emrakul, the Aeons Torn"],
        not: ["Griselbrand"],
    },
    "value-on-attack.requires": {
        tags: ["Sneak Attack"],
        // Its creature never gains haste: it cannot attack before it goes.
        not: ["Flash"],
    },
    "value-on-death.provides": {
        tags: ["Worldspine Wurm"],
        not: ["Griselbrand"],
    },
    "value-on-death.requires": {
        tags: ["Goblin Bombardment", "Flash"],
        not: ["Show and Tell"],
    },
    "value-on-cast.provides": {
        tags: ["Lightning Bolt", "Griselbrand"],
        not: ["Forest"],
    },
    "value-on-cast.requires": {
        tags: ["Tendrils of Agony", "Beast Whisperer"],
        // A noncreature cast trigger is cheap-spell's; a trigger on ANY
        // player's spell asks nothing of its own deck.
        not: ["Monastery Swiftspear", "Chalice of the Void"],
    },
    "cheap-artifact.provides": {
        tags: ["Mox Pearl"],
        not: ["Lightning Bolt"],
    },
    "cheap-artifact.requires": {
        tags: ["Tolarian Academy", "Frogmite"],
        not: ["Tinker"],
    },
    "big-artifact.provides": {
        tags: ["Blightsteel Colossus"],
        not: ["Griselbrand"],
    },
    "big-artifact.requires": {
        tags: ["Tinker", "Goblin Welder"],
        not: ["Show and Tell"],
    },
    "cheap-spell.provides": {
        tags: ["Lightning Bolt"],
        not: ["Griselbrand"],
    },
    "cheap-spell.requires": {
        tags: ["Monastery Swiftspear", "Snapcaster Mage", "Young Pyromancer"],
        not: ["Tendrils of Agony"],
    },
    "go-wide.provides": {
        tags: ["Lingering Souls"],
        // One body of its own; a Clue is no creature.
        not: ["Griselbrand", "Tireless Tracker"],
    },
    "go-wide.requires": {
        tags: ["Gaea's Cradle", "Craterhoof Behemoth", "Chord of Calling"],
        not: ["Tolarian Academy"],
    },
    "sacrifice-fodder.provides": {
        tags: ["Lingering Souls", "Tireless Tracker"],
        not: ["Griselbrand"],
    },
    "sacrifice-fodder.requires": {
        tags: ["Goblin Bombardment", "Natural Order"],
        // It sacrifices itself, never another permanent.
        not: ["Wasteland"],
    },
    "land-enters.provides": {
        tags: [
            "Polluted Delta",
            "Rampant Growth",
            "Knight of the Reliquary",
            "Primeval Titan",
            // A choice by categories, each a land type.
            "Gaea's Balance",
            // One more land drop (CR 305.2): a static, then a spell.
            "Exploration",
            "Explore",
            // Every land card of the graveyard.
            "Splendid Reclamation",
            "Aftermath Analyst",
            // A target land card in a graveyard.
            "Restore",
            // From the top of the library, with no choice to bind.
            "Planar Genesis",
            "U.S.S. Voyager, Lone Wanderer",
            "Skyward Eye Prophets",
            // A land that puts itself onto the battlefield, from hand or
            // from the graveyard.
            "Urban Retreat",
            "Drownyard Temple",
            // A token whose own ability fetches.
            "Sami's Curiosity",
            // A trigger it grants to its controller's creatures.
            "Nadu, Winged Wisdom",
            // A basic Forest card from hand.
            "Gaea's Touch",
            // A land token.
            "Temporal Anomaly",
            // "A permanent card" can be a land (ADR 0192 Amendment I): from
            // the graveyard, from the library, from each player's hand.
            "Sun Titan",
            "Obzedat's Aid",
            "Wargate",
            "Planar Bridge",
            "Show and Tell",
            // Exiled and returned, or exiled off the library and put in.
            "Flickerwisp",
            "Deep Space 9",
        ],
        not: [
            // The turn's own land drop, whatever zone it is played from.
            "Forest",
            "Taiga",
            "Crucible of Worlds",
            "Courser of Kruphix",
            // The land goes to another player.
            "Boseiju, Who Endures",
            "Path to Exile",
            // A look and a reveal that find creatures only.
            "Aang, at the Crossroads",
            "Raph & Mikey, Troublemakers",
            // "A Rebel permanent card": a land is no Rebel.
            "Ramosian Sergeant",
            "Ancestral Recall",
        ],
    },
    "land-enters.requires": {
        tags: [
            "Lotus Cobra",
            "Tireless Tracker",
            // One head of two.
            "Necklace of Girion",
            // Any player's land, its controller's payoff.
            "Sarinth Greatwurm",
            // A spell that asks whether one entered this turn.
            "Searing Blaze",
        ],
        not: [
            "Knight of the Reliquary",
            // They act on whoever played the land.
            "Ankh of Mishra",
            "Tectonic Instability",
            // A union over Dwarves; a spell conditional on its kicker.
            "Giott, King of the Dwarves",
            "Bog Down",
        ],
    },
    "lands-in-graveyard.provides": {
        tags: [
            "Wasteland",
            "Polluted Delta",
            "Fireblast",
            // The land discards itself (CR 702.29a cycling, channel).
            "Boseiju, Who Endures",
            "Tolaria West",
            // A kicker (CR 702.33a), a flashback cost (CR 702.34a), a
            // cumulative upkeep (CR 702.24a).
            "Bog Down",
            "Lava Dart",
            "Polar Kraken",
            // Sacrificed at resolution: an Op, then an optional payment.
            "Scapeshift",
            "Bog Elemental",
            // Discarded as a cost, or as it enters.
            "Trade Routes",
            "Magmatic Insight",
            "Mox Diamond",
            "Raven's Crime",
            // Sacrificed as it enters.
            "Heart of Yavimaya",
            // A land is one of the named choices.
            "Akki Scrapchomper",
            "Dredge",
            // Sacrificed by a trigger: the land itself, then a chosen one.
            "City of Traitors",
            "Serendib Djinn",
            // Every player sacrifices one of their own choice, its controller
            // among them: a spell, a death trigger, each player's upkeep.
            "Tremble",
            "Hurloon Shaman",
            "Mana Vortex",
            "Destructive Flow",
            "Pox",
            "Worms of the Earth",
            // Whoever controlled a creature that died, its controller too.
            "Earthlink",
            // Paid to keep the card, or to keep its drawback away.
            "Psychic Allergy",
            "Infernal Denizen",
            // Discards lands to the retrace it grants.
            "Six",
            // "Sacrifice a permanent": a land is one. A cost, an additional
            // cost, an Op, an optional payment, a trigger, every player.
            "Barrin, Master Wizard",
            "Claws of Gix",
            "Infernal Tribute",
            "Pious Evangel",
            "Angelic Purge",
            "Perilous Research",
            "Witherbloom Charm",
            "Phyrexian Negator",
            "Crack the Earth",
            // The cost of an ability it grants.
            "Lunarch Mantle",
            // Offered to the controller of any permanent it targets.
            "Chain of Vapor",
            // Lands its controller chooses, then destroyed.
            "Sundering Titan",
            // Any means that can take a land there (ADR 0192 Amendment I): a
            // card its controller discards, as an effect or as a cost; one
            // every player discards; a whole hand.
            "Faithless Looting",
            "Mind Over Matter",
            "Liliana of the Veil",
            "Wheel of Fortune",
            // A card searched into the graveyard.
            "Entomb",
            // Cards off the top of its controller's library, or of a
            // player's they may choose to be their own.
            "Stitcher's Supplier",
            "Hermit Druid",
            "Thought Scour",
            // A look whose rest goes to the graveyard.
            "Satyr Wayfinder",
            // A discard at random, as an effect and as a cost; one of two
            // additional costs; a flashback cost; a cost it grants.
            "Desperate Ravings",
            "Mage il-Vec",
            "Bitter Triumph",
            "Twinned Vision",
            "Tin Street Market",
            // Every land destroyed, its controller's among them, or only
            // theirs: alone, among other types, as "all permanents", in a
            // trigger.
            "Armageddon",
            "Ravages of War",
            "Jokulhaups",
            "Obliterate",
            "Devastation",
            "Desolation Angel",
            "Soulscour",
            "Worldslayer",
            // Each player keeps the lands they choose and sacrifices the rest.
            "Global Ruin",
            "Cataclysm",
            // "You may sacrifice this land."
            "Safe Haven",
        ],
        not: [
            "Forest",
            // One land type; one land; an opponent's piles; no land at all.
            "Boil",
            "Flashfires",
            "Stone Rain",
            "Bend or Break",
            "Planar Cleansing",
            "Wrath of God",
            // Its lands go to hand, not to the graveyard.
            "Planar Overlay",
            "Sunder",
            // Sacrificed only as the penalty for not paying.
            "Rupture Spire",
            "Crosis's Catacombs",
            // The penalty for not paying, and the opponent chooses the land.
            "Demonic Hordes",
            // A tax on what players cast or attack with.
            "Drought",
            "Flooded Woodlands",
            "Reclamation",
            // Another player's land; a target player's permanent.
            "Yawning Fissure",
            "Misguided Rage",
            "Destructive Urge",
            // A discard of creature cards only; another player's discard.
            "Survival of the Fittest",
            "Hymn to Tourach",
            // Its controller chooses, from another player's hand.
            "Coercion",
            // A creature only; a token; a permanent of a colour, which a land
            // seldom has.
            "Natural Order",
            "Hardened Tactician",
            "Dystopia",
            "Renounce the Guilds",
            // Lands its controller chooses to untap, or to return to hand.
            "Rewind",
            "Golgari Rot Farm",
        ],
    },
    "lands-in-graveyard.requires": {
        tags: [
            "Crucible of Worlds",
            "Ramunap Excavator",
            "Splendid Reclamation",
            "Aftermath Analyst",
            "Yawgmoth's Will",
            // Paid with land cards of the graveyard.
            "Hostile Desert",
            "Harvest Wurm",
            // Enters as a copy of one.
            "Echoing Deeps",
            // A land is one of the named targets.
            "Pulse of Murasa",
            // Counted by a static effect: an amount, then a condition.
            "Knight of the Reliquary",
            "Terravore",
            "Elvish Reclaimer",
        ],
        not: [
            "Tireless Tracker",
            "Raise Dead",
            "Sun Titan",
            // Paid with any cards of the graveyard.
            "Grim Lavamancer",
            "Kroxa and Kunoros",
        ],
    },
};

const fired = (key: string, name: string): boolean => {
    const rule = CAPABILITY_RULES.find(
        (r) => capabilityRuleKey(r.capability, r.relation) === key
    );
    if (!rule) throw new Error(`no rule ${key}`);
    return rule.read(card(name)).fires;
};

describe("Capability rules on real catalogue cards (ADR 0192)", () => {
    it("every rule has a named case, and every case a rule", () => {
        expect(
            CAPABILITY_RULES.map((r) =>
                capabilityRuleKey(r.capability, r.relation)
            ).sort()
        ).toEqual(Object.keys(CASES).sort());
    });

    it("a tagged provider carries a magnitude exactly when its registry row declares one", () => {
        const wrong = CAPABILITY_RULES.filter(
            (r) => r.relation === "provides"
        ).flatMap((rule) => {
            const declared =
                CAPABILITY_REGISTRY.find((row) => row.id === rule.capability)
                    ?.magnitude ?? null;
            return CASES[capabilityRuleKey(rule.capability, "provides")].tags
                .filter((name) => {
                    const reading = rule.read(card(name)) as {
                        magnitude?: number;
                    };
                    const carries = reading.magnitude !== undefined;
                    return carries !== (declared !== null);
                })
                .map((name) => `${rule.capability}: ${name}`);
        });
        expect(wrong).toEqual([]);
    });

    for (const [key, { tags, not }] of Object.entries(CASES)) {
        it(`${key}: tags ${tags.join(", ")}; not ${not.join(", ")}`, () => {
            expect(tags.filter((name) => !fired(key, name))).toEqual([]);
            expect(not.filter((name) => fired(key, name))).toEqual([]);
        });
    }
});

describe("what a tagged card carries", () => {
    it("a provided row with a magnitude carries the card's mana value (CR 202.3), or the tokens it makes", () => {
        const of = (name: string, capability: string): number | null => {
            const derived = capabilitiesOf(card(name));
            return derived.magnitudes[derived.provides.indexOf(capability)];
        };
        expect(of("Griselbrand", "reanimatable")).toBe(8);
        expect(of("Blightsteel Colossus", "big-artifact")).toBe(12);
        expect(of("Mox Pearl", "cheap-artifact")).toBe(0);
        expect(of("Lightning Bolt", "cheap-spell")).toBe(1);
        expect(of("Lingering Souls", "go-wide")).toBe(2);
        expect(of("Tireless Tracker", "sacrifice-fodder")).toBe(1);
        // A row that declares no magnitude carries none.
        expect(of("Exploration", "land-enters")).toBeNull();
    });

    it("a requirer says where it works from and where it reads its provider", () => {
        const asks = (name: string, capability: string) => {
            const derived = capabilitiesOf(card(name));
            return derived.asks[derived.requires.indexOf(capability)];
        };
        expect(asks("Reanimate", "reanimatable")).toEqual({
            from: "hand",
            suppliedIn: "graveyard",
        });
        expect(asks("Natural Order", "cheat-target")).toEqual({
            from: "hand",
            suppliedIn: "library",
        });
        expect(asks("Sneak Attack", "value-on-attack")).toEqual({
            from: "battlefield",
            suppliedIn: "hand",
        });
        expect(asks("Goblin Welder", "big-artifact")).toEqual({
            from: "battlefield",
            suppliedIn: "graveyard",
        });
        expect(asks("Snapcaster Mage", "cheap-spell")).toEqual({
            from: "hand",
            suppliedIn: "graveyard",
        });
    });
});

describe("a graveyard play grant", () => {
    it("requires lands-in-graveyard only while it lets lands be played", () => {
        const will = card("Yawgmoth's Will");
        const castOnly: ExpandedCardDefinition = {
            ...will,
            effects: (will.effects ?? []).map((op) =>
                op.op === "grantGraveyardPlay"
                    ? { ...op, actions: ["cast" as const] }
                    : op
            ),
        };
        expect(capabilitiesOf(will).requires).toContain("lands-in-graveyard");
        expect(capabilitiesOf(castOnly).requires).not.toContain(
            "lands-in-graveyard"
        );
    });
});

describe("where a provided Capability works from", () => {
    const home = (name: string, capability: string) => {
        const derived = capabilitiesOf(card(name));
        return derived.homes[derived.provides.indexOf(capability)];
    };

    it("land-enters: in play for a static, an ability or a repeating trigger; in hand for a spell or a trigger on its own arrival", () => {
        expect(home("Exploration", "land-enters")).toBe("battlefield");
        expect(home("Knight of the Reliquary", "land-enters")).toBe(
            "battlefield"
        );
        expect(home("Polluted Delta", "land-enters")).toBe("battlefield");
        // It enters OR attacks: in play it still supplies.
        expect(home("Primeval Titan", "land-enters")).toBe("battlefield");
        expect(home("Rampant Growth", "land-enters")).toBe("hand");
        expect(home("Explore", "land-enters")).toBe("hand");
        expect(home("Arboreal Grazer", "land-enters")).toBe("hand");
        expect(home("Urban Retreat", "land-enters")).toBe("hand");
        expect(home("Drownyard Temple", "land-enters")).toBe("graveyard");
    });

    it("a row read by zone alone carries none", () => {
        expect(home("Griselbrand", "reanimatable")).toBeNull();
    });
});

describe("what a rule cannot read is named, never guessed", () => {
    const graveyardLandsUnread = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).unread.filter(
            (u) => u.capability === "lands-in-graveyard"
        );

    it("a static effect whose amount or condition is a closure is unread (CR 611.3a)", () => {
        const threshold: ExpandedCardDefinition = {
            ...card("Griselbrand"),
            staticEffects: [
                {
                    kind: "pt-buff",
                    applies: () => true,
                    condition: () => true,
                    power: 2,
                    toughness: 2,
                },
            ],
        };
        expect(graveyardLandsUnread(threshold)).toEqual([
            {
                capability: "lands-in-graveyard",
                relation: "requires",
                site: "staticEffects[0]",
                reason: "a static effect whose amount or condition is a closure: what it counts is not data",
            },
        ]);
        expect(capabilitiesOf(threshold).requires).not.toContain(
            "lands-in-graveyard"
        );
    });

    it("a static effect rebuilt from a compiled descriptor is read off the descriptor", () => {
        const counting = (types: readonly ("Land" | "Creature")[]) =>
            expandCompiledStatics({
                ...card("Griselbrand"),
                staticEffects: undefined,
                compiledStaticEffects: [
                    {
                        kind: "pt-cda",
                        appliesTo: "self",
                        count: { kind: "graveyard-cards", types },
                    },
                ],
            }) as ExpandedCardDefinition;
        expect(capabilitiesOf(counting(["Land"])).requires).toContain(
            "lands-in-graveyard"
        );
        expect(capabilitiesOf(counting(["Creature"])).requires).not.toContain(
            "lands-in-graveyard"
        );
        // Read, and it counts no land: nothing is unread either way.
        expect(graveyardLandsUnread(counting(["Creature"]))).toEqual([]);
    });

    it("a static condition over a graveyard is read by the card types it counts", () => {
        const gated = (types?: readonly ("Land" | "Creature")[]) =>
            expandCompiledStatics({
                ...card("Griselbrand"),
                staticEffects: undefined,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 2,
                        toughness: 2,
                        condition: {
                            kind: "graveyard-count",
                            atLeast: 3,
                            ...(types ? { types } : {}),
                        },
                    },
                ],
            }) as ExpandedCardDefinition;
        const requires = (types?: readonly ("Land" | "Creature")[]) =>
            capabilitiesOf(gated(types)).requires.includes(
                "lands-in-graveyard"
            );
        expect(requires(["Land"])).toBe(true);
        expect(requires(["Creature"])).toBe(false);
        // Threshold counts every card: no land is asked for.
        expect(requires()).toBe(false);
        expect(graveyardLandsUnread(gated())).toEqual([]);
    });

    it("keeping some and sacrificing the rest provides only when a land can be among the rest", () => {
        const sweeping = (
            filter?: EffectCardFilter
        ): ExpandedCardDefinition => ({
            ...card("Global Ruin"),
            effects: [
                {
                    op: "chooseCategorized",
                    player: "controller",
                    zone: "battlefield",
                    categories: [{ label: "Any", filter: {} }],
                    onPicked: "keep",
                    sweep: { action: "sacrifice", filter },
                    prompt: "Choose what to keep.",
                },
            ],
        });
        const provides = (filter?: EffectCardFilter) =>
            capabilitiesOf(sweeping(filter)).provides.includes(
                "lands-in-graveyard"
            );
        expect(provides()).toBe(true);
        expect(provides({ type: "Land" })).toBe(true);
        expect(provides({ excludeType: "Land" })).toBe(false);
        expect(provides({ type: "Creature" })).toBe(false);
    });

    it("a sweep of every land provides only over its controller's lands, whole", () => {
        type Select = Extract<EffectOp, { op: "forEach" }>["select"];
        const provides = (
            narrowed: Partial<Extract<Select, { set: "permanents" }>>,
            op: "destroy" | "tap" = "destroy"
        ) =>
            capabilitiesOf({
                ...card("Armageddon"),
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            filter: { type: "Land" },
                            ...narrowed,
                        },
                        effects: [{ op, target: { ref: "$each" } }],
                    },
                ] as EffectOp[],
            }).provides.includes("lands-in-graveyard");
        expect(provides({})).toBe(true);
        expect(provides({ controller: "controller" })).toBe(true);
        expect(provides({ controller: "opponent" })).toBe(false);
        expect(provides({ damagedBySourceThisGame: true })).toBe(false);
        expect(provides({}, "tap")).toBe(false);
    });

    it("a death trigger with no Trigger Head is unread and tags nothing", () => {
        const wurm = card("Worldspine Wurm");
        const headless: ExpandedCardDefinition = {
            ...wurm,
            triggeredAbilities: (wurm.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const derived = capabilitiesOf(headless);
        expect(derived.provides).not.toContain("value-on-death");
        expect(
            derived.unread.filter((u) => u.capability === "value-on-death")
        ).toEqual([
            {
                capability: "value-on-death",
                relation: "provides",
                site: "triggeredAbilities[0]",
                reason: "a CREATURE_DIED trigger with no Trigger Head: who died is decided by a closure",
            },
        ]);
    });

    it("an enters trigger with no head is still read when its entry factory was given the card's own scope (`factoryHead`)", () => {
        const wisp = card("Flickerwisp");
        const headless: ExpandedCardDefinition = {
            ...wisp,
            triggeredAbilities: (wisp.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const derived = capabilitiesOf(headless);
        expect(derived.provides).toContain("value-on-etb");
        expect(
            derived.unread.filter((u) => u.capability === "value-on-etb")
        ).toEqual([]);
        const unscoped: ExpandedCardDefinition = {
            ...headless,
            triggeredAbilities: (headless.triggeredAbilities ?? []).map(
                ({ factoryHead: _given, ...ability }) => ability
            ),
        };
        expect(
            capabilitiesOf(unscoped).unread.filter(
                (u) => u.capability === "value-on-etb"
            )
        ).toEqual([
            {
                capability: "value-on-etb",
                relation: "provides",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            },
        ]);
    });

    it("a token count computed in play tags the card and is unread for the magnitude", () => {
        const souls = card("Lingering Souls");
        const dynamic: ExpandedCardDefinition = {
            ...souls,
            effects: (souls.effects ?? []).map((op) => ({
                ...op,
                count: { count: { zone: "hand", controller: "controller" } },
            })) as ExpandedCardDefinition["effects"],
        };
        const derived = capabilitiesOf(dynamic);
        expect(derived.provides).toContain("go-wide");
        expect(derived.magnitudes[derived.provides.indexOf("go-wide")]).toBe(0);
        expect(
            derived.unread.filter((u) => u.capability === "go-wide")
        ).toEqual([
            {
                capability: "go-wide",
                relation: "provides",
                site: "spell",
                reason: "a token count computed in play: the magnitude does not count it",
            },
        ]);
    });

    it("an imperative body with no script is named once for the card, under no rule", () => {
        const probe = capabilitiesOf(card("Gitaxian Probe"));
        expect(probe.opaque).toEqual([
            {
                site: "spell",
                reason: "an imperative body with no Effect Script: what it does is a closure",
            },
        ]);
        expect(probe.unread).toEqual([]);
        expect(capabilitiesOf(card("Lightning Bolt")).opaque).toEqual([]);
    });
});
