// ONC — white cards, split by colour per ADR 0043. The registry's
// `import * as onc from "./sets/onc/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";
import { equipAbility } from "../../abilities/equipment";

// Staff of the Storyteller — {1}{W} Artifact (residue of #1302, parent PRD
// #620; unblocked by #1345). "When this artifact enters, create a 1/1 white
// Spirit creature token with flying. Whenever you create one or more
// creature tokens, put a story counter on this artifact. {W}, {T}, Remove a
// story counter from this artifact: Draw a card." Modern Scryfall oracle text.
//
// Home set = earliest paper printing (ADR 0041) = Phyrexia: All Will Be One
// Commander (ONC 10). It was originally implemented against the much later SOC
// reprint, which filed it under the wrong home set and rendered the wrong art;
// the SOC printing now rides along as a `CardPrint` (`soc/colorless.cards.ts`). Its
// cost is coloured ({1}{W}), so it lives in white.ts, not colorless.ts.
//
// Three DSL pieces, all Op-expressible (no resolve() needed):
//   - ETB (`enteredTrigger` scope: "self") — plain `createToken` (CR 111 /
//     701.7), the exact 1/1 white flying Spirit shape `dka/white.ts`'s
//     Lingering Souls already exercises.
//   - The middle trigger — `tokenCreatedTrigger` (issue #1345's new factory)
//     scoped "you", filtered to creature tokens (`filter: { types:
//     "Creature" }`), running a `counters` Op that adds a story counter to
//     `$source`. Fires off the SAME `TOKENS_CREATED` event the ETB's own
//     `createToken` call emits — so the ETB's own Spirit ALSO nets a story
//     counter (correct: the real card gets its first counter the turn it
//     enters, per Scryfall rulings), and creating several creature tokens
//     in one resolution nets exactly ONE counter (the "one or more" batching
//     issue #1345 exists to prove).
//   - The activated ability — `{W}, {T}, Remove a story counter` cost (the
//     `removeCounter` activation-cost shape `eld/black.cards.ts`'s Wishclaw
//     Talisman already exercises) → a plain `draw` Op.
// hand-tail: Whenever you create one or more creature tokens, put a story counter on this artifact. (#8505)
export const staffOfTheStoryteller = defineCard(() => ({
    id: "ab1d1461-1625-4163-aacd-a939f4871fad", // ONC 10
    name: "Staff of the Storyteller",
    rarity: "rare",
    manaCost: { X: 1, W: 1 },
    types: ["Artifact"],
    oracleText:
        "When this artifact enters, create a 1/1 white Spirit creature token with flying.\nWhenever you create one or more creature tokens, put a story counter on this artifact.\n{W}, {T}, Remove a story counter from this artifact: Draw a card.",
    triggerDescriptors: [
        {
            id: "staff-of-the-storyteller-etb-spirit",
            oracleText:
                "When this artifact enters, create a 1/1 white Spirit creature token with flying.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    controller: "controller",
                    token: {
                        name: "Spirit",
                        types: ["Creature"],
                        subtypes: ["Spirit"],
                        power: 1,
                        toughness: 1,
                        colors: ["W"],
                        staticAbilities: ["flying"],
                    },
                },
            ],
        },
        {
            id: "staff-of-the-storyteller-story-counter",
            oracleText:
                "Whenever you create one or more creature tokens, put a story counter on this artifact.",
            head: {
                kind: "tokens-created",
                scope: "you",
                filter: { types: "Creature" },
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "story",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "staff-of-the-storyteller-draw",
            oracleText:
                "{W}, {T}, Remove a story counter from this artifact: Draw a card.",
            cost: {
                mana: { W: 1 },
                tap: true,
                removeCounter: { type: "story", count: 1 },
            },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
}));

// Glimmer Lens (issue #2610) — {1}{W} Artifact — Equipment. Oracle text:
// "For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel
// creature token, then attach this to it.)\nWhenever equipped creature and
// at least one other creature attack, draw a card.\nEquip {1}{W}". Coloured
// cast cost ({1}{W}), so it lives here rather than colorless.ts — the exact
// `staffOfTheStoryteller` precedent above (ADR 0043).
//
//  - For Mirrodin! (CR 702.163a) is the bare keyword:
//    `expandEquipmentAttachTokens` (`abilities/equipment.ts`) builds its
//    self-ETB Rebel trigger at the `getDefinition` seam.
//  - "Whenever equipped creature and at least one other creature attack,
//    draw a card." is printed on the EQUIPMENT itself (not granted): an
//    `attacks` head scoped to the host with `attackersAtLeast: 2` — the
//    host is among the declared attackers and at least one other creature
//    attacks beside it, one firing for the declaration (CR 508.1).
// hand-tail: Whenever equipped creature and at least one other creature attack, draw a card. (#8505)
export const glimmerLens = defineCard(() => ({
    id: "c9262000-e6f3-4da1-ad1c-038f65d3bef6", // ONC 6
    name: "Glimmer Lens",
    rarity: "rare",
    oracleText:
        "For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.)\nWhenever equipped creature and at least one other creature attack, draw a card.\nEquip {1}{W}",
    manaCost: { generic: 1, W: 1 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    // CR 702.163a — For Mirrodin!, the keyword's own trigger.
    staticAbilities: ["for mirrodin!"],
    triggerDescriptors: [
        {
            id: "glimmer-lens-attack-draw",
            oracleText:
                "Whenever equipped creature and at least one other creature attack, draw a card.",
            head: { kind: "attacks", scope: "host", attackersAtLeast: 2 },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
    activatedAbilities: [
        equipAbility({
            id: "glimmer-lens-equip",
            cost: { generic: 1, W: 1 },
            oracleText: "Equip {1}{W}",
        }),
    ],
}));
