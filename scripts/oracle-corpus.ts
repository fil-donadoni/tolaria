#!/usr/bin/env bun
/**
 * Oracle corpus cache — the pinned Scryfall `oracle_cards` bulk, reduced to the
 * fields the Oracle compiler reads, plus the format legalities the report needs.
 *
 * Usage:
 *   bun scripts/oracle-corpus.ts            # ensure (no-op when the cache matches the pin)
 *   bun scripts/oracle-corpus.ts --force    # re-download THE PINNED bulk, verify its sha
 *   bun scripts/oracle-corpus.ts --repin    # take Scryfall's current bulk and re-pin
 *
 * The default reproduces the COMMITTED pin and never touches it. Only
 * `--repin` bumps `data/oracle-corpus.pin.json` — see `BulkChoice` below for
 * why that separation matters (a stray re-pin turns a 4-line lockfile diff
 * into ~50 000 lines of gap-index renumbering).
 *
 * Output:
 *   data/oracle-corpus.json.gz  — the cache. GITIGNORED: it is ~30 MB of
 *                                 third-party data that changes weekly, and the
 *                                 repo's source of truth is the LOCKFILE it
 *                                 produces (`data/oracle-compiled.json`), not
 *                                 the input it was produced from.
 *   data/oracle-corpus.pin.json — COMMITTED. Records the exact bulk object the
 *                                 cache came from (uri, Scryfall's own
 *                                 `updated_at`, row count, sha256 of the
 *                                 reduced payload) so two reports are
 *                                 comparable and the lockfile header can name
 *                                 its input without shipping it.
 *
 * ── Why `oracle_cards` and not `default_cards` ─────────────────────────────
 *
 * `scripts/fetch-full-catalogue.mjs` deliberately takes `default_cards`, one
 * row per PRINTING, because it needs paper-ness and art, and Scryfall's chosen
 * representative printing can be digital-only.
 *
 * This file wants the opposite: one row per ORACLE ID, because the compiler
 * compiles rules text and rules text is a property of the oracle card, not of
 * a printing. Compiling 90k printings of 32k cards would be 3x the work for
 * byte-identical output, and the lockfile is keyed by `oracle_id`. Digital-only
 * representatives do not matter here — a card's Oracle text is the same
 * whichever printing Scryfall picks.
 */

