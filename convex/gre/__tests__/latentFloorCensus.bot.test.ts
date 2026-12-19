// The Latent Floor census (issue #12186, PRD issue #11483, ADR 0151): the
// Complete Script test's Blockers, and the class guard over the committed
// tracking table `data/latent-floor-blockers.json`.
//
// `completeScriptBlockers` is the ONE authority: `isCompleteScript` is its
// empty-list reading, so the census and the valuation cannot disagree. The
// guard is on Blocker CLASSES, never cards — a new card joining a tracked
// class is fine; a class no row names reds, and so does a row whose class no
// floor-held card carries anymore (prune it).

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
    completeScriptBlockers,
    isCompleteScript,
} from "../ai/cardScriptValue";
import { catalogueDefinitions, handWrittenSetCodeOf } from "../../cards";
import type { EffectOp, ExpandedCardDefinition } from "../../cards/types";
import {
    type BlockerTrackingRow,
    blockerClassCounts,
    checkBlockerTracking,
    floorHeld,
    floorRole,
    formatBlockerGuard,
    incompleteCards,
} from "../../../scripts/lib/latent-floor-census";

const TABLE_PATH = fileURLToPath(
    new URL("../../../data/latent-floor-blockers.json", import.meta.url)
);
const readTable = (): BlockerTrackingRow[] =>
    JSON.parse(readFileSync(TABLE_PATH, "utf8")) as BlockerTrackingRow[];

/** A non-creature probe: an enchantment carrying `extra` keys. */
const probe = (extra: Record<string, unknown>): ExpandedCardDefinition =>
    ({
        id: "latent-floor-probe",
        name: "Latent Floor Probe",
        rarity: "common",
        types: ["Enchantment"],
        manaCost: { G: 1 },
        ...extra,
    }) as unknown as ExpandedCardDefinition;

/** An upkeep trigger running `effects`. */
const upkeep = (effects: EffectOp[]) => ({
    triggeredAbilities: [
        {
            id: "probe-upkeep",
            event: "PHASE_BEGIN",
            phase: "UPKEEP",
            scope: "your",
            oracleText: "At the beginning of your upkeep, …",
            effects,
        },
    ],
});

const gainOne: EffectOp[] = [
    { op: "gainLife", player: "controller", amount: 1 } as EffectOp,
];

const byName = (name: string): ExpandedCardDefinition => {
    const def = [...catalogueDefinitions()].find((d) => d.name === name);
    expect(def, name).toBeDefined();
    return def!;
};

const isHandWritten = (id: string) => handWrittenSetCodeOf(id) !== undefined;

