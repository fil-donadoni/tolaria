// Equipment: the "Equipped creature …" static frame (CR 301.5a) and the
// Equipment's own attach (CR 701.3a), issue #7215 — read once an "Equip {N}"
// line parsed (issue #7214).
//
// Layers:
//
//  1. GOLDEN fixtures — a real corpus Equipment compiled whole must produce
//     exactly this Compiled Definition, one per accepted form: the P/T clause
//     alone, the P/T clause with a keyword list (one keyword and several), a
//     keyword list alone, the enters trigger's "attach it", and an activated
//     "Attach this Equipment".
//     A P/T clause with "loses <keyword>" (Colossus Hammer)
//     has its own golden.
//  2. REFUSALS — the neighbours the corpus prints that these rules do not
//     read, so fail-closed is pinned rather than assumed.

import { describe, expect, it } from "vitest";
import type {
    ActivatedAbility,
    CardDefinition,
    TargetRequirement,
} from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { routeLine } from "../grammar/router";
import { oracleCard, parseContext } from "./oracle.fixture";

const EQUIPMENT = "Artifact — Equipment";

function equipment(name: string, manaCost: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost,
        typeLine: EQUIPMENT,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function expectDefinition(
    card: ReturnType<typeof oracleCard>,
    expected: Partial<CardDefinition> & Record<string, unknown>
) {
    expect(sortKeys(compiled(card))).toEqual(sortKeys(expected));
}

/** CR 702.6a — the equip ability every golden prints, as `equipAbility`
 *  builds it ("Equip {0}" costs no mana at all). */
function equip(
    slug: string,
    generic: number,
    oracleText: string
): ActivatedAbility {
    return {
        id: `${slug}-equip`,
        oracleText,
        cost: { mana: generic === 0 ? {} : { generic } },
        sorcerySpeedOnly: true,
        targetRequirement: { type: "Creature", count: 1, controller: "you" },
        useStack: true,
        effects: [{ op: "attach", target: { target: 0 } }],
    };
}

const EQUIPMENT_SHELL: Pick<CardDefinition, "types" | "subtypes"> = {
    types: ["Artifact"],
    subtypes: ["Equipment"],
};

const EQUIP_1_REMINDER =
    "Equip {1} ({1}: Attach to target creature you control. Equip only as a sorcery.)";

describe("Equipped creature — golden fixtures (CR 301.5a)", () => {
    // CR 613.4c — the P/T clause alone, scoped to the host.
    it("a P/T clause alone: Vulshok Morningstar", () => {
        const text =
            "Equipped creature gets +2/+2.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)";
        expectDefinition(equipment("Vulshok Morningstar", "{2}", text), {
            ...EQUIPMENT_SHELL,
            name: "Vulshok Morningstar",
            manaCost: { X: 2 },
            oracleText: text,
            activatedAbilities: [equip("vulshok-morningstar", 2, "Equip {2}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 2, toughness: 2 },
            ],
        });
    });

    // CR 613.1f — a P/T clause joined to ONE keyword: the cluster's two
    // claimed keys, haste and flying.
    it("a P/T clause and haste: Boots of Speed", () => {
        const text = `Equipped creature gets +1/+0 and has haste.\n${EQUIP_1_REMINDER}`;
        expectDefinition(equipment("Boots of Speed", "{R}", text), {
            ...EQUIPMENT_SHELL,
            name: "Boots of Speed",
            manaCost: { R: 1 },
            oracleText: text,
            activatedAbilities: [equip("boots-of-speed", 1, "Equip {1}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 0 },
                { kind: "keyword-grant", appliesTo: "host", keyword: "haste" },
            ],
        });
    });

    it("a P/T clause and flying: Kitesail", () => {
        const text =
            "Equipped creature gets +1/+0 and has flying.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)";
        expectDefinition(equipment("Kitesail", "{2}", text), {
            ...EQUIPMENT_SHELL,
            name: "Kitesail",
            manaCost: { X: 2 },
            oracleText: text,
            activatedAbilities: [equip("kitesail", 2, "Equip {2}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 0 },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "flying",
                },
            ],
        });
    });

    // A keyword LIST: one descriptor per printed keyword, in printed order.
    it("a P/T clause and a keyword list: Loxodon Warhammer", () => {
        const text =
            "Equipped creature gets +3/+0 and has trample and lifelink.\nEquip {3}";
        expectDefinition(equipment("Loxodon Warhammer", "{3}", text), {
            ...EQUIPMENT_SHELL,
            name: "Loxodon Warhammer",
            manaCost: { X: 3 },
            oracleText: text,
            activatedAbilities: [equip("loxodon-warhammer", 3, "Equip {3}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 3, toughness: 0 },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "trample",
                },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "lifelink",
                },
            ],
        });
    });

    it("a keyword list alone: Lightning Greaves", () => {
        const text =
            "Equipped creature has haste and shroud. (It can't be the target of spells or abilities.)\nEquip {0}";
        expectDefinition(equipment("Lightning Greaves", "{2}", text), {
            ...EQUIPMENT_SHELL,
            name: "Lightning Greaves",
            manaCost: { X: 2 },
            oracleText: text,
            activatedAbilities: [equip("lightning-greaves", 0, "Equip {0}")],
            compiledStaticEffects: [
                { kind: "keyword-grant", appliesTo: "host", keyword: "haste" },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "shroud",
                },
            ],
        });
    });
});

// CR 113.1a — "has \"<ability>\"": a quoted ability granted to the equipped
// creature, read by the shared quoted-ability reader the Aura host and the
// characteristic sentence also route through.
describe("Equipped creature has a quoted ability — golden fixtures (CR 113.1a)", () => {
    it("a quoted activated ability alone: Viridian Longbow", () => {
        const text =
            'Equipped creature has "{T}: This creature deals 1 damage to any target."\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)';
        expectDefinition(equipment("Viridian Longbow", "{1}", text), {
            ...EQUIPMENT_SHELL,
            name: "Viridian Longbow",
            manaCost: { X: 1 },
            oracleText: text,
            activatedAbilities: [equip("viridian-longbow", 3, "Equip {3}")],
            compiledStaticEffects: [
                {
                    kind: "activated-grant",
                    appliesTo: "host",
                    abilityId: "viridian-longbow-granted",
                },
            ],
            grantTemplates: [
                {
                    id: "viridian-longbow-granted",
                    oracleText:
                        "{T}: This creature deals 1 damage to any target.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [
                        { op: "dealDamage", amount: 1, to: { target: 0 } },
                    ],
                    targetRequirement: { type: "any", count: 1 },
                },
            ],
        });
    });

    it("a P/T clause and a quoted activated ability: Manriki-Gusari", () => {
        const text = `Equipped creature gets +1/+2 and has "{T}: Destroy target Equipment."\n${EQUIP_1_REMINDER}`;
        expectDefinition(equipment("Manriki-Gusari", "{2}", text), {
            ...EQUIPMENT_SHELL,
            name: "Manriki-Gusari",
            manaCost: { X: 2 },
            oracleText: text,
            activatedAbilities: [equip("manriki-gusari", 1, "Equip {1}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 2 },
                {
                    kind: "activated-grant",
                    appliesTo: "host",
                    abilityId: "manriki-gusari-granted",
                },
            ],
            grantTemplates: [
                {
                    id: "manriki-gusari-granted",
                    oracleText: "{T}: Destroy target Equipment.",
                    cost: { tap: true },
                    useStack: true,
                    effects: [{ op: "destroy", target: { target: 0 } }],
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                        subtypeFilter: ["Equipment"],
                    },
                },
            ],
        });
    });

    // The granted trigger is the creature's own ability once granted
    // (CR 113.1a): "this creature" is the creature, not the Equipment.
    it("a P/T clause and a quoted triggered ability: Infinity Formula", () => {
        const text = `Equipped creature gets +1/+2 and has "Whenever this creature attacks, you gain 2 life."\n${EQUIP_1_REMINDER}`;
        expectDefinition(equipment("Infinity Formula", "{2}{W}", text), {
            ...EQUIPMENT_SHELL,
            name: "Infinity Formula",
            manaCost: { X: 2, W: 1 },
            oracleText: text,
            activatedAbilities: [equip("infinity-formula", 1, "Equip {1}")],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 2 },
                {
                    kind: "triggered-grant",
                    appliesTo: "host",
                    abilityId: "infinity-formula-granted",
                },
            ],
            triggerGrantDescriptors: [
                {
                    id: "infinity-formula-granted",
                    oracleText:
                        "Whenever this creature attacks, you gain 2 life.",
                    head: { kind: "attacks" },
                    effects: [
                        { op: "gainLife", amount: 2, player: "controller" },
                    ],
                },
            ],
        });
    });
});

