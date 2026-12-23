// ADR 0182 §6 — the trigger migration's proof: a rewrite is written only when
// the expanded descriptor answers as the old ability does on the event
// corpus AND every field either closure read is one the corpus varies.

import { describe, expect, it } from "vitest";
import {
    forMirrodin,
    jobSelect,
    livingWeapon,
} from "../../convex/cards/abilities/equipment";
import { blockTrigger } from "../../convex/cards/abilities/triggers/blockTrigger";
import { diedTrigger } from "../../convex/cards/abilities/triggers/diedTrigger";
import { enteredTrigger } from "../../convex/cards/abilities/triggers/enteredTrigger";
import { leftTrigger } from "../../convex/cards/abilities/triggers/leftTrigger";
import { firstBlockerOf } from "../../convex/cards/abilities/triggers/rampageTrigger";
import {
    additionalCostPaidCondition,
    isDamageDealtEvent,
    matchesSourceScope,
    wasKickedCondition,
} from "../../convex/cards/abilities/triggers/shared";
import { tappedTrigger } from "../../convex/cards/abilities/triggers/tappedTrigger";
import { getAllCards } from "../../convex/cards/catalogue";
import type {
    GameEvent,
    PermanentView,
    SpellContext,
    TriggeredAbility,
} from "../../convex/cards/types";
import {
    factoryCandidates,
    inferredCandidates,
    proveCandidate,
    type Candidate,
} from "../lib/trigger-migrate/candidates";
import {
    buildCorpus,
    CORPUS_EVENT_TYPES,
    variedPaths,
} from "../lib/trigger-migrate/corpus";
import { compareAbilities } from "../lib/trigger-migrate/equivalence";
import { answer } from "../lib/trigger-migrate/readSet";
import {
    rewriteSetSource,
    scanSetSource,
    type ProvenTrigger,
} from "../lib/trigger-migrate/source";

const BODY = { id: "fx", oracleText: "fx", effects: [] };

/** "When this creature enters" as a raw closure; `peek` also reads a source
 *  field the corpus never varies. */
function rawSelfEntry(peek: boolean): TriggeredAbility {
    return {
        ...BODY,
        event: "PERMANENT_ENTERED",
        factoryHead: { scope: "self" },
        matches: (event: GameEvent, self: PermanentView) =>
            event.type === "PERMANENT_ENTERED" &&
            event.instanceId === self.id &&
            (!peek || self.faceDownBy === undefined),
    };
}

describe("the read-set check (ADR 0182 §6)", () => {
    it("proves a closure that reads only varied fields", () => {
        const old = rawSelfEntry(false);
        const set = inferredCandidates(old);
        if (!set.ok) throw new Error(set.refusal.detail);
        expect(set.candidates.map((c) => c.head)).toContainEqual({
            kind: "entered",
            scope: "self",
        });
        const self = set.candidates.find(
            (c) => c.head.kind === "entered" && c.head.scope === "self"
        )!;
        const result = proveCandidate(old, self);
        expect(result.disagreements).toEqual([]);
        expect(result.unvariedReads).toEqual([]);
        expect(result.equivalent).toBe(true);
    });

    it("refuses a closure reading a field the corpus does not vary, though every answer agrees", () => {
        const old = rawSelfEntry(true);
        const set = inferredCandidates(old);
        if (!set.ok) throw new Error(set.refusal.detail);
        const self = set.candidates.find(
            (c) => c.head.kind === "entered" && c.head.scope === "self"
        )!;
        const result = proveCandidate(old, self);
        expect(result.disagreements).toEqual([]);
        expect(result.unvariedReads).toContain("self.faceDownBy");
        expect(result.equivalent).toBe(false);
    });
});

/** "When this creature enters and whenever it deals combat damage to a
 *  player" as a hand-written card writes it: one closure over two events. */
function rawEntersOrCombatDamage(): TriggeredAbility {
    return {
        ...BODY,
        event: ["PERMANENT_ENTERED", "DAMAGE_DEALT"],
        matches: (event: GameEvent, self: PermanentView) => {
            if (event.type === "PERMANENT_ENTERED")
                return event.instanceId === self.id;
            if (!isDamageDealtEvent(event) || !event.isCombat) return false;
            if (!matchesSourceScope(event, self, "self")) return false;
            return event.target.type === "player";
        },
    };
}

