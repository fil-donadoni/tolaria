#!/usr/bin/env bun
/**
 * `bun scripts/seed-smoke-preset.ts` — upsert the browser smoke's deck
 * (`SMOKE_DECK`, `scripts/browser-smoke.ts`) into the deployment `.env.local`
 * names (issue #12636).
 *
 * `seed:preset --all` writes the metagame lists only. The smoke's deck is the
 * freeform "Mono Red Burn" of `convex/deckPresets.ts`, which a developer's
 * deployment holds from the Admin editor and a fresh job backend does not:
 * every batch's `browser smoke` exited 2 ("the deployment holds no preset")
 * after the script's syntax was repaired. Same upsert-by-slug writer as the
 * sweep (`seedPreset`), so a rerun is harmless.
 */
import { PRESET_DECKS } from "../convex/deckPresets";
import { seedPreset } from "./lib/seed-preset-run";

const SMOKE_PRESET_ID = "mono-red-burn";

const preset = PRESET_DECKS.find((p) => p.presetId === SMOKE_PRESET_ID);
if (!preset) {
    console.error(`seed-smoke-preset: no "${SMOKE_PRESET_ID}" in deckPresets`);
    process.exit(1);
}
const result = seedPreset(preset.presetId, {
    name: preset.name,
    format: preset.format,
    description: preset.description,
    colors: preset.colors,
    cards: preset.cards,
    sideboard: preset.sideboard ?? [],
});
if (result.error) {
    console.error(`seed-smoke-preset: ${result.error}`);
    process.exit(1);
}
console.log(`seed-smoke-preset: ${preset.name} ${result.action}`);
