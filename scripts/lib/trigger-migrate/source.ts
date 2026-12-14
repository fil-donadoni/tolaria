/**
 * The set file's source side of the trigger migration: find each card's
 * `triggeredAbilities` array, classify its elements, and write proven
 * descriptors back as text (ADR 0182 §6).
 *
 * A card is rewritten WHOLE or not at all: the expander appends descriptors
 * after any authored `triggeredAbilities`, so migrating some of a card's
 * triggers would reorder them. Kept text is copied verbatim, comments
 * included; only the head of an inferred closure is written as JSON.
 */

import * as ts from "@typescript/typescript6";
import type { Candidate } from "./candidates";
import { DERIVED_RAW_FIELDS } from "./candidates";

export interface PropText {
    readonly name: string;
    /** The property with its leading comments, as written. */
    readonly fullText: string;
    /** The initializer alone (a shorthand property: its name). */
    readonly valueText: string;
    /** The comments above the property (and any trailing the line before). */
    readonly comments: string;
}

export type TriggerSite =
    | {
          readonly form: "factory";
          readonly factory: string;
          readonly props: readonly PropText[];
      }
    | { readonly form: "literal"; readonly props: readonly PropText[] }
    | { readonly form: "other"; readonly reason: string };

export interface CardSite {
    readonly exportName: string;
    readonly sites: readonly TriggerSite[];
    /** Source range of the `triggeredAbilities` property. */
    readonly triggersStart: number;
    readonly triggersEnd: number;
    /** Where an existing `triggerDescriptors` array's first element goes. */
    readonly descriptorsInsertAt?: number;
    readonly indent: string;
}

/** The comment text in a node's leading trivia, blank lines dropped. */
function leadingComments(node: ts.Node, sf: ts.SourceFile): string {
    const trivia = node
        .getFullText(sf)
        .slice(0, node.getStart(sf) - node.getFullStart());
    return trivia
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join("\n");
}

function propsOf(
    obj: ts.ObjectLiteralExpression,
    sf: ts.SourceFile
): PropText[] | string {
    const out: PropText[] = [];
    for (const p of obj.properties) {
        if (
            ts.isPropertyAssignment(p) &&
            (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
        )
            out.push({
                name: p.name.text,
                fullText: p.getFullText(sf),
                valueText: p.initializer.getText(sf),
                comments: leadingComments(p, sf),
            });
        else if (ts.isShorthandPropertyAssignment(p))
            out.push({
                name: p.name.text,
                fullText: p.getFullText(sf),
                valueText: p.name.text,
                comments: leadingComments(p, sf),
            });
        else if (ts.isMethodDeclaration(p) && ts.isIdentifier(p.name))
            return `method ${p.name.text}()`;
        else return `a ${ts.SyntaxKind[p.kind]} member`;
    }
    return out;
}

function classify(el: ts.Expression, sf: ts.SourceFile): TriggerSite {
    if (
        ts.isCallExpression(el) &&
        ts.isIdentifier(el.expression) &&
        el.arguments.length === 1 &&
        ts.isObjectLiteralExpression(el.arguments[0])
    ) {
        const props = propsOf(el.arguments[0], sf);
        if (typeof props === "string") return { form: "other", reason: props };
        return { form: "factory", factory: el.expression.text, props };
    }
    if (ts.isObjectLiteralExpression(el)) {
        const props = propsOf(el, sf);
        if (typeof props === "string") return { form: "other", reason: props };
        return { form: "literal", props };
    }
    if (ts.isSpreadElement(el))
        return { form: "other", reason: "a spread element" };
    if (ts.isCallExpression(el))
        return { form: "other", reason: "a helper call" };
    return { form: "other", reason: `a ${ts.SyntaxKind[el.kind]}` };
}

function definitionLiteral(
    init: ts.Expression
): ts.ObjectLiteralExpression | undefined {
    if (!ts.isCallExpression(init) || !ts.isIdentifier(init.expression))
        return undefined;
    if (init.expression.text !== "defineCard") return undefined;
    const fn = init.arguments[0];
    if (fn === undefined || !ts.isArrowFunction(fn)) return undefined;
    let body: ts.Node = fn.body;
    while (ts.isParenthesizedExpression(body)) body = body.expression;
    return ts.isObjectLiteralExpression(body) ? body : undefined;
}

function lineIndent(text: string, pos: number): string {
    const start = text.lastIndexOf("\n", pos - 1) + 1;
    return /^[ \t]*/.exec(text.slice(start))![0];
}

/** Every exported `defineCard` whose literal holds `triggeredAbilities`. */
export function scanSetSource(text: string, fileName = "set.ts"): CardSite[] {
    const sf = ts.createSourceFile(
        fileName,
        text,
        ts.ScriptTarget.Latest,
        true
    );
    const out: CardSite[] = [];
    for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        if (
            !stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        )
            continue;
        for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || decl.initializer === undefined)
                continue;
            const obj = definitionLiteral(decl.initializer);
            if (obj === undefined) continue;
            let triggers: ts.PropertyAssignment | undefined;
            let descriptors: ts.PropertyAssignment | undefined;
            for (const p of obj.properties) {
                if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name))
                    continue;
                if (p.name.text === "triggeredAbilities") triggers = p;
                if (p.name.text === "triggerDescriptors") descriptors = p;
            }
            if (triggers === undefined) continue;
            const init = triggers.initializer;
            const sites: TriggerSite[] = ts.isArrayLiteralExpression(init)
                ? init.elements.map((el) => classify(el, sf))
                : [
                      {
                          form: "other",
                          reason: "triggeredAbilities is not an array literal",
                      },
                  ];
            let descriptorsInsertAt: number | undefined;
            if (descriptors !== undefined) {
                if (!ts.isArrayLiteralExpression(descriptors.initializer))
                    sites.push({
                        form: "other",
                        reason: "triggerDescriptors is not an array literal",
                    });
                else
                    descriptorsInsertAt =
                        descriptors.initializer.getStart(sf) + 1;
            }
            out.push({
                exportName: decl.name.text,
                sites,
                triggersStart: triggers.getStart(sf),
                triggersEnd: triggers.getEnd(),
                descriptorsInsertAt,
                indent: lineIndent(text, triggers.getStart(sf)),
            });
        }
    }
    return out;
}

