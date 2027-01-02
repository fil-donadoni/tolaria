// Every Capability rule on real catalogue definitions (ADR 0192): per goal
// (a family, or one of its variants, Amendment I) and side, cards it tags and
// cards it does not, named — and
// what a tagged card asks, the magnitude it carries, and the shapes a rule
// reports unread.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { strengthInPlay } from "../rules/strength";
import { CAPABILITY_FAMILIES } from "../../../../cards/capabilityRegistry";
import { expandCompiledStatics } from "../../../../cards/compiledStatics";
import type {
    EffectCardFilter,
    EffectOp,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import {
    CAPABILITY_RULES,
    capabilitiesOf,
    capabilityRuleKeys,
    ruleGoalsOn,
} from "../derive";

/** The definition the engine plays, Trigger Descriptors expanded. */
const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

/** Per goal and side (`<goal>.<enabler|payoff>`): cards its family's rule
 *  tags with it, cards it does not. */
const CASES: Record<string, { tags: string[]; not: string[] }> = {
    // The cheat family: what (creature, artifact, nonland permanent card) by
    // where from. The payoff is a card of the kind worth cheating (mana value
    // 4 or more), that stays in the zone.
    "cheat.creature-from-hand.payoff": {
        // Strong by its body or by what it does, whatever it costs.
        tags: [
            "Griselbrand",
            "Emrakul, the Aeons Torn",
            "Barrowgoyf",
            "Snapcaster Mage",
            "Leovold, Emissary of Trest",
        ],
        // No better in play than a plain 3/3.
        not: [
            "Civic Gardener",
            "Elven Riders",
            "Sol Ring",
            "Forest",
            "Lightning Bolt",
        ],
    },
    "cheat.creature-from-library.payoff": {
        // It shuffles itself away from a graveyard, never from a library.
        tags: ["Worldspine Wurm"],
        not: ["Sol Ring", "Forest"],
    },
    "cheat.creature-from-graveyard.payoff": {
        tags: ["Griselbrand"],
        // Both shuffle themselves out of the graveyard; a spell is no creature.
        not: ["Worldspine Wurm", "Emrakul, the Aeons Torn", "Lightning Bolt"],
    },
    "cheat.artifact-from-hand.payoff": {
        tags: ["Blightsteel Colossus"],
        not: ["Griselbrand", "Sol Ring"],
    },
    "cheat.artifact-from-library.payoff": {
        tags: ["Blightsteel Colossus"],
        not: ["Griselbrand"],
    },
    "cheat.artifact-from-graveyard.payoff": {
        tags: ["Myr Battlesphere"],
        not: ["Griselbrand", "Forest"],
    },
    "cheat.permanent-from-hand.payoff": {
        tags: ["Griselbrand", "Emrakul, the Aeons Torn", "Necropotence"],
        // A land has no mana cost to cheat (CR 202.1b).
        not: ["Forest", "Lightning Bolt", "Sol Ring"],
    },
    "cheat.permanent-from-library.payoff": {
        tags: ["Necropotence", "Worldspine Wurm"],
        not: ["Forest", "Dwarven Armory"],
    },
    "cheat.permanent-from-graveyard.payoff": {
        tags: ["Griselbrand", "Necropotence"],
        not: ["Worldspine Wurm", "Forest", "Dwarven Armory"],
    },
    // The enabler is a card put onto the battlefield with its mana cost
    // unpaid, whatever happens to it after, read as the narrowest kind its
    // pick lets through, from the zone it picks in.
    "cheat.creature-from-hand.enabler": {
        tags: [
            "Elvish Piper",
            "Quicksilver Amulet",
            // Sacrificed at end of turn, or at once unless its cost is paid.
            "Sneak Attack",
            "Through the Breach",
            "Flash",
        ],
        // Any permanent; a card of mana value X, the X paid; a free cast of a
        // creature card under what its permission cost (Aluren).
        not: ["Show and Tell", "Metathran Aerostat", "Aluren"],
    },
    "cheat.creature-from-library.enabler": {
        tags: [
            "Natural Order",
            // Cards revealed or looked at off the top until one is put in.
            "Oath of Druids",
            "Thicket Elemental",
            // One more than the creature sacrificed for it.
            "Neoform",
        ],
        // A card of mana value up to the X paid for it, or up to what its
        // controller could pay by then, is tutored, not cheated.
        not: [
            "Tinker",
            "Elvish Piper",
            "Green Sun's Zenith",
            "Aang, at the Crossroads",
        ],
    },
    "cheat.creature-from-graveyard.enabler": {
        tags: [
            "Reanimate",
            "Animate Dead",
            "Exhume",
            // Every creature card of the graveyards: at once, or exiled from
            // there first by the same script.
            "Twilight's Call",
            "Living End",
            "Living Death",
            // The target of one mode, or of a reflexive trigger.
            "Live or Die",
            "Young Necromancer",
            // The top creature card of the graveyard.
            "Mistmoon Griffin",
            // Exiled again at the next end step, picked or the top one.
            "Goryo's Vengeance",
            "Shallow Grave",
            "Corpse Dance",
            // A ceiling above what it costs.
            "Unearth",
            "Helping Hand",
            // The card an ability of its own exiled from a graveyard; a
            // creature card there it enters as a copy of.
            "Emperor of Bones",
            "Superior Spider-Man",
        ],
        // From hand; any permanent card; lands only; a ceiling its controller
        // could pay by then, or the X paid.
        not: [
            "Show and Tell",
            "Sun Titan",
            "Splendid Reclamation",
            "Bishop of Rebirth",
            "Cavalier of Night",
            "Stir the Grave",
        ],
    },
    "cheat.artifact-from-hand.enabler": {
        tags: ["Copper Gnomes", "Master Transmuter"],
        not: ["Elvish Piper", "Tinker"],
    },
    "cheat.artifact-from-library.enabler": {
        tags: ["Tinker"],
        // It finds what its own mana would cast.
        not: ["Natural Order", "Goblin Welder", "Soul of Mirrodin"],
    },
    "cheat.artifact-from-graveyard.enabler": {
        tags: ["Goblin Welder"],
        // Up to three mana, on the turn its controller has three.
        not: ["Reanimate", "Tinker", "Goblin Engineer"],
    },
    "cheat.permanent-from-hand.enabler": {
        // An artifact, creature, enchantment or land card; an Equipment.
        // A permission to cast spells of a creature type for free
        // (CR 118.9); the card discarded from hand, cast for free.
        tags: [
            "Show and Tell",
            "Stoneforge Mystic",
            "Dracogenesis",
            "Malcolm, Alluring Scoundrel",
        ],
        not: ["Elvish Piper", "Sneak Attack"],
    },
    "cheat.permanent-from-library.enabler": {
        // Enchantment cards.
        tags: [
            "Enduring Ideal",
            "Academy Rector",
            // Artifact or creature cards revealed and exiled, permanent cards
            // exiled off the top, then put in.
            "Indomitable Creativity",
            "Deep Space 9",
            // A card cast or played without paying its mana cost (CR 118.9):
            // off the top of a library, searched out of it, or hidden away
            // from it (CR 702.75a); an opponent's card, read as one off a
            // library.
            "Etali, Primal Conqueror",
            "Q, Your Illustrious Host",
            "Wanda's Vision",
            "Urza, Lord High Artificer",
            "Ugin, Eye of the Storms",
            "Shelldock Isle",
            "Dauthi Voidwalker",
            "Crabomination",
        ],
        // Lands only, one kind or another (a basic land or a Planet).
        // Rebels and Mercenaries cost about what the ability does.
        // A free cast of an instant card; a cast paid for; cascade, which
        // finds a card cheaper than the spell already paid.
        not: [
            "Torrential Gearhulk",
            "Ragavan, Nimble Pilferer",
            "Bloodbraid Elf",
            "Natural Order",
            "Tinker",
            "Genesis Device",
            // A land card of each basic land type.
            "Gaea's Balance",
            "Rathi Fiend",
            "Lin Sivvi, Defiant Hero",
        ],
    },
    "cheat.permanent-from-graveyard.enabler": {
        tags: [
            "Archon of Falling Stars",
            // Every enchantment card.
            "Replenish",
            // A ceiling that grows with its power.
            "Guardian Scalelord",
        ],
        // Creature cards; artifact cards; permanents exiled from the
        // battlefield and returned; creature cards picked at random or split
        // into piles; a land that comes back itself.
        not: [
            "Reanimate",
            "Goblin Welder",
            "Parallax Wave",
            "Moldgraf Monstrosity",
            "Death or Glory",
            "Ba Sing Se",
            // A ceiling its controller could pay by then.
            "Sun Titan",
            "Season of the Burrow",
            "Sun-Blessed Healer",
        ],
    },
    "in-graveyard.any.enabler": {
        tags: [
            // A mill of the cards off the top, unchosen (CR 701.17a); a
            // look until a match whose rest goes to the graveyard.
            "Thought Scour",
            "Hermit Druid",
            // A discard, a search into the graveyard, a land that spends
            // itself, a creature sacrificed as a cost of its own.
            "Faithless Looting",
            "Entomb",
            "Wasteland",
            "Sakura-Tribe Elder",
            // A discard of creature cards only: a creature card is a card.
            "Survival of the Fittest",
            // Off the top of the library, some or all: surveil (CR 701.25a),
            // explore (CR 701.44a), manifest dread (CR 701.62a), the cards a
            // dig or a reveal does not keep, the pile not taken.
            "Taigam's Scheming",
            "Cenote Scout",
            "Manifest Dread",
            "Tamiyo, Collector of Tales",
            "Neurok Familiar",
            "Fact or Fiction",
            // A token it makes discards a card as its cost.
            "Voldaren Epicure",
            // Its other face does it: a split half, an inset spell, a back
            // face (CR 709.1, 716.1, 712.1).
            "Fast // Furious",
            "Vastlands Scavenger",
            "Conqueror's Galleon",
            // The player whose upkeep it is; a token it makes mills; cards
            // found, some of which an opponent sends there; a hand swept.
            "Oath of Druids",
            "Mole Man, Moloid Master",
            "Gifts Ungiven",
            "Noxious Vapors",
            // Paid to keep a drawback away: a creature or an artifact
            // sacrificed, two cards milled, a land an opponent picks.
            "Lord of the Pit",
            "Minion of Leshrac",
            "Yawgmoth Demon",
            "Deep Spawn",
            "Demonic Hordes",
            // Permanents sacrificed for damage dealt; cards discarded.
            "Lich",
            "Recall",
        ],
        // It draws; an Aura sacrificed only when its creature leaves; a scry
        // goes to the bottom; every card revealed goes to hand.
        not: [
            "Ancestral Recall",
            "Animate Dead",
            "Preordain",
            "Dark Confidant",
        ],
    },
    "in-graveyard.any.payoff": {
        tags: [
            // Delve (CR 702.66a), a cost exiling cards from the graveyard.
            "Treasure Cruise",
            "Abhorrent Oculus",
            // Threshold: a static condition counting every card.
            "Werebear",
            // A card taken back, put on top, or cast from there; every one
            // of them given flashback; cards exiled from there as a payment.
            "Regrowth",
            "Reclaim",
            "Snapcaster Mage",
            "Emry, Lurker of the Loch",
            "Past in Flames",
            "Young Necromancer",
            // Threshold and delirium on an activated ability (CR 602.5),
            // and as the condition of a trigger (CR 603.4).
            "Krosan Avenger",
            "Raving Visionary",
            "Crypt Feaster",
            // A spell that costs less for each card there (CR 601.2f).
            "Tolarian Terror",
            "Emrakul, the Promised End",
            // Cards returned at random, one pile of two, or cast from there.
            "Make a Wish",
            "Lurrus of the Dream-Den",
            // Cards there paid for the spell or collected as evidence.
            "Spinning Darkness",
            "Crimestopper Sprite",
            "Flash of Insight",
            // Cards it returns one by one among its targets.
            "Reap",
            // Its own card there exiled for value; a use from there that an
            // ability it grants makes.
            "Sin, Spira's Punishment",
            "Lost in Memories",
            // A card of it buried in the library, for its controller's sake.
            "Epitaph Golem",
            "Soldevi Digger",
            // Card types among the cards there: a power, a static condition,
            // the condition of a trigger. Cards there by sevens, by subtype.
            "Barrowgoyf",
            "Pyrogoyf",
            "Nethergoyf",
            "Dragon's Rage Channeler",
            "Fear of Missing Out",
            "Dark Matter Manipulator",
            "Gran-Gran",
        ],
        // It draws; it counts land cards only; it exiles a card of any
        // graveyard; it picks among the cards it has just milled.
        not: [
            "Ancestral Recall",
            "Knight of the Reliquary",
            "Scrabbling Claws",
            "Surgical Extraction",
            "Something Worth Saving",
        ],
    },
    "in-graveyard.creature.enabler": {
        tags: [
            "Survival of the Fittest",
            "Faithless Looting",
            "Thought Scour",
            "Entomb",
            // A creature sacrificed as a cost: its own, or another.
            "Sakura-Tribe Elder",
            "Carrion Feeder",
            // It explores: only a nonland card can go there.
            "Cenote Scout",
            // Another creature sacrificed to keep a drawback away.
            "Lord of the Pit",
            "Minion of Leshrac",
        ],
        // Lands only: one that sacrifices itself, a cost of two Mountains,
        // every land destroyed.
        not: ["Wasteland", "Fireblast", "Armageddon"],
    },
    "in-graveyard.creature.payoff": {
        tags: [
            // A static amount counting creature cards in graveyards.
            "Mortivore",
            // A creature card returned from there, one or every one: a
            // reanimation is paid by it and enables the cheat.
            "Raise Dead",
            "Animate Dead",
            "Living End",
            "Shallow Grave",
            "Moldgraf Monstrosity",
            "Death or Glory",
            "Sutured Ghoul",
            "Huskburster Swarm",
            // A copy of a creature card there; an amount for each one.
            "Superior Spider-Man",
            "Songs of the Damned",
            "Order of Midnight",
            // Each one counted, and one more; each one that went there this
            // turn; one it exiled from there, put onto the battlefield.
            "Lhurgoyf",
            "Wall of Tombstones",
            "Caller of the Claw",
            "Emperor of Bones",
        ],
        not: [
            "Werebear",
            "Knight of the Reliquary",
            "Treasure Cruise",
            "Regrowth",
        ],
    },
    // The goal is the discard itself (CR 701.9a), watched by its payoff.
    "discard.enabler": {
        tags: [
            // A discard of its controller's choosing, their whole hand, one
            // asked of every player.
            "Faithless Looting",
            "Wheel of Fortune",
            "Liliana of the Veil",
            // A card that discards itself (cycling, CR 702.29a).
            "Street Wraith",
            // A kicker (escalate) paid with a card; a target player who
            // draws, then discards; an ability it grants.
            "Collective Brutality",
            "Dack Fayden",
            "Hard Cover",
            // A Blood token discards a card as its cost.
            "Voldaren Epicure",
            // Every hand swept but for what is kept; a target player who may
            // copy the spell, its controller among them.
            "Noxious Vapors",
            "Chain of Smog",
            // Cast from the graveyard by a discard: retrace (CR 702.81a)
            // discards a land card, jump-start (CR 702.133a) any card.
            "Flame Jab",
            "Radical Idea",
            // A trigger on every player's cast: the caster discards, its
            // controller among them.
            "Oppression",
        ],
        // A search into the graveyard and a mill fill it, never discarding:
        // they enable `in-graveyard`.
        // A target player only made to discard is an opponent, also when
        // another mode lets one draw. A meld face needs its other card.
        not: [
            "Entomb",
            "Thought Scour",
            "Ancestral Recall",
            "Mind Rot",
            "Consult the Necrosages",
            "Urza, Lord Protector",
        ],
    },
    "discard.payoff": {
        // Madness (CR 702.35a); a trigger on its controller's discard, or on
        // cycling the card itself (CR 702.29c): it discards itself.
        tags: [
            "Basking Rootwalla",
            "Fiery Temper",
            "Marauding Mako",
            "Decree of Justice",
            "Grixis Sojourners",
            "Krosan Tusker",
        ],
        // Delve and threshold count the graveyard: `in-graveyard`'s payoff.
        // Cycling that only draws is the enabler.
        not: ["Treasure Cruise", "Werebear", "Lightning Bolt", "Street Wraith"],
    },
    "trigger.enters.payoff": {
        tags: ["Craterhoof Behemoth", "Flickerwisp"],
        not: ["Griselbrand"],
    },
    "trigger.enters.enabler": {
        tags: ["Sneak Attack", "Flash", "Ephemerate"],
        not: ["Show and Tell"],
    },
    "trigger.attacks.payoff": {
        // Annihilator (CR 702.86a), training (CR 702.149a): a keyword that is
        // an attack trigger.
        tags: ["Emrakul, the Aeons Torn", "Gryff Rider"],
        not: ["Griselbrand", "Young Wolf"],
    },
    "trigger.attacks.enabler": {
        // From hand, or from a graveyard: hasted, then gone at end of turn.
        tags: ["Sneak Attack", "Goryo's Vengeance"],
        // Its creature never gains haste: it cannot attack before it goes.
        not: ["Flash"],
    },
    // Leaves holds dies: a trigger on its own departure to any zone fires on
    // its death too, and what kills a permanent makes it leave.
    "trigger.leaves.payoff": {
        tags: ["Thalakos Seer", "Watcher for Tomorrow", "Sundering Titan"],
        // Its death only; its departure to a graveyard only.
        not: [
            "Worldspine Wurm",
            "Arcbound Ravager",
            "Young Wolf",
            "Griselbrand",
        ],
    },
    "trigger.leaves.enabler": {
        tags: [
            // A sacrifice outlet, a cheat that sacrifices its card.
            "Goblin Bombardment",
            "Flash",
            // A flicker, a cheat that exiles its card, a bounce of its
            // controller's own permanent.
            "Ephemerate",
            "Goryo's Vengeance",
            "Obelisk of Undoing",
            "Escape Routes",
            "Get Out",
        ],
        // A cheat that never takes its card away; a return from a graveyard; a
        // bounce of lands only; a bounce of any player's creature.
        not: ["Show and Tell", "Raise Dead", "Hallowed Ground", "Unsummon"],
    },
    "trigger.dies.payoff": {
        tags: [
            "Worldspine Wurm",
            "Thalakos Seer",
            "Arcbound Ravager",
            // Undying (CR 702.93a) and persist (CR 702.79a) are death
            // triggers the keyword alone declares.
            "Young Wolf",
            "Kitchen Finks",
        ],
        not: ["Griselbrand"],
    },
    "trigger.dies.enabler": {
        tags: ["Goblin Bombardment", "Flash"],
        // A cheat that never takes its card away; a flicker, an exile, a
        // bounce: the permanent leaves, it never dies (CR 700.4).
        not: [
            "Show and Tell",
            "Ephemerate",
            "Goryo's Vengeance",
            "Obelisk of Undoing",
        ],
    },
    // The enabler is paid the moment it is cast: a trigger on its own
    // casting (cascade, CR 702.85a), storm (CR 702.40a).
    "spells-cast.enabler": {
        tags: [
            "Bloodbraid Elf",
            "Emrakul, the Aeons Torn",
            "Tendrils of Agony",
        ],
        // A cantrip alone; a spell or a creature that pays on resolution; a
        // land is played, never cast (CR 305.1).
        not: ["Gitaxian Probe", "Lightning Bolt", "Griselbrand", "Forest"],
    },
    "spells-cast.payoff": {
        tags: ["Tendrils of Agony", "Beast Whisperer"],
        // A noncreature cast trigger is cheap-spell's; a trigger on ANY
        // player's spell asks nothing of its own deck.
        not: ["Monastery Swiftspear", "Chalice of the Void"],
    },
    "artifact-count.enabler": {
        tags: ["Mox Pearl"],
        not: ["Lightning Bolt"],
    },
    "artifact-count.payoff": {
        tags: ["Tolarian Academy", "Frogmite"],
        not: ["Tinker"],
    },
    "cheap-spell.enabler": {
        tags: ["Lightning Bolt"],
        not: ["Griselbrand"],
    },
    "cheap-spell.payoff": {
        tags: ["Monastery Swiftspear", "Snapcaster Mage", "Young Pyromancer"],
        not: ["Tendrils of Agony"],
    },
    "go-wide.enabler": {
        tags: ["Lingering Souls"],
        // One body of its own; a Clue is no creature.
        not: ["Griselbrand", "Tireless Tracker"],
    },
    "go-wide.payoff": {
        tags: [
            "Gaea's Cradle",
            "Craterhoof Behemoth",
            "Chord of Calling",
            // Its team pump comes from the keyword, never the definition.
            "Sanguine Evangelist",
        ],
        not: ["Tolarian Academy"],
    },
    "sacrifice-fodder.enabler": {
        tags: ["Lingering Souls", "Tireless Tracker"],
        not: ["Griselbrand"],
    },
    "sacrifice-fodder.payoff": {
        tags: ["Goblin Bombardment", "Natural Order"],
        // It sacrifices itself, never another permanent.
        not: ["Wasteland"],
    },
    "land-enters.enabler": {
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
    "land-enters.payoff": {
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
    "in-graveyard.land.enabler": {
        tags: [
            "Wasteland",
            "Polluted Delta",
            "Fireblast",
            // Surveil puts whatever is on top there (CR 701.25a).
            "Taigam's Scheming",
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
            // Paid to keep a drawback away: cards milled, a land of its
            // controller's an opponent picks (ADR 0192 Amendment IV).
            "Deep Spawn",
            "Demonic Hordes",
            // Nontoken permanents sacrificed; cards discarded.
            "Lich",
            "Recall",
        ],
        not: [
            // It explores: a land revealed goes to hand (CR 701.44a).
            "Cenote Scout",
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
    "in-graveyard.land.payoff": {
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
    // ramp (ADR 0192 Amendment I, point 4): more mana than the land drops
    // give, stated by its enabler. A mana ability that stays (CR 605.1), one
    // more land drop, a land card put in that nets a land.
    "ramp.enabler": {
        tags: [
            "Llanowar Elves",
            "Birds of Paradise",
            "Sol Ring",
            "Mox Pearl",
            "Wild Growth",
            "Exploration",
            "Rampant Growth",
            "Sakura-Tribe Elder",
            // Mana again and again from play, by any ability: a loyalty
            // ability, one that targets, a trigger, an untapped land, a
            // granted ability, a token that stays.
            "Chandra, Torch of Defiance",
            "Deathrite Shaman",
            "Lotus Cobra",
            "Voyaging Satyr",
            "Wilderness Reclamation",
            "Multani's Harmony",
            "Enduring Vitality",
            "Argothian Opportunist",
            // Mana once that nets more than the card and its activation
            // cost: the owner's ruling of 2026-12-18, rituals included. A
            // card spent from hand costs nothing but itself.
            "Black Lotus",
            "Lotus Petal",
            "Lion's Eye Diamond",
            "Lotus Bloom",
            "Dark Ritual",
            "Cabal Ritual",
            "Seething Song",
            "Simian Spirit Guide",
            "Elvish Spirit Guide",
            // A token sacrificed for mana, made again and again in play, by
            // a trigger or an ability that costs less mana than it makes.
            "Pitiless Plunderer",
            "Glittermonger",
            // A token sacrificed for mana, made at all for its controller:
            // by a spell beside its other effect, an arrival or a death, an
            // ability whatever it costs, a draw replaced (the owner's
            // reading of 2026-12-21).
            "Gild",
            "Deadly Derision",
            "Inspired Tinkering",
            "Strike It Rich",
            "Exhibition Magician",
            "Beza, the Bounding Spring",
            "Prized Statue",
            "Patron of the Arts",
            "Most Wanted",
            "Hullbreacher",
            "Treasure Dredger",
            "Vault Robber",
            "Collector's Vault",
            "Treasure Vault",
            // A sketch that names the Treasure, its mana ability unwritten.
            "Ragavan, Nimble Pilferer",
            // Control of a land, by an Aura that enchants only a land or a
            // script that takes a target land: one more land in play.
            "Annex",
            "Conquer",
            "Orcish Squatters",
            // Mana as the permanent leaves play, against what the ability
            // costs to activate only: its body was paid for.
            "Darigaaz's Attendant",
            "Basal Thrull",
            "Cathodion",
            "Su-Chi",
            // A storage land: its mana read off its counters.
            "Sand Silos",
            // A land that puts a land card in, by an ability that keeps it.
            "Horizon of Progress",
            // A land whose mana nets more than the one mana a land drop
            // gives: a fixed amount, an amount read off the board, or more
            // once, spending itself (the owner's reading of 2026-12-19).
            "Ancient Tomb",
            "Urza's Tower",
            "Gaea's Cradle",
            "Tolarian Academy",
            "Cabal Coffers",
            "Crystal Vein",
            // An untap of a target permanent its controller may pick among
            // their lands.
            "Kelpie Guide",
            "Fatestitcher",
            // A bounce land taps for two (CR 305.2 caps the drops, not the
            // mana a land adds).
            "Simic Growth Chamber",
            // Mana once or again, its amount read off the game: the
            // sacrificed permanent's mana value, the artifact and creature
            // cards of an opponent's graveyard.
            "Sacrifice",
            "Burnt Offering",
            "Priest of Yawgmoth",
            "Spoils of Evil",
        ],
        // A land is a land drop; a fetch land nets none; mana once that nets
        // none: a filter (Manamorphose, Chromatic Sphere), a spell or an
        // arrival paying back the card; a land tapping for another color
        // taps once all the same.
        not: [
            "Forest",
            "Polluted Delta",
            // A land that replaces itself as it leaves play nets none.
            "Flagstones of Trokair",
            "Manamorphose",
            "Rapturous Moment",
            "Deconstruct",
            "Chromatic Sphere",
            "Lightning Bolt",
            // Mana as it enters pays the card back.
            "Priest of Gix",
            "Priest of Urabrask",
            "Abundant Growth",
            // Control of any permanent, not of a land.
            "Lay Claim",
            // An untap of any permanent, for mana or once; lands untapped
            // once by a loyalty ability's delayed trigger.
            "Captain of the Mists",
            "Coral Trickster",
            "Teferi, Hero of Dominaria",
            // A Saga chapter fires once (CR 715.2b).
            "Summon: G.F. Ifrit",
            // A filter that costs the mana it adds; a land a filter land is
            // (it nets the one mana of a land drop).
            "Bog Initiate",
            "Graven Cairns",
            // A blink: the land it returns was already in play.
            "Flicker",
            "Flickerwisp",
            "Glimmerpoint Stag",
            // An untap once, for the mana it costs; again and again, but for
            // mana each time; of a nonland permanent only.
            "Twiddle",
            "Formidable Speaker",
            "Thistledown Players",
        ],
    },
    "ramp.payoff": {
        tags: [
            "Primeval Titan",
            "Griselbrand",
            "Wrath of God",
            "Juggernaut",
            // A variable {X} wants more mana whatever its mana value
            // (CR 107.3a): the owner's ruling of 2026-12-18.
            "Fireball",
            "Walking Ballista",
            "Braingeyser",
        ],
        not: [
            "Llanowar Elves",
            "Lightning Bolt",
            "Rampant Growth",
            "Forest",
            // Mana value 3, under the bar of 4.
            "Hypnotic Specter",
        ],
    },
    // removal: one role only, on the enabler side; its variant is what it
    // answers and where.
    "removal.creature.enabler": {
        tags: [
            "Swords to Plowshares",
            "Lightning Bolt",
            "Hero's Downfall",
            "Wrath of God",
            "Pyroclasm",
            "Diabolic Edict",
            "Control Magic",
            "Pacifism",
            // Toughness lowered (CR 704.5f), a fight, a control change, an
            // exile until it leaves, an overloaded spell, a granted ability.
            "Dismember",
            "Toxic Deluge",
            "Pounce",
            "Dominate",
            "Banisher Priest",
            "Damn",
            "Mizzium Mortars",
            "Power of Fire",
            "Rolling Thunder",
            // The creatures across the combat from its target (a delayed
            // trigger's capture); a token's own ability (Munitions).
            "Venomous Breath",
            "Weapons Manufacturing",
            // An Aura that keeps what it enchants from untapping, or taps it
            // each upkeep; a static that keeps a group of creatures from
            // untapping (CR 502.3).
            "Bonds of Quicksilver",
            "Curse of Chains",
            "Meekstone",
            // An Aura that lowers the toughness of what it enchants.
            "Weight of the Underworld",
            "Cursed Flesh",
            // Each player sacrifices (CR 701.21a): by a walk of the players,
            // or by the player whose step begins.
            "Barter in Blood",
            "Demon's Disciple",
            "Keldon Twilight",
            // -1/-1 counters put on a target creature (CR 122.1a).
            "Contagion Clasp",
            "Grim Poppet",
            // A static -N/-N, or an ability that takes its bearer granted to
            // every creature, read off a hand-written closure.
            "Night of Souls' Betrayal",
            "Vile Consumption",
            // The creature across the combat from it (CR 509.1h), and the
            // creatures an opponent controls dealt damage each.
            "Inferno Elemental",
            "Thicket Basilisk",
            "Wildfire Cerberus",
        ],
        // Power alone lowered answers nothing; a blink of its own creature
        // neither.
        not: [
            "Counterspell",
            "Lava Spike",
            "Giant Growth",
            "Stone Rain",
            "Disorient",
            "Ephemerate",
            // The Aura hands what it enchants an ability that untaps it, or
            // grows it (+3/+3): a drawback, no lock; a cap of one untap
            // keeps no creature from untapping.
            "Immobilizing Ink",
            "Leaden Fists",
            "Smoke",
            // An Aura that gives what it enchants something.
            "Ghostly Wings",
            "Zephyr Net",
            "Teferi's Curse",
            // A sacrifice only its controller makes.
            "Lord of the Pit",
            // A +1/+1 counter; a static that grows every creature.
            "Battlegrowth",
            "Glorious Anthem",
            // What the combat partner loses is no answer: its regeneration.
            "Lim-Dûl's Cohort",
            // Its own creatures, made to block; its own permanent destroyed.
            "Tangle Angler",
            "Despotic Scepter",
        ],
    },
    "removal.land.enabler": {
        // The pile of an opponent's lands destroyed (Bend or Break); piles of
        // cards from a library answer nothing (Fact or Fiction).
        tags: [
            "Stone Rain",
            "Sinkhole",
            "Armageddon",
            "Wasteland",
            "Bend or Break",
        ],
        not: [
            "Swords to Plowshares",
            "Naturalize",
            "Forest",
            "Fact or Fiction",
        ],
    },
    "removal.permanent.enabler": {
        tags: [
            "Vindicate",
            "Naturalize",
            "Disenchant",
            "Boomerang",
            "Council's Judgment",
            "Vandalblast",
        ],
        // "you own" (CR 108.3) takes nothing an opponent controls by right.
        not: [
            "Swords to Plowshares",
            "Stone Rain",
            "Counterspell",
            "Despotic Scepter",
            "Get Out",
        ],
    },
    "removal.spell.enabler": {
        tags: ["Counterspell", "Mana Leak", "Force of Will", "Mana Drain"],
        // Ward counters what targets its permanent: a protection, no answer.
        not: ["Duress", "Swords to Plowshares", "Punk Frogs"],
    },
    "removal.hand.enabler": {
        tags: [
            "Duress",
            "Thoughtseize",
            "Hymn to Tourach",
            "Mind Twist",
            "Thought-Knot Seer",
            "Castigate",
        ],
        // A discard of its controller's own cards is `discard`'s; an exile of
        // its own hand takes nothing from an opponent.
        not: ["Faithless Looting", "Counterspell", "Brainstorm", "Hex Magic"],
    },
    // direct-damage: damage or life loss dealt to an opponent outside combat
    // (the owner's ruling of 2026-12-19, issue #13548).
    "direct-damage.enabler": {
        tags: [
            // Any target, a player or a planeswalker, X damage.
            "Lightning Bolt",
            "Lava Spike",
            "Fireball",
            // Divided among targets; every player; each opponent.
            "Arc Lightning",
            "Earthquake",
            "Delayed Blast Fireball",
            // An opponent made to lose life; a target player.
            "Witherbloom Apprentice",
            "Exotic Disease",
            // The controller of a target permanent; the player of a trigger's
            // event, in an opponent's upkeep; the player a creature dealt
            // combat damage to.
            "Detonate",
            "Black Vise",
            "Furnace Scamp",
            // The controller of what the spell destroyed; of the land an Aura
            // enchants.
            "Death Bomb",
            "Cursed Land",
            // An ability the card grants (CR 613.1f); a token's own.
            "Power of Fire",
            "Claim of Erebos",
            "Weapons Manufacturing",
            // The controller of a creature the spell tapped.
            "Backlash",
            // A player a delayed trigger captured: the controller of the
            // creature the spell damaged; the player a creature dealt damage.
            "Searing Blood",
            "Nafs Asp",
            // Each of the targets, any target among them.
            "Meteor Blast",
            "Batroc the Leaper",
            // A closure's `aiEffects` sketch (issue #13768): an upkeep trigger
            // on an Aura host's controller; a symmetric walk of the players; a
            // target player; the controller of a damage event's source.
            "Curse Artifact",
            "Stench of Evil",
            "Inquisition",
            "Justice",
        ],
        // Damage only to creatures, each of two target creatures too; damage
        // or life loss to its controller; combat damage; a planeswalker alone.
        not: [
            "Pyroclasm",
            "Dual Shot",
            "Swords to Plowshares",
            "Mana Vault",
            "Sorrow's Path",
            "Fury",
            "Drain Power",
            "Thoughtseize",
            "Hypnotic Specter",
            "Questing Beast",
        ],
    },
    "direct-damage.payoff": {
        tags: [
            // Spectacle (CR 702.137a).
            "Light Up the Stage",
            "Skewer the Critics",
            // "if an opponent lost life this turn", on a trigger, on entering,
            // in a script.
            "Bat Whisperer",
            "Stromkirk Bloodthief",
            "Frilled Sparkshooter",
            "Kaito, Bane of Nightmares",
            // Start your engines! (CR 702.179d): speed rises as an opponent
            // loses life.
            "Muraganda Raceway",
            "Endrider Catalyzer",
            // A trigger on this creature dealing damage, combat damage or any,
            // to a player or an opponent (CR 510.2).
            "Black Widow, Daring Operative",
            "Psychic Frog",
            "Questing Beast",
            "Hypnotic Specter",
            // On creatures you control dealing combat damage to a player.
            "Professional Face-Breaker",
            "Ongoing Investigation",
            // "if this creature dealt damage to an opponent this turn".
            "Whirling Dervish",
        ],
        // A burn spell; damage to each player at upkeep; a trigger on its
        // controller's own life loss; a creature damaged by it; damage to
        // the creature itself; an Aura's host dealing damage to anything.
        not: [
            "Lightning Bolt",
            "Sulfuric Vortex",
            "Oath of Lim-Dûl",
            "Sengir Vampire",
            "Screaming Nemesis",
            "Spirit Link",
        ],
    },
    // mass-removal: a sweep, one role only (the owner's ruling of
    // 2026-12-19, issue #13547).
    "mass-removal.enabler": {
        tags: [
            // Every creature destroyed, dealt damage, shrunk (CR 704.5f),
            // bounced.
            "Wrath of God",
            "Pyroclasm",
            "Toxic Deluge",
            "Evacuation",
            // Every permanent of several kinds; every land.
            "Akroma's Vengeance",
            "Armageddon",
            // Damage to each creature an opponent controls (CR 120.3).
            "Tectonic Hazard",
            // Overloaded, "target" becomes "each" (CR 702.96a).
            "Cyclonic Rift",
            "Mizzium Mortars",
            // A static -N/-N (CR 613.4c, 704.5f) on every creature, an
            // opponent's, or every one of a colour, a kind or a chosen type.
            "Kaervek, the Spiteful",
            "Elesh Norn, Grand Cenobite",
            "Night of Souls' Betrayal",
            "Dread of Night",
            "Stronghold Taskmaster",
            "Illness in the Ranks",
            "Engineered Plague",
            // The same, its creatures a hand-written closure.
            "Urborg Shambler",
            // Every creature granted an upkeep trigger that takes it
            // (CR 613.1f).
            "Magus of the Tabernacle",
            "The Tabernacle at Pendrell Vale",
            "Vile Consumption",
            // Each player, or an opponent, sacrifices a number not fixed
            // (CR 701.21a), or all but the ones they keep.
            "Balance",
            "Tectonic Break",
            "Global Ruin",
            // A division into piles, one of them taken.
            "Do or Die",
            "Bend or Break",
            "Liliana of the Veil",
        ],
        // One target, or X chosen ones; its controller's own permanents; an
        // overload that pumps its controller's creatures; -N/-0 to each; the
        // one creature an Aura shrinks; an edict of a fixed number; a static
        // pump; a static -N/-N or a sacrifice of a number not fixed, of its
        // controller's own.
        not: [
            "Swords to Plowshares",
            "Lightning Bolt",
            "Dregs of Sorrow",
            "Retract",
            "Part the Veil",
            "Weapon Surge",
            "Ephemeral Shields",
            "Hell Swarm",
            "Dead Weight",
            "Diabolic Edict",
            "Innocent Blood",
            "Barter in Blood",
            "Crusade",
            "Heartless Summoning",
            "Scapeshift",
        ],
    },
    // aggro: winning early by attacking (the owner's rulings of 2026-12-19,
    // issue #13549, and 2026-12-20, issue #13718). One side only: no payoff
    // was stated.
    "aggro.enabler": {
        tags: [
            // An attack score above its mana value, up to 5: power in play
            // (Kird Ape's fixed bonus), +1 per combat keyword, double strike
            // counting the power twice, a reward for its own attack (CR
            // 508.3a) or its own combat damage to a player (CR 510.1b).
            "Jackal Pup",
            "Savannah Lions",
            "Ball Lightning",
            "Bonecrusher Giant",
            "Wild Nacatl",
            "Blastoderm",
            "Charging Monstrosaur",
            "Glorybringer",
            "Juggernaut",
            "Hypnotic Specter",
            // A Vehicle, crewed (CR 301.7b).
            "Ovalchase Dragster",
            // Riot, haste or a counter (CR 702.136a).
            "Zhur-Taa Goblin",
            // A 1-drop with power, whatever its score.
            "Kird Ape",
            "Mogg Fanatic",
            "Soul-Scar Mage",
            "Ragavan, Nimble Pilferer",
            // A cheap creature that grows: prowess (CR 702.108a), a
            // self-pump trigger or activated pump, an activated larger base
            // power (CR 613.4b), a power counted in play (CR 604.3).
            "Monastery Swiftspear",
            "Seeker of the Way",
            "Steppe Lynx",
            "Frozen Shade",
            "Figure of Destiny",
            "Nethergoyf",
            // A reward for the team's attacks at the cheap bar.
            "Adeline, Resplendent Cathar",
            "Boggart Prankster",
            // A lord or an anthem at mana value 3 or less (CR 613.4c).
            "Goblin King",
            "Glorious Anthem",
            "Crusade",
            // Haste granted to others (CR 613.1f), by a static or a script.
            "Fires of Yavimaya",
            "Lightning Greaves",
            "Goblin Motivator",
            // A card that is no creature rewarding an attack, its own or
            // one it grants.
            "Umezawa's Jitte",
            "Bear Umbra",
        ],
        // A score not above its mana value (Grizzly Bears; flanking scores
        // nothing; riot on a 5-drop); a creature above mana value 5, haste
        // or not; a reward for the team's attacks on a creature above the
        // cheap bar; a mana creature at 1; a defender (CR 702.3b); a
        // trigger on any player's attack (Total War punishes it); no attack
        // at all.
        not: [
            "Grizzly Bears",
            // Its toughness is counted in play, its power printed (CR 208.2a).
            "Treefolk Seedlings",
            "Benalish Cavalry",
            "Fire-Omen Crane",
            "Rampaging Rendhorn",
            "Force of Nature",
            "Craterhoof Behemoth",
            "Kroxa and Kunoros",
            // Haste a script grants the card itself (unearth, CR 702.84a) is
            // a point of its score, not a grant to others; a Spacecraft is
            // read as the creature it becomes (CR 722.2b), above the bar.
            "Kederekt Leviathan",
            "Specimen Freighter",
            "Battlesong Berserker",
            "Rafiq of the Many",
            "Thorncaster Sliver",
            "Llanowar Elves",
            "Wall of Razors",
            "Total War",
            "Lightning Bolt",
            "Sol Ring",
            "Counterspell",
        ],
    },
};

const fired = (key: string, name: string): boolean => {
    const dot = key.lastIndexOf(".");
    const goal = key.slice(0, dot);
    const rule = CAPABILITY_RULES.find((r) =>
        capabilityRuleKeys([r]).includes(key)
    );
    if (!rule) throw new Error(`no rule ${key}`);
    return ruleGoalsOn(rule, card(name)).includes(goal);
};

describe("Capability rules on real catalogue cards (ADR 0192)", () => {
    it("every goal of every rule has a named case, and every case a rule", () => {
        expect(capabilityRuleKeys(CAPABILITY_RULES).sort()).toEqual(
            Object.keys(CASES).sort()
        );
    });

    it("a card tagged on the meeting side carries a magnitude exactly when its family declares one", () => {
        const wrong = CAPABILITY_RULES.filter(
            (r) => r.role === "meets"
        ).flatMap((rule) => {
            const declared =
                CAPABILITY_FAMILIES.find((family) => family.id === rule.family)
                    ?.magnitude ?? null;
            return capabilityRuleKeys([rule])
                .flatMap((key) => CASES[key].tags)
                .filter((name) => {
                    const reading = rule.read(card(name)) as {
                        magnitude?: number;
                    };
                    const carries = reading.magnitude !== undefined;
                    return carries !== (declared !== null);
                })
                .map((name) => `${rule.family}: ${name}`);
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

describe("ramp: mana from a trigger that repeats in play", () => {
    // Hulking Raptor's phase trigger adds {G}{G}, read under other heads.
    const raptor = card("Hulking Raptor");
    const reheaded = (head: object): ExpandedCardDefinition => ({
        ...raptor,
        triggeredAbilities: (raptor.triggeredAbilities ?? []).map(
            (ability, i) =>
                (i === 0
                    ? { ...ability, head }
                    : ability) as (typeof raptor.triggeredAbilities &
                    object)[number]
        ),
    });
    const ramps = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).needs.includes("ramp");

    it("a trigger that fires again in play enables ramp, its arrival half aside", () => {
        expect(ramps(raptor)).toBe(true);
        expect(ramps(reheaded({ kind: "enters-or-attacks" }))).toBe(true);
        expect(ramps(reheaded({ kind: "enters-or-upkeep" }))).toBe(true);
    });

    it("a trigger that fires once on its own card enables none", () => {
        expect(ramps(reheaded({ kind: "spell-cast", scope: "self" }))).toBe(
            false
        );
        expect(
            ramps(reheaded({ kind: "became-monstrous", scope: "self" }))
        ).toBe(false);
    });

    it("mana as its own card dies costs nothing: the body was paid for", () => {
        expect(ramps(reheaded({ kind: "dies", scope: "self" }))).toBe(true);
    });
});

describe("ramp: a token sacrificed for mana (CR 111.10a)", () => {
    // Gild's Gold token, made beside the exile, read under other owners and
    // bodies.
    const gild = card("Gild");
    const retokened = (
        change: (token: Record<string, unknown>) => Record<string, unknown>,
        controller = "controller"
    ): ExpandedCardDefinition => ({
        ...gild,
        effects: (gild.effects ?? []).map((op) =>
            op.op === "createToken"
                ? ({
                      ...op,
                      controller,
                      token: change(
                          op.token as unknown as Record<string, unknown>
                      ),
                  } as unknown as EffectOp)
                : op
        ),
    });
    const ramps = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).needs.includes("ramp");

    it("a token its controller gets and sacrifices for mana enables ramp, whatever the card costs", () => {
        expect(ramps(gild)).toBe(true);
    });

    it("a token an opponent gets, or one with no mana in it, enables none", () => {
        expect(ramps(retokened((token) => token, "opponent"))).toBe(false);
        expect(
            ramps(
                retokened((token) => ({
                    ...token,
                    name: "Clue",
                    subtypes: ["Clue"],
                    activatedAbilities: [],
                }))
            )
        ).toBe(false);
    });
});

describe("ramp: mana once, its amount read off the game", () => {
    // Dark Ritual's {B}{B}{B}, read as an amount the game decides: the
    // shapes Sacrifice and Spoils of Evil script, on a fixed card body.
    const ritual = card("Dark Ritual");
    const amounted = (amount: unknown): ExpandedCardDefinition => ({
        ...ritual,
        effects: [{ op: "addMana", mana: { B: amount } } as EffectOp],
    });
    const ramps = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).needs.includes("ramp");

    it("an amount read off the game can net more than any cost", () => {
        expect(ramps(amounted({ sacrificed: { read: "manaValue" } }))).toBe(
            true
        );
        expect(
            ramps(
                amounted({
                    count: {
                        zone: "graveyard",
                        controller: "opponent",
                        filter: { type: ["Artifact", "Creature"] },
                    },
                })
            )
        ).toBe(true);
    });

    it("a fixed amount still nets only what it adds over the card", () => {
        expect(ramps(amounted(1))).toBe(false);
        expect(ramps(amounted(2))).toBe(true);
    });
});

describe("direct-damage: the excess of damage to a creature (CR 120.4a)", () => {
    // A burn spell that hits creatures only, with and without the excess dealt to the creature's controller.
    const burn = (
        excessToController: boolean,
        controller?: "you"
    ): ExpandedCardDefinition => ({
        ...card("Lightning Bolt"),
        targetRequirement: { type: "Creature", count: 1, controller },
        effects: [
            {
                op: "dealDamage",
                amount: 5,
                to: { target: 0 },
                ...(excessToController ? { excessToController } : {}),
            },
        ],
    });
    const reaches = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).meets.includes("direct-damage");

    it("reaches an opponent through their creature, and only with the excess", () => {
        expect(reaches(burn(true))).toBe(true);
        expect(reaches(burn(false))).toBe(false);
        expect(reaches(burn(true, "you"))).toBe(false);
    });
});

describe("direct-damage: a trigger on an opponent dealt damage or losing life", () => {
    // Oath of Lim-Dûl's trigger on its controller's life loss, read under
    // other heads: the catalogue holds no "whenever an opponent loses life"
    // (Exquisite Blood) nor "is dealt damage" (Massacre Girl, Most Wanted).
    const oath = card("Oath of Lim-Dûl");
    const reheaded = (head: object): ExpandedCardDefinition => ({
        ...oath,
        triggeredAbilities: (oath.triggeredAbilities ?? []).map(
            (ability, i) =>
                (i === 0
                    ? { ...ability, head }
                    : ability) as (typeof oath.triggeredAbilities &
                    object)[number]
        ),
    });
    const paid = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).needs.includes("direct-damage");

    it("an opponent's life loss, or any player's, pays it", () => {
        expect(paid(oath)).toBe(false);
        expect(paid(reheaded({ kind: "life-lost", scope: "opponents" }))).toBe(
            true
        );
        expect(paid(reheaded({ kind: "life-lost", scope: "each" }))).toBe(true);
    });

    it("an opponent dealt damage pays it, combat damage and the card's own included; its controller's does not", () => {
        expect(
            paid(
                reheaded({
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "opponent" },
                })
            )
        ).toBe(true);
        expect(
            paid(
                reheaded({
                    kind: "damage-dealt",
                    source: "yours",
                    recipient: "opponent",
                })
            )
        ).toBe(true);
        expect(
            paid(
                reheaded({
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "opponent" },
                    combat: true,
                })
            )
        ).toBe(true);
        expect(
            paid(
                reheaded({
                    kind: "damage-dealt",
                    source: "self",
                    recipient: "opponent",
                })
            )
        ).toBe(true);
        expect(paid(reheaded({ kind: "combat-damage-to-player" }))).toBe(true);
        expect(
            paid(
                reheaded({
                    kind: "damage-dealt",
                    source: "opponents",
                    recipient: "player",
                })
            )
        ).toBe(false);
        expect(
            paid(
                reheaded({
                    kind: "damage-taken",
                    scope: "player",
                    player: { relation: "you" },
                })
            )
        ).toBe(false);
    });
});

describe("leaves holds dies (CR 700.4)", () => {
    it("every card a case tags as a dies enabler enables leaves too", () => {
        const dies = CASES["trigger.dies.enabler"].tags;
        expect(
            dies.filter((name) => !fired("trigger.leaves.enabler", name))
        ).toEqual([]);
    });
});

describe("what a tagged card carries", () => {
    it("a met row with a magnitude carries the card's mana value (CR 202.3), its strength in play, or the tokens it makes", () => {
        const of = (name: string, capability: string): number | null => {
            const derived = capabilitiesOf(card(name));
            return derived.magnitudes[derived.meets.indexOf(capability)];
        };
        // Strength in whole reference bodies: a stored vector counts in safe
        // integers only (`namedVectorOf`).
        expect(of("Griselbrand", "cheat.creature-from-graveyard")).toBe(
            Math.round(strengthInPlay(card("Griselbrand")).points)
        );
        expect(strengthInPlay(card("Ledger Shredder")).points).not.toBe(1);
        expect(of("Ledger Shredder", "cheat.creature-from-hand")).toBe(1);
        // A size counted in play: the reference body's, at least.
        expect(
            of("Lhurgoyf", "cheat.creature-from-graveyard")
        ).toBeGreaterThanOrEqual(1);
        expect(of("Mox Pearl", "artifact-count")).toBe(0);
        expect(of("Lightning Bolt", "cheap-spell")).toBe(1);
        expect(of("Lingering Souls", "go-wide")).toBe(2);
        expect(of("Tireless Tracker", "sacrifice-fodder")).toBe(1);
        // A variable {X} (CR 107.3a): the bar of `ramp` at least, its mana
        // value above it.
        expect(of("Fireball", "ramp")).toBe(4);
        expect(of("Dregs of Sorrow", "ramp")).toBe(5);
        // A row that declares no magnitude carries none.
        expect(of("Exploration", "land-enters")).toBeNull();
    });

    it("a needing card says where it works from and where it reads the card meeting it", () => {
        const asks = (name: string, capability: string) => {
            const derived = capabilitiesOf(card(name));
            return derived.asks[derived.needs.indexOf(capability)];
        };
        expect(asks("Reanimate", "cheat.creature-from-graveyard")).toEqual({
            from: "hand",
            suppliedIn: "graveyard",
        });
        expect(asks("Natural Order", "cheat.creature-from-library")).toEqual({
            from: "hand",
            suppliedIn: "library",
        });
        // A free cast reads its card where it was before exile: an
        // opponent's card as one off a library.
        expect(
            asks("Etali, Primal Conqueror", "cheat.permanent-from-library")
        ).toEqual({
            from: "hand",
            suppliedIn: "library",
        });
        expect(
            asks("Dauthi Voidwalker", "cheat.permanent-from-library")
        ).toEqual({
            from: "battlefield",
            suppliedIn: "library",
        });
        expect(asks("Sneak Attack", "trigger.attacks")).toEqual({
            from: "battlefield",
            suppliedIn: "hand",
        });
        expect(asks("Goblin Welder", "cheat.artifact-from-graveyard")).toEqual({
            from: "battlefield",
            suppliedIn: "graveyard",
        });
        expect(asks("Snapcaster Mage", "cheap-spell")).toEqual({
            from: "hand",
            suppliedIn: "graveyard",
        });
        // A discard payoff reads the discard wherever its enabler works.
        expect(asks("Basking Rootwalla", "discard")).toEqual({
            from: "hand",
            suppliedIn: "where-it-works",
        });
        expect(asks("Marauding Mako", "discard")).toEqual({
            from: "battlefield",
            suppliedIn: "where-it-works",
        });
    });
});

describe("a graveyard play grant", () => {
    it("is a payoff of in-graveyard.land only while it lets lands be played", () => {
        const will = card("Yawgmoth's Will");
        const castOnly: ExpandedCardDefinition = {
            ...will,
            effects: (will.effects ?? []).map((op) =>
                op.op === "grantGraveyardPlay"
                    ? { ...op, actions: ["cast" as const] }
                    : op
            ),
        };
        expect(capabilitiesOf(will).needs).toContain("in-graveyard.land");
        expect(capabilitiesOf(castOnly).needs).not.toContain(
            "in-graveyard.land"
        );
    });
});

describe("where a met Capability works from", () => {
    const home = (name: string, capability: string) => {
        const derived = capabilitiesOf(card(name));
        return derived.homes[derived.meets.indexOf(capability)];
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

    it("discard: in hand for a spell or a card cycling itself; in play for a permanent's ability", () => {
        expect(home("Faithless Looting", "discard")).toBe("hand");
        expect(home("Street Wraith", "discard")).toBe("hand");
        expect(home("Liliana of the Veil", "discard")).toBe("battlefield");
    });

    it("discard: from the graveyard for a card cast from there by retrace or jump-start", () => {
        expect(home("Flame Jab", "discard")).toBe("graveyard");
        expect(home("Radical Idea", "discard")).toBe("graveyard");
    });

    it("discard: a card discarding both as a spell and by an ability in play works from play", () => {
        const both: ExpandedCardDefinition = {
            ...card("Faithless Looting"),
            activatedAbilities: card("Liliana of the Veil").activatedAbilities,
        };
        const derived = capabilitiesOf(both);
        expect(derived.homes[derived.meets.indexOf("discard")]).toBe(
            "battlefield"
        );
    });

    it("direct-damage: in hand for a spell; in play for a permanent's ability or trigger", () => {
        expect(home("Lightning Bolt", "direct-damage")).toBe("hand");
        expect(home("Black Vise", "direct-damage")).toBe("battlefield");
        expect(home("Witherbloom Apprentice", "direct-damage")).toBe(
            "battlefield"
        );
    });

    it("a row read by zone alone carries none", () => {
        expect(home("Griselbrand", "cheat.creature-from-graveyard")).toBeNull();
    });
});

describe("what a rule cannot read is named, never guessed", () => {
    it("aggro: an attack trigger with no Trigger Head, the card's or a token's, and a size counted in play are named, never tagged", () => {
        const aggroUnread = (name: string) =>
            capabilitiesOf(card(name))
                .unread.filter((u) => u.family === "aggro")
                .map((u) => u.site);
        // The Goblin Shaman token's "whenever this token attacks": whose
        // attack fires it is a closure.
        expect(aggroUnread("Fable of the Mirror-Breaker")).toEqual([
            "triggeredAbilities[0] token",
        ]);
        expect(
            capabilitiesOf(card("Fable of the Mirror-Breaker")).meets
        ).not.toContain("aggro");
        // Its power is counted in play (CR 604.3); tagged by its attack
        // trigger all the same.
        expect(aggroUnread("Adeline, Resplendent Cathar")).toEqual(["power"]);
        expect(aggroUnread("Jackal Pup")).toEqual([]);
    });

    const graveyardLandsUnread = (def: ExpandedCardDefinition) =>
        capabilitiesOf(def).unread.filter((u) => u.family === "in-graveyard");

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
                family: "in-graveyard",
                relation: "payoff",
                site: "staticEffects[0]",
                reason: "a static effect whose amount or condition is a closure: what it counts is not data",
            },
        ]);
        expect(capabilitiesOf(threshold).needs).not.toContain(
            "in-graveyard.land"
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
        expect(capabilitiesOf(counting(["Land"])).needs).toContain(
            "in-graveyard.land"
        );
        expect(capabilitiesOf(counting(["Creature"])).needs).not.toContain(
            "in-graveyard.land"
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
        const paysOff = (types?: readonly ("Land" | "Creature")[]) =>
            capabilitiesOf(gated(types)).needs.includes("in-graveyard.land");
        expect(paysOff(["Land"])).toBe(true);
        expect(paysOff(["Creature"])).toBe(false);
        // Threshold counts every card: no land is asked for.
        expect(paysOff()).toBe(false);
        expect(graveyardLandsUnread(gated())).toEqual([]);
    });

    it("keeping some and sacrificing the rest enables only when a land can be among the rest", () => {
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
        const enables = (filter?: EffectCardFilter) =>
            capabilitiesOf(sweeping(filter)).meets.includes(
                "in-graveyard.land"
            );
        expect(enables()).toBe(true);
        expect(enables({ type: "Land" })).toBe(true);
        expect(enables({ excludeType: "Land" })).toBe(false);
        expect(enables({ type: "Creature" })).toBe(false);
    });

    it("a sweep of every land enables only over its controller's lands, whole", () => {
        type Select = Extract<EffectOp, { op: "forEach" }>["select"];
        const enables = (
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
            }).meets.includes("in-graveyard.land");
        expect(enables({})).toBe(true);
        expect(enables({ controller: "controller" })).toBe(true);
        expect(enables({ controller: "opponent" })).toBe(false);
        expect(enables({ damagedBySourceThisGame: true })).toBe(false);
        expect(enables({}, "tap")).toBe(false);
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
        expect(derived.meets).not.toContain("trigger.dies");
        // Its shuffle from a graveyard fires on its departure too: headless,
        // it is unread for the leaves variant.
        expect(derived.unread.filter((u) => u.family === "trigger")).toEqual([
            {
                family: "trigger",
                relation: "payoff",
                site: "triggeredAbilities[1]",
                reason: "a PERMANENT_LEFT trigger with no Trigger Head: what leaves is decided by a closure",
            },
            {
                family: "trigger",
                relation: "payoff",
                site: "triggeredAbilities[0]",
                reason: "a CREATURE_DIED trigger with no Trigger Head: who died is decided by a closure",
            },
        ]);
    });

    it("a leaves trigger with no Trigger Head is unread and tags nothing", () => {
        const seer = card("Thalakos Seer");
        const headless: ExpandedCardDefinition = {
            ...seer,
            triggeredAbilities: (seer.triggeredAbilities ?? []).map(
                ({ head: _head, ...ability }) => ability
            ),
        };
        const derived = capabilitiesOf(headless);
        expect(derived.meets).not.toContain("trigger.leaves");
        expect(derived.unread.filter((u) => u.family === "trigger")).toEqual([
            {
                family: "trigger",
                relation: "payoff",
                site: "triggeredAbilities[0]",
                reason: "a PERMANENT_LEFT trigger with no Trigger Head: what leaves is decided by a closure",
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
        expect(derived.meets).toContain("trigger.enters");
        expect(derived.unread.filter((u) => u.family === "trigger")).toEqual(
            []
        );
        const unscoped: ExpandedCardDefinition = {
            ...headless,
            triggeredAbilities: (headless.triggeredAbilities ?? []).map(
                ({ factoryHead: _given, ...ability }) => ability
            ),
        };
        expect(
            capabilitiesOf(unscoped).unread.filter(
                (u) => u.family === "trigger"
            )
        ).toEqual([
            {
                family: "trigger",
                relation: "payoff",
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
        expect(derived.meets).toContain("go-wide");
        expect(derived.magnitudes[derived.meets.indexOf("go-wide")]).toBe(0);
        expect(derived.unread.filter((u) => u.family === "go-wide")).toEqual([
            {
                family: "go-wide",
                relation: "enabler",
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