/** "When this creature enters or becomes monstrous", the same way. */
function rawEntersOrMonstrous(): TriggeredAbility {
    return {
        ...BODY,
        event: ["PERMANENT_ENTERED", "PERMANENT_BECAME_MONSTROUS"],
        matches: (event: GameEvent, self: PermanentView) =>
            (event.type === "PERMANENT_ENTERED" ||
                event.type === "PERMANENT_BECAME_MONSTROUS") &&
            event.instanceId === self.id,
    };
}

/** The proven candidate's head, or the refusal / disagreement that stopped it. */
function provenHead(old: TriggeredAbility): unknown {
    const set = inferredCandidates(old);
    if (!set.ok) return set.refusal.item;
    const proven = set.candidates.find(
        (c) => proveCandidate(old, c).equivalent
    );
    return proven?.head ?? "no candidate proves";
}

describe("a closure over two events is inferred as a union head (CR 603.2)", () => {
    it("enters or deals combat damage to a player: each half a head the vocabulary has", () => {
        expect(provenHead(rawEntersOrCombatDamage())).toMatchObject({
            kind: "union",
            heads: [
                { kind: "entered", scope: "self" },
                { kind: "combat-damage-to-player" },
            ],
        });
    });

    it("enters or becomes monstrous (CR 701.37b)", () => {
        expect(provenHead(rawEntersOrMonstrous())).toEqual({
            kind: "union",
            heads: [
                { kind: "entered", scope: "self" },
                { kind: "became-monstrous", scope: "self" },
            ],
        });
    });

    it("refuses a half that answers as no vocabulary head does", () => {
        const old: TriggeredAbility = {
            ...rawEntersOrMonstrous(),
            // Monstrous permanents an opponent controls, and only those that
            // are not this one's: no scope says "an opponent's, not mine".
            matches: (event: GameEvent, self: PermanentView) =>
                event.type === "PERMANENT_ENTERED"
                    ? event.instanceId === self.id
                    : event.type === "PERMANENT_BECAME_MONSTROUS" &&
                      event.controllerId !== self.controllerId &&
                      event.types.includes("Artifact"),
        };
        expect(provenHead(old)).toBe(
            "head for PERMANENT_BECAME_MONSTROUS+PERMANENT_ENTERED"
        );
    });
});

/** A raw single-event closure, as a hand-written card writes it. */
function raw(
    event: TriggeredAbility["event"],
    matches: TriggeredAbility["matches"],
    extra: Partial<TriggeredAbility> = {}
): TriggeredAbility {
    return { ...BODY, event, matches, ...extra };
}

describe("the vocabulary says what the refused enters and discard closures filter on (issue #12689)", () => {
    it("whenever you discard a card (CR 701.9a)", () => {
        const old = raw(
            "CARD_DISCARDED",
            (event, self) =>
                event.type === "CARD_DISCARDED" &&
                event.playerId === self.controllerId
        );
        expect(provenHead(old)).toEqual({
            kind: "card-discarded",
            scope: "your",
        });
    });

    it("when you play another land (CR 305.1)", () => {
        const old = raw(
            "PERMANENT_ENTERED",
            (event, self) =>
                event.type === "PERMANENT_ENTERED" &&
                event.wasPlayed === true &&
                event.controllerId === self.controllerId &&
                event.types.includes("Land") &&
                event.instanceId !== self.id,
            {}
        );
        expect(provenHead(old)).toEqual({
            kind: "entered",
            scope: "another-yours",
            filter: { types: ["Land"] },
            played: true,
        });
    });

    it("when this creature enters from your graveyard (CR 400.3)", () => {
        const old = raw(
            "PERMANENT_ENTERED",
            (event, self) =>
                event.type === "PERMANENT_ENTERED" &&
                event.instanceId === self.id &&
                event.enteredFromGraveyard === true &&
                self.ownerId === self.controllerId,
            { factoryHead: { scope: "self" } }
        );
        expect(provenHead(old)).toEqual({
            kind: "entered",
            scope: "self",
            fromGraveyard: "yours",
        });
    });

    it("tells a graveyard you own from one you do not: a stolen source (CR 400.3)", () => {
        const old = raw(
            "PERMANENT_ENTERED",
            (event, self) =>
                event.type === "PERMANENT_ENTERED" &&
                event.instanceId === self.id &&
                event.enteredFromGraveyard === true,
            { factoryHead: { scope: "self" } }
        );
        expect(provenHead(old)).not.toEqual({
            kind: "entered",
            scope: "self",
            fromGraveyard: "yours",
        });
    });

    it("whenever a 1/1 creature you control enters, from the graveyard (CR 208.1)", () => {
        const old = raw(
            "PERMANENT_ENTERED",
            (event, self) =>
                event.type === "PERMANENT_ENTERED" &&
                event.controllerId === self.controllerId &&
                event.types.includes("Creature") &&
                event.power === 1 &&
                event.toughness === 1,
            { zone: "graveyard" }
        );
        expect(provenHead(old)).toEqual({
            kind: "entered",
            scope: "yours",
            filter: {
                types: ["Creature"],
                powerAtLeast: 1,
                powerAtMost: 1,
                toughnessAtLeast: 1,
                toughnessAtMost: 1,
            },
        });
    });
});

