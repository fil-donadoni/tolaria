// Guard (issue #11689): every implemented keyword of the Mechanics Registry
// has one player-facing reminder sentence (`keywordReminders.ts`), sourced
// from a rule of the vendored Comprehensive Rules and never a developer note.
// A new keyword that graduates to `implemented` without its sentence reds
// here, naming it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
    CR_PATH,
    parseRules,
    selectRules,
    splitDocument,
} from "../../../scripts/lib/cr-rules";
import { KEYWORD_REMINDERS, owesKeywordReminder } from "../keywordReminders";
import { MECHANICS_REGISTRY, type MechanicRow } from "../mechanicsRegistry";

const doc = splitDocument(readFileSync(CR_PATH, "utf8"));
const rules = parseRules(doc.body);

/** A glossary entry: its heading line plus the body lines up to a blank. */
function glossaryEntry(term: string): string | null {
    const at = doc.glossary.findIndex((line) => line.trim() === term);
    if (at < 0) return null;
    const body: string[] = [];
    for (const line of doc.glossary.slice(at + 1)) {
        if (!line.trim()) break;
        body.push(line);
    }
    return [term, ...body].join("\n");
}

/** The text a source resolves to, together with the rest of its rule group
 *  (`702.9b` → every `702.9…` rule, title included), so the keyword's name
 *  is found even when the cited subrule only says "this permanent". */
function sourceText(source: string): { cited: string; group: string } | null {
    if (source.startsWith("glossary:")) {
        const entry = glossaryEntry(source.slice("glossary:".length));
        return entry === null ? null : { cited: entry, group: entry };
    }
    const cited = rules.find((r) => r.id === source);
    if (!cited) return null;
    const section = source.match(/^\d{3}\.\d+/)?.[0] ?? source;
    const group = selectRules(rules, section)
        .map((r) => r.text)
        .join("\n");
    return { cited: cited.text, group };
}

/** The keyword's name as the rules print it, or its first word when that
 *  alone is distinctive ("Chapter Ability" → "chapter"). */
function namesKeyword(row: MechanicRow, text: string): boolean {
    const haystack = text.toLowerCase();
    const name = row.name.toLowerCase().replace(/[!]/g, "");
    const first = name.split(/\s+/)[0];
    return (
        haystack.includes(name) ||
        (first.length >= 4 && haystack.includes(first))
    );
}

/** Text outside “…” quotations: a quoted card ability may carry its own
 *  full stop without making the reminder two sentences. */
function unquoted(text: string): string {
    return text.replace(/“[^”]*”/g, "“”");
}

/** Vocabulary of a developer note — never in front of a player. */
const DEVELOPER_MARKERS = [
    /`/,
    /#\d/,
    /\.ts\b/,
    /\bCR \d/,
    /\bissue\b/i,
    /\bTODO\b/,
    /\bengine\b/i,
    /\bSpellContext\b/,
    /\bOp\b/,
    /\bstaticAbilities\b/,
];

const owing = MECHANICS_REGISTRY.filter(owesKeywordReminder);
const rowsById = new Map(MECHANICS_REGISTRY.map((row) => [row.id, row]));

describe("Keyword reminders (issue #11689)", () => {
    it("every implemented keyword has a reminder sentence", () => {
        const missing = owing
            .filter((row) => !(row.id in KEYWORD_REMINDERS))
            .map((row) => row.id);
        expect(
            missing,
            "add a sentence to KEYWORD_REMINDERS (convex/cards/keywordReminders.ts)"
        ).toEqual([]);
    });

    it("no sentence for a row that is not an implemented keyword", () => {
        const stray = Object.keys(KEYWORD_REMINDERS).filter((id) => {
            const row = rowsById.get(id);
            return !row || !owesKeywordReminder(row);
        });
        expect(stray).toEqual([]);
    });

    it("each sentence is one player-facing sentence", () => {
        const bad = Object.entries(KEYWORD_REMINDERS)
            .filter(([, { text }]) => {
                const plain = unquoted(text);
                return (
                    !/^[A-Z]/.test(text) ||
                    !/\.”?$/.test(text) ||
                    /[.!?]\s/.test(plain) ||
                    DEVELOPER_MARKERS.some((marker) => marker.test(text))
                );
            })
            .map(([id]) => id);
        expect(bad).toEqual([]);
    });

    it("no sentence repeats the registry's developer notes", () => {
        const leaked = Object.entries(KEYWORD_REMINDERS)
            .filter(([id, { text }]) => {
                const row = rowsById.get(id);
                const notes = [row?.note, row?.binding].filter(
                    (n): n is string => !!n
                );
                return notes.some((note) => note.includes(text));
            })
            .map(([id]) => id);
        expect(leaked).toEqual([]);
    });

    it("each sentence cites a vendored rule that names its keyword", () => {
        const unsourced = Object.entries(KEYWORD_REMINDERS)
            .filter(([id, { source }]) => {
                const row = rowsById.get(id);
                const text = sourceText(source);
                return !row || !text || !namesKeyword(row, text.group);
            })
            .map(([id, { source }]) => `${id} → ${source}`);
        expect(unsourced).toEqual([]);
    });
});
