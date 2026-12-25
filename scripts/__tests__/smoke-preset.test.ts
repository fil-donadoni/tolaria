import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRESET_DECKS } from "../../convex/deckPresets";
import { SMOKE_PRESET_ID, smokePresetPayload } from "../lib/smoke-preset";

// Issue #12637: the Batch Gate's browser smoke plays the code preset
// "Mono Red Burn", which `seed:preset --all` (the Premodern lists) never
// writes, so on the fresh backend of every batch it stopped INFRA before
// playing. `scripts/ci/local-backend.sh` seeds it by slug from the in-code
// `PRESET_DECKS`, the same list the smoke names.

const ROOT = join(__dirname, "..", "..");

describe("the browser smoke's preset is seeded on the CI backend (issue #12637)", () => {
    it("is the in-code preset, whole: the name the smoke selects and every card", () => {
        const preset = PRESET_DECKS.find((p) => p.presetId === SMOKE_PRESET_ID);
        expect(preset).toBeDefined();
        const payload = smokePresetPayload();
        expect(payload.name).toBe(preset!.name);
        expect(payload.format).toBe(preset!.format);
        expect(payload.cards).toEqual(preset!.cards);
        expect(payload.sideboard).toEqual(preset!.sideboard ?? []);
    });

    it("local-backend.sh runs the seed after the Premodern sweep", () => {
        const sh = readFileSync(
            join(ROOT, "scripts/ci/local-backend.sh"),
            "utf8"
        );
        const sweep = sh.indexOf("seed:preset --all");
        const smoke = sh.indexOf("bun scripts/ci/seed-smoke-preset.ts");
        expect(sweep).toBeGreaterThan(-1);
        expect(smoke).toBeGreaterThan(sweep);
    });

    it("local-backend.sh packs the catalogue before the backend starts", () => {
        // The draft's committed Definition Index is the base's: a retired
        // hand-written twin is still listed there, and the seed throws "stale".
        const sh = readFileSync(
            join(ROOT, "scripts/ci/local-backend.sh"),
            "utf8"
        );
        const pack = sh.indexOf("bun run catalogue:pack");
        const backend = sh.indexOf("convex dev --local");
        expect(pack).toBeGreaterThan(-1);
        expect(backend).toBeGreaterThan(pack);
    });

    it("the smoke selects the seeded preset by its name", () => {
        const src = readFileSync(
            join(ROOT, "scripts/browser-smoke.ts"),
            "utf8"
        );
        expect(src).toMatch(/smokePresetPayload\(\)\.name/);
    });
});
