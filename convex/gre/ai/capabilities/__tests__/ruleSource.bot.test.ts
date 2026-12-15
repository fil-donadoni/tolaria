// The source guard over the Capability rules (ADR 0192, Decision 3; ADR
// 0102): a rule reads a card's STRUCTURE — never its id, its name or its
// Oracle text, and never compares what it reads with a number written by
// hand. A threshold is the reader's to learn from the magnitude column; a
// name or an id is a per-card registry in disguise.
//
// Read: every file under `rules/`, with comments and string contents
// blanked first, so prose and reason strings may speak of cards and
// numbers freely. Allowed numerals: 0 and 1 (an index, an empty list, one
// token by default).

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RULES_DIR = join(import.meta.dirname, "..", "rules");

/** `source` with every comment removed and every string or template
 *  literal's contents blanked (its quotes kept). */
function codeOnly(source: string): string {
    let out = "";
    let i = 0;
    while (i < source.length) {
        const c = source[i];
        const next = source[i + 1];
        if (c === "/" && next === "/") {
            while (i < source.length && source[i] !== "\n") i++;
            continue;
        }
        if (c === "/" && next === "*") {
            i += 2;
            while (
                i < source.length &&
                !(source[i] === "*" && source[i + 1] === "/")
            )
                i++;
            i += 2;
            continue;
        }
        if (c === '"' || c === "'" || c === "`") {
            out += c;
            i++;
            while (i < source.length && source[i] !== c) {
                if (source[i] === "\\") i++;
                // A template literal's `${…}` is code: kept for the guard.
                else if (
                    c === "`" &&
                    source[i] === "$" &&
                    source[i + 1] === "{"
                ) {
                    out += "$";
                    i++;
                    let depth = 0;
                    do {
                        if (source[i] === "{") depth++;
                        if (source[i] === "}") depth--;
                        out += source[i];
                        i++;
                    } while (i < source.length && depth > 0);
                    continue;
                }
                i++;
            }
            out += c;
            i++;
            continue;
        }
        out += c;
        i++;
    }
    return out;
}

/** What `source` does that a rule may not: each violation, named. */
function ruleSourceViolations(source: string): string[] {
    const out: string[] = [];
    const uuid =
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    if (uuid.test(source)) out.push("a card id literal");
    const code = codeOnly(source);
    const reads = code.match(
        /\.\s*(id|name|oracleText|fullText)\b|\[\s*["'`](id|name|oracleText|fullText)["'`]\s*\]/g
    );
    for (const read of reads ?? [])
        out.push(`reads ${read.replace(/\s/g, "")}`);
    const destructured = code.match(
        /\{[^{}]*\b(id|name|oracleText|fullText)\b[^{}]*\}\s*=[^=>]/g
    );
    for (const read of destructured ?? []) {
        out.push(
            `destructures ${read.match(/\b(id|name|oracleText|fullText)\b/)?.[0]}`
        );
    }
    const lookups = code.match(
        /\b(getCardByName|tryGetCardByName|getDefinition|tryGetDefinition)\b/g
    );
    for (const lookup of lookups ?? []) out.push(`looks a card up: ${lookup}`);
    const numerals = code.match(/(?<![\w$.])\d+(\.\d+)?(?![\w$])/g) ?? [];
    for (const n of numerals) {
        if (n !== "0" && n !== "1") out.push(`a numeric threshold: ${n}`);
    }
    return out;
}

describe("the Capability rules' source guard (ADR 0192, ADR 0102)", () => {
    it("names a threshold, an id, a name and an Oracle read in code — and ignores comments and strings", () => {
        expect(
            ruleSourceViolations(`
                // a mana value of 6 or more, "Griselbrand"
                const reason = "mana value 7, def.name";
                if (manaValueOf(def) >= 6) return true;
                if (def.name === "Griselbrand") return true;
                if (def.oracleText?.includes("graveyard")) return true;
                if (def.id === "x") return true;
                const pick = getCardByName("Griselbrand");
                const key = "ae1ef31c-8ca5-444c-8f39-e1d1827318f5";
                const ok = list.length > 0 && list[1] !== undefined;
                const site = \`\${def.name}[\${i + 2}]\`;
                const { name } = def;
            `)
        ).toEqual([
            "a card id literal",
            "reads .name",
            "reads .oracleText",
            "reads .id",
            "reads .name",
            "destructures name",
            "looks a card up: getCardByName",
            "a numeric threshold: 6",
            "a numeric threshold: 2",
        ]);
    });

    it("every rule file reads structure only", () => {
        const files = readdirSync(RULES_DIR).filter((f) => f.endsWith(".ts"));
        expect(files.length).toBeGreaterThan(0);
        const found = files.flatMap((file) =>
            ruleSourceViolations(
                readFileSync(join(RULES_DIR, file), "utf8")
            ).map((v) => `${file}: ${v}`)
        );
        expect(found).toEqual([]);
    });
});
