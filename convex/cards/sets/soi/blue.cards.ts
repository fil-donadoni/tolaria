// SOI (Shadows over Innistrad) — blue cards, split by colour per ADR 0043.
import { defineCard } from "../../types";

// Thing in the Ice // Awoken Horror — "Defender\nThis creature enters with
// four ice counters on it.\nWhenever you cast an instant or sorcery spell,
// remove an ice counter from this creature. Then if it has no ice counters on
// it, transform it." Back: "When this creature transforms into Awoken Horror,
// return all non-Horror creatures to their owners' hands."
// CR 122.6 + CR 614.1c: the counters are an enters-with replacement.
// CR 701.27a: the transform is an in-place flip. CR 701.27f: "transforms
// into" fires on the back face only. The "no ice counters" test is read at
// resolution, after the removal, so it is a plain `if` over the source.
// hand-tail: Whenever you cast an instant or sorcery spell, remove an ice counter from this creature. Then if it has no ice counters on it, transform it. (#11610)
export const thingInTheIce = defineCard(() => ({
    id: "359d1b13-6156-43b0-a9a7-6bfff36c1a91",
    name: "Thing in the Ice",
    rarity: "rare",
    oracleText:
        "Defender\nThis creature enters with four ice counters on it.\nWhenever you cast an instant or sorcery spell, remove an ice counter from this creature. Then if it has no ice counters on it, transform it.",
    manaCost: { generic: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Horror"],
    power: 0,
    toughness: 4,
    staticAbilities: ["defender"],
    entersWith: { counters: [{ type: "ice", count: 4 }] },
    triggerDescriptors: [
        {
            id: "thing-in-the-ice-thaw",
            oracleText:
                "Whenever you cast an instant or sorcery spell, remove an ice counter from this creature. Then if it has no ice counters on it, transform it.",
            head: {
                kind: "spell-cast",
                scope: "you",
                filter: { types: ["Instant", "Sorcery"] },
            },
            effects: [
                {
                    op: "counters",
                    action: "remove",
                    counter: "ice",
                    target: { ref: "$source" },
                    count: 1,
                },
                {
                    op: "if",
                    predicate: {
                        left: {
                            counters: { of: { ref: "$source" }, type: "ice" },
                        },
                        op: "lt",
                        right: 1,
                    },
                    then: [{ op: "transform", target: { ref: "$source" } }],
                },
            ],
        },
    ],
    backFace: {
        name: "Awoken Horror",
        types: ["Creature"],
        subtypes: ["Kraken", "Horror"],
        colors: ["U"],
        power: 7,
        toughness: 8,
        oracleText:
            "When this creature transforms into Awoken Horror, return all non-Horror creatures to their owners' hands.",
        imagePrintId: "359d1b13-6156-43b0-a9a7-6bfff36c1a91",
        triggerDescriptors: [
            {
                id: "awoken-horror-bounce",
                oracleText:
                    "When this creature transforms into Awoken Horror, return all non-Horror creatures to their owners' hands.",
                head: { kind: "transforms" },
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            filter: {
                                type: "Creature",
                                excludeSubtype: "Horror",
                            },
                        },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$each" },
                                to: "hand",
                            },
                        ],
                    },
                ],
            },
        ],
    },
}));
