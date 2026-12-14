// The `isSearch` producer census — every site that can raise a
// `search-library` PendingChoice, checked against the committed census in
// `librarySearchRaiseSites.census.ts` (issue #3753).
//
// `LIBRARY_SEARCHED` has ONE emit site, the commit path of a `search-library`
// PendingChoice (`emitLibrarySearchedEvent`), and it fires only when the
// choice carries `PendingChoice.isSearch`. `kind: "search-library"` alone is
// overloaded: some cards reuse it for "look at the top N, pick one", which is
// not a CR 701.23a search ("look at all cards in that zone"). So whether a
// "whenever a player searches their library" trigger fires is decided at the
// RAISE site, by a flag set by hand — and a raise site that forgets it fails
// closed: a genuine search whose trigger silently never fires.
//
// The guard makes adding a raise site a recorded decision. It reds on:
//   - a raise site with no census row (the decision was never taken);
//   - a census row whose site is gone (no stale rows);
//   - a row whose classification disagrees with the site's actual flag.
//
// STRUCTURAL, not a text grep: every `requestChoice(…)` CALL is found with
// the TypeScript compiler API, so a comment or doc string naming
// `requestChoice({ kind: "search-library" })` is no site. A site is keyed by
// its file, the top-level declaration enclosing it, and its ordinal inside
// that declaration — never a line number, which would churn on every
// unrelated edit above it.
//
// This file reads SOURCE TEXT under Node's `fs`/`path` (as its sibling
// guards do) — a `.test.ts` file is never bundled into the deployed Convex
// function set, so the V8-isolate "no Node builtins" rule does not apply.
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as ts from "@typescript/typescript6";
import {
    LIBRARY_SEARCH_RAISE_SITES,
    type RaiseSiteClassification,
} from "./librarySearchRaiseSites.census";

const CONVEX_DIR = path.resolve("convex");

/** What the raise site's argument does with `isSearch`:
 *  - `always`: an own `isSearch: true` property;
 *  - `conditional`: `isSearch` set under a runtime condition (inside a
 *    spread, or an own property whose value is not the literal `true`);
 *  - `inherited`: no own `kind` and no `isSearch` — both ride a spread of
 *    the caller's request (a forwarder);
 *  - `never`: no `isSearch` anywhere. */
type SearchFlag = "always" | "conditional" | "inherited" | "never";

/** The one flag each classification promises. */
const FLAG_OF: Record<RaiseSiteClassification, SearchFlag> = {
    search: "always",
    "look-pick": "never",
    dispatch: "conditional",
    forward: "inherited",
};

interface ScannedRaiseSite {
    /** `<file>::<owner>#<n>` — file relative to the repo root. */
    readonly key: string;
    /** `file:line`, for the failure message only (never part of the key). */
    readonly where: string;
    readonly flag: SearchFlag | "unclassifiable";
}

const propName = (
    p: ts.ObjectLiteralElementLike,
    sf: ts.SourceFile
): string | undefined =>
    p.name && !ts.isComputedPropertyName(p.name)
        ? p.name.getText(sf)
        : undefined;

/** True when `isSearch` is named anywhere under `node` (a property, a
 *  shorthand, a property access). */
