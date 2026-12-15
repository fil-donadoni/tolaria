// ADR 0182 §8 (issue #9789) — a card file writes a trigger as a Trigger
// Descriptor, and only the expander (`expandCompiledTriggers`) calls a trigger
// factory. This guard reds a card file that imports one.
//
// The factories are derived, not listed: every exported function under
// `convex/cards/` (tests aside) whose declared return type names
// `TriggeredAbility`. `TRIGGER_FACTORY_TABLE` is the control — a factory it
// names that the derivation misses reds here, so a blind derivation cannot
// pass by finding nothing.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "@typescript/typescript6";
import { describe, expect, it } from "vitest";
import { defineCard } from "../defineCard";
import { TRIGGER_FACTORY_TABLE } from "../triggerFactoryTable";
import type { TriggeredAbility } from "../types";

const CARDS_DIR = resolve(import.meta.dirname, "..");
const SETS_DIR = join(CARDS_DIR, "sets");

function sourceFiles(dir: string, skip: (path: string) => boolean): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.name === "__tests__" || skip(path)) return [];
        if (entry.isDirectory()) return sourceFiles(path, skip);
        return entry.name.endsWith(".ts") ? [path] : [];
    });
}

function parse(source: string): ts.SourceFile {
    return ts.createSourceFile("m.ts", source, ts.ScriptTarget.Latest, false);
}

/** Every exported function of `source` — declarations and `const` arrows alike
 *  — with the text of its declared return type, `undefined` when it has none. */
function exportedFunctions(
    source: string
): { name: string; returns: string | undefined }[] {
    const file = parse(source);
    return file.statements.flatMap((statement) => {
        if (
            !ts.canHaveModifiers(statement) ||
            !ts
                .getModifiers(statement)
                ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        )
            return [];
        if (ts.isFunctionDeclaration(statement))
            return statement.name === undefined
                ? []
                : [
                      {
                          name: statement.name.text,
                          returns: statement.type?.getText(file),
                      },
                  ];
        if (!ts.isVariableStatement(statement)) return [];
        return statement.declarationList.declarations.flatMap((d) =>
            ts.isIdentifier(d.name) &&
            d.initializer !== undefined &&
            ts.isArrowFunction(d.initializer)
                ? [
                      {
                          name: d.name.text,
                          returns: (d.initializer.type ?? d.type)?.getText(
                              file
                          ),
                      },
                  ]
                : []
        );
    });
}

/** The exported functions of `source` whose return type names
 *  `TriggeredAbility`. */
function triggerFactoriesIn(source: string): string[] {
    return exportedFunctions(source)
        .filter((f) => /\bTriggeredAbility\b/.test(f.returns ?? ""))
        .map((f) => f.name);
}

/** One message per import in `source` that reaches a trigger factory: the name
 *  itself (under any alias), or a whole ability module as a namespace, whose
 *  factories no name check can see. */
function factoryImportViolations(
    path: string,
    source: string,
    factories: ReadonlySet<string>
): string[] {
    return parse(source).statements.flatMap((statement) => {
        if (!ts.isImportDeclaration(statement)) return [];
        const bindings = statement.importClause?.namedBindings;
        if (bindings === undefined) return [];
        const from = (statement.moduleSpecifier as ts.StringLiteral).text;
        if (ts.isNamespaceImport(bindings))
            return /\/(abilities|compiledTriggers)\b/.test(from)
                ? [`${path}: imports all of "${from}" as a namespace`]
                : [];
        return bindings.elements
            .map((e) => (e.propertyName ?? e.name).text)
            .filter((name) => factories.has(name))
            .map((name) => `${path}: imports the trigger factory \`${name}\``);
    });
}

/** Every trigger factory under `convex/cards/`, a helper a card file exports
 *  included. */
function triggerFactories(): Set<string> {
    return new Set(
        sourceFiles(CARDS_DIR, () => false).flatMap((path) =>
            triggerFactoriesIn(readFileSync(path, "utf8"))
        )
    );
}