describe("a body the rewrite moves to another nesting depth", () => {
    // The same `resolve` text indented for two depths: what the rewrite does
    // to a hand-written body it carries into a descriptor, as the module it
    // re-imports prints it. Built from text, so no transpiler re-indents it.
    const body = (indent: string) =>
        // eslint-disable-next-line @typescript-eslint/no-implied-eval
        new Function(
            "ctx",
            `\n${indent}    ctx.sacrifice(ctx.sourceInstanceId);\n${indent}`
        ) as (ctx: SpellContext) => void;
    const matches = (event: GameEvent) => event.type === "PERMANENT_ENTERED";
    const withBody = (indent: string) =>
        raw("PERMANENT_ENTERED", matches, { resolve: body(indent) });

    it("is the same body: compared by text, indentation aside", () => {
        const result = compareAbilities(withBody("    "), withBody("  "));
        expect(result.disagreements.map((d) => d.field)).toEqual([]);
    });

    it("is another body when the text differs", () => {
        const old = withBody("  ");
        const next = raw("PERMANENT_ENTERED", matches, {
            resolve: (ctx: SpellContext) => ctx.drawCards(ctx.controllerId, 1),
        });
        expect(
            compareAbilities(old, next).disagreements.map((d) => d.field)
        ).toEqual(["resolve"]);
    });
});

/** A raw closure literal lifted off `built`, with the batch flag beside it
 *  as a hand-written card writes it. */
function rawBatched(built: TriggeredAbility): TriggeredAbility {
    return {
        ...BODY,
        event: built.event,
        matches: built.matches,
        oncePerEventBatch: true,
    };
}

describe("a closure's oncePerEventBatch (CR 603.2c)", () => {
    it("is derived by the head: the inferred head carries it and proves", () => {
        const old = rawBatched(
            blockTrigger({ ...BODY, side: "either", perPair: true })
        );
        const set = inferredCandidates(old);
        if (!set.ok) throw new Error(set.refusal.detail);
        const head = {
            kind: "blocks-or-becomes-blocked",
            perPair: true,
            oncePerEventBatch: true,
        };
        expect(set.candidates.map((c) => c.head)).toContainEqual(head);
        const candidate = set.candidates.find(
            (c) => JSON.stringify(c.head) === JSON.stringify(head)
        )!;
        expect(proveCandidate(old, candidate).equivalent).toBe(true);
    });

    it("refuses a closure whose answering head cannot say it", () => {
        const old = rawBatched(tappedTrigger({ ...BODY, scope: "opponents" }));
        const set = inferredCandidates(old);
        expect(set.ok ? "" : set.refusal.item).toBe(
            "head tapped oncePerEventBatch"
        );
    });
});

describe("the equivalence run (ADR 0182 §6)", () => {
    const old = enteredTrigger({ ...BODY, scope: "yours" });

    function candidate(scope: "yours" | "another-yours"): Candidate {
        const head = { kind: "entered", scope } as const;
        return { head, descriptor: { ...BODY, head } };
    }

    it("proves the factory's own head", () => {
        expect(proveCandidate(old, candidate("yours")).equivalent).toBe(true);
    });

    it("rejects a wrong candidate head on the corpus answers", () => {
        const result = proveCandidate(old, candidate("another-yours"));
        expect(result.equivalent).toBe(false);
        expect(result.disagreements.map((d) => d.field)).toContain("matches");
    });
});

describe("the Bot's reading of the head", () => {
    it("refuses a head that changes what the Bot reads, though the engine answers agree", () => {
        // A factory-built "when this dies" carries no head, so the Bot does
        // not ground its script in the graveyard; the descriptor's head would.
        const old = diedTrigger({ ...BODY, scope: "self" });
        const head = { kind: "died", scope: "self" } as const;
        const result = proveCandidate(old, {
            head,
            descriptor: { ...BODY, head },
        });
        expect(result.disagreements.map((d) => d.field)).toEqual([
            "bot reading",
        ]);
        expect(result.equivalent).toBe(false);
    });
});

