// J25 (Foundations Jumpstart) — red cards, split by colour per ADR 0043.
// The registry's `import * as j25 from "./sets/j25/index.cards"` resolves through
// j25/index.cards.ts. Cards are classified by the colour identity of their mana cost
// (CR 202.2).

import { defineCard } from "../../types";
import { createBloodTokenOp } from "../../abilities/tokens/bloodToken";

const IVORA_BLOOD_TRIGGER =
    'When this creature enters and whenever it deals combat damage to a player, create a Blood token. (It\'s an artifact with "{1}, {T}, Discard a card, Sacrifice this token: Draw a card.")';

// Ivora, Insatiable Heir — {1}{R} Legendary Creature — Vampire Warrior, 1/1.
// "Trample / When Ivora enters and whenever it deals combat damage to a
// player, create a Blood token. / Whenever you discard a card, put a +1/+1
// counter on Ivora." (Modern Scryfall oracle text, ADR 0004.) Authored
// DSL-first (ADR 0045): both triggers resolve through Effect Script bodies
// built from already-shipped Ops — no new Op, no `resolve()`.
//
// ONE Oracle line = ONE `TriggeredAbility` (CR 603.2). The first line names
// two engine events — the self-ETB (`PERMANENT_ENTERED`) and its own combat
// damage to a player (`DAMAGE_DEALT`) — so it is a single descriptor whose
// `union` head joins an `entered` self head and a `combat-damage-to-player`
// head, never two near-duplicate entries. The body is identical for both
// firings and reads nothing off the event, which is what makes an Effect
// Script legal here. The damage half is this permanent's own combat damage
// (CR 120.3, CR 510) to a player: a creature or planeswalker Ivora hits makes
// no Blood.
//
// The Blood token (CR 111.1 / 707.2) is the shared `BLOOD_TOKEN_SPEC` via
// `createBloodTokenOp`, so this card's Bloods are the SAME synthesized token
// definition as Voldaren Epicure's (`vow/red.cards.ts`) and render with the printed
// Blood art the spec pins (`imagePrintId`, issue #778).
//
// The discard line is a `card-discarded` head with an `effects[]` body.
// Scope is "your"
// discards from ANY source, cost discards included — notably the Blood
// token's own "{1}, {T}, Discard a card, Sacrifice this token" activation,
// which discards as a COST (CR 601.2h) and so fires this trigger. The counter
// lands on Ivora herself, `{ ref: "$source" }` (CR 122.1a +1/+1).
//
// Guard C (issue #2701): the grammar consumes neither trigger — the Blood
// token creation is unparsed even in its plain single-event form, and so is
// the discard-triggered counter.
// compiler-gap: "When this creature enters and whenever it deals combat damage to a player, create a Blood token." (#2693)
// compiler-gap: "Whenever you discard a card, put a +1/+1 counter on this creature." (#8494)
export const ivoraInsatiableHeir = defineCard(() => ({
    id: "2ba70366-b6ae-423a-a8d8-29d2b8afd939",
    name: "Ivora, Insatiable Heir",
    rarity: "uncommon",
    oracleText: `Trample\n${IVORA_BLOOD_TRIGGER}\nWhenever you discard a card, put a +1/+1 counter on this creature.`,
    manaCost: { X: 1, R: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Vampire", "Warrior"],
    power: 1,
    toughness: 1,
    // CR 702.19 — Trample.
    staticAbilities: ["trample"],
    triggerDescriptors: [
        {
            id: "ivora-blood",
            oracleText: IVORA_BLOOD_TRIGGER,
            // CR 603.2 — one Oracle sentence, two engine events.
            head: {
                kind: "union",
                heads: [
                    { kind: "entered", scope: "self" },
                    { kind: "combat-damage-to-player" },
                ],
            },
            effects: [createBloodTokenOp()],
        },
        {
            id: "ivora-discard-counter",
            oracleText:
                "Whenever you discard a card, put a +1/+1 counter on this creature.",
            head: { kind: "card-discarded", scope: "your" },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
}));
