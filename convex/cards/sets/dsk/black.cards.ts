// dsk — black cards (ADR 0043 colour split).
//
// Modern Scryfall oracle text is authoritative (ADR 0004); canonical
// name/cost/types/P-T are from Scryfall (id = DSK paper printing).

import { defineCard, type GameEvent } from "../../types";
import { enduringReturnTrigger } from "../../abilities/enduringReturn";

// Enduring Tenacity — {2}{B}{B} Enchantment Creature — Snake Glimmer, 4/3
// (issue #2085, the DSK "Enduring" cycle; the shared dies-trigger and its
// CR 205.1a / 613.1d derivation live in `abilities/enduringReturn.ts`).
//
// "Whenever you gain life, target opponent loses that much life."
//
// The catalogue's FIRST `LIFE_GAINED` trigger, so it is authored inline rather
// than through a factory (closure on card #1; the second lifegain-watcher is
// what earns a `lifeGainedTrigger` alongside the shipped `lifeLostTrigger`).
// The event is emitted by the single `gainLifeEmitting` choke point
// (`gre/state.ts`) with the POST-replacement amount actually gained, so a
// doubled or prevented gain drains for what really happened (CR 119.3).
//
// "you" is the ability's controller (CR 109.5): `event.playerId ===
// self.controllerId`. Symmetric lifegain by the opponent is not "you gain
// life" and must not fire — the gate is an equality, not a presence check.
//
// CR 603.3d — "target opponent" is announced as the trigger goes on the stack,
// not at resolution, so it is a `targetRequirement` on the ability rather than
// a choice inside the body. With no legal opponent (hexproof from black, an
// opponent already gone) the ability is put on the stack and then "simply
// removed from the stack" — the printed wording, and not the same thing as
// never triggering: anything watching triggers FIRE still sees it.
//
// resolve() justification (ADR 0045 DSL-first): the drained amount is
// `event.amount`, a runtime NUMBER off the firing event. The `EffectValue`
// grammar has literal / ref / count members only, and `$event.<field>` refs
// are censused as `object` / `player` families exclusively
// (`EVENT_FIELD_REGISTRY`, ADR 0049) — there is no number family, so no
// Effect Script can name "that much". This is the SAME documented,
// precedent-covered gap that keeps El-Hajjâj (`sets/arn/black.cards.ts`) and Horned
// Cheetah (`sets/inv/multicolor.cards.ts`) imperative — not an invented shortcut,
// and not a missing Op (the effect itself is the shipped `loseLife`
// primitive). Migratable the day an event-amount `EffectValue` member lands.
//
// Guard C (issue #2701) — the Oracle compiler reads the lifegain line; the
// shared dies-trigger is the half its grammar still refuses, named here for
// the corpus backlog PRD #2693 ranks the next grammar rule by, quoted as
// printed for THIS card. Enduring Innocence carries its own line in the
// one-time baseline instead, which only ever shrinks.
// compiler-gap: When Enduring Tenacity dies, if it was a creature, return it to the battlefield under its owner's control. (#2693)
export const enduringTenacity = defineCard(() => ({
    id: "d5756d4b-3068-412c-8643-880d3459151e",
    name: "Enduring Tenacity",
    rarity: "rare",
    manaCost: { X: 2, B: 2 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Snake", "Glimmer"],
    power: 4,
    toughness: 3,
    oracleText:
        "Whenever you gain life, target opponent loses that much life.\nWhen Enduring Tenacity dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
    triggeredAbilities: [
        {
            id: "enduring-tenacity-drain",
            oracleText:
                "Whenever you gain life, target opponent loses that much life.",
            event: "LIFE_GAINED",
            matches: (event: GameEvent, self) =>
                event.type === "LIFE_GAINED" &&
                event.playerId === self.controllerId,
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            resolve: (ctx, event) => {
                if (event.type !== "LIFE_GAINED") return;
                const [target] = ctx.targets;
                // CR 608.2b — the announced player is gone / no longer legal.
                if (!target || target.type !== "player") return;
                ctx.loseLife(target.id, event.amount);
            },
            // aiEffects (PRD #1423, issue #1431/#2364) — a bare `resolve()`
            // body, so the bot's value model has nothing to walk without a
            // shadow script. `amount: 1` is the smallest real drain: the
            // magnitude is whatever was gained, and undervaluing the trigger
            // is the safe direction for a term the search only uses to rank.
            aiEffects: [{ op: "loseLife", player: { target: 0 }, amount: 1 }],
        },
        // The cycle's shared dies-trigger (CR 700.4 / 603.4 intervening-if,
        // CR 205.1a / 613.1d type-line SET) — `abilities/enduringReturn.ts`.
        enduringReturnTrigger({
            id: "enduring-tenacity-return",
            cardName: "Enduring Tenacity",
        }),
    ],
}));

// Valgavoth, Terror Eater — {6}{B}{B}{B} Legendary Creature — Elder Demon, 9/9
// (issue #10576, PRD #10522 modern Indomitable Creativity).
//
// "Ward—Sacrifice three nonland permanents." — the dashed ward string
// `expandWard` reads (Ward, CR 702.21a): unless the targeting player
// sacrifices three nonland permanents, the spell or ability is countered.
//
// "If a card you didn't control would be put into an opponent's graveyard from
// anywhere, exile it instead." — a graveyard-bound replacement (CR 614.1a) on
// the same chokepoint Dauthi Voidwalker rides. "A card": a token is left alone
// (CR 111.1). "You didn't control": the event's controller is the permanent's
// or spell's own, and for a card in any other zone its owner (CR 108.4a) — so a
// stolen creature of the opponent's that dies under your control still goes to
// its owner's graveyard. The redirect links the card to Valgavoth
// (`exiledWithSourceId`, CR 607.2b).
//
// "During your turn, you may play cards exiled with Valgavoth. If you cast a
// spell this way, pay life equal to its mana value rather than pay its mana
// cost." — `playsCardsExiledWithThis`, the linked-exile permission read live
// off the battlefield (`gre/linkedExilePlay.ts`, CR 607.2b): a land is played
// under the usual drop and timing, a spell is cast for life rather than its
// mana cost (CR 118.9 / 119.4).
// hand-tail: If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead. (#10576)
export const valgavothTerrorEater = defineCard(() => ({
    id: "7740ff55-67bb-409e-90f7-2c2c8b8c770a", // DSK 120
    name: "Valgavoth, Terror Eater",
    rarity: "mythic",
    oracleText:
        "Flying, lifelink\nWard—Sacrifice three nonland permanents.\nIf a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead.\nDuring your turn, you may play cards exiled with Valgavoth. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.",
    manaCost: { X: 6, B: 3 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elder", "Demon"],
    power: 9,
    toughness: 9,
    staticAbilities: [
        "flying",
        "lifelink",
        "ward—sacrifice three nonland permanents",
    ],
    replacementEffects: [
        {
            id: "valgavoth-terror-eater-exile",
            oracleText:
                "If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event, self) =>
                event.kind === "graveyard-bound" &&
                // CR 616.1f — an event another replacement already sent
                // elsewhere is no longer one that "would be put into" a
                // graveyard.
                event.destination === "graveyard" &&
                // CR 111.1 — "a card": a token is not one.
                event.isToken !== true &&
                // "an opponent's graveyard" — a card goes to its OWNER's.
                event.ownerId !== self.controllerId &&
                // CR 108.4a — "you didn't control".
                event.controllerId !== self.controllerId,
            replace: (event, ctx) => {
                if (event.kind !== "graveyard-bound") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: {
                        ...event,
                        destination: "exile",
                        // CR 607.2b — the cards "exiled with Valgavoth".
                        exiledWithSourceId: ctx.self.id,
                    },
                };
            },
        },
    ],
    // CR 607.2b / 601.3 / 305.1 / 118.9 — see the header.
    playsCardsExiledWithThis: {
        duringYourTurnOnly: true,
        manaCostReplacement: "life-equal-to-mana-value",
    },
}));
