// EOE — green cards, split by colour per ADR 0043. The registry's
// `import * as eoe from "./sets/eoe/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../../../convex/cards/types";

// Ouroboroid — {2}{G}{G} Creature — Plant Wurm, 1/3 (issue #681, Cube FREE
// +1/+1 counters). "At the beginning of combat on your turn, put X +1/+1
// counters on each creature you control, where X is this creature's power."
// (CR 603.6a combat-begin trigger via `phaseTrigger`; CR 122 counter
// placement; CR 608.2i — X is determined once, from `$source.power` read at
// the moment the trigger begins resolving, then applied uniformly.) Pure DSL:
// `forEach` over the controller's battlefield creatures (a frozen SET, not a
// player choice), so no trigger-targeting bridge is needed (contrast
// Luminarch Aspirant in `sets/znr/white.cards.ts`).
// hand-tail: At the beginning of combat on your turn, put X +1/+1 counters on each creature you control, where X is this creature's power. (#8505)
export const ouroboroid = defineCard(() => ({
    id: "209c591a-4ab2-4e89-9523-a7b766cf4e51",
    name: "Ouroboroid",
    rarity: "mythic",
    oracleText:
        "At the beginning of combat on your turn, put X +1/+1 counters on each creature you control, where X is this creature's power.",
    manaCost: { X: 2, G: 2 },
    types: ["Creature"],
    subtypes: ["Plant", "Wurm"],
    power: 1,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "ouroboroid-counters",
            oracleText:
                "At the beginning of combat on your turn, put X +1/+1 counters on each creature you control, where X is this creature's power.",
            head: {
                kind: "phase",
                phase: "BEGINNING_OF_COMBAT",
                scope: "your",
            },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$each" },
                            count: { ref: "$source.power" },
                        },
                    ],
                },
            ],
        },
    ],
}));

// Icetill Explorer — {2}{G}{G} Creature — Insect Scout, 2/4 (issue #1190,
// Landfall CAP #694). "You may play an additional land on each of your
// turns. You may play lands from your graveyard. Landfall — Whenever a land
// you control enters, mill a card." Three independent structured
// declarations, no `resolve()`:
//   - `extraLandDrops: 1` (CR 305.2 — Fastbond-style, read live off the
//     battlefield by `getExtraLandDrops`).
//   - `graveyardPlayPermission: { actions: ["play-land"] }` (CR 305.1-analog,
//     issue #1190 — a row on the one graveyard play permission record, ADR
//     0093, read live off the battlefield by the single resolver
//     `getGraveyardPlayPermissions`; widens `playCard`'s land-play source
//     resolution to accept a graveyard land while this permanent is in play).
//     Unlimited — a scoped once-per-turn permission (Serra Paragon, issue
//     #1239) is the same record with `oncePerTurn` set.
//   - Landfall→mill: an `entered` head of scope `yours` over a Land filter
//     (a `PERMANENT_ENTERED` trigger gated to lands you control, CR 603.6a /
//     109.2) with a pure DSL `mill` Op on the controller — no target, no
//     choice, so no `resolve` escape hatch is needed.
export const icetillExplorer = defineCard(() => ({
    id: "d9482aab-6ddf-48e1-84fa-b13d5ff81e69",
    name: "Icetill Explorer",
    rarity: "rare",
    oracleText:
        "You may play an additional land on each of your turns.\nYou may play lands from your graveyard.\nLandfall — Whenever a land you control enters, mill a card.",
    manaCost: { X: 2, G: 2 },
    types: ["Creature"],
    subtypes: ["Insect", "Scout"],
    power: 2,
    toughness: 4,
    extraLandDrops: 1,
    graveyardPlayPermission: { actions: ["play-land"] },
    triggerDescriptors: [
        {
            id: "icetill-explorer-landfall",
            oracleText:
                "Landfall — Whenever a land you control enters, mill a card.",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: "Land" },
            },
            effects: [{ op: "mill", player: "controller", count: 1 }],
        },
    ],
}));

// Loading Zone — {3}{G} Enchantment (issue #10587, modern Hardened Scales).
// "If one or more counters would be put on a creature, Spacecraft, or Planet
// you control, twice that many of each of those kinds of counters are put on
// it instead." A replacement effect (CR 614.1a) on the `"counter-placed"`
// event — the seam Michelangelo, Weirdness to 11 rides, with "twice that
// many" as `count * 2` instead of `count + 1`. That event fires for counters
// put on a permanent AND for counters it enters with (CR 122.6), once per
// counter KIND, so "each of those kinds" is the per-event rewrite. No
// counter-type scope: every kind doubles. The object scope is the card type
// Creature or the Spacecraft / Planet subtype, read off the event's snapshot.
// Warp {G}: the shared `warp` alternative-cost field (CR 702.185a).
// hand-tail: If one or more counters would be put on a creature, Spacecraft, or Planet you control, twice that many of each of those kinds of counters are put on it instead. (#10587)
export const loadingZone = defineCard(() => ({
    id: "0d2c95bd-79af-4a23-b265-62cc0b164e3e",
    name: "Loading Zone",
    rarity: "rare",
    oracleText:
        "If one or more counters would be put on a creature, Spacecraft, or Planet you control, twice that many of each of those kinds of counters are put on it instead.\nWarp {G} (You may cast this card from your hand for its warp cost. Exile this enchantment at the beginning of the next end step, then you may cast it from exile on a later turn.)",
    manaCost: { X: 3, G: 1 },
    types: ["Enchantment"],
    staticAbilities: ["warp"],
    warp: { id: "warp", description: "Warp {G}", mana: { G: 1 } },
    replacementEffects: [
        {
            id: "loading-zone-counter-doubling",
            oracleText:
                "If one or more counters would be put on a creature, Spacecraft, or Planet you control, twice that many of each of those kinds of counters are put on it instead.",
            eventKind: "counter-placed",
            appliesTo: (event, self) =>
                event.kind === "counter-placed" &&
                event.controllerId === self.controllerId &&
                (event.types.includes("Creature") ||
                    event.subtypes.includes("Spacecraft") ||
                    event.subtypes.includes("Planet")),
            replace: (event) => {
                // The event never cancels: a foreign kind passes through.
                if (event.kind !== "counter-placed")
                    return { kind: "modified", event };
                return {
                    kind: "modified",
                    event: { ...event, count: event.count * 2 },
                };
            },
        },
    ],
}));