describe("completeScriptBlockers — the Complete Script test's Blockers (ADR 0151)", () => {
    it("a complete script has no Blocker", () => {
        const def = probe(upkeep(gainOne));
        expect(completeScriptBlockers(def)).toEqual([]);
        expect(isCompleteScript(def)).toBe(true);
    });

    it("an unread definition key is a field Blocker", () => {
        expect(
            completeScriptBlockers(
                probe({ ...upkeep(gainOne), probeMechanic: { on: true } })
            )
        ).toEqual(["field:probeMechanic"]);
    });

    it("collects EVERY Blocker, not the first one the boolean stops at", () => {
        expect(
            completeScriptBlockers(
                probe({
                    probeMechanic: true,
                    ...upkeep([
                        { op: "sacrifice", permanents: { ref: "$picked" } },
                        {
                            op: "draw",
                            player: { ref: "$event.activePlayerId" },
                            count: 1,
                        },
                    ] as EffectOp[]),
                })
            )
        ).toEqual([
            "field:probeMechanic",
            "symmetric:event-player",
            "op:sacrifice",
        ]);
    });

    it("an ability the non-creature reading skips is an ability Blocker (CR 605.1a mana ability, CR 603.6a creature ETB, self-consuming cost, from hand)", () => {
        const ability = (extra: Record<string, unknown>) =>
            probe({
                activatedAbilities: [
                    {
                        id: "probe-ability",
                        cost: { mana: { generic: 1 } },
                        effects: gainOne,
                        ...extra,
                    },
                ],
            });
        // A cost the option reader cannot price (`activationCostPrice`).
        expect(
            completeScriptBlockers(
                ability({
                    cost: {
                        sacrifice: true,
                        addCounter: { type: "charge", count: 1 },
                    },
                })
            )
        ).toEqual(["ability:self-consuming-cost"]);
        expect(
            completeScriptBlockers(ability({ activateFromHand: true }))
        ).toEqual(["ability:from-hand"]);
        // A creature's ETB is read by the creature branch, never this one.
        expect(completeScriptBlockers(byName("Flametongue Kavu"))).toContain(
            "ability:etb"
        );
        // A non-creature's ETB is read (CR 603.6a): an imperative body in it
        // is the unread clause.
        expect(completeScriptBlockers(byName("Oubliette"))).toEqual([
            "imperative:triggered",
        ]);
        expect(completeScriptBlockers(byName("Mana Crypt"))).toContain(
            "ability:mana"
        );
    });

    it("a mana ability the hand reading prices is read; restricted, unrenewable or triggered mana stays an ability Blocker (CR 605.1a, 605.1b, 106.6)", () => {
        const rock = (extra: Record<string, unknown>) =>
            probe({
                types: ["Artifact"],
                activatedAbilities: [
                    {
                        id: "probe-rock",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                        ...extra,
                    },
                ],
            });
        // A plain rock: its one clause is read, so it is complete.
        expect(completeScriptBlockers(rock({}))).toEqual([]);
        // Mana spendable only on some costs (CR 106.6).
        expect(
            completeScriptBlockers(
                rock({ manaRestriction: { kind: "artifactSpells" } })
            )
        ).toEqual(["ability:mana"]);
        // A cost spent each use: not a standing source.
        expect(
            completeScriptBlockers(
                rock({
                    cost: {
                        tap: true,
                        removeCounter: { type: "charge", count: 1 },
                    },
                })
            )
        ).toEqual(["ability:mana"]);
        // A land's mana ability is never the hand reading's.
        expect(
            completeScriptBlockers(
                probe({
                    types: ["Land"],
                    activatedAbilities: rock({}).activatedAbilities,
                })
            )
        ).toContain("ability:mana");
        const rider = (extra: Record<string, unknown>) =>
            probe({
                triggeredAbilities: [
                    {
                        id: "probe-rider",
                        event: "PERMANENT_TAPPED",
                        manaAbility: true,
                        effects: [
                            {
                                op: "addMana",
                                mana: { G: 1 },
                                player: { ref: "$event.controllerId" },
                            },
                        ],
                        ...extra,
                    },
                ],
            });
        // A triggered mana ability is never read: no board term credits its
        // extra mana as a source, declared potential or not.
        expect(
            completeScriptBlockers(
                rider({
                    manaBonusForPotential: {
                        appliesTo: "host",
                        amount: { kind: "fixed", mana: { G: 1 } },
                    },
                })
            )
        ).toContain("ability:mana");
        expect(completeScriptBlockers(byName("Wild Growth"))).toContain(
            "ability:mana"
        );
        expect(completeScriptBlockers(byName("Snowfall"))).toContain(
            "ability:mana"
        );
    });

    it("a self-consuming ability the option reader prices is read: its Ops face the beneficence check (CR 602.1a)", () => {
        const consuming = (extra: Record<string, unknown>) =>
            probe({
                activatedAbilities: [
                    {
                        id: "probe-consuming",
                        cost: { mana: { generic: 2 }, sacrifice: true },
                        effects: [
                            { op: "draw", player: "controller", count: 2 },
                        ],
                        ...extra,
                    },
                ],
            });
        expect(completeScriptBlockers(consuming({}))).toEqual([]);
        // Exiling it is the same option (`cost.exileThis`).
        expect(
            completeScriptBlockers(
                consuming({ cost: { mana: { generic: 2 }, exileThis: true } })
            )
        ).toEqual([]);
        // A `neutral` Op in its script still blocks, as in any other script.
        expect(
            completeScriptBlockers(
                consuming({
                    effects: [
                        { op: "draw", player: "controller", count: 2 },
                        { op: "sacrifice", permanents: { ref: "$picked" } },
                    ],
                })
            )
        ).toEqual(["op:sacrifice"]);
        // A target that can be a foreign permanent: no context-free price, so
        // the clause stays unread (Seal of Cleansing, CR 115.1c).
        expect(completeScriptBlockers(byName("Seal of Cleansing"))).toContain(
            "ability:self-consuming-cost"
        );
        // Discarding it from hand is no permanent's option.
        expect(
            completeScriptBlockers(
                consuming({ cost: { mana: { generic: 2 }, discardThis: true } })
            )
        ).toContain("ability:self-consuming-cost");
    });

    it("an imperative body with no shadow is an imperative Blocker, per site", () => {
        expect(
            completeScriptBlockers(probe({ resolve: () => undefined }))
        ).toEqual(["imperative:spell"]);
        expect(
            completeScriptBlockers(
                probe({
                    activatedAbilities: [
                        {
                            id: "probe-ability",
                            cost: { mana: { generic: 1 } },
                            effect: () => undefined,
                        },
                    ],
                })
            )
        ).toEqual(["imperative:activated"]);
    });

    it("a delayed template the reader skips is a delayed Blocker (CR 603.7a)", () => {
        expect(
            completeScriptBlockers(
                probe({
                    ...upkeep(gainOne),
                    delayedTriggers: [{ id: "probe-delayed" }],
                })
            )
        ).toEqual(["delayed:no-effects"]);
    });

    it("an each-player reference names its shape", () => {
        const forEach = (select: unknown) =>
            probe(
                upkeep([
                    {
                        op: "forEach",
                        select,
                        effects: [
                            {
                                op: "loseLife",
                                player: { ref: "$each" },
                                amount: 1,
                            },
                        ],
                    },
                ] as EffectOp[])
            );
        expect(completeScriptBlockers(forEach({ set: "players" }))).toEqual([
            "symmetric:each-player",
        ]);
        expect(
            completeScriptBlockers(forEach({ set: "permanents" }))
        ).toContain("symmetric:each-permanent");
    });

    it("a card with nothing else blocking and no leaf Op is blank", () => {
        expect(completeScriptBlockers(probe({}))).toEqual(["no-ops"]);
    });

    it("isCompleteScript is the empty-Blocker reading on every catalogue card", () => {
        const disagree: string[] = [];
        for (const def of catalogueDefinitions()) {
            if (
                isCompleteScript(def) !==
                (completeScriptBlockers(def).length === 0)
            ) {
                disagree.push(def.name);
            }
        }
        expect(disagree).toEqual([]);
    });
});

