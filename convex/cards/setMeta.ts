// Display metadata for the card sets in the catalogue. Set *codes* are the
// source of truth (carried on every print/definition, see `getAllSetCodes`);
// this module adds the human-readable full name used by the deck builder's set
// filter and says how a Set's symbol is drawn. Both come from
// `data/set-meta.json`, generated from Scryfall's `/sets` by
// `bun scripts/set-meta-sync.ts` (issue #11858) — never a hand table, which held 18
// names for 237 catalogue Sets. A guard
// (`convex/cards/__tests__/setMeta.test.ts`) reds a catalogue Set with no name
// or no symbol.
import setMeta from "../../data/set-meta.json";

/** `data/set-meta.json`'s shape, written by `scripts/set-meta-sync.ts`. */
export interface SetMetaFile {
    $comment: string;
    source: string;
    /** Lower-case Set code → Scryfall's full name, sorted by code. */
    names: Record<string, string>;
    /** Catalogue Set codes with no Keyrune glyph, whose Scryfall SVG is
     *  vendored at `public/set-icons/<code>.svg`. Sorted. */
    vendoredIcons: string[];
}

const META: Pick<SetMetaFile, "names" | "vendoredIcons"> = setMeta;
const VENDORED = new Set(META.vendoredIcons);

/** Full set name for a code, falling back to the upper-cased code for a Set
 *  Scryfall listed after the last `set-meta-sync`. */
export function setName(code: string): string {
    return META.names[code.toLowerCase()] ?? code.toUpperCase();
}

/** Keyrune CSS classes for a set's symbol glyph (`ss ss-<code>`). The font is
 *  imported globally in `index.css`. */
export function setSymbolClass(code: string): string {
    return `ss ss-${code.toLowerCase()}`;
}

/** The vendored SVG of a Set Keyrune draws no glyph for, served from
 *  `public/set-icons/`; `null` when Keyrune draws it. */
export function setIconUrl(code: string): string | null {
    const lower = code.toLowerCase();
    return VENDORED.has(lower) ? `/set-icons/${lower}.svg` : null;
}