function mentionsIsSearch(node: ts.Node): boolean {
    let found = false;
    const visit = (n: ts.Node): void => {
        if (found) return;
        if (ts.isIdentifier(n) && n.text === "isSearch") found = true;
        else ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
}

/** True when a spread in `obj` (from property index `from` on) can carry
 *  properties the scan cannot read:
 *  its value is not an object literal (a variable, a call, a property
 *  access), looking through parentheses, `?:` branches and `&&` / `||`. Such
 *  a spread may set — or, placed after it, override — `kind` and `isSearch`
 *  alike. */
function hasOpaqueSpread(obj: ts.ObjectLiteralExpression, from = 0): boolean {
    const opaque = (e: ts.Expression): boolean => {
        if (ts.isParenthesizedExpression(e)) return opaque(e.expression);
        if (ts.isConditionalExpression(e)) {
            return opaque(e.whenTrue) || opaque(e.whenFalse);
        }
        if (
            ts.isBinaryExpression(e) &&
            (e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                e.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
        ) {
            return opaque(e.right);
        }
        if (ts.isObjectLiteralExpression(e)) return hasOpaqueSpread(e);
        return true;
    };
    return obj.properties.some(
        (p, i) => i >= from && ts.isSpreadAssignment(p) && opaque(p.expression)
    );
}

/** Name of a top-level statement, or `<top-level>` for an anonymous one. */
function topLevelName(stmt: ts.Statement): string {
    if (ts.isVariableStatement(stmt)) {
        const decl = stmt.declarationList.declarations[0];
        if (decl && ts.isIdentifier(decl.name)) return decl.name.text;
    }
    if (
        (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) &&
        stmt.name
    ) {
        return stmt.name.text;
    }
    return "<top-level>";
}

/** Every `requestChoice(…)` call in `text` that can raise a
 *  `search-library` choice: its `kind` is the literal `"search-library"`,
 *  a runtime value, or inherited from a spread. A call whose `kind` is some
 *  other literal is not a site. */
function scanRaiseSites(relFile: string, text: string): ScannedRaiseSite[] {
    const sf = ts.createSourceFile(
        relFile,
        text,
        ts.ScriptTarget.Latest,
        /* setParentNodes */ true
    );
    const out: ScannedRaiseSite[] = [];
    const perOwner = new Map<string, number>();
    const record = (
        owner: string,
        node: ts.Node,
        flag: ScannedRaiseSite["flag"]
    ) => {
        const n = (perOwner.get(owner) ?? 0) + 1;
        perOwner.set(owner, n);
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        out.push({
            key: `${relFile}::${owner}#${n}`,
            where: `${relFile}:${line + 1}`,
            flag,
        });
    };
    for (const stmt of sf.statements) {
        const owner = topLevelName(stmt);
        const visit = (node: ts.Node): void => {
            ts.forEachChild(node, visit);
            if (!ts.isCallExpression(node)) return;
            const callee = node.expression;
            const name = ts.isPropertyAccessExpression(callee)
                ? callee.name.text
                : ts.isElementAccessExpression(callee) &&
                    ts.isStringLiteralLike(callee.argumentExpression)
                  ? callee.argumentExpression.text
                  : ts.isIdentifier(callee)
                    ? callee.text
                    : undefined;
            if (name !== "requestChoice") return;
            const arg = node.arguments[0];
            if (!arg || !ts.isObjectLiteralExpression(arg)) {
                record(owner, node, "unclassifiable");
                return;
            }
            const kindProp = arg.properties.find(
                (p) => propName(p, sf) === "kind"
            );
            const opaqueSpread = hasOpaqueSpread(arg);
            let kind: "search-library" | "other-literal" | "runtime";
            if (!kindProp) {
                kind = "runtime";
            } else if (
                ts.isPropertyAssignment(kindProp) &&
                ts.isStringLiteralLike(kindProp.initializer)
            ) {
                kind =
                    kindProp.initializer.text === "search-library"
                        ? "search-library"
                        : "other-literal";
            } else {
                kind = "runtime";
            }
            // An opaque spread AFTER a literal `kind` can override it — the
            // literal no longer decides then.
            if (
                kind === "other-literal" &&
                !hasOpaqueSpread(arg, arg.properties.indexOf(kindProp!) + 1)
            ) {
                return;
            }
            const own = arg.properties.find(
                (p) => propName(p, sf) === "isSearch"
            );
            let flag: SearchFlag;
            if (
                own &&
                ts.isPropertyAssignment(own) &&
                own.initializer.kind === ts.SyntaxKind.TrueKeyword
            ) {
                flag = "always";
            } else if (own || mentionsIsSearch(arg)) {
                flag = "conditional";
            } else if (!kindProp && opaqueSpread) {
                flag = "inherited";
            } else if (!kindProp || opaqueSpread) {
                // No own `kind` and nothing to inherit it from, or an own
                // `kind` beside a spread that may carry `isSearch` unseen.
                record(owner, node, "unclassifiable");
                return;
            } else {
                flag = "never";
            }
            record(owner, node, flag);
        };
        visit(stmt);
    }
    return out;
}

/** Every non-test `.ts` source under `convex/` (generated code excluded). */
function collectSources(root: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "_generated") continue;
        const full = path.join(root, entry.name);
        if (entry.isDirectory()) out.push(...collectSources(full));
        else if (
            entry.name.endsWith(".ts") &&
            !entry.name.endsWith(".test.ts") &&
            !entry.name.endsWith(".d.ts")
        ) {
            out.push(full);
        }
    }
    return out;
}

function scanCatalogue(): ScannedRaiseSite[] {
    const sites: ScannedRaiseSite[] = [];
    for (const file of collectSources(CONVEX_DIR)) {
        const text = fs.readFileSync(file, "utf8");
        // Cheap pre-filter only: the AST below decides what is a site.
        if (!text.includes("requestChoice")) continue;
        const rel = path
            .relative(process.cwd(), file)
            .split(path.sep)
            .join("/");
        sites.push(...scanRaiseSites(rel, text));
    }
    return sites;
}

const DECISION = (where: string, key: string): string =>
    [
        `New \`search-library\` raise site at ${where} (census key "${key}").`,
        "Decide what it raises and record the answer as a row in",
        "convex/cards/__tests__/librarySearchRaiseSites.census.ts:",
        '  - "search": a CR 701.23a search — the chooser looks at ALL cards in the',
        "    library. Set `isSearch: true` on the request: LIBRARY_SEARCHED fires and",
        '    every "whenever a player searches their library" trigger sees it.',
        '  - "look-pick": looks at PART of the library (the top N) and picks. Leave',
        "    `isSearch` off: LIBRARY_SEARCHED must NOT fire — it is no search.",
        '  ("dispatch" / "forward" are for engine sites whose kind is decided at run',
        "  time — the DSL `choice` handler, a `requestChoice` wrapper.)",
    ].join("\n");