describe("card files import no trigger factory (ADR 0182 §8)", () => {
    it("no file under the card sets imports one", () => {
        const factories = triggerFactories();
        const cardFiles = sourceFiles(SETS_DIR, () => false);
        expect(cardFiles.length).toBeGreaterThan(0);
        expect(
            cardFiles.flatMap((path) =>
                factoryImportViolations(
                    relative(CARDS_DIR, path),
                    readFileSync(path, "utf8"),
                    factories
                )
            ),
            "A card lists a Trigger Descriptor in `triggerDescriptors` (a grant in " +
                "`triggerGrantDescriptors`); `expandCompiledTriggers` calls the factory."
        ).toEqual([]);
    });

    it("derives every factory the head vocabulary table names", () => {
        const factories = triggerFactories();
        expect(
            Object.values(TRIGGER_FACTORY_TABLE)
                .map((row) => row.factory)
                .filter((name) => !factories.has(name))
        ).toEqual([]);
    });

    it("every ability module's exported function declares its return type, so no factory hides behind an inferred one", () => {
        const abilities = join(CARDS_DIR, "abilities");
        expect(
            sourceFiles(abilities, () => false).flatMap((path) =>
                exportedFunctions(readFileSync(path, "utf8"))
                    .filter((f) => f.returns === undefined)
                    .map((f) => `${relative(CARDS_DIR, path)}: ${f.name}`)
            )
        ).toEqual([]);
    });

    it("reads a factory off a declaration and an arrow, and nothing else", () => {
        expect(
            triggerFactoriesIn(
                [
                    "export function a(x: number): TriggeredAbility { return x as never; }",
                    "export const b = (): TriggeredAbility => c();",
                    "function c(): TriggeredAbility { return 0 as never; }",
                    "export function pair(): { trigger: TriggeredAbility; n: number } { return 0 as never; }",
                    "export function descriptor(): TriggerDescriptor { return 0 as never; }",
                    "export function reads(t: TriggeredAbility): string { return t.id; }",
                ].join("\n")
            )
        ).toEqual(["a", "b", "pair"]);
    });

    it("names the file and the factory, through an alias or a namespace", () => {
        expect(
            factoryImportViolations(
                "sets/x/red.cards.ts",
                [
                    'import { diedTrigger as d } from "../../abilities/triggers/diedTrigger";',
                    'import * as abilities from "../../abilities";',
                    'import { echoTriggerDescriptor } from "../../abilities/echo";',
                ].join("\n"),
                new Set(["diedTrigger"])
            )
        ).toEqual([
            "sets/x/red.cards.ts: imports the trigger factory `diedTrigger`",
            'sets/x/red.cards.ts: imports all of "../../abilities" as a namespace',
        ]);
    });
});

// Checked by `tsc`, not by vitest: an unused `@ts-expect-error` is itself an
// error, so each line below reds `check:ts` the day the type accepts the key.
describe("a card that writes a trigger list does not type-check (ADR 0182 §8)", () => {
    const trigger = null as unknown as TriggeredAbility;
    const base = {
        id: "x",
        name: "X",
        rarity: "common" as const,
        manaCost: {},
        types: ["Creature" as const],
    };

    it("on the card, its grants, its back face, a Class bar, a station striation, or a spread", () => {
        const lists = { triggeredAbilities: [trigger] };
        const cards = [
            // @ts-expect-error — a card authors `triggerDescriptors`
            defineCard(() => ({ ...base, triggeredAbilities: [trigger] })),
            // @ts-expect-error — a card authors `triggerGrantDescriptors`
            defineCard(() => ({ ...base, triggeredGrantTemplates: [trigger] })),
            // @ts-expect-error — the spread carries the list past a literal check
            defineCard(() => ({ ...base, ...lists })),
            defineCard(() => ({
                ...base,
                backFace: {
                    name: "Y",
                    types: ["Creature"],
                    // @ts-expect-error — a back face authors `triggerDescriptors`
                    triggeredAbilities: [trigger],
                },
            })),
            defineCard(() => ({
                ...base,
                // @ts-expect-error — a Class bar authors `triggerDescriptors`
                classLevelBars: [{ level: 2, cost: {}, ...lists }],
            })),
            defineCard(() => ({
                ...base,
                // @ts-expect-error — a striation authors `triggerDescriptors`
                stationThresholds: [{ atLeast: 3, ...lists }],
            })),
        ];
        expect(cards).toHaveLength(6);
    });
});