// CR 613.4c + CR 613.1f — "gets +N/+N and loses <keyword>": a layer-7c buff
// and a layer-6 ability-removing effect on the one equipped creature, the
// same `keyword-remove` static the hand-written Earthbind declares.
describe("Equipped creature loses a keyword — golden fixture (CR 613.1f)", () => {
    it("a P/T clause and 'loses flying': Colossus Hammer", () => {
        const text =
            "Equipped creature gets +10/+10 and loses flying.\nEquip {8} ({8}: Attach to target creature you control. Equip only as a sorcery.)";
        expectDefinition(equipment("Colossus Hammer", "{1}", text), {
            ...EQUIPMENT_SHELL,
            name: "Colossus Hammer",
            manaCost: { X: 1 },
            oracleText: text,
            activatedAbilities: [equip("colossus-hammer", 8, "Equip {8}")],
            compiledStaticEffects: [
                {
                    kind: "pt-buff",
                    appliesTo: "host",
                    power: 10,
                    toughness: 10,
                },
                {
                    kind: "keyword-remove",
                    appliesTo: "host",
                    keyword: "flying",
                },
            ],
        });
    });

    // The corpus prints only the one form; its neighbours are Colossus
    // Hammer's line reshaped, each a reading the frame must not guess.
    const HAMMER = equipment(
        "Colossus Hammer",
        "{1}",
        "Equipped creature gets +10/+10 and loses flying.\nEquip {8}"
    );
    it.each([
        [
            "'loses' with no P/T clause before it",
            "Equipped creature loses flying.",
        ],
        [
            "a keyword LIST after 'loses'",
            "Equipped creature gets +10/+10 and loses flying and reach.",
        ],
        [
            "a word the keyword vocabulary does not name",
            "Equipped creature gets +10/+10 and loses wings.",
        ],
    ])("refuses %s", (_label, line) => {
        expect(routeLine(line, parseContext(HAMMER)).ok).toBe(false);
    });
});