/** A proven trigger, ready to be written. */
export interface ProvenTrigger {
    readonly site: Extract<TriggerSite, { form: "factory" | "literal" }>;
    readonly candidate: Candidate;
}

function renamed(prop: PropText, key: string): string {
    if (prop.name === key) return prop.fullText;
    const lead = prop.fullText.slice(
        0,
        prop.fullText.length - prop.fullText.trimStart().length
    );
    return `${lead}${key}: ${prop.valueText}`;
}

/** The descriptor literal for one proven trigger. */
export function descriptorText(proven: ProvenTrigger): string {
    const { site, candidate } = proven;
    const parts: string[] = [];
    if (site.form === "literal") {
        // The comments above a dropped property (the event set, the closure)
        // still describe the trigger, and may carry CR citations: they move
        // above the head that replaces it.
        const kept = site.props
            .filter((p) => DERIVED_RAW_FIELDS.has(p.name) && p.comments !== "")
            .map((p) => p.comments);
        const head = `${kept.map((c) => `\n${c}`).join("")}${kept.length > 0 ? "\n" : ""}head: ${JSON.stringify(candidate.head)}`;
        let headWritten = false;
        for (const prop of site.props) {
            if (DERIVED_RAW_FIELDS.has(prop.name)) {
                if (!headWritten && prop.name === "event") {
                    parts.push(head);
                    headWritten = true;
                }
                continue;
            }
            parts.push(prop.fullText.trim());
        }
        if (!headWritten) parts.splice(2, 0, head);
        return `{ ${parts.join(", ")} }`;
    }
    const byName = new Map(site.props.map((p) => [p.name, p]));
    const headParts = [`kind: ${JSON.stringify(candidate.head.kind)}`];
    for (const [field, arg] of Object.entries(candidate.headArgs ?? {}))
        headParts.push(renamed(byName.get(arg)!, field).trim());
    // A head field the factory fixes itself (the row's `fixed`) has no call
    // argument: it is written as the head's own literal.
    for (const [field, value] of Object.entries(candidate.head))
        if (field !== "kind" && !(field in (candidate.headArgs ?? {})))
            headParts.push(`${field}: ${JSON.stringify(value)}`);
    const descriptorByArg = new Map(
        Object.entries(candidate.descriptorArgs ?? {}).map(([key, arg]) => [
            arg,
            key,
        ])
    );
    let headWritten = false;
    for (const prop of site.props) {
        const keep =
            prop.name === "id" ||
            prop.name === "oracleText" ||
            prop.name === "effects" ||
            prop.name === "resolve";
        const descriptorKey = descriptorByArg.get(prop.name);
        if (keep) parts.push(prop.fullText.trim());
        else if (descriptorKey !== undefined)
            parts.push(renamed(prop, descriptorKey).trim());
        else continue;
        if (!headWritten && prop.name === "oracleText") {
            parts.push(`head: { ${headParts.join(", ")} }`);
            headWritten = true;
        }
    }
    if (!headWritten) parts.unshift(`head: { ${headParts.join(", ")} }`);
    // A factory that builds its body (the call carries only the pieces it is
    // built from) hands the descriptor the built `effects`, written as data.
    const authoredBody = site.props.some(
        (p) => p.name === "effects" || p.name === "resolve"
    );
    const built = candidate.descriptor as {
        effects?: unknown;
        oracleText?: string;
    };
    if (!byName.has("oracleText") && built.oracleText !== undefined)
        parts.push(`oracleText: ${JSON.stringify(built.oracleText)}`);
    if (!authoredBody && built.effects !== undefined)
        parts.push(`effects: ${JSON.stringify(built.effects)}`);
    return `{ ${parts.join(", ")} }`;
}

