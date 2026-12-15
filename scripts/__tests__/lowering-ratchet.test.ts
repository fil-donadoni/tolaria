import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { admitGuards } from "../lib/gate-plan";
import {
    LOWERING_DISPOSITIONS_PATH,
    newStateKeys,
    pendingAdditions,
} from "../lib/lowering-ratchet";

/** The pending Lowering Dispositions only shrink (ADR 0189, issue #12485). */

const lowered = { kind: "lowered" };
const pending = (n: number) => ({
    kind: "inexpressible",
    trackedBy: `issue #${n}`,
});
const outOfScope = { kind: "inexpressible", outOfScope: "why" };
const module = (rows: Record<string, unknown>) => ({
    GAME_STATE_DISPOSITIONS: rows,
    capturedKeys: () => new Set(),
});

describe("newStateKeys — what owes a PR its `Lowering:` line", () => {
    it("names a field the base has no row for, whatever its disposition", () => {
        expect(
            newStateKeys(
                module({ fog: lowered }),
                module({ fog: pending(1), ledger: lowered, cache: outOfScope })
            )
        ).toEqual([
            "GAME_STATE_DISPOSITIONS.ledger",
            "GAME_STATE_DISPOSITIONS.cache",
        ]);
    });

    it("a table the base does not hold adds no field", () => {
        expect(newStateKeys({}, module({ fog: lowered }))).toEqual([]);
    });
});

describe("pendingAdditions", () => {
    it("names a new field parked behind an issue", () => {
        expect(
            pendingAdditions(
                module({ fog: lowered }),
                module({ fog: lowered, newLedger: pending(1) })
            ).added
        ).toEqual([{ table: "GAME_STATE_DISPOSITIONS", key: "newLedger" }]);
    });

    it("names a lowered field turned pending", () => {
        expect(
            pendingAdditions(
                module({ fog: lowered }),
                module({ fog: pending(1) })
            ).added
        ).toEqual([{ table: "GAME_STATE_DISPOSITIONS", key: "fog" }]);
    });

    it("a swap — one field lowered, another parked — still names the parked one", () => {
        expect(
            pendingAdditions(
                module({ a: pending(1) }),
                module({ a: lowered, b: pending(1) })
            ).added.map((r) => r.key)
        ).toEqual(["b"]);
    });

    it("passes a row that left, one re-pointed at another issue, and a permanent out-of-scope one", () => {
        expect(
            pendingAdditions(
                module({ a: pending(1), b: pending(1) }),
                module({ a: lowered, b: pending(2), c: outOfScope })
            )
        ).toEqual({ added: [], newTables: [] });
    });

    it("a table the base does not hold starts its own baseline, by name", () => {
        expect(
            pendingAdditions(module({}), {
                ...module({}),
                COMBAT_STATE_DISPOSITIONS: { bands: pending(1) },
            })
        ).toEqual({ added: [], newTables: ["COMBAT_STATE_DISPOSITIONS"] });
    });
});

describe("check:lowering-ratchet in the Batch Gate", () => {
    const admitted = (files: string[]) =>
        admitGuards(files).admitted.map((g) => g.id);

    it("runs when the tables change, not otherwise", () => {
        expect(admitted([LOWERING_DISPOSITIONS_PATH])).toContain(
            "check:lowering-ratchet"
        );
        expect(admitted(["convex/gre/scenarioBuilder.ts"])).not.toContain(
            "check:lowering-ratchet"
        );
    });

    // The guard loads the merge base's revision from a temporary directory: a
    // value import in the module would not resolve there.
    it("reads a module whose imports are type-only", () => {
        const source = readFileSync(
            resolve(__dirname, "../..", LOWERING_DISPOSITIONS_PATH),
            "utf8"
        );
        const imports = source.match(/^import\b.*$/gm) ?? [];
        expect(imports.length).toBeGreaterThan(0);
        expect(imports.filter((l) => !l.startsWith("import type "))).toEqual(
            []
        );
    });
});