import { createGunzip } from "node:zlib";
import { gzipSync, gunzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { corpusCacheSha, corpusPinMismatch } from "./lib/corpus-cache";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
export const CORPUS_PATH = join(ROOT, "data", "oracle-corpus.json.gz");
export const PIN_PATH = join(ROOT, "data", "oracle-corpus.pin.json");

const BULK_INDEX = "https://api.scryfall.com/bulk-data/oracle-cards";
const HEADERS = {
    // Scryfall 400s on a default HTTP-library User-Agent; see fetch-full-catalogue.mjs.
    "User-Agent": "tolaria-oracle-corpus/1.0",
    Accept: "*/*",
};
const MIN_PLAUSIBLE_BYTES = 1_000_000;

/** The formats the per-format report covers. Premodern first — it is M1. */
export const REPORTED_FORMATS = [
    "premodern",
    "pauper",
    "standard",
    "pioneer",
    "modern",
    "legacy",
    "vintage",
    "commander",
] as const;
export type ReportedFormat = (typeof REPORTED_FORMATS)[number];

/** One face of a multi-faced card, as the compiler reads it. */
export interface CorpusFace {
    name: string;
    manaCost: string;
    typeLine: string;
    oracleText: string;
    power?: string;
    toughness?: string;
    loyalty?: string;
    /** Scryfall `card_faces[].colors` (CR 202.2e colour indicator for a
     *  back face). Face rows only; absent = UNKNOWN, never "colourless". */
    colors?: string[];
}

/** A corpus row: exactly the fields the compiler and the report read. */
export interface CorpusCard extends CorpusFace {
    oracleId: string;
    layout: string;
    /** Scryfall top-level `color_indicator` (CR 202.2e / 204.2): the colours a
     *  FRONT face's colour indicator denotes — usually a nonland card with no
     *  mana cost (CR 204.1, Living End). Absent when the card has none. */
    colorIndicator?: string[];
    /** Formats (of REPORTED_FORMATS) in which this oracle id is legal. */
    legalIn: ReportedFormat[];
    /**
     * Formats in which this oracle id is a POOL MEMBER — Scryfall
     * `legalities[format]` is `legal`, `banned` or `restricted`, as opposed
     * to `not_legal`/absent (the format simply does not support the card at
     * all — e.g. a card printed after Scourge, for Premodern).
     *
     * Deliberately INCLUDES banned/restricted cards, unlike `legalIn` — a
     * generated legality artifact built from `legalIn` alone conflates "not
     * in the pool" with "banned", which means a banlist can only ever ADD a
     * ban (removing one needs a corpus re-pin + code release, since the name
     * would still be absent from the map). Pool membership and ban status
     * are orthogonal questions; `checkBanned` (`convex/formats.ts`) is the
     * sole, overridable authority on the latter (issue #2695 review finding
     * 3, ADR 0057).
     */
    poolIn: ReportedFormat[];
    faces?: CorpusFace[];
}

export interface CorpusPin {
    source: string;
    downloadUri: string;
    /** Scryfall's own `updated_at` for the bulk object — the corpus DATE. */
    updatedAt: string;
    cardCount: number;
    /** sha256 of the reduced payload, so the pin identifies the exact bytes. */
    sha256: string;
}

export function reduceFace(
    raw: Record<string, unknown>,
    withColors = false
): CorpusFace {
    const face: CorpusFace = {
        name: String(raw.name ?? ""),
        manaCost: String(raw.mana_cost ?? ""),
        typeLine: String(raw.type_line ?? ""),
        oracleText: String(raw.oracle_text ?? ""),
    };
    if (raw.power !== undefined) face.power = String(raw.power);
    if (raw.toughness !== undefined) face.toughness = String(raw.toughness);
    if (raw.loyalty !== undefined) face.loyalty = String(raw.loyalty);
    // CR 202.2e / 204.1 — a back face has no mana cost, so its colour is its
    // colour indicator, stated by no rules text. Only `card_faces[]` rows
    // carry it (a top-level row's colours derive from its cost).
    if (withColors && Array.isArray(raw.colors))
        face.colors = raw.colors.map(String);
    return face;
}

/**
 * Scryfall's `oracle_cards` bulk is one row per oracle id of every OBJECT it
 * tracks, which includes things that are not cards: art series, tokens,
 * emblems, and the Vanguard/Scheme/Plane supplements. Left in, they are 2,500+
 * permanent `unparsed` rows whose "rules text" is `"Card // Card"` — noise at
 * the top of the fragment backlog, which is the one place the report is
 * supposed to be signal.
 *
 * `scripts/fetch-full-catalogue.mjs` excludes the same layouts for the same
 * reason (ADR 0080).
 *
 * What is deliberately NOT filtered here is paper-ness. That file's header
 * explains why it cannot be: an `oracle_cards` row is ONE representative
 * printing chosen by Scryfall, and a real card's representative can be
 * digital-only (Mox Diamond's is MTGO Tempest Remastered). Filtering these rows
 * on `games.includes("paper")` therefore asks "did Scryfall happen to pick a
 * paper printing", not "does this card exist on paper" — measured here at 702
 * Premodern-legal cards wrongly dropped (5,375 -> 4,673, against PRD #2693's
 * 5,375 baseline). Paper-ness is observable on `default_cards`, which is why
 * the catalogue fetcher uses it and this one does not.
 */
const EXCLUDED_LAYOUTS = new Set([
    "art_series",
    "token",
    "double_faced_token",
    "emblem",
    "vanguard",
    "scheme",
    "planar",
]);

// Scryfall's four legality values (API docs): "legal", "not_legal",
// "restricted", "banned". Pool membership (`CorpusCard.poolIn`) is everything
// except "not_legal"/absent.
const IN_POOL = new Set(["legal", "banned", "restricted"]);

export function reduceCard(raw: Record<string, unknown>): CorpusCard | null {
    const oracleId = raw.oracle_id;
    if (typeof oracleId !== "string" || oracleId.length === 0) return null;
    if (EXCLUDED_LAYOUTS.has(String(raw.layout ?? "normal"))) return null;
    const legalities = (raw.legalities ?? {}) as Record<string, string>;
    const card: CorpusCard = {
        ...reduceFace(raw),
        oracleId,
        layout: String(raw.layout ?? "normal"),
        legalIn: REPORTED_FORMATS.filter((f) => legalities[f] === "legal"),
        poolIn: REPORTED_FORMATS.filter((f) => IN_POOL.has(legalities[f])),
    };
    // CR 202.2e — a colour indicator makes the object each colour it denotes,
    // and no rules text states it, so only the corpus can carry it.
    if (Array.isArray(raw.color_indicator) && raw.color_indicator.length > 0)
        card.colorIndicator = raw.color_indicator.map(String);
    const faces = raw.card_faces;
    if (Array.isArray(faces) && faces.length > 0) {
        card.faces = faces.map((f) =>
            reduceFace(f as Record<string, unknown>, true)
        );
    }
    return card;
}

/** Which bulk object to fetch.
 *
 *  `pinned` reproduces the COMMITTED `data/oracle-corpus.pin.json` byte for
 *  byte — it fetches that exact archived URI and never consults Scryfall's
 *  bulk index, so a rebuild on a machine with no cache produces the corpus the
 *  lockfile in git was compiled from. That is the default, and it is what makes
 *  `oracle:compile`'s fix hint safe to follow.
 *
 *  `latest` asks the bulk index for today's drop and RE-PINS. It bumps a
 *  committed file, so it is opt-in (`--repin`).
 *
 *  Why the distinction has teeth: Scryfall ships a new oracle bulk most days,
 *  and the compiler's `gaps` are INDICES into a shared fragment table. One new
 *  card shifts nearly every index by one, so an unintended re-pin turns a
 *  4-line lockfile diff into ~50 000 lines of pure renumbering with no semantic
 *  change — landed once inside an unrelated card PR before this default
 *  existed. */
type BulkChoice = "pinned" | "latest";

/**
 * Bounds of the bulk download (issue #7937). One run, orphaned under a dead
 * `pr-refresh`, sat on a stalled stream for 25 h at ~97 % of a core: a
 * download with no deadline has no failure mode but "never". The stream is
 * dead after `DOWNLOAD_STALL_MS` without a chunk; the whole fetch after
 * `DOWNLOAD_TOTAL_MS` (the ~100 MB bulk takes about a minute).
 */
export const DOWNLOAD_STALL_MS = 60_000;
export const DOWNLOAD_TOTAL_MS = 10 * 60_000;
const INDEX_TIMEOUT_MS = 30_000;

/**
 * `source`'s chunks, failing instead of waiting past `stallMs` for the next
 * one. The wait is a race against a timer, so a source that stops emitting —
 * or never settles `next()` — still ends in an error; the source is released
 * best-effort (a stalled one may never answer `return()`).
 */
export async function* withStallGuard<T>(
    source: AsyncIterable<T>,
    stallMs: number
): AsyncGenerator<T> {
    const it = source[Symbol.asyncIterator]();
    try {
        for (;;) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const stalled = new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () =>
                        reject(
                            new Error(
                                `oracle-corpus: download stalled — no data for ${Math.round(stallMs / 1000)}s`
                            )
                        ),
                    stallMs
                );
            });
            let step: IteratorResult<T>;
            try {
                step = await Promise.race([it.next(), stalled]);
            } finally {
                clearTimeout(timer);
            }
            if (step.done) return;
            yield step.value;
        }
    } finally {
        void Promise.resolve(it.return?.()).catch(() => {});
    }
}

