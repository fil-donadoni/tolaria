// DMU — white cards, split by colour per ADR 0043. The registry's
// `import * as dmu from "./sets/dmu/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { CASTABLE_PERMANENT_TYPES, defineCard } from "../../types";

// Serra Paragon — {2}{W}{W} Creature — Angel 3/4 (issue #1239). Every clause
// is data over shipped seams:
//
//   - Flying — the keyword.
//   - "Once during each of your turns, you may play a land from your graveyard
//     or cast a permanent spell with mana value 3 or less from your graveyard"
//     — a row on the one graveyard play permission record (ADR 0093): both
//     actions, the cast restricted to castable permanent types at mana value
//     3 or less, once per turn (ONE use covers either action, spent against
//     this source), own turn only. A static ability: no stack (CR 305.1 for
//     the land, CR 601.3 for the cast).
//   - "If you do, it gains '…'" — the record's `grantsOnUse` rider, naming the
//     template below. The commit that spends the permission stamps the rider
//     on the card played or cast with it, and the permanent's entry turns it
//     into an indefinite triggered-ability grant — so the permanent keeps the
//     ability even if Serra Paragon leaves first (the card's ruling), and a
//     countered spell carries nothing.
//   - The granted ability is the shared leave trigger, self-scoped to the
//     battlefield → graveyard departure (any permanent type, CR 603.10a looks
//     back for it); `$event.card` names the card in the graveyard (CR 400.7e).
// hand-tail: Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life." (#1239)
export const serraParagon = defineCard(() => ({
    id: "ce295f1e-fb31-4275-a5d3-8c6f29afff40",
    name: "Serra Paragon",
    rarity: "mythic",
    oracleText:
        'Flying\nOnce during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less from your graveyard. If you do, it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life."',
    manaCost: { X: 2, W: 2 },
    types: ["Creature"],
    subtypes: ["Angel"],
    power: 3,
    toughness: 4,
    staticAbilities: ["flying"],
    graveyardPlayPermission: {
        actions: ["play-land", "cast"],
        cardTypes: [...CASTABLE_PERMANENT_TYPES],
        maxManaValue: 3,
        oncePerTurn: true,
        yourTurnOnly: true,
        grantsOnUse: "serra-paragon-granted-exile",
    },
    triggerGrantDescriptors: [
        {
            id: "serra-paragon-granted-exile",
            oracleText:
                "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life.",
            head: { kind: "left", scope: "self", toZone: ["graveyard"] },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$event.card" },
                    to: "exile",
                },
                { op: "gainLife", player: "controller", amount: 2 },
            ],
        },
    ],
}));

// Temporary Lockdown — {1}{W}{W} Enchantment (issue #11590). "Exile each
// nonland permanent with mana value 2 or less until this enchantment leaves the
// battlefield." Two shipped seams, no new Op: a `forEach` over the battlefield
// (`excludeType` + `manaValueAtMost`) running `exileWithAttachments` on each
// member keyed to `$source` (the Icy Prison bundle, ADR 0028), and the paired
// leave trigger returning the bundle through `returnExiledForSource`. The
// printed text is ONE trigger; the return half is the engine's CR 610.3
// duration, declared as a second descriptor the way Icy Prison does. Each
// permanent returns to the battlefield under its owner's control (CR 610.3c);
// a token ceases to exist in exile and never returns (CR 111.7), and an Aura
// exiled with its host is not bundled (`includeAttachments` omitted), so it
// is put into its owner's graveyard as a state-based action (CR 704.5m).
// The temporary lockdown itself is a permanent with mana value 3, so it never
// exiles itself.
// hand-tail: When this enchantment enters, exile each nonland permanent with mana value 2 or less until this enchantment leaves the battlefield. (#11590)
export const temporaryLockdown = defineCard(() => ({
    id: "82b3088f-7b49-45e9-b447-129a597ceb75",
    rarity: "rare",
    name: "Temporary Lockdown",
    oracleText:
        "When this enchantment enters, exile each nonland permanent with mana value 2 or less until this enchantment leaves the battlefield.",
    manaCost: { generic: 1, W: 2 },
    types: ["Enchantment"],
    triggerDescriptors: [
        {
            id: "temporary-lockdown-exile",
            oracleText:
                "When this enchantment enters, exile each nonland permanent with mana value 2 or less until this enchantment leaves the battlefield.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { excludeType: "Land", manaValueAtMost: 2 },
                    },
                    effects: [
                        {
                            op: "exileWithAttachments",
                            target: { ref: "$each" },
                        },
                    ],
                },
            ],
        },
        {
            id: "temporary-lockdown-return",
            oracleText:
                "When this enchantment leaves the battlefield, return each permanent exiled with it to the battlefield under its owner's control.",
            // CR 603.10a — a leaves-the-battlefield ability looks back in time.
            head: { kind: "left", scope: "self" },
            effects: [{ op: "returnExiledForSource" }],
        },
    ],
}));
