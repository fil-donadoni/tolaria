// M3C — black cards, split by colour per ADR 0043. The registry's
// `import * as m3c from "./sets/m3c/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard, EFFECT_AFFECTS_SELF } from "../../types";

// Barrowgoyf — {2}{B} Creature — Lhurgoyf, printed */1+* (Vintage Cube
// residue, issue #1305, parent PRD #620). "Deathtouch, lifelink. Barrowgoyf's
// power is equal to the number of card types among cards in all graveyards
// and its toughness is equal to that number plus 1. Whenever this creature
// deals combat damage to a player, you may mill that many cards. If you do,
// you may put a creature card from among them into your hand."
//
// P/T HALF (CR 604.3 / 613.4c CDA, layer 7a): a `pt-cda` static effect whose
// `compute` counts DISTINCT card types among cards in ALL graveyards —
// generalizes the already-shipped Nethergoyf pattern (mh3/black.cards.ts, "your
// graveyard" only) to every player's graveyard, the one delta the oracle
// text asks for.
//
// TRIGGER HALF: `resolve()` (ADR 0045 protocol card). "That many cards" is
// the combat damage the firing event dealt (`DamageDealtEvent.amount`); the
// Effect Script form (`mayPay` + `mill` on `$event.amount` + a `choice` over
// the milled cards, the Six shape) is one the catalogue smoke sweep cannot run
// yet. The mill is IRREVERSIBLE and the optional retrieval that follows can
// suspend the resolution, which then re-runs the body from the top — the
// Bazaar of Baghdad re-draw class of bug. So the mill notes the milled ids
// (`noteChoice`, CR 608.2h last-known information, the Chain Lightning
// channel), and a re-run that recalls them skips straight to the retrieval,
// restricted to exactly those ids via `candidateIds` (never the whole
// graveyard).
// hand-tail: Barrowgoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1. (#8505)
export const barrowgoyf = defineCard(() => ({
    id: "f979fc86-2c7e-49b3-965e-607a203cbfb1",
    name: "Barrowgoyf",
    rarity: "rare",
    oracleText:
        "Deathtouch, lifelink\nBarrowgoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.\nWhenever this creature deals combat damage to a player, you may mill that many cards. If you do, you may put a creature card from among them into your hand.",
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Lhurgoyf"],
    power: 0,
    toughness: 0,
    staticAbilities: ["deathtouch", "lifelink"],
    staticEffects: [
        {
            // CR 604.3 — power = distinct card types among cards in ALL
            // graveyards; toughness = that + 1 (Tarmogoyf-style CDA, layer
            // 7a). Generalizes Nethergoyf's controller-only compute
            // (mh3/black.cards.ts) to every player's graveyard.
            kind: "pt-cda",
            applies: EFFECT_AFFECTS_SELF,
            compute: (_source, state) => {
                const types = new Set<string>();
                for (const player of state.players) {
                    for (const c of player.graveyard) {
                        for (const t of c.types) types.add(t);
                    }
                }
                const n = types.size;
                return { power: n, toughness: n + 1 };
            },
        },
    ],
    triggerDescriptors: [
        {
            id: "barrowgoyf-combat-damage",
            oracleText:
                "Whenever this creature deals combat damage to a player, you may mill that many cards. If you do, you may put a creature card from among them into your hand.",
            head: { kind: "combat-damage-to-player" },
            // protocol card: see the card comment — one replay-safe body.
            resolve: (ctx, event) => {
                if (event.type !== "DAMAGE_DEALT") return;
                const controller = ctx.controller;
                // "you may mill that many cards" — decide, then mill EXACTLY
                // ONCE. The noted ids latch it: a later suspension re-runs
                // this body from the top, and the recalled ids skip the mill.
                let milledIds = ctx.recallChoice("barrowgoyf-milled");
                if (milledIds === undefined) {
                    const amount = event.amount;
                    if (amount <= 0) return;
                    const doMill = ctx.requestMayPay({
                        playerId: controller,
                        choiceId: `barrowgoyf-mill-${ctx.sourceInstanceId}`,
                        prompt: `Mill ${amount} card${amount === 1 ? "" : "s"}?`,
                    });
                    if (doMill === undefined) return; // suspended
                    if (!doMill) return;
                    milledIds = ctx.peekLibraryTop(controller, amount);
                    ctx.millCards(controller, amount);
                    ctx.noteChoice("barrowgoyf-milled", milledIds);
                }
                // "you may put a creature card from among them into your
                // hand" — restricted to exactly the milled ids.
                if (milledIds.length === 0) return;
                const gy = ctx.getGraveyardCards(controller);
                const creatureIds = milledIds.filter((id) =>
                    gy.some((g) => g.id === id && g.types.includes("Creature"))
                );
                if (creatureIds.length === 0) return;
                const picked = ctx.requestChoice({
                    playerId: controller,
                    choiceId: `barrowgoyf-retrieve-${ctx.sourceInstanceId}`,
                    kind: "choose-graveyard-card",
                    zone: "graveyard",
                    count: { min: 0, max: 1 },
                    candidateIds: creatureIds,
                    prompt: "Put a creature card into your hand?",
                });
                if (picked === undefined) return; // suspended
                if (picked.length > 0) {
                    ctx.moveCardById(
                        controller,
                        picked[0],
                        "graveyard",
                        "hand"
                    );
                }
            },
        },
    ],
}));
