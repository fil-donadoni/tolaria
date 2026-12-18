// mh2 — white cards (ADR 0043 colour split).
import { defineCard, PERMANENT_TYPES, type SpellContext } from "../../types";
import { evokeTriggerDescriptor } from "../../abilities/evoke";

// Prismatic Ending — {X}{W} Sorcery (MH2 uncommon). "Converge — Exile target
// nonland permanent if its mana value is less than or equal to the number of
// colors of mana spent to cast this spell." Converge is an ability word (CR
// 207.2c, no rules meaning of its own): `noteManaSpent: true` records the mana
// paid, `{ colorsSpentToCast: true }` folds it to a distinct-colour count (CR
// 105.1, colorless never counts). The mana-value gate is resolution-time (the
// target is legal regardless), so an `if` over the target's `manaValue`
// (issue #7211). A copy reads 0 colours (CR 707.10).
// hand-tail: nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell (#7246)
export const prismaticEnding = defineCard(() => ({
    id: "825969b9-3c70-4fca-8cab-696e9ca7cdb2",
    rarity: "uncommon",
    name: "Prismatic Ending",
    oracleText:
        "Converge — Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.",
    manaCost: { X: "X", W: 1 },
    types: ["Sorcery"],
    noteManaSpent: true,
    targetRequirement: {
        type: [...PERMANENT_TYPES],
        count: 1,
        excludeTypes: "Land",
    },
    effects: [
        {
            op: "if",
            predicate: {
                left: { manaValue: { of: { target: 0 } } },
                op: "le",
                right: { colorsSpentToCast: true },
            },
            then: [{ op: "exile", target: { target: 0 } }],
        },
    ],
}));

// Solitude — {3}{W}{W} Creature Elemental Incarnation, 3/2 (Vintage Cube,
// issue #900). "Flash. Lifelink. When this creature enters, exile up to one
// other target creature. That creature's controller gains life equal to its
// power. Evoke—Exile a white card from your hand." CR 702.74 Evoke: the alt
// cast is a pure HAND leg (`evoke`, reusing `AlternativeCost`'s `handCost`
// shape — no new plumbing), and the sacrifice-on-ETB half is `evokeTriggerDescriptor`
// (convex/cards/abilities/evoke.ts).
//
// TARGETING (CR 603.3d, issue #1193): "exile up to one OTHER target creature"
// is a REAL target chosen when the ETB trigger is put on the stack — declared
// as a `targetRequirement` on the TriggeredAbility (`raiseTriggerTargetSelection`
// in gre/rules.ts), NOT a resolution-time `requestChoice`. That makes it subject
// to hexproof / protection / ward and fires "becomes the target of an ability"
// triggers, which the old choice-as-target workaround silently skipped.
// `type: "Creature"` picks across BOTH battlefields ("target creature", no
// controller restriction); `excludeSource` drops Solitude itself ("other");
// `count 0..1` = "up to one". The resolve() then reads the announced slot via
// `ctx.targets[0]`; life gain reads the target's power BEFORE exile (CR 613
// last-known information).
// hand-tail: Evoke—Exile a white card from your hand. (#8505)
export const solitude = defineCard(() => ({
    id: "47a6234f-309f-4e03-9263-66da48b57153",
    rarity: "mythic",
    name: "Solitude",
    oracleText:
        "Flash\nLifelink\nWhen this creature enters, exile up to one other target creature. That creature's controller gains life equal to its power.\nEvoke—Exile a white card from your hand.",
    manaCost: { X: 3, W: 2 },
    types: ["Creature"],
    subtypes: ["Elemental", "Incarnation"],
    power: 3,
    toughness: 2,
    staticAbilities: ["flash", "lifelink"],
    evoke: {
        id: "evoke",
        description: "Evoke—Exile a white card from your hand",
        hand: {
            action: "exile",
            requirements: [{ filter: { color: "W" }, count: 1 }],
        },
    },
    triggerDescriptors: [
        {
            id: "solitude-etb",
            oracleText:
                "When this creature enters, exile up to one other target creature. That creature's controller gains life equal to its power.",
            head: { kind: "entered", scope: "self" },
            // CR 603.3d — "up to one OTHER target creature": a real target
            // chosen when the trigger is put on the stack (see module comment).
            // `excludeSource` drops Solitude herself ("other"); `count 0..1` =
            // "up to one". Any controller's creature is eligible.
            targetRequirement: {
                type: "Creature",
                count: { min: 0, max: 1 },
                excludeSource: true,
            },
            // What the body does, as the sketch the Bot and the Capability derivator
            // read; never executed.
            aiEffects: [
                { op: "exile", target: { target: 0 }, bind: "$creature" },
                {
                    op: "gainLife",
                    player: { ref: "$creature.controller" },
                    amount: { ref: "$creature.power" },
                },
            ],
            resolve: (ctx: SpellContext) => {
                const target = ctx.targets[0];
                if (!target) return; // "up to one": none chosen / CR 608.2b none legal
                const power = ctx.getPower(target);
                const controllerId = ctx.getController(target);
                ctx.exile(target);
                ctx.gainLife(controllerId, Math.max(0, power));
            },
        },
        evokeTriggerDescriptor("Solitude"),
    ],
}));

export {};

// Sanctifier en-Vec — {W}{W} Creature — Human Cleric 2/2 (MH2 rare).
// "Protection from black and from red" is two protection instances (CR
// 702.16a). The ETB (CR 603.6a) is one colour-filtered `moveZone` sweep per
// seat, graveyard → exile; a filter colour array matches a card of ANY of its
// colours (CR 105.2), so a black-red card goes once. The last line is a
// graveyard-bound replacement (CR 614.1a — "instead" marks a replacement
// effect), unscoped by owner like Rest in Peace's, gated on the colours the
// event carries: a permanent's effective colours as it leaves, a spell's, or
// a card's elsewhere.
// hand-tail: If a black or red permanent, spell, or card not on the battlefield would be put into a graveyard, exile it instead. (#10549)
export const sanctifierEnVec = defineCard(() => ({
    id: "f8c3cca4-23c0-4c14-ab56-51ba011f5974", // MH2 27
    name: "Sanctifier en-Vec",
    rarity: "rare",
    oracleText:
        "Protection from black and from red\nWhen this creature enters, exile all cards that are black or red from all graveyards.\nIf a black or red permanent, spell, or card not on the battlefield would be put into a graveyard, exile it instead.",
    manaCost: { W: 2 },
    types: ["Creature"],
    subtypes: ["Human", "Cleric"],
    power: 2,
    toughness: 2,
    staticAbilities: ["protection from black", "protection from red"],
    triggerDescriptors: [
        {
            id: "sanctifier-en-vec-etb",
            oracleText:
                "When this creature enters, exile all cards that are black or red from all graveyards.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "moveZone",
                    player: "controller",
                    fromZones: ["graveyard"],
                    filter: { color: ["B", "R"] },
                    to: "exile",
                },
                {
                    op: "moveZone",
                    player: "opponent",
                    fromZones: ["graveyard"],
                    filter: { color: ["B", "R"] },
                    to: "exile",
                },
            ],
        },
    ],
    replacementEffects: [
        {
            id: "sanctifier-en-vec-graveyard-exile",
            oracleText:
                "If a black or red permanent, spell, or card not on the battlefield would be put into a graveyard, exile it instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event) =>
                event.kind === "graveyard-bound" &&
                event.colors.some((c) => c === "B" || c === "R"),
            replace: (event) => {
                if (event.kind !== "graveyard-bound") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: { ...event, destination: "exile" },
                };
            },
        },
    ],
}));