describe("the factory path", () => {
    const old = enteredTrigger({ ...BODY, scope: "self" });

    it("maps a head argument to the head", () => {
        const set = factoryCandidates(
            "enteredTrigger",
            ["id", "oracleText", "scope", "effects"],
            old
        );
        if (!set.ok) throw new Error(set.refusal.detail);
        expect(set.candidates.map((c) => c.head)).toEqual([
            { kind: "entered", scope: "self" },
        ]);
    });

    it("refuses a closure condition and a wrapped resolve body", () => {
        for (const arg of ["condition", "resolve"]) {
            const set = factoryCandidates(
                "enteredTrigger",
                ["id", "oracleText", "scope", arg],
                old
            );
            expect(set.ok ? "" : set.refusal.item).toBe(
                `enteredTrigger.${arg}`
            );
        }
    });
});

describe("a keyword factory", () => {
    // The keyword is the authored form: the refusal names it, not a missing
    // row.
    // CR 702.92a — Living weapon.
    // CR 702.163a — For Mirrodin!.
    // CR 702.182a — Job select.
    it.each([
        { factory: "livingWeapon", build: livingWeapon },
        { factory: "forMirrodin", build: forMirrodin },
        { factory: "jobSelect", build: jobSelect },
    ])(
        "refuses $factory as its keyword, not as a factory with no row",
        ({ factory, build }) => {
            const set = factoryCandidates(
                factory,
                ["id"],
                build({ id: "card-keyword" })
            );
            expect(set.ok ? "" : set.refusal.item).toBe(`keyword ${factory}`);
        }
    );
});

describe("the event corpus", () => {
    it("covers every event type a catalogue trigger listens to", () => {
        const listened = new Set<string>();
        for (const card of getAllCards())
            for (const t of card.triggeredAbilities ?? [])
                for (const e of [t.event].flat()) listened.add(e);
        const missing = [...listened].filter(
            (e) => !(CORPUS_EVENT_TYPES as string[]).includes(e)
        );
        expect(missing).toEqual([]);
    });

    it("varies the object, its controller and its types on an entry", () => {
        const varied = variedPaths("PERMANENT_ENTERED");
        for (const path of [
            "event.instanceId",
            "event.controllerId",
            "event.types",
            "self.id",
            "self.controllerId",
            "self.attachedTo",
        ])
            expect(varied.has(path), path).toBe(true);
    });
});