async function resolveBulk(
    choice: BulkChoice
): Promise<{ uri: string; updatedAt: string }> {
    if (choice === "pinned") {
        const pin = readPin();
        if (!pin) {
            throw new Error(
                "oracle-corpus: no committed pin (data/oracle-corpus.pin.json) to " +
                    "reproduce — run with --repin to take Scryfall's current bulk."
            );
        }
        return { uri: pin.downloadUri, updatedAt: pin.updatedAt };
    }
    const indexRes = await fetch(BULK_INDEX, {
        headers: HEADERS,
        signal: AbortSignal.timeout(INDEX_TIMEOUT_MS),
    });
    if (!indexRes.ok) throw new Error(`Scryfall bulk index ${indexRes.status}`);
    const meta = (await indexRes.json()) as Record<string, unknown>;
    // Scryfall now serves `jsonl_download_uri` (gzipped JSONL) and has dropped
    // `download_uri` from the oracle-cards object; keep the legacy key as a
    // fallback rather than assuming either is present.
    const uri = (meta.jsonl_download_uri ?? meta.download_uri ?? "") as string;
    if (!uri) throw new Error("Scryfall bulk index returned no download uri");
    return { uri, updatedAt: String(meta.updated_at ?? "") };
}

async function download(choice: BulkChoice): Promise<{
    cards: CorpusCard[];
    pin: Omit<CorpusPin, "sha256">;
}> {
    const { uri, updatedAt } = await resolveBulk(choice);

    process.stderr.write(`oracle-corpus: downloading ${uri}\n`);
    const res = await fetch(uri, {
        headers: HEADERS,
        signal: AbortSignal.timeout(DOWNLOAD_TOTAL_MS),
    });
    if (!res.ok || !res.body)
        throw new Error(`Scryfall bulk download ${res.status}`);

    const cards: CorpusCard[] = [];
    if (uri.endsWith(".jsonl") || uri.endsWith(".jsonl.gz")) {
        const gunzip = createGunzip();
        const body = Readable.from(
            withStallGuard(
                res.body as unknown as AsyncIterable<Uint8Array>,
                DOWNLOAD_STALL_MS
            )
        );
        // `pipe` does not forward an error: a stall must reach the reader.
        const stream = uri.endsWith(".gz")
            ? body.on("error", (e) => gunzip.destroy(e)).pipe(gunzip)
            : body;
        for await (const line of createInterface({
            input: stream,
            crlfDelay: Infinity,
        })) {
            if (!line.trim()) continue;
            const reduced = reduceCard(JSON.parse(line));
            if (reduced) cards.push(reduced);
        }
    } else {
        const raw = JSON.parse(await res.text()) as Record<string, unknown>[];
        for (const entry of raw) {
            const reduced = reduceCard(entry);
            if (reduced) cards.push(reduced);
        }
    }

    // Deterministic order: the compiler's output must not depend on Scryfall's.
    cards.sort((a, b) =>
        a.oracleId < b.oracleId ? -1 : a.oracleId > b.oracleId ? 1 : 0
    );
    return {
        cards,
        pin: {
            source: BULK_INDEX,
            downloadUri: uri,
            updatedAt,
            cardCount: cards.length,
        },
    };
}

