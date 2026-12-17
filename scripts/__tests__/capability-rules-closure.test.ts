// The Capability rules read card strength with the Bot's valuers (ADR 0192,
// Amendment III), and the Generated Vector reads the Capabilities while its
// modules are evaluated. If a valuer reached the vector statically, the cycle
// would leave a constant unset for whoever loads the vector first
// (`bun run playbook:deck-fingerprint`); vitest, whose setup loads the
// catalogue first, would not show it.

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createImportGraph } from "../lib/import-graph";

describe("the Capability rules' import closure", () => {
    it("never reaches the Generated Vector that reads them", () => {
        const graph = createImportGraph({
            root: join(import.meta.dirname, "..", ".."),
            aliases: [],
        });
        const closure = graph.closureOf(
            "convex/gre/ai/capabilities/derive.ts",
            { staticOnly: true }
        );
        expect(closure.has("convex/gre/ai/cardScriptValue.ts")).toBe(true);
        expect(
            [...closure].filter((path) => path.includes("/generatedVector/"))
        ).toEqual([]);
    });
});
