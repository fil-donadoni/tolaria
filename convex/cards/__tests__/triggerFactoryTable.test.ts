// Every trigger factory has a row in the head vocabulary table (ADR 0182 §3).
//
// The table's `args` are typed by each factory's own argument type, so `tsc`
// reds an argument with no place. What `tsc` cannot see is a factory MODULE
// with no row at all: this test enumerates `abilities/triggers/` and reds one.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
    expandEquipmentAttachTokens,
    forMirrodin,
    jobSelect,
    livingWeapon,
} from "../abilities/equipment";
import { factoryCandidates } from "../../../scripts/lib/trigger-migrate/candidates";
import { sacrificeSelfWhen } from "../abilities/triggers/sacrificeSelfWhenTrigger";
import { stateTrigger } from "../abilities/triggers/stateTrigger";
import { upkeepDiscardOrElseTrigger } from "../abilities/upkeepDiscardOrElse";
import type { TriggerHead } from "../compiledTriggers";
import { TRIGGER_FACTORY_TABLE } from "../triggerFactoryTable";
import type { ExpandedCardDefinition, TriggeredAbility } from "../types";
import { enduringReturnTrigger } from "../abilities/enduringReturn";

const ABILITIES_DIR = join(__dirname, "..", "abilities");

/** Modules that build no triggered ability: helpers shared by the factories, a
 *  `resolve` body, and a keyword's Trigger Descriptor builder. */
const NOT_A_FACTORY = new Set([
    "shared.ts",
    "combatPairKillTrigger.ts",
    "rampageTrigger.ts",
]);

/** The trigger factory modules on disk, keyed as the table keys them. */
function factoryModules(): string[] {
    return readdirSync(join(ABILITIES_DIR, "triggers"), {
        withFileTypes: true,
    })
        .filter(
            (entry) =>
                entry.isFile() &&
                entry.name.endsWith(".ts") &&
                !NOT_A_FACTORY.has(entry.name)
        )
        .map((entry) => `triggers/${entry.name}`)
        .sort();
}

/** Every head kind — a `Record` over the union, so a new kind is a type error
 *  here until it is listed. */
const HEAD_KINDS: Record<TriggerHead["kind"], true> = {
    entered: true,
    "door-unlocked": true,
    "blocks-or-becomes-blocked": true,
    died: true,
    left: true,
    "enters-or-leaves": true,
    "enters-or-sacrificed": true,
    sacrificed: true,
    "library-searched": true,
    "gift-given": true,
    "spell-kicked": true,
    "card-milled": true,
    "became-monstrous": true,
    expend: true,
    foraged: true,
    "crime-committed": true,
    "targets-chosen": true,
    "loyalty-ability-activated": true,
    "counters-put": true,
    "life-gained": true,
    "life-gained-or-lost": true,
    "left-to-graveyard": true,
    "library-to-graveyard": true,
    "graveyard-entry": true,
    attacks: true,
    "attacks-or-blocks": true,
    blocks: true,
    "enters-or-attacks": true,
    "enters-or-upkeep": true,
    "combat-damage-to-player": true,
    "damage-dealt": true,
    "damage-taken": true,
    "attacks-unblocked": true,
    "becomes-blocked": true,
    "turned-face-up": true,
    transforms: true,
    "became-attached": true,
    tapped: true,
    "tapped-for-mana": true,
    "became-target": true,
    cycled: true,
    "power-reached": true,
    "class-level-gained": true,
    phase: true,
    "spell-cast": true,
    "card-drawn": true,
    "card-discarded": true,
    "life-lost": true,
    untapped: true,
    exerted: true,
    "tokens-created": true,
    "cards-exiled": true,
    "cards-put-into-library": true,
    "card-left-graveyard": true,
    "ability-activated": true,
    "counter-added": true,
    "counter-removed": true,
    state: true,
    union: true,
};

/** An ability's data, its id and closures dropped: what two builds of one
 *  trigger share. */
function dataOf(ability: TriggeredAbility): unknown {
    const { id: _id, ...rest } = ability;
    return JSON.parse(JSON.stringify(rest));
}

