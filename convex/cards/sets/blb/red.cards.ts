// blb — red cards (ADR 0043 colour split).

import {
    defineCard,
    type EffectTokenSpec,
    type PermanentView,
    type StaticEffectContext,
    type StaticEffectStateView,
} from "../../types";
import { equipAbility } from "../../abilities/equipment";
import { isEquippedOnBoard } from "../../filters";
import { CLASS_SUBTYPE, classLevelOf } from "../../abilities/classLevels";

// Artist's Talent — {1}{R} Enchantment — Class (CR 717).
// Level 1 (top section, CR 717.3): the cast-loot trigger. Level 2 bar: the
// noncreature cost reduction, a gateable static. Level 3 bar: a damage
// replacement (CR 614.1a), which `ClassLevelBarDefinition` has no slot for, so
// it sits on the definition and gates itself on `classLevelOf(self) >= 3`
// (CR 717.2a: the ability exists only at level 3 or greater).
//
// CR 614.1 / 120.2b — "noncombat damage" is `!event.isCombat` (combat damage
// is CR 120.2a); the source is "a source you control" (`sourceControllerId`,
// CR 109.5) and the recipient is an opponent or a permanent one controls.
// hand-tail: If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead. (#8595)
export const artistsTalent = defineCard(() => ({
    id: "8b9e51d9-189b-4dd6-87cb-628ea6373e81", // BLB 124
    rarity: "rare",
    name: "Artist's Talent",
    oracleText:
        "(Gain the next level as a sorcery to add its ability.)\nWhenever you cast a noncreature spell, you may discard a card. If you do, draw a card.\n{2}{R}: Level 2\nNoncreature spells you cast cost {1} less to cast.\n{2}{R}: Level 3\nIf a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead.",
    manaCost: { X: 1, R: 1 },
    types: ["Enchantment"],
    subtypes: [CLASS_SUBTYPE],
    triggerDescriptors: [
        {
            id: "artists-talent-loot",
            oracleText:
                "Whenever you cast a noncreature spell, you may discard a card. If you do, draw a card.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { excludeTypes: "Creature" },
            },
            effects: [
                {
                    // 0 picks makes the discard and the draw no-ops: that IS
                    // "if you do" (same shape as Fable of the Mirror-Breaker's
                    // sibling "up to" loots).
                    op: "choice",
                    kind: "discard-hand",
                    player: "controller",
                    zone: "hand",
                    count: { min: 0, max: 1 },
                    prompt: "You may discard a card. If you do, draw a card.",
                    bind: "$disc",
                },
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$disc" },
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$disc" },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
    classLevelBars: [
        {
            level: 2,
            cost: { X: 2, R: 1 },
            costLabel: "{2}{R}",
            staticEffects: [
                {
                    kind: "cost-modifier",
                    // "spells YOU cast" reads the caster (the announcer).
                    appliesToSpell: (card, _ctx, effectSource, announcerId) =>
                        !card.types.includes("Creature") &&
                        announcerId !== undefined &&
                        announcerId === effectSource?.controllerId,
                    costReduction: { X: 1 },
                },
            ],
        },
        { level: 3, cost: { X: 2, R: 1 }, costLabel: "{2}{R}" },
    ],
    replacementEffects: [
        {
            id: "artists-talent-damage-plus-two",
            oracleText:
                "If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals that much damage plus 2 instead.",
            eventKind: "damage",
            damageEffectKind: "other",
            appliesTo: (event, self, state) => {
                if (event.kind !== "damage") return false;
                if (classLevelOf(self) < 3) return false;
                if (event.isCombat || event.amount <= 0) return false;
                if (event.sourceControllerId !== self.controllerId)
                    return false;
                if (event.target.type === "player") {
                    return event.target.id !== self.controllerId;
                }
                if (event.target.type !== "permanent") return false;
                const targetId = event.target.id;
                for (const p of state.players) {
                    const perm = p.battlefield.find((c) => c.id === targetId);
                    if (perm) return perm.controllerId !== self.controllerId;
                }
                return false;
            },
            replace: (event) => {
                if (event.kind !== "damage") return { kind: "consumed" };
                return {
                    kind: "modified",
                    event: { ...event, amount: event.amount + 2 },
                };
            },
        },
    ],
}));

const SWORD_TOKEN: EffectTokenSpec = {
    name: "Sword",
    types: ["Artifact"],
    subtypes: ["Equipment"],
    staticEffectKeys: ["equipped-creature-plus-one-plus-one"],
    activatedAbilities: [
        equipAbility({
            id: "sword-token-equip",
            cost: { generic: 2 },
            oracleText: "Equip {2}",
        }),
    ],
};

// Blacksmith's Talent — {R} Enchantment — Class (CR 717).
// Level 1: the ETB Sword token (a colorless Equipment artifact token, CR 111.1
// + 301). Level 2 bar: a beginning-of-combat attach with two independent
// target groups, the second "up to one" (CR 603.3d); with no creature chosen
// the attach op resolves nothing (CR 608.2b). Level 3 bar: "equipped creatures
// you control" (CR 301.5a) read through `isEquippedOnBoard`, gated on the
// controller's own turn.
// hand-tail: At the beginning of combat on your turn, attach target Equipment you control to up to one target creature you control. (#13470)
export const blacksmithsTalent = defineCard(() => ({
    id: "4bb318fa-481d-40a7-978e-f01b49101ae0", // BLB 125
    rarity: "uncommon",
    name: "Blacksmith's Talent",
    oracleText:
        '(Gain the next level as a sorcery to add its ability.)\nWhen this Class enters, create a colorless Equipment artifact token named Sword with "Equipped creature gets +1/+1" and equip {2}.\n{2}{R}: Level 2\nAt the beginning of combat on your turn, attach target Equipment you control to up to one target creature you control.\n{3}{R}: Level 3\nDuring your turn, equipped creatures you control have double strike and haste.',
    manaCost: { R: 1 },
    types: ["Enchantment"],
    subtypes: [CLASS_SUBTYPE],
    triggerDescriptors: [
        {
            id: "blacksmiths-talent-sword",
            oracleText:
                'When this Class enters, create a colorless Equipment artifact token named Sword with "Equipped creature gets +1/+1" and equip {2}.',
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    token: SWORD_TOKEN,
                    controller: "controller",
                    count: 1,
                },
            ],
        },
    ],
    classLevelBars: [
        {
            level: 2,
            cost: { X: 2, R: 1 },
            costLabel: "{2}{R}",
            triggerDescriptors: [
                {
                    id: "blacksmiths-talent-attach",
                    oracleText:
                        "At the beginning of combat on your turn, attach target Equipment you control to up to one target creature you control.",
                    head: {
                        kind: "phase",
                        phase: "BEGINNING_OF_COMBAT",
                        scope: "your",
                    },
                    targetRequirement: {
                        type: "Artifact",
                        count: 1,
                        controller: "you",
                        subtypeFilter: "Equipment",
                    },
                    additionalTargetRequirements: [
                        {
                            type: "Creature",
                            count: { min: 0, max: 1 },
                            controller: "you",
                        },
                    ],
                    effects: [
                        {
                            op: "attach",
                            target: { target: 1 },
                            attachment: { target: 0 },
                        },
                    ],
                },
            ],
        },
        {
            level: 3,
            cost: { X: 3, R: 1 },
            costLabel: "{3}{R}",
            staticEffects: (["double strike", "haste"] as const).map(
                (keyword) => ({
                    kind: "keyword-grant" as const,
                    applies: (
                        target: PermanentView,
                        source: PermanentView,
                        ctx: StaticEffectContext,
                        state?: StaticEffectStateView
                    ) =>
                        state !== undefined &&
                        ctx.isCreature(target) &&
                        target.controllerId === source.controllerId &&
                        isEquippedOnBoard(state, target.id),
                    condition: (
                        source: PermanentView,
                        state: StaticEffectStateView
                    ) => state.activePlayerId === source.controllerId,
                    keyword,
                })
            ),
        },
    ],
}));