describe("the corpus varies what refused closures read (issue #12682)", () => {
    it.each([
        ["PERMANENT_ENTERED", "event.keywords"],
        ["PERMANENT_LEFT", "event.keywords"],
        ["CREATURE_DIED", "event.creatureKeywords"],
        ["PERMANENT_ENTERED", "self.kickerPayments"],
        ["PERMANENT_ENTERED", "self.unkickedCostPayments"],
        ["PERMANENT_ENTERED", "self.castOffSorceryTiming"],
        ["BLOCKERS_CONFIRMED", "state.combat"],
        ["PERMANENT_HALF_UNLOCKED", "event.side"],
    ] as const)("%s varies %s", (type, path) => {
        expect(variedPaths(type).has(path)).toBe(true);
    });

    it("holds constant a field every world shares, counted once per case", () => {
        expect(variedPaths("PERMANENT_ENTERED").has("state.turnNumber")).toBe(
            false
        );
    });

    /** A closure's answers on every corpus case of `type`, and the paths it
     *  read that the corpus does not vary. */
    function run(ability: TriggeredAbility) {
        const type = [ability.event].flat()[0];
        const answers = new Set(
            (buildCorpus().get(type) ?? []).map((c) =>
                answer(ability.matches as never, c.event, c.self, c.state)
            )
        );
        return {
            answers,
            unvaried: compareAbilities(ability, ability).unvariedReads,
        };
    }

    const kicked = (
        paid: (self: PermanentView) => boolean
    ): TriggeredAbility => ({
        ...BODY,
        event: "PERMANENT_ENTERED",
        matches: (event: GameEvent, self: PermanentView) =>
            event.type === "PERMANENT_ENTERED" &&
            event.instanceId === self.id &&
            paid(self),
    });

    it.each([
        ["a named kicker", additionalCostPaidCondition("kicker-w")],
        ["an unnamed kicker", additionalCostPaidCondition("kicker")],
        ["any kicker, enumerating the record", wasKickedCondition],
        [
            "an off-sorcery-timing cast",
            (self: PermanentView) => self.castOffSorceryTiming === true,
        ],
    ])("sees %s both paid and unpaid", (_, paid) => {
        const { answers, unvaried } = run(kicked(paid));
        expect(unvaried).toEqual([]);
        expect([...answers].sort()).toEqual(["0", "1"]);
    });

    it("tells every cost id, any kicker and an off-sorcery cast apart", () => {
        const gates: [string, (self: PermanentView) => boolean][] = [
            ...[
                "kicker",
                "kicker-w",
                "kicker-u",
                "kicker-b",
                "kicker-r",
                "kicker-g",
                "squad",
            ].map(
                (id) =>
                    [id, additionalCostPaidCondition(id)] as [
                        string,
                        (self: PermanentView) => boolean,
                    ]
            ),
            ["any kicker", wasKickedCondition],
            ["off-sorcery", (self) => self.castOffSorceryTiming === true],
        ];
        const cases = buildCorpus().get("PERMANENT_ENTERED") ?? [];
        const byAnswers = new Map<string, string>();
        for (const [name, gate] of gates) {
            const ability = kicked(gate);
            const answers = cases
                .map((c) =>
                    answer(ability.matches as never, c.event, c.self, c.state)
                )
                .join("");
            expect(byAnswers.get(answers), name).toBeUndefined();
            byAnswers.set(answers, name);
        }
    });

    it("sees an attacker blocked first and blocked second, enumerating the blockers", () => {
        const { answers, unvaried } = run({
            ...BODY,
            event: "BLOCKERS_CONFIRMED",
            matches: (event: GameEvent, self: PermanentView, state) =>
                event.type === "BLOCKERS_CONFIRMED" &&
                event.attackerId === self.id &&
                firstBlockerOf(state, self.id) !== undefined &&
                event.blockerId !== firstBlockerOf(state, self.id),
        });
        expect(unvaried).toEqual([]);
        expect([...answers].sort()).toEqual(["0", "1"]);
    });

    it.each([
        [
            "an entry",
            enteredTrigger({
                ...BODY,
                scope: "yours",
                filter: { requireAbility: "flying" },
            }),
        ],
        [
            "a departure",
            leftTrigger({
                ...BODY,
                scope: "yours",
                filter: { excludeAbility: "flying" },
            }),
        ],
        [
            "a death",
            diedTrigger({
                ...BODY,
                scope: "yours",
                filter: { requireAbility: "flying" },
            }),
        ],
    ])("sees the keywords of %s", (_, ability) => {
        const { answers, unvaried } = run(ability);
        expect(unvaried).toEqual([]);
        expect([...answers].sort()).toEqual(["0", "1"]);
    });
});

describe("the rewrite", () => {
    const SOURCE = [
        'import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";',
        'import { defineCard } from "../../types";',
        "",
        "export const fixtureA = defineCard(() => ({",
        '    name: "Fixture A",',
        "    triggeredAbilities: [",
        "        enteredTrigger({",
        '            id: "fx",',
        '            oracleText: "fx",',
        '            scope: "self",',
        "            effects: [],",
        "        }),",
        "    ],",
        "}));",
        "",
    ].join("\n");

    it("writes the descriptor and drops the factory import", () => {
        const [site] = scanSetSource(SOURCE);
        expect(site.sites[0].form).toBe("factory");
        const old = enteredTrigger({ ...BODY, scope: "self" });
        const set = factoryCandidates(
            "enteredTrigger",
            ["id", "oracleText", "scope", "effects"],
            old
        );
        if (!set.ok) throw new Error(set.refusal.detail);
        const proven: ProvenTrigger = {
            site: site.sites[0] as ProvenTrigger["site"],
            candidate: set.candidates[0],
        };
        const out = rewriteSetSource(SOURCE, [{ site, proven: [proven] }]);
        expect(out).toContain('head: { kind: "entered", scope: "self" }');
        expect(out).toContain("triggerDescriptors: [");
        expect(out).not.toContain("triggeredAbilities");
        expect(out).not.toContain("enteredTrigger");
    });
    it("keeps the comments above a closure's dropped event and matches", () => {
        const source = [
            'import { defineCard } from "../../types";',
            "",
            "export const fixtureB = defineCard(() => ({",
            '    name: "Fixture B",',
            "    triggeredAbilities: [",
            "        {",
            '            id: "fx",',
            '            oracleText: "fx",',
            "            // The rationale, kept above the head.",
            '            event: "PERMANENT_ENTERED",',
            "            etbAbility: true,",
            "            matches: (event, self) =>",
            '                event.type === "PERMANENT_ENTERED" &&',
            "                event.instanceId === self.id,",
            "            effects: [],",
            "        },",
            "    ],",
            "}));",
            "",
        ].join("\n");
        const [site] = scanSetSource(source);
        expect(site.sites[0].form).toBe("literal");
        const head = { kind: "entered", scope: "self" } as const;
        const proven: ProvenTrigger = {
            site: site.sites[0] as ProvenTrigger["site"],
            candidate: { head, descriptor: { ...BODY, head } },
        };
        const out = rewriteSetSource(source, [{ site, proven: [proven] }]);
        expect(out).toMatch(
            /\/\/ The rationale, kept above the head\.\nhead: \{"kind":"entered","scope":"self"\}/
        );
        expect(out).not.toContain("matches");
    });
});

