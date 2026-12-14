// SCG (Scourge) — red cards, split by colour per ADR 0043. The registry's
// `import * as scg from "./sets/scg/index.cards"` resolves here via scg/index.cards.ts.
import { defineCard } from "../../types";
import { GOBLIN_TOKEN } from "../../sharedTokens";

// Sulfuric Vortex — "At the beginning of each player's upkeep, this enchantment
// deals 2 damage to that player. If a player would gain life, that player gains
// no life instead."
//
// Two independent continuous pieces:
//
//   1. Each-player upkeep ping (CR 603.2b). A `phase` head on UPKEEP with
//      `scope: "each"` fires on EVERY player's upkeep; "that player" is that
//      upkeep's active player, read off the firing event as
//      `$event.activePlayerId` (the Collapsing Borders shape,
//      `inv/red.cards.ts`), so the body is a plain `dealDamage` script.
//
//   2. Life-gain lock (CR 614 — replacement effect / CR 118.6). Modern oracle
//      "If a player would gain life, that player gains no life instead" is a
//      lifegain replacement that consumes the event for ALL players while the
//      enchantment is on the battlefield. `gainLifeEmitting` (state.ts) routes
//      every life-gain path (the `gainLife` primitive AND lifelink, CR 119.3)
//      through `applyLifeChangeReplacements`, so a single `eventKind:
//      "lifegain"` replacement that returns `{ kind: "consumed" }` blocks all
//      of them and is automatically lifted when the source leaves play.
//      Precedent: LEA Lich (per-controller lifegain replacement).
export const sulfuricVortex = defineCard(() => ({
    id: "79955e27-eef7-43bd-9895-e9209ed1537f",
    name: "Sulfuric Vortex",
    rarity: "rare",
    oracleText:
        "At the beginning of each player's upkeep, this enchantment deals 2 damage to that player.\nIf a player would gain life, that player gains no life instead.",
    manaCost: { X: 1, R: 2 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "sulfuric-vortex-upkeep-ping",
            oracleText:
                "At the beginning of each player's upkeep, this enchantment deals 2 damage to that player.",
            head: { kind: "phase", phase: "UPKEEP", scope: "each" },
            effects: [
                {
                    op: "dealDamage",
                    amount: 2,
                    to: { player: { ref: "$event.activePlayerId" } },
                },
            ],
        },
    ],
    replacementEffects: [
        {
            id: "sulfuric-vortex-no-lifegain",
            oracleText:
                "If a player would gain life, that player gains no life instead.",
            eventKind: "lifegain",
            // Applies to ANY player's life gain (CR 118.6 — the enchantment
            // affects every player, not just its controller).
            appliesTo: (event) => event.kind === "lifegain",
            replace: () => ({ kind: "consumed" }),
        },
    ],
}));

// Siege-Gang Commander — {3}{R}{R} 2/2 Goblin. "When this creature enters,
// create three 1/1 red Goblin creature tokens." (CR 603.6a ETB trigger,
// CR 111 / 701.7 token creation — the shared `GOBLIN_TOKEN` spec, its art
// resolved from THIS card's own printing through the client's Token Print resolver.)
// "{1}{R}, Sacrifice a Goblin: This creature deals 2 damage to any target."
// (CR 602.1 activation, CR 701.21 sacrifice as a cost, CR 115.4 "any
// target".) The sacrifice leg is `cost.sacrificeFilter` — a filtered
// permanent the controller picks through the unified sacrifice-choice layer,
// NOT `sacrifice: true` (which would sacrifice the Commander itself); the
// same shape Deadapult (`pls/red.cards.ts`) uses for "Sacrifice a Zombie". The
// Commander is itself a Goblin, so it is a legal sacrifice for its own
// ability (CR 701.21a — the cost names a characteristic, not "another").
export const siegeGangCommander = defineCard(() => ({
    id: "92e78cec-aaf9-4fe8-887b-b7e356d63315", // SCG 103
    rarity: "rare",
    name: "Siege-Gang Commander",
    oracleText:
        "When this creature enters, create three 1/1 red Goblin creature tokens.\n{1}{R}, Sacrifice a Goblin: This creature deals 2 damage to any target.",
    manaCost: { X: 3, R: 2 },
    types: ["Creature"],
    subtypes: ["Goblin"],
    power: 2,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "siege-gang-commander-tokens",
            oracleText:
                "When this creature enters, create three 1/1 red Goblin creature tokens.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    token: GOBLIN_TOKEN,
                    controller: "controller",
                    count: 3,
                },
            ],
        },
    ],
    activatedAbilities: [
        {
            id: "siege-gang-commander-fling",
            oracleText:
                "{1}{R}, Sacrifice a Goblin: This creature deals 2 damage to any target.",
            cost: {
                mana: { X: 1, R: 1 },
                sacrificeFilter: { subtypes: "Goblin" },
            },
            useStack: true,
            targetRequirement: { type: "any", count: 1 },
            effects: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
        },
    ],
}));
