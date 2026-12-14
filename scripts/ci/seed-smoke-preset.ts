#!/usr/bin/env bun
/**
 * `bun scripts/ci/seed-smoke-preset.ts` — writes the browser smoke's preset
 * (`scripts/lib/smoke-preset.ts`) to the local deployment, upserted by slug
 * through `decks:seedPresetDirect`. Run by `scripts/ci/local-backend.sh`
 * after the Premodern sweep (issue #12637). Exit 1 on a refused write.
 */
import { seedPreset } from "../lib/seed-preset-run";
import { SMOKE_PRESET_ID, smokePresetPayload } from "../lib/smoke-preset";

const res = seedPreset(SMOKE_PRESET_ID, smokePresetPayload(), "local");
if (res.error) {
    console.error(
        `seed-smoke-preset: ${SMOKE_PRESET_ID} refused — ${res.error}`
    );
    process.exit(1);
}
console.log(`seed-smoke-preset: ${SMOKE_PRESET_ID} ${res.action ?? "written"}`);
