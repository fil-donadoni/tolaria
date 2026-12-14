/**
 * The deck the Batch Gate's browser smoke plays (`scripts/browser-smoke.ts`):
 * the in-code preset "Mono Red Burn" (`convex/deckPresets.ts`). No card in it
 * asks its opponent for a choice, so the player owes nothing but a priority
 * pass. `seed:preset --all` writes the Premodern lists only, so a fresh
 * backend has no such row: `scripts/ci/seed-smoke-preset.ts` writes it by
 * slug, from this payload, on every CI backend (issue #12637). Pure.
 */
import { PRESET_DECKS } from "../../convex/deckPresets";
import type { PresetPayload } from "./preset-deck-seed";

export const SMOKE_PRESET_ID = "mono-red-burn";

/** The `decks:seedPresetDirect` payload of the smoke's preset. Throws when
 *  the in-code list no longer carries it. */
export function smokePresetPayload(): PresetPayload {
    const p = PRESET_DECKS.find((d) => d.presetId === SMOKE_PRESET_ID);
    if (!p)
        throw new Error(
            `the browser smoke's preset "${SMOKE_PRESET_ID}" is not in PRESET_DECKS`
        );
    return {
        name: p.name,
        format: p.format,
        description: p.description,
        colors: p.colors,
        cards: p.cards,
        sideboard: p.sideboard ?? [],
    };
}
