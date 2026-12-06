#!/usr/bin/env bun
/**
 * `bun scripts/set-meta-sync.ts` — regenerate `data/set-meta.json` and the vendored Set
 * icons under `public/set-icons/` from Scryfall's `/sets` (issue #11858).
 *
 * Run it when a new Set enters the catalogue (a corpus re-pin, a new Set
 * module): the guard `convex/cards/__tests__/setMeta.test.ts` names this
 * command when a catalogue Set has no name or no symbol. Network: one `/sets`
 * request plus one SVG per Set Keyrune has no glyph for. A vendored icon no
 * longer owed is deleted.
 */
import {
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { getAllSetCodes } from "../convex/cards/catalogue";
import {
    buildSetMeta,
    keyruneGlyphCodes,
    SCRYFALL_SETS_URL,
    SET_ICONS_DIR,
    SET_META_PATH,
    type ScryfallSet,
} from "./lib/set-meta";

// Scryfall refuses an HTTP library's default User-Agent (400 generic_user_agent).
const HEADERS = {
    "User-Agent": "tolaria-sets-sync/1.0",
    Accept: "application/json",
};
const ROOT = join(import.meta.dir, "..");
const KEYRUNE_CSS = join(ROOT, "node_modules/keyrune/css/keyrune.css");

async function fetchSets(): Promise<ScryfallSet[]> {
    const sets: ScryfallSet[] = [];
    let url: string | null = SCRYFALL_SETS_URL;
    while (url) {
        const res = await fetch(url, { headers: HEADERS });
        if (!res.ok) throw new Error(`Scryfall /sets: HTTP ${res.status}`);
        const body = (await res.json()) as {
            data: ScryfallSet[];
            has_more?: boolean;
            next_page?: string;
        };
        sets.push(...body.data);
        url = body.has_more && body.next_page ? body.next_page : null;
    }
    return sets;
}

async function main(): Promise<void> {
    const sets = await fetchSets();
    const keyrune = keyruneGlyphCodes(readFileSync(KEYRUNE_CSS, "utf8"));
    const { file, icons } = buildSetMeta(sets, keyrune, getAllSetCodes());

    const iconsDir = join(ROOT, SET_ICONS_DIR);
    mkdirSync(iconsDir, { recursive: true });
    for (const { code, url } of icons) {
        const res = await fetch(url, {
            headers: { ...HEADERS, Accept: "image/svg+xml" },
        });
        if (!res.ok) throw new Error(`${code} icon ${url}: HTTP ${res.status}`);
        writeFileSync(join(iconsDir, `${code}.svg`), await res.text());
    }
    const owed = new Set(icons.map((i) => `${i.code}.svg`));
    for (const name of readdirSync(iconsDir))
        if (name.endsWith(".svg") && !owed.has(name))
            rmSync(join(iconsDir, name));

    writeFileSync(
        join(ROOT, SET_META_PATH),
        `${JSON.stringify(file, null, 4)}\n`
    );
    console.log(
        `set-meta-sync — ${Object.keys(file.names).length} Set names, ${icons.length} vendored icon(s): ${file.vendoredIcons.join(", ") || "none"}`
    );
}

await main();