describe("Latent Floor class guard (data/latent-floor-blockers.json)", () => {
    it("every Blocker class a floor-held catalogue card carries has a tracking row, and no row is stale", () => {
        const incomplete = incompleteCards(
            catalogueDefinitions(),
            isHandWritten
        );
        const held = floorHeld(incomplete);
        // Hand-written and compiled alike: the guard reads the whole catalogue.
        expect(held.some((c) => c.handWritten)).toBe(true);
        expect(held.some((c) => !c.handWritten)).toBe(true);
        expect(
            formatBlockerGuard(
                checkBlockerTracking(
                    blockerClassCounts(held),
                    readTable(),
                    blockerClassCounts(incomplete)
                )
            )
        ).toEqual([]);
    });

    it("an unknown field on a floor-held card reds the guard naming its class; a row for it greens it", () => {
        const held = floorHeld(
            incompleteCards([probe({ probeMechanic: true })], () => false)
        );
        expect(held.map((c) => [c.blockers, c.role])).toEqual([
            [["field:probeMechanic"], "floor-alone"],
        ]);
        const counts = blockerClassCounts(held);
        const red = formatBlockerGuard(checkBlockerTracking(counts, []));
        expect(red).toHaveLength(1);
        expect(red[0]).toContain("field:probeMechanic");
        expect(red[0]).toContain("Latent Floor Probe");
        expect(
            formatBlockerGuard(
                checkBlockerTracking(counts, [
                    { class: "field:probeMechanic", issue: 11483 },
                ])
            )
        ).toEqual([]);
    });

    it("an ETB Ability is a partial reading the floor is weighed against, never floor-alone (CR 603.6a)", () => {
        const entering = (effects: EffectOp[]) =>
            probe({
                probeMechanic: true,
                triggeredAbilities: [
                    {
                        id: "probe-etb",
                        event: "PERMANENT_ENTERED",
                        head: { kind: "entered", scope: "self" },
                        oracleText: "When this enchantment enters, …",
                        effects,
                    },
                ],
            });
        expect(
            floorRole(
                entering([
                    { op: "draw", player: "controller", count: 3 } as EffectOp,
                ])
            )
        ).toBe("not-binding");
        expect(floorRole(entering(gainOne))).toBe("uplift");
    });

    it("a row whose class no floor-held card carries is reported stale", () => {
        const verdict = checkBlockerTracking(
            [],
            [{ class: "field:retired", issue: 11483 }]
        );
        expect(verdict.stale.map((r) => r.class)).toEqual(["field:retired"]);
        expect(formatBlockerGuard(verdict)[0]).toContain("prune");
    });

    it("a row is not stale while an incomplete card the floor does not bind still carries its class", () => {
        const notBinding = [
            {
                id: "x",
                name: "Above The Floor",
                handWritten: false,
                blockers: ["field:stillThere"],
                role: "not-binding" as const,
            },
        ];
        expect(
            checkBlockerTracking(
                [],
                [{ class: "field:stillThere", issue: 11483 }],
                blockerClassCounts(notBinding)
            ).stale
        ).toEqual([]);
    });
});
