// ECL — black cards, split by colour per ADR 0043. The registry's
// `import * as ecl from "./sets/ecl/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import type { SpellContext } from "../../types";
import { defineCard, PERMANENT_TYPES } from "../../types";

// A discarded/milled card CAN be a land, so Moonshadow's "permanent card"
// head below lists the full permanent-type list (`PERMANENT_TYPES`, incl.
// Land) — NOT `gre/constants.ts` CASTABLE_PERMANENT_TYPES, which excludes Land
// because it scopes "types a resolving STACK ITEM can be" (lands are never
// cast, CR 305.1, so never appear on the stack).

// Moonshadow — {B} Creature — Elemental (issue #684, Cube FREE evasion/
// protection statics). "Menace\nThis creature enters with six -1/-1 counters
// on it.\nWhenever one or more permanent cards are put into your graveyard
// from anywhere while this creature has a -1/-1 counter on it, remove a
// -1/-1 counter from this creature." (CR 702.111 menace; CR 122.1 counters;
// CR 603.2 zone-change trigger.)
//
// The six -1/-1 counters are a REPLACEMENT effect (CR 121.6 / 614.1c, issue
// #1693), declared as `entersWith.counters` — NOT a `PERMANENT_ENTERED`
// trigger, which is how this card originally shipped. As a trigger, a printed
// 7/7 briefly sat on the battlefield as an actual 7/7 with a respondable stack
// item pending; as a replacement it is a 1/1 the first instant it is
// observable, which is also what the layer system (CR 613) and state-based
// actions (CR 704.5) must see on their first read.
//
// "Whenever one or more permanent cards are put into your graveyard from
// anywhere" is the `graveyard-entry` head (CR 603.2): ONE ability over the
// four events that partition graveyard entry, looking at the card in the
// graveyard it reached — a CARD (a token is not one, CR 108.2b) whose card
// types include a permanent type (`PERMANENT_TYPES` — a land counts). "One
// or more" is the head's `oncePerEventBatch` (CR 603.2c): a board wipe or a
// full-hand discard removes ONE counter, not one per card.
//
// The "while this creature has a -1/-1 counter on it" guard needs no
// condition: `counters` (remove) is clamped to the counters actually present
// (`SpellContext.removeCounter`), so firing with none on the creature is a
// no-op — the same outcome as the trigger not firing.
// hand-tail: Whenever one or more permanent cards are put into your graveyard from anywhere while this creature has a -1/-1 counter on it, remove a -1/-1 counter from this creature. (#8505)
export const moonshadow = defineCard(() => ({
    id: "2573e694-eaa0-42ca-b470-2ab507cbcec1",
    name: "Moonshadow",
    rarity: "mythic",
    oracleText:
        "Menace\nThis creature enters with six -1/-1 counters on it.\nWhenever one or more permanent cards are put into your graveyard from anywhere while this creature has a -1/-1 counter on it, remove a -1/-1 counter from this creature.",
    manaCost: { B: 1 },
    types: ["Creature"],
    subtypes: ["Elemental"],
    power: 7,
    toughness: 7,
    staticAbilities: ["menace"],
    entersWith: { counters: [{ type: "-1/-1", count: 6 }] },
    triggerDescriptors: [
        {
            id: "moonshadow-remove-counter",
            oracleText:
                "Whenever one or more permanent cards are put into your graveyard from anywhere while this creature has a -1/-1 counter on it, remove a -1/-1 counter from this creature.",
            head: {
                kind: "graveyard-entry",
                graveyard: "yours",
                cardTypes: PERMANENT_TYPES,
                oncePerEventBatch: true,
            },
            effects: [
                {
                    op: "counters",
                    action: "remove",
                    counter: "-1/-1",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
}));

// Iron-Shield Elf — {1}{B} Creature — Elf Warrior, 3/1 (issue #1307 residue
// re-audit, 2026-07-18; originally stubbed under issue #684). "Discard a
// card: This creature gains indestructible until end of turn. Tap it." (CR
// 702.12 indestructible, CR 701.26 tap, CR 602.1/118.3 discard cost.)
//
// UNBLOCKED since the original #684 stub: `ActivatedAbility.cost.discardFilter`
// (`{ filter, count }`, issue #901) now models "discard a CHOSEN card" as a
// real, player-choice activation cost — the exact "discard N cards, chooser:
// the activating player" shape the #684 stub note said didn't exist yet. A
// match-all filter (`{}`) is the same "discard a card" idiom Arc Mage
// (nem/red.cards.ts) already uses. `Tap it` is the ability's SECOND effect (not an
// activation cost — the ability itself isn't `{T}:`-gated, so it stays
// activatable while already tapped, and taps itself as a resolved effect via
// `tapUntap`), composed after the `grantAbility` indestructible grant — both
// Ops are already interpreter-exercised (per-Op regime, ADR 0046), no
// hand-written test required.
export const ironShieldElf = defineCard(() => ({
    id: "9e0140b2-0185-4adb-b365-2611ce89a0e2",
    name: "Iron-Shield Elf",
    rarity: "uncommon",
    oracleText:
        "Discard a card: This creature gains indestructible until end of turn. Tap it.",
    manaCost: { X: 1, B: 1 },
    types: ["Creature"],
    subtypes: ["Elf", "Warrior"],
    power: 3,
    toughness: 1,
    activatedAbilities: [
        {
            id: "iron-shield-elf-discard",
            oracleText:
                "Discard a card: This creature gains indestructible until end of turn. Tap it.",
            cost: { discardFilter: { filter: {}, count: 1 } },
            useStack: true,
            effects: [
                {
                    op: "grantAbility",
                    ability: "indestructible",
                    target: { ref: "$source" },
                    duration: { phase: "end-of-turn" },
                },
                { op: "tapUntap", action: "tap", target: { ref: "$source" } },
            ],
        },
    ],
}));

// Twilight Diviner — {2}{B} Creature — Elf Cleric, 3/3 (ECL, Vintage Cube FREE
// residue #1533, split from the #1526 surveil cluster). "When this creature
// enters, surveil 2. Whenever one or more other creatures you control enter,
// if they entered or were cast from a graveyard, create a token that's a copy
// of one of them. This ability triggers only once each turn."
//
// ETB surveil 2 (CR 701.25): the `scryReorder` Op with `destination:
// "graveyard"`, the same shape as Master of Death (mh2/multicolor.cards.ts).
//
// The second ability:
//   - "one or more other creatures you control enter" is the `entered` head,
//     `another-yours` over a Creature filter, `oncePerEventBatch` (CR 603.2c);
//     "only once each turn" is `maxTriggersPerTurn: 1` (CR 603.2).
//   - "if they entered or were cast from a graveyard" reads the
//     `PERMANENT_ENTERED.enteredFromGraveyard` provenance flag, stamped at the
//     graveyard reanimation chokepoints (`returnToBattlefield` /
//     `returnCardSetToBattlefield` / Animate Dead) and the cast-from-graveyard
//     chokepoint (`finalizeSpellResolution` → `castFromZone`). No head or
//     condition says it yet, so it is a declared narrowing predicate (ADR 0182
//     §4), tested as the event occurs.
//   - the copy is `resolve()` (protocol card: the token copies a RUNTIME
//     source — the entering creature the firing event names — and, when
//     several entered at once (Living Death), one of them the controller
//     picks, which a DSL `effects` body cannot see). The resolver reads the
//     FULL batch off `ctx.triggerEventBatch` (CR 603.3b + CR 707.2).
export const twilightDiviner = defineCard(() => ({
    id: "443b6f30-1493-4d48-93d9-a91e22a7ebb3",
    name: "Twilight Diviner",
    rarity: "rare",
    oracleText:
        "When this creature enters, surveil 2. (Look at the top two cards of your library, then put any number of them into your graveyard and the rest on top of your library in any order.)\nWhenever one or more other creatures you control enter, if they entered or were cast from a graveyard, create a token that's a copy of one of them. This ability triggers only once each turn.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Elf", "Cleric"],
    power: 3,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "twilight-diviner-etb-surveil",
            oracleText: "When this creature enters, surveil 2.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "scryReorder",
                    player: "controller",
                    count: 2,
                    destination: "graveyard",
                    prompt: "Surveil 2 — keep cards on top or put them into your graveyard.",
                },
            ],
        },
        {
            id: "twilight-diviner-graveyard-copy",
            oracleText:
                "Whenever one or more other creatures you control enter, if they entered or were cast from a graveyard, create a token that's a copy of one of them. This ability triggers only once each turn.",
            head: {
                kind: "entered",
                scope: "another-yours",
                filter: { types: ["Creature"] },
                oncePerEventBatch: true,
            },
            maxTriggersPerTurn: 1,
            // compiler-gap: if they entered or were cast from a graveyard (#12722)
            narrow: (event) =>
                event.type === "PERMANENT_ENTERED" &&
                event.enteredFromGraveyard === true,
            resolve: (ctx: SpellContext, event) => {
                if (event.type !== "PERMANENT_ENTERED") return;
                // CR 603.3b / 707.2 — "create a token that's a copy of ONE OF
                // THEM". The batch this trigger fired on is the single event (the
                // dominant Reanimate/Unearth case) or, for a simultaneous mass
                // reanimation, EVERY member (issue #2954, carried on
                // `triggerEventBatch`). Dedupe the entering instances and keep only
                // those still on the battlefield — a member that left in response
                // is no longer copyable (CR 608.2b), the same fizzle the
                // single-creature path already had via `createTokenCopyOf`'s
                // battlefield lookup. Membership is ANY battlefield (not just the
                // controller's): `createTokenCopyOf`'s own lookup is
                // controller-agnostic, so a member that changed control since entry
                // stays copyable ("one of them", CR 707.2) exactly as it does in
                // the single-creature path.
                const batch = ctx.triggerEventBatch ?? [event];
                const onBattlefield = new Set(
                    ctx.allPlayerIds.flatMap((pid) =>
                        ctx.getBattlefieldIds(pid)
                    )
                );
                const instanceIds: string[] = [];
                for (const e of batch) {
                    if (e.type !== "PERMANENT_ENTERED") continue;
                    if (!onBattlefield.has(e.instanceId)) continue;
                    if (!instanceIds.includes(e.instanceId)) {
                        instanceIds.push(e.instanceId);
                    }
                }
                if (instanceIds.length === 0) return; // every source gone — fizzle
                if (instanceIds.length === 1) {
                    ctx.createTokenCopyOf(instanceIds[0], ctx.controller);
                    return;
                }
                // CR 603.3b + 707.2 — several entered at once: "you" choose which
                // one of them the token copies. `allControllers` mirrors the
                // controller-agnostic membership above so the submit validator
                // accepts a member that changed control since entry.
                const picked = ctx.requestChoice({
                    playerId: ctx.controller,
                    choiceId: "twilight-diviner-copy-pick",
                    kind: "choose-permanents",
                    zone: "battlefield",
                    allControllers: true,
                    candidateIds: instanceIds,
                    count: 1,
                    prompt: "Choose one of the creatures that entered from a graveyard to copy.",
                });
                if (!picked || picked.length === 0) return;
                ctx.createTokenCopyOf(picked[0], ctx.controller);
            },
            // aiEffects (PRD #1423, issue #1519) — a bare `resolve()` body is
            // invisible to the bot's Effect Script value model. The real body
            // copies an unknowable entering creature, so a representative 2/2
            // stands in — the SAME convention Sin (`fin/multicolor.cards.ts`) and
            // `createTokenCopy`'s own valuer use.
            aiEffects: [
                {
                    op: "createToken",
                    token: {
                        name: "Copy",
                        types: ["Creature"],
                        power: 2,
                        toughness: 2,
                    },
                    controller: "controller",
                },
            ],
        },
    ],
}));