/** The scan reads ~30 MB of source on a cold cache — seconds on an idle
 *  machine, past vitest's default timeout on a loaded runner. The first
 *  check to run pays it. */
const SCAN_TIMEOUT_MS = 180_000;

/** The catalogue scan, run once and shared by the census checks. */
let catalogueScan: ScannedRaiseSite[] | undefined;
function catalogue() {
    catalogueScan ??= scanCatalogue();
    return {
        scanned: catalogueScan,
        byKey: new Map(catalogueScan.map((s) => [s.key, s])),
        census: new Map(LIBRARY_SEARCH_RAISE_SITES.map((r) => [r.key, r])),
    };
}

describe("isSearch producer census — LIBRARY_SEARCHED raise sites (CR 701.23a)", () => {
    it(
        "every raise site has a census row (the decision was taken)",
        () => {
            const { scanned, census } = catalogue();
            const problems = scanned
                .filter((s) => !census.has(s.key))
                .map((s) =>
                    s.flag === "unclassifiable"
                        ? `${s.where}: \`requestChoice\` argument hides its \`kind\` or \`isSearch\` from the census (not an object literal, or a spread of a variable/call beside them). Spell \`kind\` and \`isSearch\` out as own properties of an object literal.`
                        : DECISION(s.where, s.key)
                );
            expect(problems, problems.join("\n\n")).toEqual([]);
        },
        SCAN_TIMEOUT_MS
    );

    it(
        "every census row names a live raise site, once (no stale or duplicate rows)",
        () => {
            const { byKey, census } = catalogue();
            const stale = LIBRARY_SEARCH_RAISE_SITES.filter(
                (r) => !byKey.has(r.key)
            ).map(
                (r) =>
                    `Census row "${r.key}" (${r.classification}) matches no raise site — the site moved or is gone. Update or delete the row.`
            );
            if (census.size !== LIBRARY_SEARCH_RAISE_SITES.length) {
                stale.push("Two census rows share a key — keep one.");
            }
            expect(stale, stale.join("\n")).toEqual([]);
        },
        SCAN_TIMEOUT_MS
    );

    it(
        "each site's isSearch flag agrees with its classification",
        () => {
            const { scanned, census } = catalogue();
            const mismatches = scanned.flatMap((s) => {
                const row = census.get(s.key);
                if (!row) return [];
                const want = FLAG_OF[row.classification];
                if (s.flag === want) return [];
                return [
                    `${s.where} ("${s.key}") is classified "${row.classification}" (isSearch ${want}) but the site's isSearch is ${s.flag}. ` +
                        (row.classification === "search"
                            ? "A genuine search without `isSearch: true` fails closed: LIBRARY_SEARCHED never fires. Set the flag, or reclassify the row as look-pick if it looks at only part of the library."
                            : row.classification === "look-pick"
                              ? "A look-pick with `isSearch` fires LIBRARY_SEARCHED for what is no CR 701.23a search. Drop the flag, or reclassify the row as search if it looks at the whole library."
                              : "Re-read the site and fix the flag or the row."),
                ];
            });
            expect(mismatches, mismatches.join("\n\n")).toEqual([]);
        },
        SCAN_TIMEOUT_MS
    );
});

describe("raise-site scanner (structural, not a text grep)", () => {
    it("a comment naming requestChoice is no site", () => {
        const text = [
            '// ctx.requestChoice({ kind: "search-library", zone: "library" })',
            '/** `requestChoice({ kind: "search-library" })` is the primitive */',
            "export const x = 1;",
        ].join("\n");
        expect(scanRaiseSites("f.ts", text)).toEqual([]);
    });

    it("classifies each site shape; an opaque spread is unclassifiable; other literal kinds are no site", () => {
        const text = [
            "export const a = defineCard({ resolve(ctx) {",
            '  ctx.requestChoice({ kind: "search-library", zone: "library", isSearch: true });',
            '  ctx.requestChoice({ kind: "search-library", zone: "library" });',
            '  ctx.requestChoice({ kind: "zone-pick", zone: "hand" });',
            "} });",
            "export function handler(ctx, op) {",
            '  ctx.requestChoice({ kind: op.kind, ...(op.kind === "search-library" ? { isSearch: true } : {}) });',
            "  ctx.requestChoice({ ...req, choiceId: 'x' });",
            '  ctx["requestChoice"]({ kind: "search-library", ...flags });',
            '  ctx.requestChoice({ kind: "zone-pick", ...req });',
            '  ctx.requestChoice({ ...acting, kind: "zone-pick" });',
            '  ctx.requestChoice({ kind: "zone-pick", ...(c ? { a: 1 } : {}) });',
            "}",
        ].join("\n");
        expect(
            scanRaiseSites("f.ts", text).map((s) => [s.key, s.flag])
        ).toEqual([
            ["f.ts::a#1", "always"],
            ["f.ts::a#2", "never"],
            ["f.ts::handler#1", "conditional"],
            ["f.ts::handler#2", "inherited"],
            ["f.ts::handler#3", "unclassifiable"],
            ["f.ts::handler#4", "unclassifiable"],
        ]);
    });
});