describe("trigger factory table (ADR 0182 §3)", () => {
    it("has a row for every trigger factory module", () => {
        const missing = factoryModules().filter(
            (module) => !(module in TRIGGER_FACTORY_TABLE)
        );
        expect(missing).toEqual([]);
    });

    it("names no factory module that does not exist", () => {
        const onDisk = new Set(factoryModules());
        const stale = Object.keys(TRIGGER_FACTORY_TABLE).filter(
            (module) => module.startsWith("triggers/") && !onDisk.has(module)
        );
        expect(stale).toEqual([]);
    });

    it("routes every head kind to a factory", () => {
        const reached = new Set(
            Object.values(TRIGGER_FACTORY_TABLE).flatMap((row) =>
                "kinds" in row ? row.kinds : []
            )
        );
        const unrouted = (
            Object.keys(HEAD_KINDS) as TriggerHead["kind"][]
        ).filter((kind) => !reached.has(kind));
        expect(unrouted).toEqual([]);
    });

    // Each keyword is a triggered ability whose whole text the keyword names:
    // CR 702.92a — Living weapon.
    // CR 702.163a — For Mirrodin!.
    // CR 702.182a — Job select.
    // The authored form is the bare keyword, which the getDefinition seam
    // expands, so each row names a keyword expander, never a head.
    it.each([
        {
            factory: "livingWeapon",
            keyword: "Living weapon",
            build: livingWeapon,
        },
        {
            factory: "forMirrodin",
            keyword: "For Mirrodin!",
            build: forMirrodin,
        },
        { factory: "jobSelect", keyword: "Job select", build: jobSelect },
    ])(
        "rows $factory as a keyword whose expansion builds its trigger",
        ({ factory, keyword, build }) => {
            const row = Object.values(TRIGGER_FACTORY_TABLE).find(
                (r) => r.factory === factory
            );
            expect(row !== undefined && "keywordExpander" in row).toBe(true);
            const expanded = expandEquipmentAttachTokens({
                staticAbilities: [keyword],
            } as ExpandedCardDefinition).triggeredAbilities;
            expect(expanded?.map(dataOf)).toEqual([
                dataOf(build({ id: "card-keyword" })),
            ]);
        }
    );

    // CR 603.8 — "when you control no <X>, sacrifice this": a state trigger
    // whose body is the lone `sacrifice` of its own source, so the row serves
    // the `state` head and the factory is `stateTrigger` with that body.
    it("rows sacrificeSelfWhen under the state head, built as a state trigger", () => {
        const row = Object.values(TRIGGER_FACTORY_TABLE).find(
            (r) => r.factory === "sacrificeSelfWhen"
        );
        expect(row !== undefined && "kinds" in row && row.kinds).toEqual([
            "state",
        ]);
        const condition = () => false;
        const built = sacrificeSelfWhen({
            id: "t",
            oracleText: "When you control no lands, sacrifice this.",
            condition,
        });
        const viaState = stateTrigger({
            id: "t",
            oracleText: "When you control no lands, sacrifice this.",
            condition,
            effects: [{ op: "sacrifice", target: { ref: "$source" } }],
        });
        expect(dataOf(built)).toEqual(dataOf(viaState));
        expect(built.event).toBe("STATE_CHECK");
    });

    // The DSK Enduring cycle's dies-trigger lives beside the abilities, not
    // under `triggers/`: the row serves the `died` head, and its one argument
    // with no head place — the card name spelled into the oracle text, beside
    // the fixed "if it was a creature" intervening-if (CR 603.4) the `died`
    // head cannot say — is a named exception the migration batch writes by hand.
    it("rows enduringReturnTrigger on the died head, refusing at its cardName", () => {
        const row = TRIGGER_FACTORY_TABLE["enduringReturn.ts"];
        expect(row !== undefined && "kinds" in row && row.kinds).toEqual([
            "died",
        ]);
        const built = enduringReturnTrigger({
            id: "enduring-test-return",
            cardName: "Enduring Test",
        });
        const set = factoryCandidates(
            "enduringReturnTrigger",
            ["id", "cardName"],
            built
        );
        expect(set.ok).toBe(false);
        expect(!set.ok && set.refusal.item).toBe(
            "enduringReturnTrigger.cardName"
        );
    });

    // CR 603.2b + 118.12a — "at the beginning of your upkeep, <X> unless you
    // pay": the pay-or-else factory is a phase head (UPKEEP, yours), its
    // arguments placed, so the codemod no longer refuses it for a missing row.
    describe("the upkeep pay-or-else factory (issue #12690)", () => {
        const noop = () => undefined;
        const cases: [string, string[], TriggeredAbility][] = [
            [
                "upkeepDiscardOrElseTrigger",
                ["id", "oracleText", "prompt", "onDecline"],
                upkeepDiscardOrElseTrigger({
                    id: "t",
                    oracleText: "t",
                    prompt: "t",
                    onDecline: noop,
                }),
            ],
        ];

        it.each(cases)("%s has a row", (factory) => {
            const row = Object.values(TRIGGER_FACTORY_TABLE).find(
                (r) => r.factory === factory
            );
            expect(row).toBeDefined();
            expect(row !== undefined && "kinds" in row && row.kinds).toEqual([
                "phase",
            ]);
        });

        it.each(cases)(
            "the codemod does not refuse %s as a factory with no row",
            (factory, argNames, old) => {
                const set = factoryCandidates(factory, argNames, old);
                const item = set.ok ? "" : set.refusal.item;
                expect(item).not.toBe(`factory ${factory}`);
            }
        );

        it("refuses an `onDecline` closure as an exception argument", () => {
            const set = factoryCandidates(
                "upkeepDiscardOrElseTrigger",
                ["id", "oracleText", "prompt", "onDecline"],
                cases[0][2]
            );
            expect(set.ok ? "" : set.refusal.item).toBe(
                "upkeepDiscardOrElseTrigger.onDecline"
            );
        });
    });
});