/** Fails closed on a cache the tree is not pinned to (issue #6381): the cache
 *  is gitignored and copied between checkouts, so its bytes are only trusted
 *  once they hash to the pin's `sha256`. A pin-less tree reads as before. */
export function readCorpus(): CorpusCard[] {
    return readCorpusFile(CORPUS_PATH, readPin());
}

/** `readCorpus` over an explicit cache path and pin — the testable half. */
export function readCorpusFile(
    path: string,
    pin: Pick<CorpusPin, "sha256"> | null
): CorpusCard[] {
    if (!existsSync(path)) {
        throw new Error(
            `oracle corpus cache missing (${path}) — run: bun run oracle:corpus`
        );
    }
    const payload = gunzipSync(readFileSync(path));
    if (pin !== null) {
        const sha256 = createHash("sha256").update(payload).digest("hex");
        if (sha256 !== pin.sha256)
            throw new Error(corpusPinMismatch(path, sha256, pin.sha256));
    }
    return JSON.parse(payload.toString("utf8")) as CorpusCard[];
}

export function readPin(): CorpusPin | null {
    if (!existsSync(PIN_PATH)) return null;
    return JSON.parse(readFileSync(PIN_PATH, "utf8")) as CorpusPin;
}

export function corpusIsCached(): boolean {
    return (
        existsSync(CORPUS_PATH) &&
        statSync(CORPUS_PATH).size >= MIN_PLAUSIBLE_BYTES
    );
}

