// nph — white cards (ADR 0043 colour split). New Phyrexia (2011).
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import {
    countArtifactsControlled,
    defineCard,
    METALCRAFT_ARTIFACTS,
} from "../../types";

// Puresteel Paladin — {W}{W} 2/2 Human Knight.
//
// "Whenever an Equipment you control enters, you may draw a card." — one
// `PERMANENT_ENTERED` trigger (CR 603.6a) scoped to the controller's
// permanents and filtered on the Equipment subtype the event carries
// (CR 205.3); the optional draw is the `mayPay` + `if` shape (CR 603.5).
//
// "Metalcraft — Equipment you control have equip {0} as long as you control
// three or more artifacts." — a layer-6 `activated-grant` (CR 613.1f / 113.1)
// pushing a second, {0} Equip ability (CR 702.6a, sorcery-speed, targets a
// creature you control) onto each Equipment you control, gated by the source
// level `condition` (CR 611.3a) on the Metalcraft artifact count (ability word, CR 207.2c).
// The printed Equip stays: the grant ADDS an ability, the controller picks
// which cost to pay.
// hand-tail: Metalcraft — Equipment you control have equip {0} as long as you control three or more artifacts. (#10598)
// hand-tail: Whenever an Equipment you control enters, you may draw a card. (#10598)
export const puresteelPaladin = defineCard(() => ({
    id: "ca100248-fcd6-41ed-8d75-bcb473845edd", // NPH 20
    name: "Puresteel Paladin",
    rarity: "rare",
    oracleText:
        "Whenever an Equipment you control enters, you may draw a card.\nMetalcraft — Equipment you control have equip {0} as long as you control three or more artifacts.",
    manaCost: { W: 2 },
    types: ["Creature"],
    subtypes: ["Human", "Knight"],
    power: 2,
    toughness: 2,
    triggeredAbilities: [
        enteredTrigger({
            id: "puresteel-paladin-equipment-draw",
            oracleText:
                "Whenever an Equipment you control enters, you may draw a card.",
            scope: "yours",
            filter: { subtypes: "Equipment" },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Draw a card?",
                    bind: "$paid",
                },
                {
                    op: "if",
                    predicate: { binding: "$paid" },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        }),
    ],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: (target, source, ctx) =>
                target.controllerId === source.controllerId &&
                ctx.hasSubtype(target, "Equipment"),
            condition: (source, state) =>
                countArtifactsControlled(state, source.controllerId) >=
                METALCRAFT_ARTIFACTS,
            abilityId: "puresteel-paladin-equip-0",
        },
    ],
    grantTemplates: [
        {
            id: "puresteel-paladin-equip-0",
            oracleText: "Equip {0}",
            cost: { mana: {} },
            sorcerySpeedOnly: true,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            useStack: true,
            effects: [{ op: "attach", target: { target: 0 } }],
        },
    ],
}));