// Conduct Electricity — {4}{R} Instant. "Conduct Electricity deals 6 damage to
// target creature and 2 damage to up to one target creature token."
// Two independent target groups (the Suffocating Blast precedent), CR 601.2c:
// the first a creature, the second "up to one" creature TOKEN (`count 0..1`,
// `isToken: true`, CR 111.1). Each `dealDamage` is its own clause with the
// spell as source, CR 120.2b. A clause whose target became illegal or was
// never chosen is skipped while the other resolves, CR 608.2b. The same
// creature may be chosen for both groups (no "other" in the text): 8 damage.
// hand-tail: {self} deals 6 damage to target creature and 2 damage to up to one target creature token. (#13486)
export const conductElectricity = defineCard(() => ({
    id: "2f373dd6-2412-453c-85ba-10230dfe473a", // BLB 130
    rarity: "common",
    name: "Conduct Electricity",
    oracleText:
        "Conduct Electricity deals 6 damage to target creature and 2 damage to up to one target creature token.",
    manaCost: { X: 4, R: 1 },
    types: ["Instant"],
    targetRequirement: { type: "Creature", count: 1 },
    additionalTargetRequirements: [
        { type: "Creature", count: { min: 0, max: 1 }, isToken: true },
    ],
    effects: [
        { op: "dealDamage", amount: 6, to: { target: 0 } },
        { op: "dealDamage", amount: 2, to: { target: 1 } },
    ],
}));

