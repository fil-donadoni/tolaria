// PROTOTYPE — REAL positions the bar loads into the current game.
//  report: the owner's screenshot — a TAPPED creature wearing an Equipment
//          with counters, beside the same thing untapped.
//  stress: both seats, an Aura on an Aura, three attachments, five on one
//          creature, and a Disenchant in hand to target an attachment.
type Row = Record<string, unknown> & { name: string; owner: "me" | "opp" };
const bf = (
    owner: "me" | "opp",
    name: string,
    extra: Record<string, unknown> = {}
): Row => ({ name, owner, zone: "battlefield", ...extra });

const LANDS = [
    bf("me", "Plains", { count: 4 }),
    bf("me", "Swamp", { count: 2 }),
    bf("opp", "Forest", { count: 2 }),
    bf("opp", "Plains", { count: 2 }),
];
const HAND = [
    { name: "Disenchant", owner: "me", zone: "hand", count: 2 },
    { name: "Disenchant", owner: "opp", zone: "hand" },
];
const on = (host: string, counters?: Record<string, number>) => ({
    attachedTo: host,
    ...(counters ? { counters } : {}),
});

export const PROTO_SCENARIOS: { key: string; label: string; spec: unknown }[] =
    [
        {
            key: "report",
            label: "Tapped and untapped host, Equipment with counters",
            spec: {
                phase: "MAIN1",
                turn: 6,
                cards: [
                    ...LANDS,
                    ...HAND,
                    bf("me", "Craw Wurm", { tapped: true }),
                    bf("me", "Umezawa's Jitte", on("Craw Wurm", { charge: 2 })),
                    bf("me", "Llanowar Elves"),
                    bf("opp", "Erhnam Djinn"),
                    bf(
                        "opp",
                        "Umezawa's Jitte",
                        on("Erhnam Djinn", { charge: 3 })
                    ),
                    bf("opp", "Grizzly Bears"),
                ],
            },
        },
        {
            key: "stress",
            label: "Aura on Aura, 3 and 5 attachments, both seats",
            spec: {
                phase: "MAIN1",
                turn: 6,
                cards: [
                    ...LANDS,
                    ...HAND,
                    bf("me", "Llanowar Elves"),
                    bf("me", "Craw Wurm", {
                        tapped: true,
                        counters: { "+1/+1": 2 },
                    }),
                    bf("me", "Umezawa's Jitte", on("Craw Wurm", { charge: 2 })),
                    bf("me", "Rancor", on("Craw Wurm")),
                    bf("me", "Bonesplitter", on("Craw Wurm")),
                    bf("me", "Serra Angel"),
                    bf("me", "Holy Strength", on("Serra Angel")),
                    bf("me", "Power Leak", on("Holy Strength")),
                    bf("me", "Grizzly Bears"),
                    bf("opp", "Grizzly Bears"),
                    bf("opp", "Erhnam Djinn"),
                    bf(
                        "opp",
                        "Umezawa's Jitte",
                        on("Erhnam Djinn", { charge: 3 })
                    ),
                    bf("opp", "Skullclamp", on("Erhnam Djinn")),
                    bf("opp", "Unholy Strength", on("Erhnam Djinn")),
                    bf("opp", "Armadillo Cloak", on("Erhnam Djinn")),
                    bf("opp", "Bonesplitter", on("Erhnam Djinn")),
                    bf("opp", "Llanowar Elves", { tapped: true }),
                    bf("opp", "Rancor", on("Llanowar Elves", { charge: 1 })),
                ],
            },
        },
        {
            key: "edge",
            label: "Full rows: hosts at both edges of the board",
            spec: {
                phase: "MAIN1",
                turn: 6,
                cards: [
                    ...LANDS,
                    ...HAND,
                    ...(["me", "opp"] as const).flatMap((o) => [
                        bf(o, "Craw Wurm"),
                        bf(
                            o,
                            "Umezawa's Jitte",
                            on("Craw Wurm", { charge: 2 })
                        ),
                        bf(o, "Rancor", on("Craw Wurm")),
                        bf(o, "Bonesplitter", on("Craw Wurm")),
                        bf(o, "Grizzly Bears"),
                        bf(o, "Llanowar Elves"),
                        bf(o, "Hill Giant"),
                        bf(o, "Gray Ogre"),
                        bf(o, "Mons's Goblin Raiders"),
                        bf(o, "Serra Angel"),
                        bf(o, "Air Elemental"),
                        bf(o, "Erhnam Djinn", { tapped: o === "me" }),
                        bf(o, "Skullclamp", on("Erhnam Djinn")),
                        bf(o, "Unholy Strength", on("Erhnam Djinn")),
                        bf(o, "Holy Strength", on("Erhnam Djinn")),
                        bf(o, "Armadillo Cloak", on("Erhnam Djinn")),
                        bf(o, "Bonesplitter", on("Erhnam Djinn")),
                    ]),
                ],
            },
        },
    ];
