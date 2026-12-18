// Theros Beyond Death (THB) — Colorless: artifacts with no coloured mana cost,
// split by colour per ADR 0043. The registry's `import * as thb from "./sets/thb/index.cards"`
// resolves through thb/index.cards.ts. Modern Scryfall oracle text is authoritative
// (ADR 0004); generic mana is encoded as `X: n` (e.g. {1} → { X: 1 }).
import { defineCard } from "../../types";

// Soul-Guide Lantern — {1} Artifact. Graveyard hate plus a sacrifice-cantrip
// (CR 603.6a self-ETB trigger exiles one graveyard card; CR 605 two activated
// sacrifice abilities — the mass-exile and the card-draw).
//
// CR 603.3d (issue #1193) — "exile target card from a graveyard" is a REAL
// target chosen when the ETB trigger is put on the stack, NOT a resolution-time
// choice. Declared as a `targetRequirement` on the TriggeredAbility (engine:
// `raiseTriggerTargetSelection`, gre/rules.ts); the interpreter locks the
// target across BOTH graveyards as the trigger goes on the stack, so the pick
// is subject to hexproof / protection / becomes-target triggers instead of the
// old resolve()+requestChoice per-graveyard workaround. `type: "card"` = any
// card type; `zone: "graveyard"` + `controller: "any"` = either player's bin.
// hand-tail: {T}, Sacrifice this artifact: Exile each opponent's graveyard. (#8505)
export const soulGuideLantern = defineCard(() => ({
    id: "7c850b94-75c9-4457-8b5e-1193352d6fcb",
    name: "Soul-Guide Lantern",
    rarity: "uncommon",
    oracleText:
        "When this artifact enters, exile target card from a graveyard.\n{T}, Sacrifice this artifact: Exile each opponent's graveyard.\n{1}, {T}, Sacrifice this artifact: Draw a card.",
    manaCost: { X: 1 },
    types: ["Artifact"],
    triggerDescriptors: [
        {
            id: "soul-guide-lantern-etb-exile",
            oracleText:
                "When this artifact enters, exile target card from a graveyard.",
            head: { kind: "entered", scope: "self" },
            // CR 603.3d — target chosen when the trigger goes on the stack.
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "any",
            }, // Migrated resolve()→effects[] (ADR 0045, PRD #795): the
            // announced target is a `graveyard-card` TargetSelection, so the
            // `moveZone` Op's `target`-shape (CR 400.7, issue #839) routes it
            // through the SAME `ctx.moveCardById(owner, id, "graveyard",
            // "exile")` call this closure made by hand — no `bind`/`to:
            // "battlefield"` branch involved, matching the old `t?.type !==
            // "graveyard-card"` / `!t.playerId` guard's CR 608.2b skip.
            effects: [{ op: "moveZone", target: { target: 0 }, to: "exile" }],
        },
    ],
    activatedAbilities: [
        {
            id: "soul-guide-lantern-mass-exile",
            oracleText:
                "{T}, Sacrifice this artifact: Exile each opponent's graveyard.",
            cost: { tap: true, sacrifice: true },
            useStack: true,
            // Migrated resolve()→effects[] (ADR 0045, PRD #795): the
            // `moveZone` Op's THIRD (bulk whole-zone) shape (CR 400.7, issue
            // #1279) is a thin declarative skin over the exact
            // `ctx.moveZone(pid, "graveyard", "exile")` call this closure
            // made. The game is 2-player/solo only (CLAUDE.md — no 3+ player
            // multiplayer), so the `"opponent"` player selector is the same
            // single player the original `for (pid of allPlayerIds) if (pid
            // === controller) continue` loop reached.
            effects: [
                {
                    op: "moveZone",
                    player: "opponent",
                    from: "graveyard",
                    to: "exile",
                },
            ],
        },
        {
            id: "soul-guide-lantern-draw",
            oracleText: "{1}, {T}, Sacrifice this artifact: Draw a card.",
            cost: { mana: { X: 1 }, tap: true, sacrifice: true },
            useStack: true,
            // Migrated resolve()→effects[] (ADR 0045, issue #1264): a single
            // controller draw through the unified suspend-capable draw seam
            // (CR 121.1, ADR 0061).
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
}));

// Field of Ruin — Land. "{T}: Add {C}.\n{2}, {T}, Sacrifice this land: Destroy
// target nonbasic land an opponent controls. Each player searches their
// library for a basic land card, puts it onto the battlefield, then shuffles."
// (Earliest paper printing is XLN, which has no set directory; the card lives
// in the earliest implemented set, THB, under its XLN print id.)
//
// Target (CR 601.2c): "nonbasic land an opponent controls" is
// `type: ["Land"]` + `excludeSupertypes: "Basic"` + `controller: "opponent"`.
// Sacrificing the land is a cost (CR 118.12 / 602.2), so the ability is on the
// stack independent of its source. Each player's search is written once per
// seat (controller, then opponent: a two-player game has no third seat, and
// no choice depends on another's, so CR 101.4 order is not observable); "a basic land card" is the Basic SUPERTYPE
// (CR 205.4a), searched optionally (CR 701.23b) and followed by that player's
// shuffle (CR 701.24).
// hand-tail: {2}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles. (#11583)
export const fieldOfRuin = defineCard(() => ({
    id: "d72afb21-7bb0-4fd8-a529-ada92a654f61",
    name: "Field of Ruin",
    rarity: "uncommon",
    oracleText:
        "{T}: Add {C}.\n{2}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "field-of-ruin-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => ctx.addMana({ C: 1 }),
            manaProduced: { C: 1 },
        },
        {
            id: "field-of-ruin-destroy",
            oracleText:
                "{2}, {T}, Sacrifice this land: Destroy target nonbasic land an opponent controls. Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.",
            cost: { mana: { X: 2 }, tap: true, sacrifice: true },
            useStack: true,
            targetRequirement: {
                type: ["Land"],
                excludeSupertypes: "Basic",
                controller: "opponent",
                count: 1,
            },
            effects: [
                { op: "destroy", target: { target: 0 } },
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land", supertype: "Basic" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card.",
                    bind: "$foundOwn",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$foundOwn" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "choice",
                    kind: "search-library",
                    player: "opponent",
                    zone: "library",
                    filter: { type: "Land", supertype: "Basic" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a basic land card.",
                    bind: "$foundOpp",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$foundOpp" },
                    player: "opponent",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "opponent" },
            ],
        },
    ],
}));
