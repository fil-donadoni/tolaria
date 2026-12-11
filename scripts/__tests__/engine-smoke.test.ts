/**
 * The engine smoke (issue #12425, ADR 0191 §2) is itself the test: a capped
 * game must end `ok`, twice with the same hash, and each failure shape must
 * read as its own verdict.
 */
import { describe, it, expect } from "vitest";
import { search } from "@convex/gre";
import { runEngineSmoke } from "../lib/engine-smoke";

describe("engine smoke", () => {
    it("plays a capped game to ok, deterministically", () => {
        const a = runEngineSmoke();
        const b = runEngineSmoke();
        expect(a.verdict, a.detail).toBe("ok");
        expect(a.stateHash).toMatch(/^[0-9a-f]{64}$/);
        expect(b.stateHash).toBe(a.stateHash);
    });

    it("reads a throwing decision as throw", () => {
        const out = runEngineSmoke({
            searchFn: (() => {
                throw new Error("boom");
            }) as unknown as typeof search,
        });
        expect(out.verdict).toBe("throw");
    });
});
