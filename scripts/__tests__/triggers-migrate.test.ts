// ADR 0182 §6 — the trigger migration's proof: a rewrite is written only when
// the expanded descriptor answers as the old ability does on the event
// corpus AND every field either closure read is one the corpus varies.

import { describe, expect, it } from "vitest";
import { livingWeapon } from "../../convex/cards/abilities/equipment";
import { blockTrigger } from "../../convex/cards/abilities/triggers/blockTrigger";
import { diedTrigger } from "../../convex/cards/abilities/triggers/diedTrigger";
import { enteredTrigger } from "../../convex/cards/abilities/triggers/enteredTrigger";
import { tappedTrigger } from "../../convex/cards/abilities/triggers/tappedTrigger";
import { getAllCards } from "../../convex/cards/catalogue";
import type {
    GameEvent,
    PermanentView,
    TriggeredAbility,
} from "../../convex/cards/types";
import {
    factoryCandidates,
    inferredCandidates,
    proveCandidate,
    type Candidate,
} from "../lib/trigger-migrate/candidates";
import { CORPUS_EVENT_TYPES, variedPaths } from "../lib/trigger-migrate/corpus";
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
        etbAbility: true,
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
    // CR 702.92a — the keyword is the authored form: the refusal names it,
    // not a missing row.
    it("is refused as its keyword, not as a factory with no row", () => {
        const set = factoryCandidates(
            "livingWeapon",
            ["id"],
            livingWeapon({ id: "card-living-weapon" })
        );
        expect(set.ok ? "" : set.refusal.item).toBe("keyword livingWeapon");
    });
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