describe("the combat closures the heads now say (issue #12687)", () => {
    /** The first inferred candidate that proves, or the refusal. */
    function proven(raw: TriggeredAbility): string {
        const set = inferredCandidates(raw);
        if (!set.ok) return `refused: ${set.refusal.item}`;
        const hit = set.candidates.find(
            (c) => proveCandidate(raw, c).equivalent
        );
        return hit === undefined ? "unproven" : JSON.stringify(hit.head);
    }

    it("CR 509.1h — enchanted creature attacks and isn't blocked", () => {
        expect(
            proven({
                ...BODY,
                event: "ATTACKER_UNBLOCKED",
                matches: (event: GameEvent, self: PermanentView) =>
                    event.type === "ATTACKER_UNBLOCKED" &&
                    self.attachedTo !== undefined &&
                    event.attackerId === self.attachedTo,
            })
        ).toBe(JSON.stringify({ kind: "attacks-unblocked", scope: "host" }));
    });

    it("CR 509.3d — becomes blocked by a green creature", () => {
        expect(
            proven({
                ...BODY,
                event: "BLOCKERS_CONFIRMED",
                matches: (event: GameEvent, self: PermanentView) =>
                    event.type === "BLOCKERS_CONFIRMED" &&
                    event.attackerId === self.id &&
                    (event.blockerColors?.includes("G") ?? false),
            })
        ).toBe(
            JSON.stringify({
                kind: "becomes-blocked",
                perPair: true,
                objectFilter: { colors: ["G"] },
            })
        );
    });

    it("CR 508.1 — equipped creature and at least one other creature attack", () => {
        expect(
            proven({
                ...BODY,
                event: "ATTACKERS_DECLARED",
                matches: (event: GameEvent, self: PermanentView) =>
                    event.type === "ATTACKERS_DECLARED" &&
                    !!self.attachedTo &&
                    event.attackerIds.includes(self.attachedTo) &&
                    event.attackerIds.length >= 2,
            })
        ).toBe(
            JSON.stringify({
                kind: "attacks",
                scope: "host",
                attackersAtLeast: 2,
            })
        );
    });

    it("CR 508.3a — two or more creatures you control attack a player, the corpus aiming one at a planeswalker", () => {
        expect(
            proven({
                ...BODY,
                event: "ATTACKERS_DECLARED",
                matches: (event: GameEvent, self: PermanentView, state) =>
                    event.type === "ATTACKERS_DECLARED" &&
                    event.attackingPlayerId === self.controllerId &&
                    state !== undefined &&
                    event.attackerIds.filter(
                        (id) => state.combat?.attackTargets?.[id] === undefined
                    ).length >= 2,
            })
        ).toBe(
            JSON.stringify({
                kind: "attacks",
                scope: "yours",
                attacking: "player",
                attackersAtLeast: 2,
            })
        );
    });

    it("a resolve body moved to another nesting depth is the same body", () => {
        const body = (indent: string) =>
            // eslint-disable-next-line @typescript-eslint/no-implied-eval
            new Function(
                "ctx",
                `${indent}if (ctx) {\n${indent}${indent}return 1;\n${indent}}`
            ) as never;
        const raw = rawSelfEntry(false);
        const old = { ...raw, resolve: body("        ") };
        const next = { ...raw, resolve: body("    ") };
        expect(compareAbilities(old, next).equivalent).toBe(true);
    });
});
