// Every Capability rule on real catalogue definitions (ADR 0192): per
// registry row and side, cards it tags and cards it does not, named — and
// what a tagged card asks, the magnitude it carries, and the shapes a rule
// reports unread.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import type { CardDefinition } from "../../../../cards/types";
import { CAPABILITY_RULES, capabilitiesOf, capabilityRuleKey } from "../derive";

/** The definition the engine plays, Trigger Descriptors expanded. */
const card = (name: string): CardDefinition =>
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
        tags: ["Forest", "Rampant Growth", "Knight of the Reliquary"],
        not: ["Ancestral Recall"],
    },
    "land-enters.requires": {
        tags: ["Lotus Cobra", "Tireless Tracker"],
        not: ["Knight of the Reliquary"],
    },
    "lands-in-graveyard.provides": {
        tags: ["Wasteland", "Polluted Delta", "Fireblast"],
        not: ["Forest"],
    },
    "lands-in-graveyard.requires": {
        tags: ["Crucible of Worlds", "Ramunap Excavator"],
        not: ["Tireless Tracker"],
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
        expect(of("Forest", "land-enters")).toBeNull();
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

describe("what a rule cannot read is named, never guessed", () => {
    it("a death trigger with no Trigger Head is unread and tags nothing", () => {
        const wurm = card("Worldspine Wurm");
        const headless: CardDefinition = {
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

    it("an enters trigger with no head is still read when it is flagged as the card's own (`etbAbility`)", () => {
        const wisp = card("Flickerwisp");
        const headless: CardDefinition = {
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
        const unflagged: CardDefinition = {
            ...headless,
            triggeredAbilities: (headless.triggeredAbilities ?? []).map(
                ({ etbAbility: _etb, ...ability }) => ability
            ),
        };
        expect(
            capabilitiesOf(unflagged).unread.filter(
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
        const dynamic: CardDefinition = {
            ...souls,
            effects: (souls.effects ?? []).map((op) => ({
                ...op,
                count: { count: { zone: "hand", controller: "controller" } },
            })) as CardDefinition["effects"],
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