/** Rewrites every card in `cards` whose triggers are all proven. */
export function rewriteSetSource(
    text: string,
    cards: readonly { site: CardSite; proven: readonly ProvenTrigger[] }[]
): string {
    const edits: { start: number; end: number; text: string }[] = [];
    for (const { site, proven } of cards) {
        const elements = proven.map((p) => descriptorText(p));
        if (site.descriptorsInsertAt === undefined) {
            edits.push({
                start: site.triggersStart,
                end: site.triggersEnd,
                text: `triggerDescriptors: [${elements.join(", ")}]`,
            });
            continue;
        }
        // Drop the property and its trailing comma; prepend to the array.
        let end = site.triggersEnd;
        const after = /^\s*,/.exec(text.slice(end));
        if (after) end += after[0].length;
        edits.push({ start: site.triggersStart, end, text: "" });
        edits.push({
            start: site.descriptorsInsertAt,
            end: site.descriptorsInsertAt,
            text: `${elements.join(", ")}, `,
        });
    }
    edits.sort((a, b) => b.start - a.start);
    let out = text;
    for (const e of edits)
        out = out.slice(0, e.start) + e.text + out.slice(e.end);
    return dropUnusedImports(text, out);
}

/** Removes named imports the rewrite left unused (and only those). */
export function dropUnusedImports(before: string, after: string): string {
    const sf = ts.createSourceFile("x.ts", after, ts.ScriptTarget.Latest, true);
    const used = (src: string, name: string, skip: [number, number][]) => {
        const re = new RegExp(`\\b${name}\\b`, "g");
        let m: RegExpExecArray | null;
        while ((m = re.exec(src)) !== null) {
            const at = m.index;
            if (!skip.some(([s, e]) => at >= s && at < e)) return true;
        }
        return false;
    };
    const importRanges = (src: string): [number, number][] => {
        const f = ts.createSourceFile(
            "y.ts",
            src,
            ts.ScriptTarget.Latest,
            true
        );
        return f.statements
            .filter(ts.isImportDeclaration)
            .map((s) => [s.getStart(f), s.getEnd()] as [number, number]);
    };
    const beforeSkip = importRanges(before);
    const afterSkip = importRanges(after);
    const edits: { start: number; end: number; text: string }[] = [];
    for (const stmt of sf.statements) {
        if (!ts.isImportDeclaration(stmt)) continue;
        const named = stmt.importClause?.namedBindings;
        if (named === undefined || !ts.isNamedImports(named)) continue;
        if (stmt.importClause?.name !== undefined) continue;
        const dead = named.elements.filter(
            (el) =>
                used(before, el.name.text, beforeSkip) &&
                !used(after, el.name.text, afterSkip)
        );
        if (dead.length === 0) continue;
        const live = named.elements.filter((el) => !dead.includes(el));
        if (live.length === 0) {
            let end = stmt.getEnd();
            if (after[end] === "\n") end++;
            edits.push({ start: stmt.getStart(sf), end, text: "" });
        } else {
            edits.push({
                start: named.getStart(sf),
                end: named.getEnd(),
                text: `{ ${live.map((el) => el.getText(sf)).join(", ")} }`,
            });
        }
    }
    edits.sort((a, b) => b.start - a.start);
    let out = after;
    for (const e of edits)
        out = out.slice(0, e.start) + e.text + out.slice(e.end);
    return out;
}