describe("Attach this Equipment — golden fixtures (CR 701.3a, CR 301.5)", () => {
    // CR 608.2h — "it" behind the Equipment's own enters head IS the source.
    it("triggered, 'attach it' on the Equipment's own enters head: Utility Knife", () => {
        const text =
            "When this Equipment enters, attach it to target creature you control.\nEquipped creature gets +1/+1.\nEquip {3} ({3}: Attach to target creature you control. Equip only as a sorcery.)";
        const requirement: TargetRequirement = {
            type: "Creature",
            count: 1,
            controller: "you",
        };
        expectDefinition(equipment("Utility Knife", "{1}", text), {
            ...EQUIPMENT_SHELL,
            name: "Utility Knife",
            manaCost: { X: 1 },
            oracleText: text,
            activatedAbilities: [equip("utility-knife", 3, "Equip {3}")],
            triggerDescriptors: [
                {
                    id: "utility-knife-trigger",
                    oracleText:
                        "When this Equipment enters, attach it to target creature you control.",
                    head: { kind: "entered", scope: "self" },
                    targetRequirement: requirement,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 1 },
            ],
        });
    });

    it("activated, 'Attach this Equipment' at instant speed: Horned Helm", () => {
        const text = `Equipped creature gets +1/+1 and has trample.\n{G}{G}: Attach this Equipment to target creature you control.\n${EQUIP_1_REMINDER}`;
        expectDefinition(equipment("Horned Helm", "{2}", text), {
            ...EQUIPMENT_SHELL,
            name: "Horned Helm",
            manaCost: { X: 2 },
            oracleText: text,
            activatedAbilities: [
                {
                    id: "horned-helm-ability",
                    oracleText:
                        "{G}{G}: Attach this Equipment to target creature you control.",
                    cost: { mana: { G: 2 } },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                },
                equip("horned-helm", 1, "Equip {1}"),
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 1 },
                {
                    kind: "keyword-grant",
                    appliesTo: "host",
                    keyword: "trample",
                },
            ],
        });
    });
});