async function main(): Promise<void> {
    const repin = process.argv.includes("--repin");
    // `--rereduce`: the reducer changed on purpose (issue #7905). Re-reduce THE
    // PINNED bulk and rewrite only `sha256`; downloadUri / updatedAt /
    // cardCount stay, so the lockfile's fragment indices do not renumber.
    const rereduce = process.argv.includes("--rereduce");
    if (rereduce && repin)
        throw new Error("oracle-corpus: --rereduce and --repin are exclusive");
    // `--force` re-downloads; it does NOT decide WHICH bulk (that is `--repin`).
    const force = process.argv.includes("--force") || repin || rereduce;
    const current = readPin();
    if (!force && corpusIsCached() && current) {
        // A cache that is present but not the pin's (issue #6381) is treated
        // as absent: the download below fetches THE PINNED bulk.
        if (corpusCacheSha(CORPUS_PATH) === current.sha256) {
            process.stderr.write(
                `oracle-corpus: cache present (${CORPUS_PATH})\n`
            );
            return;
        }
        process.stderr.write(
            `oracle-corpus: cache does not match the pin ${current.sha256.slice(0, 12)} — re-downloading the pinned bulk\n`
        );
    }
    const existingPin = readPin();
    const { cards, pin } = await download(repin ? "latest" : "pinned");
    const payload = JSON.stringify(cards);
    const sha256 = createHash("sha256").update(payload).digest("hex");

    // Reproducing the pin must actually reproduce it. Scryfall's archived bulk
    // URIs are immutable, so a mismatch means the reducer changed shape (or the
    // pin was written by a different version of this script) — either way the
    // corpus is NOT the one the committed lockfile was compiled from, and
    // silently compiling against it is how a wrong lockfile gets committed.
    if (!repin && !rereduce && existingPin && existingPin.sha256 !== sha256) {
        throw new Error(
            `oracle-corpus: pinned bulk reproduced a DIFFERENT payload\n` +
                `  pin:   ${existingPin.sha256} (${existingPin.cardCount} cards)\n` +
                `  built: ${sha256} (${cards.length} cards)\n` +
                `The committed lockfile was not compiled from this corpus. If the ` +
                `reducer changed on purpose, keep the bulk and rewrite only the sha: ` +
                `bun run oracle:corpus --rereduce (or take a new bulk: --repin)`
        );
    }

    mkdirSync(dirname(CORPUS_PATH), { recursive: true });
    writeFileSync(
        CORPUS_PATH,
        gzipSync(Buffer.from(payload, "utf8"), { level: 9 })
    );
    // Only a deliberate `--repin` rewrites the COMMITTED pin. The default path
    // has just proved it reproduces the existing one, so rewriting it would be
    // a no-op that still dirties the working tree.
    if (rereduce && existingPin) {
        if (existingPin.cardCount !== cards.length)
            throw new Error(
                `oracle-corpus: --rereduce changed the card count ` +
                    `(${existingPin.cardCount} → ${cards.length}); that is a re-pin`
            );
        writeFileSync(
            PIN_PATH,
            JSON.stringify({ ...existingPin, sha256 }, null, 4) + "\n"
        );
    } else if (repin || !existingPin) {
        writeFileSync(
            PIN_PATH,
            JSON.stringify({ ...pin, sha256 }, null, 4) + "\n"
        );
    }
    process.stderr.write(
        `oracle-corpus: ${cards.length} cards → ${CORPUS_PATH} ` +
            `(updated_at ${pin.updatedAt}${repin ? ", RE-PINNED" : rereduce ? ", RE-REDUCED" : ", pinned"})\n`
    );
}

if (import.meta.main) {
    await main();
}