// Dragonhawk, Fate's Tempest — {3}{R}{R} Legendary 5/5 flier.
// CR 603.2 — one Oracle line over the source's own entry and attack, so one
// ability. X is counted once, as the exile is applied (CR 608.2h), by effective
// power (CR 208.1). The "until your next end step" window and the delayed
// trigger (CR 603.7) both wait for the CONTROLLER's end step: a Dragonhawk that
// enters on an opponent's turn skips that turn's.
//
// "Each of those cards that are still exiled": the captured list loses a card
// the moment it leaves exile (CR 400.7), so its size at resolution is the
// number still there — a card played, then exiled again by something else, is
// a new object and is not counted. One damage event of 2 times that number.
// hand-tail: At the beginning of your next end step, {self} deals 2 damage to each opponent for each of those cards that are still exiled. (#14037)
export const dragonhawkFatesTempest = defineCard(() => ({
    id: "8659789c-6a2c-439f-a348-b9b1b06c55b8", // BLB 132
    rarity: "mythic",
    name: "Dragonhawk, Fate's Tempest",
    oracleText:
        "Flying\nWhenever Dragonhawk enters or attacks, exile the top X cards of your library, where X is the number of creatures you control with power 4 or greater. You may play those cards until your next end step. At the beginning of your next end step, Dragonhawk deals 2 damage to each opponent for each of those cards that are still exiled.",
    manaCost: { X: 3, R: 2 },
    types: ["Creature"],
    subtypes: ["Bird", "Dragon"],
    supertypes: ["Legendary"],
    power: 5,
    toughness: 5,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "dragonhawk-fates-tempest-trigger",
            oracleText:
                "Whenever Dragonhawk enters or attacks, exile the top X cards of your library, where X is the number of creatures you control with power 4 or greater. You may play those cards until your next end step. At the beginning of your next end step, Dragonhawk deals 2 damage to each opponent for each of those cards that are still exiled.",
            head: { kind: "enters-or-attacks" },
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Creature"], powerAtLeast: 4 },
                        },
                    },
                    bindAll: "$exiled",
                },
                {
                    op: "grantCastFromExile",
                    card: { ref: "$exiled" },
                    player: "controller",
                    window: "until-next-end-step",
                    includesLand: true,
                },
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    targetPlayer: "controller",
                    oracleText:
                        "At the beginning of your next end step, Dragonhawk deals 2 damage to each opponent for each of those cards that are still exiled.",
                    capture: {
                        $stillExiled: {
                            select: { set: "bound", ref: "$exiled" },
                        },
                    },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: {
                                scaled: {
                                    value: {
                                        setSize: {
                                            of: { ref: "$stillExiled" },
                                        },
                                    },
                                    times: 2,
                                },
                            },
                            to: { player: "opponent" },
                        },
                    ],
                },
            ],
        },
    ],
}));