// CR 201.5a — inside the quote the card's own name is the Equipment, not the
// creature the ability is granted to; no granted-ability cost or effect names
// that source, so the line is refused rather than read as the creature.
describe("Equipped creature has a quoted ability — refused neighbours", () => {
    it("refuses a granted ability naming the Equipment (Leonin Bola)", () => {
        const outcome = compileCard(
            equipment(
                "Leonin Bola",
                "{1}",
                `Equipped creature has "{T}, Unattach Leonin Bola: Tap target creature."\n${EQUIP_1_REMINDER}`
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("Equipment — refused neighbours", () => {
    const BOOTS = equipment(
        "Boots of Speed",
        "{R}",
        `Equipped creature gets +1/+0 and has haste.\n${EQUIP_1_REMINDER}`
    );

    // Each line is a real corpus card's, routed on an Equipment so the
    // refusal is the frame's and not the card-level Equipment check.
    it.each([
        [
            "a quoted ability (Sunfire Torch)",
            'Equipped creature gets +1/+0 and has "Whenever this creature attacks, you may sacrifice Sunfire Torch. When you do, Sunfire Torch deals 2 damage to any target."',
        ],
        [
            "a ward whose cost no expander reads",
            "Equipped creature gets +1/+0 and has haste and ward {X}.",
        ],
        [
            "a type change (Runed Stalactite)",
            "Equipped creature gets +1/+1 and is every creature type.",
        ],
        [
            "an untap restriction (T-45 Power Armor)",
            "Equipped creature gets +3/+3 and doesn't untap during its controller's untap step.",
        ],
        [
            "a timed P/T (Hookblade)",
            "During your turn, equipped creature has flying.",
        ],
    ])("refuses %s", (_label, line) => {
        expect(routeLine(line, parseContext(BOOTS)).ok).toBe(false);
    });

    // CR 301.5 — no printed non-Equipment says "Equipped creature …" at the
    // head of a line, so this is Boots of Speed retyped: the one place the
    // card-level check is reachable.
    it("refuses the frame on a card that is not an Equipment (Boots of Speed, retyped)", () => {
        const card = oracleCard({
            ...BOOTS,
            typeLine: "Artifact",
        });
        expect(
            routeLine(
                "Equipped creature gets +1/+0 and has haste.",
                parseContext(card)
            ).ok
        ).toBe(false);
    });

    // CR 301.5c — an Equipment creature equips only through reconfigure, so
    // this clause's attach stays refused: Utility Knife retyped as an artifact
    // creature.
    it("refuses an Equipment creature's attach (Utility Knife, retyped)", () => {
        const card = oracleCard({
            name: "Utility Knife",
            manaCost: "{1}",
            typeLine: "Artifact Creature — Equipment",
            oracleText:
                "When this Equipment enters, attach it to target creature you control.",
            power: "1",
            toughness: "1",
        });
        expect(compileCard(card).state).toBe("unparsed");
    });

    // CR 608.2h + CR 701.3a — behind a per-creature attack head "it" is the
    // attacking creature, not the source the `attach` Op moves: Utility Knife
    // with its head swapped. Refused, never re-pointed at the source.
    it("refuses 'attach it' where the head's 'it' is another creature (Utility Knife, head swapped)", () => {
        const card = equipment(
            "Utility Knife",
            "{1}",
            "Whenever a creature you control attacks, attach it to target creature you control."
        );
        const outcome = compileCard(card);
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain(
            '\\"attach it\\" names a mover that is not this ability\'s source'
        );
    });
});
